/**
 * Structured logging with Pino.
 *
 * Provides a configured pino logger instance and pino-http middleware
 * for automatic HTTP request/response logging. All log output is
 * structured JSON, making it easy to parse in production with tools
 * like Loki, Elasticsearch, or CloudWatch.
 */

import pino from 'pino';
import { pinoHttp } from 'pino-http';
import type { IncomingMessage, ServerResponse } from 'http';
import { config } from '../config.js';

/**
 * Application-wide pino logger instance.
 * Used directly for non-HTTP logging (services, reconciler, startup).
 *
 * Log level is controlled via the LOG_LEVEL environment variable.
 */
export const logger = pino({
  name: 'provisioning-api',
  level: config.LOG_LEVEL,
  transport:
    config.NODE_ENV === 'development'
      ? {
          target: 'pino/file',
          options: { destination: 1 }, // stdout
        }
      : undefined,
  serializers: {
    err: pino.stdSerializers.err,
    req: pino.stdSerializers.req,
    res: pino.stdSerializers.res,
  },
});

/**
 * Express middleware for automatic HTTP request/response logging.
 * Logs request method, URL, status code, and response time for every
 * request. Uses the same pino instance for consistent log formatting.
 */
export const httpLogger = pinoHttp({
  logger,
  // Do not log health check requests to reduce noise
  autoLogging: {
    ignore: (req: IncomingMessage) => req.url === '/api/health',
  },
  // Custom log message format
  customSuccessMessage: (req: IncomingMessage, res: ServerResponse) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
  customErrorMessage: (req: IncomingMessage, res: ServerResponse) => {
    return `${req.method} ${req.url} ${res.statusCode} ERROR`;
  },
});
