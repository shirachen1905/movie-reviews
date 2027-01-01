export interface PageRequest {
  page: number;
  limit: number;
}

/** The shape of every list response (SPEC 5.3, D23). */
export interface Page<T> {
  data: T[];
  meta: PageRequest & { total: number; totalPages: number };
}

export const toPage = <T>(data: T[], total: number, { page, limit }: PageRequest): Page<T> => ({
  data,
  meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
});
