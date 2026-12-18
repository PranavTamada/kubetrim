const mongoose = require('mongoose');

const MIN_MONGO_MAJOR = 7; // $percentile needs MongoDB 7.0+ (we fall back to JS otherwise)

async function connectDb(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);

  const { version } = await mongoose.connection.db.admin().serverInfo();
  const major = Number(version.split('.')[0]);
  mongoose.connection.set('supportsPercentile', major >= MIN_MONGO_MAJOR);
  if (major < MIN_MONGO_MAJOR) {
    console.warn(`MongoDB ${version} detected: percentiles will be computed in Node instead of $percentile.`);
  }

  // The metrics collection must be created as a time-series collection *before* the first insert;
  // otherwise MongoDB would silently create a regular collection. init() waits for that.
  await require('../models/Metric').init();
  return mongoose.connection;
}

async function disconnectDb() {
  await mongoose.disconnect();
}

module.exports = { connectDb, disconnectDb };
