import type { ReviewService } from '../services/review.service';
import type { AuthUser } from '../types/auth';
import { asyncHandler } from '../utils/asyncHandler';
import type { CreateReviewBody } from '../validators/review.schemas';

/** HTTP only: the routes already checked the token and validated the input. */
export const createReviewController = (reviewService: ReviewService) => ({
  create: asyncHandler(async (req, res) => {
    const { id: userId } = req.user as AuthUser;
    const review = await reviewService.create(req.params.movieId, userId, req.body as CreateReviewBody);
    res.status(201).json(review);
  }),
});

export type ReviewController = ReturnType<typeof createReviewController>;
