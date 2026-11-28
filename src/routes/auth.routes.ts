import { Router } from 'express';
import type { AuthController } from '../controllers/auth.controller';
import { validate } from '../middlewares/validate';
import { loginBodySchema, registerBodySchema } from '../validators/auth.schemas';

/** Public routes (SPEC 5.1): no `authenticate`. */
export const createAuthRouter = (controller: AuthController): Router => {
  const router = Router();

  router.post('/auth/register', validate({ body: registerBodySchema }), controller.register);
  router.post('/auth/login', validate({ body: loginBodySchema }), controller.login);

  return router;
};
