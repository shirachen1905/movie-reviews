import { Router } from 'express';
import type { MovieController } from '../controllers/movie.controller';
import { authenticate } from '../middlewares/authenticate';
import { requireRole } from '../middlewares/requireRole';
import { validate } from '../middlewares/validate';
import { idParamsSchema } from '../validators/common.schemas';
import { createMovieBodySchema, listMoviesQuerySchema, updateMovieBodySchema } from '../validators/movie.schemas';

/** Everyone may read; only an admin may change (SPEC 3, D2, D4). */
export const createMovieRouter = (controller: MovieController): Router => {
  const router = Router();
  // Before `validate`, so a caller without permission gets 401 or 403 and no validation details.
  const adminOnly = [authenticate, requireRole('admin')];

  router.get('/movies', validate({ query: listMoviesQuerySchema }), controller.list);
  router.get('/movies/:id', validate({ params: idParamsSchema }), controller.getById);
  router.post('/movies', adminOnly, validate({ body: createMovieBodySchema }), controller.create);
  router.patch(
    '/movies/:id',
    adminOnly,
    validate({ params: idParamsSchema, body: updateMovieBodySchema }),
    controller.update,
  );
  router.delete('/movies/:id', adminOnly, validate({ params: idParamsSchema }), controller.delete);

  return router;
};
