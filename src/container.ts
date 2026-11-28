import { createAuthController } from './controllers/auth.controller';
import { UserRepository } from './repositories/user.repository';
import { AuthService } from './services/auth.service';
import { passwordHasher } from './utils/password';
import { signAccessToken } from './utils/token';

// The single place that wires repositories into services and services into controllers
// (SPEC 7, D34: constructor injection without a DI library). Building these objects does not
// touch the database; queries run only when a request arrives.

const userRepository = new UserRepository();

const authService = new AuthService(userRepository, passwordHasher, signAccessToken);

export const authController = createAuthController(authService);
