/**
 * Express application setup.
 *
 * Configures all middleware, mounts route handlers, and applies the
 * error handler. The app is exported without calling listen() —
 * that happens in index.ts, allowing the app to be imported for testing.
 *
 * Middleware order matters:
 * 1. Security headers (helmet)
 * 2. CORS
 * 3. Body parsing
 * 4. Request logging
 * 5. Rate limiting
 * 6. Routes
 * 7. Error handler (must be last)
 */

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config.js';
import { httpLogger } from './middleware/logger.js';
import { generalLimiter } from './middleware/rate-limiter.js';
import { errorHandler } from './middleware/error-handler.js';
import { createStoreRoutes } from './routes/store.routes.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { createAuditRoutes } from './routes/audit.routes.js';
import { createMetricsRoutes } from './routes/metrics.routes.js';
import type { StoreRepository } from './repositories/store.repository.js';
import type { AuditRepository } from './repositories/audit.repository.js';
import type { EventRepository } from './repositories/event.repository.js';
import type { UserRepository } from './repositories/user.repository.js';
import type { ProvisioningService } from './services/provisioning.service.js';
import type { KubernetesClient } from './services/kubernetes-client.js';

/** Dependencies required to create the Express app */
export interface AppDependencies {
  storeRepo: StoreRepository;
  auditRepo: AuditRepository;
  eventRepo: EventRepository;
  userRepo: UserRepository;
  provisioningService: ProvisioningService;
  kubeClient: KubernetesClient;
}

/**
 * Creates and configures the Express application.
 * All dependencies are injected, making the app testable
 * without real database or Kubernetes connections.
 *
 * @param deps - Injected dependencies (repositories, services)
 * @returns Configured Express application (not yet listening)
 */
export function createApp(deps: AppDependencies): express.Application {
  const app = express();

  // ---------------------------------------------------------------------------
  // Security middleware
  // ---------------------------------------------------------------------------

  // Set security-related HTTP headers
  app.use(helmet());

  // Enable CORS for dashboard (running on a different port in dev)
  app.use(
    cors({
      origin: config.CORS_ORIGIN,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-User-Id'],
    }),
  );

  // ---------------------------------------------------------------------------
  // Parsing middleware
  // ---------------------------------------------------------------------------

  // Parse JSON request bodies (with size limit to prevent abuse)
  app.use(express.json({ limit: '1mb' }));

  // ---------------------------------------------------------------------------
  // Logging middleware
  // ---------------------------------------------------------------------------

  // Structured HTTP request/response logging via pino
  app.use(httpLogger);

  // ---------------------------------------------------------------------------
  // Rate limiting
  // ---------------------------------------------------------------------------

  // Apply general rate limiter to all routes
  app.use(generalLimiter);

  // ---------------------------------------------------------------------------
  // API routes
  // ---------------------------------------------------------------------------

  app.use(
    '/api/stores',
    createStoreRoutes(
      deps.storeRepo,
      deps.eventRepo,
      deps.auditRepo,
      deps.userRepo,
      deps.provisioningService,
    ),
  );

  app.use(
    '/api/health',
    createHealthRoutes(deps.storeRepo, deps.kubeClient),
  );

  app.use('/api/audit-log', createAuditRoutes(deps.auditRepo));

  app.use(
    '/api/metrics',
    createMetricsRoutes(deps.storeRepo, deps.auditRepo),
  );

  // ---------------------------------------------------------------------------
  // 404 catch-all — unknown routes return JSON, not Express's default HTML
  // ---------------------------------------------------------------------------

  app.use((_req, res) => {
    res.status(404).json({
      error: 'Not found',
      details: 'The requested endpoint does not exist',
    });
  });

  // ---------------------------------------------------------------------------
  // Error handling (must be last middleware)
  // ---------------------------------------------------------------------------

  app.use(errorHandler);

  return app;
}
