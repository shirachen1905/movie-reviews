import express, { type Express } from 'express';
import { errorHandler } from './middlewares/errorHandler';
import { notFound } from './middlewares/notFound';
import { registerRoutes } from './routes';

/** Builds the Express app. It does not open a port and does not touch the database. */
export const createApp = (): Express => {
  const app = express();

  // Do not tell clients which framework runs the server.
  app.disable('x-powered-by');

  app.use(express.json());

  registerRoutes(app);

  app.use(notFound);
  app.use(errorHandler);

  return app;
};
