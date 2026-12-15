const service = require('../services/order.service');

exports.create = async (req, res) => {
  const { order, replayed } = await service.create(req.user.id, {
    shippingAddress: req.body.shippingAddress,
    idempotencyKey: req.idempotencyKey,
  });

  // Naya order = 201. Purana wapas = 200 (aur header)
  if (replayed) res.set('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json(order);
};

exports.list = async (req, res) => res.json(await service.list(req.user.id, req.valid.query));
exports.getOne = async (req, res) => res.json(await service.getOne(req.user.id, req.params.id));
exports.cancel = async (req, res) => res.json(await service.cancel(req.user.id, req.params.id));

exports.adminList = async (req, res) => res.json(await service.adminList(req.valid.query));
exports.adminGetOne = async (req, res) => res.json(await service.adminGetOne(req.params.id));
exports.adminUpdateStatus = async (req, res) =>
  res.json(await service.adminUpdateStatus(req.params.id, req.body.status, req.user.id));