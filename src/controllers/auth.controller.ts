import type { AuthService } from '../services/auth.service';
import { asyncHandler } from '../utils/asyncHandler';
import type { RegisterBody } from '../validators/auth.schemas';

/** HTTP only: the body was already validated by the route; the rules are in AuthService. */
export const createAuthController = (authService: AuthService) => ({
  register: asyncHandler(async (req, res) => {
    const user = await authService.register(req.body as RegisterBody);
    res.status(201).json(user);
  }),
});

export type AuthController = ReturnType<typeof createAuthController>;
