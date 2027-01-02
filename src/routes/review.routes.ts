import { Router } from 'express';
import type { ReviewController } from '../controllers/review.controller';
import { authenticate } from '../middlewares/authenticate';
import { validate } from '../middlewares/validate';
import { movieIdParamsSchema } from '../validators/common.schemas';
import { createReviewBodySchema } from '../validators/review.schemas';

/** Every logged-in user, also an admin, may write a review (SPEC 3, D3, D16). */
export const createReviewRouter = (controller: ReviewController): Router => {
  const router = Router();

  router.post(
    '/movies/:movieId/reviews',
    authenticate,
    validate({ params: movieIdParamsSchema, body: createReviewBodySchema }),
    controller.create,
  );

  return router;
};
