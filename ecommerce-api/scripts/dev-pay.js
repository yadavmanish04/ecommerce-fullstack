const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../src/config/env');
const { DEV_DEFAULTS } = require('../src/config/razorpay');
const Order = require('../src/models/Order');

if (env.NODE_ENV === 'production') {
  console.error('Not allowed in production');
  process.exit(1);
}

const KEY_SECRET = env.RAZORPAY_KEY_SECRET || DEV_DEFAULTS.keySecret;
const HOOK_SECRET = env.RAZORPAY_WEBHOOK_SECRET || DEV_DEFAULTS.webhookSecret;
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const rnd = () => crypto.randomBytes(7).toString('hex');

const USAGE = `Usage:
  npm run -s dev:pay -- verify-body  ORDER_ID [PAYMENT_ID]
  npm run -s dev:pay -- webhook payment.captured ORDER_ID [PAYMENT_ID]
  npm run -s dev:pay -- webhook refund.processed ORDER_ID
  npm run -s dev:pay -- webhook refund.failed    ORDER_ID`;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const orderId = cmd === 'webhook' ? args[1] : args[0];

  if (!['verify-body', 'webhook'].includes(cmd) || !/^[a-f\d]{24}$/i.test(orderId || '')) {
    throw new Error(USAGE);
  }

  await mongoose.connect(env.MONGO_URI);
  const order = await Order.findById(orderId);
  if (!order) throw new Error('Order not found');

  if (cmd === 'verify-body') {
    const rz = order.payment.razorpayOrderId;
    if (!rz) throw new Error('Call POST /payments/create for this order first');
    const pid = args[1] || `pay_${rnd()}`;
    console.log(JSON.stringify({
      razorpay_order_id: rz,
      razorpay_payment_id: pid,
      razorpay_signature: hmac(KEY_SECRET, `${rz}|${pid}`),
    }));
    return;
  }

  const event = args[0];
  let payload;

  if (event === 'payment.captured') {
    if (!order.payment.razorpayOrderId) throw new Error('Call POST /payments/create for this order first');
    payload = {
      payment: {
        entity: {
          id: args[2] || `pay_${rnd()}`,
          order_id: order.payment.razorpayOrderId,
          amount: order.totalAmount,
          currency: 'INR',
          status: 'captured',
        },
      },
    };
  } else if (event === 'refund.processed' || event === 'refund.failed') {
    if (!order.payment.razorpayPaymentId) throw new Error('This order has no payment yet');
    payload = {
      refund: {
        entity: {
          id: `rfnd_${rnd()}`,
          payment_id: order.payment.razorpayPaymentId,
          amount: order.totalAmount,
          status: event === 'refund.processed' ? 'processed' : 'failed',
        },
      },
    };
  } else {
    throw new Error(USAGE);
  }

  const body = JSON.stringify({ entity: 'event', event, payload });
  const res = await fetch(`http://localhost:${env.PORT}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': hmac(HOOK_SECRET, body),
      'X-Razorpay-Event-Id': `evt_${rnd()}`,
    },
    body,
  });
  console.log(`${res.status} ${await res.text()}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());