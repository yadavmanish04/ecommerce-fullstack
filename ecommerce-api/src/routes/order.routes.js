const router = require('express').Router();
const controller = require('../controllers/order.controller');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const authenticate = require('../middleware/authenticate');
const idempotencyKey = require('../middleware/idempotencyKey');
const { checkoutLimiter } = require('../middleware/rateLimiters');
const { createOrderSchema, listOrdersQuery } = require('../validators/order.validators');

router.use(authenticate);

router.post('/', checkoutLimiter, idempotencyKey, validate(createOrderSchema), controller.create);
router.get('/', validate(listOrdersQuery, 'query'), controller.list);
router.get('/:id', validateId(), controller.getOne);
router.post('/:id/cancel', validateId(), controller.cancel);

module.exports = router;