import { createApp } from './app';
import { env } from './config/env';
import { connectDatabase } from './config/database';

const start = async (): Promise<void> => {
  try {
    await connectDatabase(env.MONGODB_URI);
  } catch (error) {
    // Log only the error name: the URI can contain credentials and must never be printed.
    const name = error instanceof Error ? error.name : 'Error';
    console.error(`Could not connect to MongoDB (${name}). Check MONGODB_URI and that the database is running.`);
    process.exit(1);
  }

  createApp().listen(env.PORT, () => {
    console.log(`Server listening on port ${env.PORT}`);
  });
};

void start();
