const router = require('express').Router();
const controller = require('../controllers/product.controller');
const validate = require('../middleware/validate');
const validateId = require('../middleware/validateId');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const {
  createProductSchema,
  updateProductSchema,
  listProductsQuery,
} = require('../validators/product.validators');

const adminOnly = [authenticate, authorize('admin')];

// Public
router.get('/', validate(listProductsQuery, 'query'), controller.list);
router.get('/:idOrSlug', controller.getOne);

// Admin
router.post('/', adminOnly, validate(createProductSchema), controller.create);
router.put('/:id', adminOnly, validateId(), validate(updateProductSchema), controller.update);
router.delete('/:id', adminOnly, validateId(), controller.remove);

module.exports = router;