import { Router } from 'express';
import type { ReviewController } from '../controllers/review.controller';
import { authenticate } from '../middlewares/authenticate';
import { validate } from '../middlewares/validate';
import { idParamsSchema, movieIdParamsSchema } from '../validators/common.schemas';
import { createReviewBodySchema, listReviewsQuerySchema, updateReviewBodySchema } from '../validators/review.schemas';

/** Everyone may read. Every logged-in user, also an admin, may write a review (SPEC 3, D3, D4, D16). */
export const createReviewRouter = (controller: ReviewController): Router => {
  const router = Router();

  router.get(
    '/movies/:movieId/reviews',
    validate({ params: movieIdParamsSchema, query: listReviewsQuerySchema }),
    controller.list,
  );
  router.post(
    '/movies/:movieId/reviews',
    authenticate,
    validate({ params: movieIdParamsSchema, body: createReviewBodySchema }),
    controller.create,
  );
  // No role check: only the author may edit, and the service knows who that is.
  router.patch(
    '/reviews/:id',
    authenticate,
    validate({ params: idParamsSchema, body: updateReviewBodySchema }),
    controller.update,
  );
  // The service allows the author and any admin.
  router.delete('/reviews/:id', authenticate, validate({ params: idParamsSchema }), controller.delete);

  return router;
};
