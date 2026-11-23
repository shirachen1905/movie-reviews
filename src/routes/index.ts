import type { Express } from 'express';
import { authController } from '../container';
import { createAuthRouter } from './auth.routes';
import { healthRouter } from './health.routes';

/** Mounts every router on the app. Business routers are added here by later features. */
export const registerRoutes = (app: Express): void => {
  app.use(healthRouter);
  app.use(createAuthRouter(authController));
};
