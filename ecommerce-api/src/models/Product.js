const mongoose = require('mongoose');

const isInt = { validator: Number.isInteger, message: '{PATH} must be a whole number' };

const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true }, // Cloudinary ka naam (delete ke liye)
  },
  {
    toJSON: {
      virtuals: true, // "id" dikhao
      versionKey: false,
      transform: (doc, ret) => {
        delete ret._id;
        delete ret.publicId; // client ko ye andar ki cheez nahi dikhani
        return ret;
      },
    },
  }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: '', maxlength: 5000 },
    price: { type: Number, required: true, min: 1, validate: isInt }, // paise mein
    stock: { type: Number, required: true, min: 0, default: 0, validate: isInt },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    images: { type: [imageSchema], default: [] },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (doc, ret) => {
        delete ret._id;
        return ret;
      },
    },
  }
);

productSchema.index({ category: 1, price: 1 });
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ isActive: 1, stock: 1 });

module.exports = mongoose.model('Product', productSchema);