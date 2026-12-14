const multer = require('multer');
const AppError = require('../utils/AppError');
const { detectImageType } = require('../utils/imageType');

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_FILES = 5;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const uploader = multer({
  storage: multer.memoryStorage(), // disk par nahi, RAM mein (seedha Cloudinary ko bhejenge)
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    // Pehli, sasti jaanch. Ye client ka diya hua type hai, to akeli kaafi nahi
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      return cb(new AppError('Only JPEG, PNG and WebP images are allowed', 400));
    }
    cb(null, true);
  },
});

const uploadImages = uploader.array('images', MAX_FILES);

// Asli jaanch: file ke bytes batate hain ki wo sach mein kya hai
function verifyImages(req, res, next) {
  if (!req.files || req.files.length === 0) {
    throw new AppError('Attach at least one image under the field "images"', 400);
  }
  req.files.forEach((file, i) => {
    if (detectImageType(file.buffer) !== file.mimetype) {
      throw new AppError(`File ${i + 1} is not a valid JPEG, PNG or WebP image`, 400);
    }
  });
  next();
}

module.exports = { uploadImages, verifyImages };