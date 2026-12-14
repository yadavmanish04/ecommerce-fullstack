const { cloudinary } = require('../config/cloudinary');
const AppError = require('../utils/AppError');

const FOLDER = 'ecommerce/products';

function uploadOne(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: FOLDER,
        resource_type: 'image',
        allowed_formats: ['jpg', 'png', 'webp'],
        // Bahut badi photo ko 1600x1600 tak chhota kar do (chhota to nahi badhayega)
        transformation: [{ width: 1600, height: 1600, crop: 'limit' }],
      },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(buffer);
  });
}

exports.removeMany = async (publicIds) => {
  await Promise.allSettled(publicIds.map((id) => cloudinary.uploader.destroy(id)));
};

// Sab ya kuch nahi: ek bhi fail hua to jo ho chuke unhe wapas hata do
exports.uploadMany = async (buffers) => {
  const results = await Promise.allSettled(buffers.map(uploadOne));

  const uploaded = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => ({ url: r.value.secure_url, publicId: r.value.public_id }));

  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    console.error('Cloudinary upload failed:', failed.reason?.message || failed.reason);
    await exports.removeMany(uploaded.map((i) => i.publicId));
    throw new AppError('Image upload failed. Please try again', 502);
  }
  return uploaded;
};