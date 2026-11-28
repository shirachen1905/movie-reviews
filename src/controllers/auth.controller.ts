import type { AuthService } from '../services/auth.service';
import { asyncHandler } from '../utils/asyncHandler';
import type { LoginBody, RegisterBody } from '../validators/auth.schemas';

/** HTTP only: the body was already validated by the route; the rules are in AuthService. */
export const createAuthController = (authService: AuthService) => ({
  register: asyncHandler(async (req, res) => {
    const user = await authService.register(req.body as RegisterBody);
    res.status(201).json(user);
  }),

  login: asyncHandler(async (req, res) => {
    const accessToken = await authService.login(req.body as LoginBody);
    res.status(200).json({ accessToken });
  }),
});

export type AuthController = ReturnType<typeof createAuthController>;
