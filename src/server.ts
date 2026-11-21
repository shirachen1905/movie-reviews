import { createApp } from './app';
import { env } from './config/env';
import { connectDatabase } from './config/database';
import { connectionFailureMessage, listenFailureMessage } from './utils/startupMessages';

const start = async (): Promise<void> => {
  try {
    await connectDatabase(env.MONGODB_URI);
  } catch (error) {
    console.error(connectionFailureMessage(error));
    process.exit(1);
  }

  const server = createApp().listen(env.PORT, () => {
    console.log(`Server listening on port ${env.PORT}`);
  });

  // For example EADDRINUSE: without this handler Node prints a raw stack trace.
  server.on('error', (error) => {
    console.error(listenFailureMessage(error, env.PORT));
    process.exit(1);
  });
};

void start();
