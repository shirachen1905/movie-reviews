import { createAuthController } from './controllers/auth.controller';
import { createMovieController } from './controllers/movie.controller';
import { createReviewController } from './controllers/review.controller';
import { MovieRepository } from './repositories/movie.repository';
import { ReviewRepository } from './repositories/review.repository';
import { UserRepository } from './repositories/user.repository';
import { AuthService } from './services/auth.service';
import { MovieService } from './services/movie.service';
import { ReviewService } from './services/review.service';
import { passwordHasher } from './utils/password';
import { signAccessToken } from './utils/token';

// The single place that wires repositories into services and services into controllers
// (SPEC 7, D34: constructor injection without a DI library). Building these objects does not
// touch the database; queries run only when a request arrives.

const userRepository = new UserRepository();
const movieRepository = new MovieRepository();
const reviewRepository = new ReviewRepository();

const authService = new AuthService(userRepository, passwordHasher, signAccessToken);
const movieService = new MovieService(movieRepository, reviewRepository);
const reviewService = new ReviewService(reviewRepository, movieRepository);

export const authController = createAuthController(authService);
export const movieController = createMovieController(movieService);
export const reviewController = createReviewController(reviewService);
