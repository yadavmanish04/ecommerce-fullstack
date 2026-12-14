const router = require('express').Router();
const controller = require('../controllers/category.controller');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const { createCategorySchema, updateCategorySchema } = require('../validators/category.validators');

const adminOnly = [authenticate, authorize('admin')];

router.get('/', controller.list); // public

router.post('/', adminOnly, validate(createCategorySchema), controller.create);
router.put('/:id', adminOnly, validateId(), validate(updateCategorySchema), controller.update);
router.delete('/:id', adminOnly, validateId(), controller.remove);

module.exports = router;