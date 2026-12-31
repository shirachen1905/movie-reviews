import { toPage } from '../../src/utils/pagination';

describe('toPage', () => {
  it.each([
    [0, 0],
    [1, 1],
    [10, 1],
    [11, 2],
  ])('%d results with a limit of 10 are %d pages', (total, totalPages) => {
    expect(toPage(['x'], total, { page: 1, limit: 10 })).toEqual({
      data: ['x'],
      meta: { page: 1, limit: 10, total, totalPages },
    });
  });
});
