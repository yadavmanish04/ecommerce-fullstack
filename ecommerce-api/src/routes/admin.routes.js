const router = require('express').Router();
const orderController = require('../controllers/order.controller');
const paymentController = require('../controllers/payment.controller');
const statsController = require('../controllers/stats.controller');
const productController = require('../controllers/product.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const { listOrdersQuery, updateStatusSchema } = require('../validators/order.validators');
const { adminListProductsQuery } = require('../validators/product.validators');
const {
  overviewQuery,
  salesQuery,
  topProductsQuery,
  lowStockQuery,
} = require('../validators/stats.validators');

// Admin ka data browser ya proxy ke cache mein na rahe
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.use(authenticate, authorize('admin'));

router.get('/ping', (req, res) => {
  res.json({ message: `Hello admin ${req.user.name}` });
});


router.get('/debug/ip', (req, res) => {
  res.json({ ip: req.ip, ips: req.ips, forwardedFor: req.headers['x-forwarded-for'] ?? null });
});

// Products (hidden bhi)
router.get('/products', validate(adminListProductsQuery, 'query'), productController.adminList);
router.get('/products/:id', validateId(), productController.adminGetOne);

// Orders
router.get('/orders', validate(listOrdersQuery, 'query'), orderController.adminList);
router.get('/orders/:id', validateId(), orderController.adminGetOne);
router.patch('/orders/:id/status', validateId(), validate(updateStatusSchema), orderController.adminUpdateStatus);
router.post('/orders/:id/refund/retry', validateId(), paymentController.retryRefund);

// Dashboard
router.get('/stats/overview', validate(overviewQuery, 'query'), statsController.overview);
router.get('/stats/sales', validate(salesQuery, 'query'), statsController.sales);
router.get('/stats/top-products', validate(topProductsQuery, 'query'), statsController.topProducts);
router.get('/stats/low-stock', validate(lowStockQuery, 'query'), statsController.lowStock);

module.exports = router;