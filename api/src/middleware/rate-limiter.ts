/**
 * Rate limiting middleware using express-rate-limit.
 *
 * Provides two rate limiters:
 * 1. A general limiter for all API endpoints (100 req/15 min)
 * 2. A stricter limiter for store provisioning (10 req/15 min)
 *
 * Rate limiting prevents abuse and protects the Kubernetes cluster
 * from being overwhelmed by rapid store creation requests.
 */

import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';

/**
 * Creates a rate limiter with the specified parameters.
 *
 * @param windowMs - Time window in milliseconds
 * @param max - Maximum number of requests allowed in the window
 * @param message - Error message returned when limit is exceeded
 * @returns Express rate limiting middleware
 */
export function createRateLimiter(
  windowMs: number,
  max: number,
  message: string,
): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
    legacyHeaders: false, // Disable `X-RateLimit-*` headers
  });
}

/**
 * General API rate limiter.
 * Allows 1000 requests per 15-minute window per IP address.
 * Dashboard polls frequently, so this must be generous.
 * Applied globally to all API routes.
 */
export const generalLimiter: RateLimitRequestHandler = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  1000,
  'Too many requests. Please try again later.',
);

/**
 * Store provisioning rate limiter.
 * Allows only 10 requests per 15-minute window per IP address.
 * Applied specifically to POST /api/stores and POST /api/stores/:id/retry
 * to prevent rapid store creation that could overwhelm the cluster.
 */
export const provisionLimiter: RateLimitRequestHandler = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  10,
  'Store provisioning rate limit exceeded. Please wait before creating more stores.',
);
