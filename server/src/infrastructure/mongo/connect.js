import mongoose from 'mongoose';
export async function connectMongo(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error('MONGODB_URI is required in distributed mode');
  await mongoose.connect(uri, { maxPoolSize: Number(process.env.MONGO_POOL_SIZE || 30), serverSelectionTimeoutMS: 5000 });
  return mongoose.connection;
}
