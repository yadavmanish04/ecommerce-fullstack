const mongoose = require('mongoose');

const TEST_DB = 'ecommerce-test';
const MODEL_NAMES = ['User', 'Category', 'Product', 'Cart', 'Order'];

const loadModels = () => MODEL_NAMES.map((name) => require(`../../src/models/${name}`));

async function connect() {
  await mongoose.connect(process.env.MONGO_URI);

  // Safety: dev database par kabhi nahi
  if (mongoose.connection.name !== TEST_DB) {
    const name = mongoose.connection.name;
    await mongoose.disconnect();
    throw new Error(`Refusing to run tests on database "${name}" (expected "${TEST_DB}")`);
  }

  const models = loadModels();
  await Promise.all(models.map((m) => m.init()));          // unique indexes ready
  await Promise.all(models.map((m) => m.deleteMany({}))); // pichli crashed run ka kachra
}

async function disconnect() {
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === TEST_DB) {
      const { db } = mongoose.connection;
      const collections = await db.listCollections().toArray();
      await Promise.all(collections.map((c) => db.dropCollection(c.name)));
    }
  } finally {
    await mongoose.disconnect();
  }
}

module.exports = { connect, disconnect };