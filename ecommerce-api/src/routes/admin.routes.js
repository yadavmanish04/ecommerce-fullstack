const router = require('express').Router();
const orderController = require('../controllers/order.controller');
const paymentController = require('../controllers/payment.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const { listOrdersQuery, updateStatusSchema } = require('../validators/order.validators');

router.use(authenticate, authorize('admin'));

router.get('/ping', (req, res) => {
  res.json({ message: `Hello admin ${req.user.name}` });
});

router.get('/orders', validate(listOrdersQuery, 'query'), orderController.adminList);
router.get('/orders/:id', validateId(), orderController.adminGetOne);
router.patch('/orders/:id/status', validateId(), validate(updateStatusSchema), orderController.adminUpdateStatus);
router.post('/orders/:id/refund/retry', validateId(), paymentController.retryRefund);

module.exports = router;