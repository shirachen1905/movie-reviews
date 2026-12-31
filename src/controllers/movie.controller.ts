import type { MovieService } from '../services/movie.service';
import type { AuthUser } from '../types/auth';
import { asyncHandler } from '../utils/asyncHandler';
import type { CreateMovieBody, ListMoviesQuery, UpdateMovieBody } from '../validators/movie.schemas';

/** HTTP only: the routes already checked the role and validated the input. */
export const createMovieController = (movieService: MovieService) => ({
  create: asyncHandler(async (req, res) => {
    const { id: adminId } = req.user as AuthUser;
    const movie = await movieService.create(req.body as CreateMovieBody, adminId);
    res.status(201).json(movie);
  }),

  list: asyncHandler(async (req, res) => {
    // `validate` replaced the raw query with the parsed one.
    res.status(200).json(await movieService.list(req.query as unknown as ListMoviesQuery));
  }),

  getById: asyncHandler(async (req, res) => {
    res.status(200).json(await movieService.getById(req.params.id));
  }),

  update: asyncHandler(async (req, res) => {
    res.status(200).json(await movieService.update(req.params.id, req.body as UpdateMovieBody));
  }),

  delete: asyncHandler(async (req, res) => {
    await movieService.delete(req.params.id);
    res.status(204).end();
  }),
});

export type MovieController = ReturnType<typeof createMovieController>;
