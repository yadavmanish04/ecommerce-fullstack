const http = require('http');
const env = require('../src/config/env');

const PORT = 5500;
const API = `http://localhost:${env.PORT}/api/v1`;

const html = `<!doctype html>
<meta charset="utf-8">
<title>Razorpay test checkout</title>
<style>
  body{font-family:system-ui;max-width:680px;margin:40px auto;padding:0 16px}
  textarea,input{width:100%;margin:4px 0 12px;padding:8px;font-family:monospace;box-sizing:border-box}
  button{padding:10px 18px}
  pre{background:#f4f4f4;padding:12px;white-space:pre-wrap;word-break:break-all}
</style>
<h2>Razorpay test checkout <small>(DEV ONLY)</small></h2>
<label>JWT token (login response se)</label>
<textarea id="token" rows="3"></textarea>
<label>Order ID</label>
<input id="orderId">
<button id="payBtn">Pay now</button>
<pre id="out">Ready.</pre>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
var API = __API__;
var out = document.getElementById('out');
function show(x) { out.textContent = typeof x === 'string' ? x : JSON.stringify(x, null, 2); }
function post(path, body) {
  return fetch(API + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + document.getElementById('token').value.trim()
    },
    body: JSON.stringify(body)
  }).then(function (res) {
    return res.json().then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
  });
}
document.getElementById('payBtn').onclick = function () {
  show('Creating payment...');
  post('/payments/create', { orderId: document.getElementById('orderId').value.trim() })
    .then(function (r) {
      if (!r.ok) return show(r);
      var d = r.data;
      var rzp = new Razorpay({
        key: d.keyId,
        amount: d.amount,
        currency: d.currency,
        order_id: d.razorpayOrderId,
        name: 'Test Store',
        handler: function (resp) {
          show('Payment done. Verifying with the server...');
          post('/payments/verify', resp).then(show);
        },
        modal: { ondismiss: function () { show('Checkout closed without paying.'); } }
      });
      rzp.on('payment.failed', function (resp) { show(resp.error); });
      rzp.open();
    })
    .catch(function (e) { show('Error: ' + e.message); });
};
</script>`.replace('__API__', JSON.stringify(API));

http
  .createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  })
  .listen(PORT, () => console.log(`Test checkout page: http://localhost:${PORT}  (Ctrl + C to stop)`));