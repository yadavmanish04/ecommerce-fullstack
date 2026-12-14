const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Category = require('../src/models/Category');
const Product = require('../src/models/Product');
const { uniqueSlug } = require('../src/utils/slugify');

// [name, price in paise, stock (optional, default 25)]
const CATALOG = {
  Electronics: [
    ['Wireless Mouse', 79900],
    ['Mechanical Keyboard', 349900],
    ['USB-C Hub', 129900],
    ['Bluetooth Speaker', 249900],
    ['Noise Cancelling Headphones', 899900],
    ['Full HD Webcam', 199900, 0], // out of stock (frontend demo ke liye)
  ],
  Books: [
    ['JavaScript Handbook', 59900],
    ['Clean Code Guide', 89900],
    ['Node.js in Practice', 99900],
    ['React Essentials', 69900],
    ['MongoDB for Developers', 79900],
    ['System Design Basics', 109900],
  ],
  Clothing: [
    ['Cotton T-Shirt', 49900],
    ['Denim Jacket', 249900],
    ['Running Shoes', 399900],
    ['Hooded Sweatshirt', 149900],
    ['Formal Shirt', 129900],
    ['Sports Cap', 29900],
  ],
  'Home & Kitchen': [
    ['Non-stick Pan', 89900],
    ['Electric Kettle', 119900],
    ['Mixer Grinder', 349900],
    ['Water Bottle', 39900],
    ['Cotton Bedsheet', 129900],
    ['LED Table Lamp', 79900],
  ],
};

async function main() {
  await connectDB();
  let created = 0;

  for (const [categoryName, products] of Object.entries(CATALOG)) {
    let category = await Category.findOne({ name: categoryName }).collation({ locale: 'en', strength: 2 });
    if (!category) {
      category = await Category.create({
        name: categoryName,
        slug: await uniqueSlug(Category, categoryName),
        description: `${categoryName} products`,
      });
    }

    for (const [name, price, stock = 25] of products) {
      if (await Product.exists({ name })) continue; // dobara chalane par duplicate nahi banta
      await Product.create({
        name,
        slug: await uniqueSlug(Product, name),
        description: `${name}. A sample product for testing the store.`,
        price,
        stock,
        category: category._id,
      });
      created++;
    }
  }

  console.log(`Seed done. ${created} products created.`);
  await mongoose.connection.close();
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});