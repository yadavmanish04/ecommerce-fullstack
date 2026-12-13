const mongoose = require('mongoose');
const env = require('./env');

async function connectDB() {
  await mongoose.connect(env.MONGO_URI);
  console.log('Database connected');
}

module.exports = connectDB;