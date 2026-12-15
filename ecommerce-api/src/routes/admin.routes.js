const router = require('express').Router();
const controller = require('../controllers/order.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const { listOrdersQuery, updateStatusSchema } = require('../validators/order.validators');

router.use(authenticate, authorize('admin'));

router.get('/ping', (req, res) => {
  res.json({ message: `Hello admin ${req.user.name}` });
});

router.get('/orders', validate(listOrdersQuery, 'query'), controller.adminList);
router.get('/orders/:id', validateId(), controller.adminGetOne);
router.patch('/orders/:id/status', validateId(), validate(updateStatusSchema), controller.adminUpdateStatus);

module.exports = router;