const router = require('express').Router();
const controller = require('../controllers/payment.controller');
const validate = require('../middleware/validate');
const authenticate = require('../middleware/authenticate');
const { createPaymentSchema, verifyPaymentSchema } = require('../validators/payment.validators');

router.use(authenticate);

router.post('/create', validate(createPaymentSchema), controller.create);
router.post('/verify', validate(verifyPaymentSchema), controller.verify);

module.exports = router;