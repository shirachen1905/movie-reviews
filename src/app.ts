import express, { type Express } from 'express';
import { errorHandler } from './middlewares/errorHandler';
import { notFound } from './middlewares/notFound';

/** Builds the Express app. It does not open a port and does not touch the database. */
export const createApp = (): Express => {
  const app = express();

  app.use(express.json());

  // Routes are registered here (health in task 4, business routes in later features).

  app.use(notFound);
  app.use(errorHandler);

  return app;
};
