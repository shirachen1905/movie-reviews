import mongoose, { type ConnectOptions } from 'mongoose';

/** Connects Mongoose to MongoDB. Rejects if the database cannot be reached. */
export const connectDatabase = async (uri: string, options?: ConnectOptions): Promise<void> => {
  await mongoose.connect(uri, options);
};

export const disconnectDatabase = async (): Promise<void> => {
  await mongoose.disconnect();
};
