const mongoose = require('mongoose');
const env = require('../src/config/env');
const Order = require('../src/models/Order');
const { REVENUE_STATUSES } = require('../src/config/constants');

async function main() {
  await mongoose.connect(env.MONGO_URI);
  await Order.init();

  const plan = await Order.aggregate([
    {
      $match: {
        status: { $in: REVENUE_STATUSES },
        'payment.paidAt': { $gte: new Date(Date.now() - 30 * 86400000), $lt: new Date() },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$payment.paidAt', timezone: 'Asia/Kolkata' } },
        revenue: { $sum: '$totalAmount' },
      },
    },
  ]).explain('executionStats');

  const text = JSON.stringify(plan);
  const indexes = [...new Set([...text.matchAll(/"indexName":"([^"]+)"/g)].map((m) => m[1]))];

  console.log('Scan type     :', text.includes('"IXSCAN"') ? 'IXSCAN (index use hua)' : 'COLLSCAN (poori collection padhi)');
  console.log('Indexes used  :', indexes.join(', ') || 'none');
  console.log('Docs examined :', text.match(/"totalDocsExamined":(\d+)/)?.[1]);
  console.log('Docs returned :', text.match(/"nReturned":(\d+)/)?.[1]);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());