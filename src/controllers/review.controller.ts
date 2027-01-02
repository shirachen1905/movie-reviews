import type { ReviewService } from '../services/review.service';
import type { AuthUser } from '../types/auth';
import { asyncHandler } from '../utils/asyncHandler';
import type { CreateReviewBody, ListReviewsQuery, UpdateReviewBody } from '../validators/review.schemas';

/** HTTP only: the routes already checked the token and validated the input. */
export const createReviewController = (reviewService: ReviewService) => ({
  list: asyncHandler(async (req, res) => {
    // `validate` replaced the raw query with the parsed one.
    res.status(200).json(await reviewService.list(req.params.movieId, req.query as unknown as ListReviewsQuery));
  }),

  create: asyncHandler(async (req, res) => {
    const { id: userId } = req.user as AuthUser;
    const review = await reviewService.create(req.params.movieId, userId, req.body as CreateReviewBody);
    res.status(201).json(review);
  }),

  update: asyncHandler(async (req, res) => {
    const { id: userId } = req.user as AuthUser;
    res.status(200).json(await reviewService.update(req.params.id, userId, req.body as UpdateReviewBody));
  }),

  delete: asyncHandler(async (req, res) => {
    await reviewService.delete(req.params.id, req.user as AuthUser);
    res.status(204).end();
  }),
});

export type ReviewController = ReturnType<typeof createReviewController>;
