const service = require('../services/payment.service');
const AppError = require('../utils/AppError');

exports.create = async (req, res) =>
  res.json(await service.createPayment(req.user.id, req.body.orderId));

exports.verify = async (req, res) => res.json(await service.verifyPayment(req.user.id, req.body));

// Raw body (Buffer) aata hai, kyunki signature exact bytes par hai
exports.webhook = async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError('Expected a JSON body', 400);
  res.json(await service.handleWebhook(req.body, req.get('x-razorpay-signature')));
};

exports.retryRefund = async (req, res) => res.json(await service.retryRefund(req.params.id));