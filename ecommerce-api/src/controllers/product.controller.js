const service = require('../services/product.service');

exports.list = async (req, res) => res.json(await service.list(req.valid.query));
exports.getOne = async (req, res) => res.json(await service.getOne(req.params.idOrSlug));
exports.create = async (req, res) => res.status(201).json(await service.create(req.body));
exports.update = async (req, res) => res.json(await service.update(req.params.id, req.body));
exports.remove = async (req, res) => {
  await service.remove(req.params.id);
  res.sendStatus(204);
};