const service = require('../services/stats.service');

// X-Cache header se dikhta hai ki jawab cache se aaya ya naya nikla
const send = (res, { data, hit }) => {
  res.set('X-Cache', hit ? 'HIT' : 'MISS');
  res.json(data);
};

exports.overview = async (req, res) => send(res, await service.overview(req.valid.query));
exports.sales = async (req, res) => send(res, await service.sales(req.valid.query));
exports.topProducts = async (req, res) => send(res, await service.topProducts(req.valid.query));
exports.lowStock = async (req, res) => res.json(await service.lowStock(req.valid.query));