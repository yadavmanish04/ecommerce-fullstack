const router = require('express').Router();
const controller = require('../controllers/cart.controller');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const authenticate = require('../middleware/authenticate');
const { addItemSchema, updateItemSchema } = require('../validators/cart.validators');

router.use(authenticate); // poora cart login ke peeche

router.get('/', controller.get);
router.delete('/', controller.clear);

router.post('/items', validate(addItemSchema), controller.addItem);
router.patch('/items/:productId', validateId('productId'), validate(updateItemSchema), controller.updateItem);
router.delete('/items/:productId', validateId('productId'), controller.removeItem);

module.exports = router;