/** The closed list of genres (SPEC 4.6). */
export const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
  'War',
  'Western',
] as const;

export type Genre = (typeof GENRES)[number];

/** Lists of values (cast, genres) are not sortable: the order would be ambiguous (SPEC D18). */
export const MOVIE_SORT_FIELDS = [
  'title',
  'releaseYear',
  'director',
  'averageRating',
  'reviewCount',
  'createdAt',
] as const;

export type MovieSortField = (typeof MOVIE_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;

export type SortOrder = (typeof SORT_ORDERS)[number];
