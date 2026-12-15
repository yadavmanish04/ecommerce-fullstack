const orderService = require('../services/order.service');

const INTERVAL_MS = 60 * 1000;

function startExpiryJob() {
  let running = false;

  const tick = async () => {
    if (running) return; // pichla round abhi chal raha ho to skip
    running = true;
    try {
      const n = await orderService.expireStaleOrders();
      if (n > 0) console.log(`Expired ${n} unpaid order(s)`);
    } catch (err) {
      console.error('Expiry job failed:', err.message);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref(); // sirf ye timer process ko zinda na rakhe
  return () => clearInterval(timer);
}

module.exports = { startExpiryJob };