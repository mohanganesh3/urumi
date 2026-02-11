/**
 * Centralized Express error handling middleware.
 *
 * Provides an AppError class for operational errors (expected failures
 * like validation errors, not-found, quota exceeded) and a catch-all
 * error handler that ensures every error returns a consistent JSON
 * response to the client.
 */

import type { Request, Response, NextFunction } from 'express';
import { logger } from './logger.js';
import { config } from '../config.js';

/**
 * Application-level error with HTTP status code.
 * Use this for expected, operational errors that the client
 * can understand and act upon (e.g., 400, 404, 409, 429).
 *
 * Unexpected errors (bugs, DB failures) should be thrown as
 * plain Error instances and will be caught by the handler.
 */
export class AppError extends Error {
  /** HTTP status code to return to the client */
  public readonly statusCode: number;

  /** Whether this is an operational error (expected) vs a programming error (bug) */
  public readonly isOperational: boolean;

  /**
   * Creates an AppError instance.
   *
   * @param message - Human-readable error description
   * @param statusCode - HTTP status code (default: 500)
   * @param isOperational - Whether this is an expected error (default: true)
   */
  constructor(message: string, statusCode = 500, isOperational = true) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.isOperational = isOperational;

    // Maintains proper stack trace for where the error was thrown
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Express error-handling middleware (must have 4 parameters).
 *
 * Catches all errors thrown or passed via next(err) in route handlers.
 * - AppError instances: returns the specified status code and message
 * - Unexpected errors: logs the full error, returns 500 with generic message
 *
 * @param err - The error object
 * @param _req - Express request (unused but required by signature)
 * @param res - Express response
 * @param _next - Express next function (unused but required by signature)
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    // Operational error — log at warn level, return specific status
    logger.warn({ err, statusCode: err.statusCode }, err.message);
    res.status(err.statusCode).json({
      error: err.message,
    });
    return;
  }

  // Unexpected error — log full stack trace at error level
  logger.error({ err }, 'Unhandled error in request pipeline');
  res.status(500).json({
    error: 'Internal server error',
    details:
      config.NODE_ENV === 'development' ? err.message : undefined,
  });
}
