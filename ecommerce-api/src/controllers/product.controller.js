const service = require('../services/product.service');

exports.list = async (req, res) => res.json(await service.list(req.valid.query));
exports.getOne = async (req, res) => res.json(await service.getOne(req.params.idOrSlug));
exports.create = async (req, res) => res.status(201).json(await service.create(req.body));
exports.update = async (req, res) => res.json(await service.update(req.params.id, req.body));
exports.remove = async (req, res) => {
  await service.remove(req.params.id);
  res.sendStatus(204);
};
exports.addImages = async (req, res) =>
  res.status(201).json(await service.addImages(req.params.id, req.files));

exports.removeImage = async (req, res) => {
  await service.removeImage(req.params.id, req.params.imageId);
  res.sendStatus(204);
};
exports.adminList = async (req, res) => res.json(await service.adminList(req.valid.query));
exports.adminGetOne = async (req, res) => res.json(await service.adminGetOne(req.params.id));