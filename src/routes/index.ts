import type { Express } from 'express';
import { authController, movieController, reviewController } from '../container';
import { createAuthRouter } from './auth.routes';
import { healthRouter } from './health.routes';
import { createMovieRouter } from './movie.routes';
import { createReviewRouter } from './review.routes';

/** Mounts every router on the app. Business routers are added here by later features. */
export const registerRoutes = (app: Express): void => {
  app.use(healthRouter);
  app.use(createAuthRouter(authController));
  app.use(createMovieRouter(movieController));
  app.use(createReviewRouter(reviewController));
};
