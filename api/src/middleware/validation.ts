/**
 * Zod-based request validation middleware.
 *
 * Provides factory functions that create Express middleware for validating
 * request body, URL params, and query parameters against Zod schemas.
 * On validation failure, returns a 400 response with detailed error info.
 */

import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema, ZodError } from 'zod';

/**
 * Formats a ZodError into a human-readable details string.
 *
 * @param error - The Zod validation error
 * @returns Formatted string with all validation issues
 */
function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

/**
 * Creates middleware that validates the request body against a Zod schema.
 * If validation succeeds, the parsed (and potentially transformed) body
 * replaces req.body. If validation fails, returns 400 with error details.
 *
 * @param schema - Zod schema to validate the request body against
 * @returns Express middleware function
 *
 * @example
 * ```typescript
 * router.post('/stores', validateBody(createStoreSchema), createStoreHandler);
 * ```
 */
export function validateBody(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: formatZodError(result.error),
      });
      return;
    }
    // Replace body with parsed/transformed data
    req.body = result.data;
    next();
  };
}

/**
 * Creates middleware that validates URL parameters against a Zod schema.
 * Useful for validating :id parameters, etc.
 *
 * @param schema - Zod schema to validate req.params against
 * @returns Express middleware function
 *
 * @example
 * ```typescript
 * router.get('/stores/:id', validateParams(storeIdSchema), getStoreHandler);
 * ```
 */
export function validateParams(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      res.status(400).json({
        error: 'Invalid URL parameters',
        details: formatZodError(result.error),
      });
      return;
    }
    next();
  };
}

/**
 * Creates middleware that validates query string parameters against a Zod schema.
 * Useful for validating pagination, filter, and sort parameters.
 *
 * @param schema - Zod schema to validate req.query against
 * @returns Express middleware function
 *
 * @example
 * ```typescript
 * router.get('/stores', validateQuery(listStoresQuerySchema), listStoresHandler);
 * ```
 */
export function validateQuery(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      res.status(400).json({
        error: 'Invalid query parameters',
        details: formatZodError(result.error),
      });
      return;
    }
    // Replace query with parsed/transformed data
    req.query = result.data;
    next();
  };
}
