import { averageRating } from '../../src/utils/rating';

describe('averageRating', () => {
  it('is null without reviews (D18)', () => {
    expect(averageRating(0, 0)).toBeNull();
  });

  it.each([
    [5, 1, 5],
    [9, 2, 4.5],
    [13, 3, 4.3],
    [14, 3, 4.7],
  ])('sum %d over %d reviews gives %d (one decimal)', (sum, count, expected) => {
    expect(averageRating(sum, count)).toBe(expected);
  });
});
