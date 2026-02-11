/**
 * Application entry point.
 *
 * Initializes all components in the correct order:
 * 1. Database (schema + seed)
 * 2. Repositories (data access layer)
 * 3. Services (Helm executor, Kubernetes client, provisioning)
 * 4. Reconciler (background loop)
 * 5. Express app (routes + middleware)
 * 6. HTTP server
 *
 * Also sets up graceful shutdown handlers for SIGTERM and SIGINT
 * to cleanly stop the reconciler and close the database.
 */

import { config } from './config.js';
import { getDb, closeDb } from './database/connection.js';
import { StoreRepository } from './repositories/store.repository.js';
import { AuditRepository } from './repositories/audit.repository.js';
import { EventRepository } from './repositories/event.repository.js';
import { UserRepository } from './repositories/user.repository.js';
import { HelmExecutor } from './services/helm-executor.js';
import { KubernetesClient } from './services/kubernetes-client.js';
import { ProvisioningService } from './services/provisioning.service.js';
import { Reconciler } from './services/reconciler.js';
import { createApp } from './app.js';
import { logger } from './middleware/logger.js';

/**
 * Main initialization function.
 * Creates all components, wires dependencies, starts background
 * processes, and begins listening for HTTP requests.
 */
async function main(): Promise<void> {
  logger.info(
    { env: config.NODE_ENV, port: config.PORT },
    'Starting provisioning platform API',
  );

  // -------------------------------------------------------------------------
  // Step 1: Initialize database
  // -------------------------------------------------------------------------
  const db = getDb();
  logger.info({ dbPath: config.DB_PATH }, 'Database initialized');

  // -------------------------------------------------------------------------
  // Step 2: Create repositories
  // -------------------------------------------------------------------------
  const storeRepo = new StoreRepository(db);
  const auditRepo = new AuditRepository(db);
  const eventRepo = new EventRepository(db);
  const userRepo = new UserRepository(db);

  // -------------------------------------------------------------------------
  // Step 3: Create services
  // -------------------------------------------------------------------------
  const helmExecutor = new HelmExecutor(config);
  const kubeClient = new KubernetesClient(config);
  const provisioningService = new ProvisioningService(
    helmExecutor,
    kubeClient,
    storeRepo,
    eventRepo,
    auditRepo,
    config,
  );

  // -------------------------------------------------------------------------
  // Step 4: Create and start reconciler
  // -------------------------------------------------------------------------
  const reconciler = new Reconciler(
    storeRepo,
    helmExecutor,
    kubeClient,
    provisioningService,
    eventRepo,
    auditRepo,
    config,
    logger,
  );

  // Run startup reconciliation to handle stores left in transitional states
  await reconciler.reconcileOnStartup();

  // Start the periodic reconciliation loop
  reconciler.start(config.RECONCILIATION_INTERVAL_MS);
  logger.info(
    { intervalMs: config.RECONCILIATION_INTERVAL_MS },
    'Reconciler started',
  );

  // -------------------------------------------------------------------------
  // Step 5: Create Express app
  // -------------------------------------------------------------------------
  const app = createApp({
    storeRepo,
    auditRepo,
    eventRepo,
    userRepo,
    provisioningService,
    kubeClient,
  });

  // -------------------------------------------------------------------------
  // Step 6: Start HTTP server
  // -------------------------------------------------------------------------
  const server = app.listen(config.PORT, () => {
    logger.info(
      { port: config.PORT, env: config.NODE_ENV },
      `Platform API listening on port ${config.PORT}`,
    );
  });

  // -------------------------------------------------------------------------
  // Graceful shutdown
  // -------------------------------------------------------------------------

  /**
   * Handles graceful shutdown on SIGTERM/SIGINT.
   * Stops the reconciler, closes the HTTP server, and closes the database.
   *
   * @param signal - The signal that triggered shutdown
   */
  function gracefulShutdown(signal: string): void {
    logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown');

    // Stop the reconciler first (prevent new work)
    reconciler.stop();

    // Close the HTTP server (stop accepting new connections)
    server.close((err) => {
      if (err) {
        logger.error({ err }, 'Error closing HTTP server');
      }

      // Close the database connection
      closeDb();
      logger.info('Database connection closed');

      logger.info('Graceful shutdown complete');
      process.exit(0);
    });

    // Force exit if graceful shutdown takes too long
    setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 10_000);
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

// Run main and handle top-level errors
main().catch((error: unknown) => {
  logger.fatal({ error }, 'Failed to start platform API');
  process.exit(1);
});
