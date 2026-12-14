const service = require('../services/cart.service');

// Har jawab mein poora naya cart wapas aata hai, taaki frontend ek hi call mein refresh ho jaye
exports.get = async (req, res) => res.json(await service.getCart(req.user.id));

exports.addItem = async (req, res) =>
  res.json(await service.addItem(req.user.id, req.body.productId, req.body.quantity));

exports.updateItem = async (req, res) =>
  res.json(await service.setQuantity(req.user.id, req.params.productId, req.body.quantity));

exports.removeItem = async (req, res) =>
  res.json(await service.removeItem(req.user.id, req.params.productId));

exports.clear = async (req, res) => res.json(await service.clear(req.user.id));