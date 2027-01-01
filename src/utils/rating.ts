/** The average for display, rounded to one decimal; null when there are no reviews (SPEC 4.2, D18). */
export const averageRating = (ratingSum: number, reviewCount: number): number | null =>
  reviewCount === 0 ? null : Math.round((ratingSum / reviewCount) * 10) / 10;
