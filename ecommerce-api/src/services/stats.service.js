const env = require('../config/env');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const { ORDER_STATUSES, REVENUE_STATUSES } = require('../config/constants');
const { TTLCache } = require('../utils/ttlCache');
const { TIMEZONE, resolveRange, listBuckets } = require('../utils/dates');

// Refund ho chuka ya hone wala (paisa wapas dena hai)
const REFUND_STATES = ['refund_pending', 'refunded', 'refund_failed'];

const cache = new TTLCache({ maxEntries: 200 });
const ttlMs = () =>
  (env.STATS_CACHE_TTL_SECONDS ?? (env.NODE_ENV === 'production' ? 60 : 0)) * 1000;
const cached = (key, loader) => cache.getOrLoad(key, ttlMs(), loader);

const paidIn = (r) => ({ 'payment.paidAt': { $gte: r.start, $lt: r.end } });
const rangeInfo = (r) => ({ from: r.from, to: r.to, days: r.days, timezone: TIMEZONE });

// ---------- Overview ----------

async function overview(query) {
  const range = resolveRange(query);

  return cached(`overview:${range.from}:${range.to}`, async () => {
    const [money, byStatus, newCustomers] = await Promise.all([
      // Is range mein jin orders ka paisa aaya: ek hi pass mein do hisaab ($facet)
      Order.aggregate([
        { $match: paidIn(range) },
        {
          $facet: {
            net: [
              { $match: { status: { $in: REVENUE_STATUSES } } },
              {
                $group: {
                  _id: null,
                  amount: { $sum: '$totalAmount' },
                  orders: { $sum: 1 },
                  units: { $sum: { $sum: '$items.quantity' } },
                },
              },
            ],
            refunded: [
              { $match: { 'payment.status': { $in: REFUND_STATES } } },
              { $group: { _id: null, amount: { $sum: '$totalAmount' }, orders: { $sum: 1 } } },
            ],
          },
        },
      ]),

      // Is range mein bane orders, status ke hisaab se
      Order.aggregate([
        { $match: { createdAt: { $gte: range.start, $lt: range.end } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),

      User.countDocuments({ role: 'user', createdAt: { $gte: range.start, $lt: range.end } }),
    ]);

    // $facet hamesha ek document deta hai, chahe data na ho
    const net = money[0]?.net?.[0] ?? { amount: 0, orders: 0, units: 0 };
    const refunded = money[0]?.refunded?.[0] ?? { amount: 0, orders: 0 };

    const counts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
    for (const row of byStatus) counts[row._id] = row.count;

    return {
      generatedAt: new Date().toISOString(),
      range: rangeInfo(range),
      currency: 'INR',
      unit: 'paise',
      revenue: {
        gross: net.amount + refunded.amount,
        refunded: refunded.amount,
        net: net.amount,
        paidOrders: net.orders,
        refundedOrders: refunded.orders,
        averageOrderValue: net.orders ? Math.round(net.amount / net.orders) : 0,
        unitsSold: net.units,
      },
      ordersByStatus: { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) },
      newCustomers,
    };
  });
}

// ---------- Sales over time ----------

async function sales(query) {
  const range = resolveRange(query);
  const interval = query.interval;

  return cached(`sales:${range.from}:${range.to}:${interval}`, async () => {
    const format = interval === 'month' ? '%Y-%m' : '%Y-%m-%d';

    const rows = await Order.aggregate([
      { $match: { status: { $in: REVENUE_STATUSES }, ...paidIn(range) } },
      {
        $group: {
          // IST ke hisaab se din/mahina. Timezone ke bina raat ke orders pichle din mein jate hain
          _id: { $dateToString: { format, date: '$payment.paidAt', timezone: TIMEZONE } },
          revenue: { $sum: '$totalAmount' },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Khaali dino ko 0 se bharo (chart mein gap na aaye)
    const byKey = new Map(rows.map((r) => [r._id, r]));
    const series = listBuckets(range, interval).map((period) => ({
      period,
      revenue: byKey.get(period)?.revenue ?? 0,
      orders: byKey.get(period)?.orders ?? 0,
    }));

    return {
      generatedAt: new Date().toISOString(),
      range: rangeInfo(range),
      interval,
      currency: 'INR',
      unit: 'paise',
      series,
      totals: {
        revenue: series.reduce((s, p) => s + p.revenue, 0),
        orders: series.reduce((s, p) => s + p.orders, 0),
      },
    };
  });
}

// ---------- Top products ----------

async function topProducts(query) {
  const range = resolveRange(query);
  const { by, limit } = query;

  return cached(`top:${range.from}:${range.to}:${by}:${limit}`, async () => {
    // Barabari hone par doosri key, phir _id: order hamesha stable
    const sort = by === 'units' ? { unitsSold: -1, revenue: -1, _id: 1 } : { revenue: -1, unitsSold: -1, _id: 1 };

    const items = await Order.aggregate([
      { $match: { status: { $in: REVENUE_STATUSES }, ...paidIn(range) } },
      { $unwind: '$items' }, // har order line ki alag row
      {
        $group: {
          _id: '$items.product',
          snapshotName: { $max: '$items.name' },
          unitsSold: { $sum: '$items.quantity' },
          revenue: { $sum: '$items.lineTotal' }, // shipping shamil nahi
          orders: { $sum: 1 },
        },
      },
      { $sort: sort },
      { $limit: limit },
      // Join sirf top N par (pehle limit, phir lookup): sasta
      { $lookup: { from: Product.collection.name, localField: '_id', foreignField: '_id', as: 'product' } },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          productId: '$_id',
          name: { $ifNull: ['$product.name', '$snapshotName'] }, // product hat gaya ho to order wala naam
          slug: { $ifNull: ['$product.slug', null] },
          currentStock: { $ifNull: ['$product.stock', null] },
          isActive: { $ifNull: ['$product.isActive', false] },
          unitsSold: 1,
          revenue: 1,
          orders: 1,
        },
      },
    ]);

    return {
      generatedAt: new Date().toISOString(),
      range: rangeInfo(range),
      by,
      limit,
      currency: 'INR',
      unit: 'paise',
      items,
    };
  });
}

// ---------- Low stock (cache nahi: sasta hai aur fresh chahiye) ----------

async function lowStock({ threshold, limit }) {
  const filter = { isActive: true, stock: { $lte: threshold } };

  const [items, total, outOfStock] = await Promise.all([
    Product.find(filter)
      .sort({ stock: 1, _id: 1 })
      .limit(limit)
      .select('name slug stock price category')
      .populate('category', 'name slug'),
    Product.countDocuments(filter),
    Product.countDocuments({ isActive: true, stock: 0 }),
  ]);

  return { threshold, total, outOfStock, items };
}

module.exports = { overview, sales, topProducts, lowStock };