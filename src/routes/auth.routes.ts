import { Router } from 'express';
import type { AuthController } from '../controllers/auth.controller';
import { validate } from '../middlewares/validate';
import { registerBodySchema } from '../validators/auth.schemas';

/** Public routes (SPEC 5.1): no `authenticate`. */
export const createAuthRouter = (controller: AuthController): Router => {
  const router = Router();

  router.post('/auth/register', validate({ body: registerBodySchema }), controller.register);

  return router;
};
