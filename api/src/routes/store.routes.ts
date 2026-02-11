/**
 * Store CRUD routes.
 *
 * Exposes the REST API for store lifecycle management:
 * - POST   /api/stores          Create a new store (async, returns 202)
 * - GET    /api/stores          List stores with optional filters
 * - GET    /api/stores/:id      Get a single store by ID
 * - DELETE /api/stores/:id      Delete a store (async, returns 202)
 * - POST   /api/stores/:id/retry  Retry failed provisioning
 * - GET    /api/stores/:id/events  Get store provisioning events
 *
 * All mutations return 202 Accepted because provisioning/deletion
 * are long-running operations. The client polls for status updates.
 */

import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { validateBody } from '../middleware/validation.js';
import { provisionLimiter } from '../middleware/rate-limiter.js';
import { AppError } from '../middleware/error-handler.js';
import type { StoreRepository } from '../repositories/store.repository.js';
import type { EventRepository } from '../repositories/event.repository.js';
import type { AuditRepository } from '../repositories/audit.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import type { ProvisioningService } from '../services/provisioning.service.js';
import type { StoreStatus, StoreType } from '../types/store.js';

/**
 * Zod schema for the create store request body.
 * Validates name length (1-63 chars, matching K8s label limits)
 * and restricts type to supported platforms.
 */
const createStoreSchema = z.object({
  name: z
    .string()
    .min(1, 'Store name is required')
    .max(63, 'Store name must be at most 63 characters'),
  type: z.enum(['woocommerce', 'medusa'] as const),
});

/**
 * Creates and returns the store routes Router.
 *
 * @param storeRepo - Store data access
 * @param eventRepo - Store event data access
 * @param auditRepo - Audit log data access
 * @param userRepo - User data access
 * @param provisioningService - Store provisioning orchestrator
 * @returns Express Router with all store routes mounted
 */
export function createStoreRoutes(
  storeRepo: StoreRepository,
  eventRepo: EventRepository,
  auditRepo: AuditRepository,
  userRepo: UserRepository,
  provisioningService: ProvisioningService,
): Router {
  const router = Router();

  /**
   * POST /api/stores
   * Creates a new store. Validates the request, checks quota,
   * inserts into DB with status=PENDING, then triggers async provisioning.
   * Returns 202 Accepted immediately.
   */
  router.post(
    '/',
    provisionLimiter,
    validateBody(createStoreSchema),
    (req, res, next) => {
      try {
        const { name, type } = req.body as { name: string; type: StoreType };

        // TODO: Extract userId from auth token. For now, use default user or header.
        const userId =
          (req.headers['x-user-id'] as string | undefined) ?? 'default-user';

        // Ensure user exists
        userRepo.findOrCreate(userId, `${userId}@localhost`);

        // Idempotency: if a non-deleted store with same name+user exists, return it
        const existing = storeRepo.findByNameAndUser(name, userId);
        if (existing) {
          res.status(200).json({ data: existing });
          return;
        }

        // Check per-user quota
        const quota = userRepo.getQuota(userId);
        if (quota.currentStores >= quota.maxStores) {
          throw new AppError(
            `Store quota exceeded: you have ${quota.currentStores}/${quota.maxStores} stores`,
            429,
          );
        }

        // Generate store ID and derived names
        const storeId = uuidv4();
        const namespace = `store-${storeId}`;
        const helmRelease = `store-${storeId}`;

        // Insert store with PENDING status
        const store = storeRepo.create({
          id: storeId,
          name,
          type,
          status: 'pending' as StoreStatus,
          userId,
          helmRelease,
          namespace,
          storeUrl: null,
          adminUrl: null,
          errorMessage: null,
          retryCount: 0,
          provisionedAt: null,
          deletedAt: null,
        });

        // Audit log
        auditRepo.log({
          storeId: store.id,
          userId,
          action: 'store.create',
          details: JSON.stringify({ name, type }),
        });

        // Create initial event
        eventRepo.create({
          storeId: store.id,
          eventType: 'info',
          message: 'Store creation requested',
          source: 'platform',
        });

        // Trigger async provisioning (fire and forget)
        void provisioningService.provisionStore(store);

        // Return 202 Accepted
        res.status(202).json({ data: store });
      } catch (error) {
        next(error);
      }
    },
  );

  /**
   * GET /api/stores
   * Lists stores with pagination and optional filters.
   * Query params: userId, status, type, page (default 1), limit (default 20, max 100)
   */
  router.get('/', (req, res, next) => {
    try {
      const filters: {
        userId?: string;
        status?: StoreStatus;
        type?: StoreType;
      } = {};

      if (typeof req.query['userId'] === 'string') {
        filters.userId = req.query['userId'];
      }
      if (typeof req.query['status'] === 'string') {
        filters.status = req.query['status'] as StoreStatus;
      }
      if (typeof req.query['type'] === 'string') {
        filters.type = req.query['type'] as StoreType;
      }

      const page = Math.max(
        1,
        parseInt((req.query['page'] as string) ?? '1', 10) || 1,
      );
      const limit = Math.min(
        100,
        Math.max(1, parseInt((req.query['limit'] as string) ?? '20', 10) || 20),
      );
      const offset = (page - 1) * limit;

      const result = storeRepo.findAllPaginated(filters, limit, offset);

      res.json({
        data: result.data,
        total: result.total,
        page,
        limit,
      });
    } catch (error) {
      next(error);
    }
  });

  /**
   * GET /api/stores/:id
   * Gets a single store by its UUID.
   */
  router.get('/:id', (req, res, next) => {
    try {
      const store = storeRepo.findById(req.params['id']!);
      if (!store) {
        throw new AppError('Store not found', 404);
      }
      res.json({ data: store });
    } catch (error) {
      next(error);
    }
  });

  /**
   * DELETE /api/stores/:id
   * Triggers async store deletion.
   * Returns 202 Accepted. The client polls for status=DELETED.
   */
  router.delete('/:id', (req, res, next) => {
    try {
      const store = storeRepo.findById(req.params['id']!);
      if (!store) {
        throw new AppError('Store not found', 404);
      }

      if (store.status === 'deleted' || store.status === 'deleting') {
        throw new AppError(
          `Store is already ${store.status}`,
          409,
        );
      }

      // Update status to DELETING in DB
      const updated = storeRepo.updateStatus(store.id, 'deleting');

      // Trigger async deletion (fire and forget)
      void provisioningService.deleteStore(store);

      res.status(202).json({ data: updated });
    } catch (error) {
      next(error);
    }
  });

  /**
   * POST /api/stores/:id/retry
   * Retries provisioning for a failed store.
   * Only works on stores in FAILED status.
   */
  router.post(
    '/:id/retry',
    provisionLimiter,
    (req, res, next) => {
      try {
        const storeId = req.params['id'] as string | undefined;
        const store = storeRepo.findById(storeId!);
        if (!store) {
          throw new AppError('Store not found', 404);
        }

        if (store.status !== 'failed') {
          throw new AppError(
            `Cannot retry store with status "${store.status}". Only failed stores can be retried.`,
            409,
          );
        }

        // Enforce maximum retry attempts
        if (store.retryCount >= config.MAX_PROVISION_RETRIES) {
          throw new AppError(
            `Store has permanently failed after ${store.retryCount} attempts. Maximum retries (${config.MAX_PROVISION_RETRIES}) exceeded.`,
            409,
          );
        }

        // Update status to PROVISIONING
        const updated = storeRepo.updateStatus(store.id, 'provisioning', {
          errorMessage: null,
        });

        // Trigger async retry (fire and forget)
        void provisioningService.retryStore(store);

        res.status(202).json({ data: updated });
      } catch (error) {
        next(error);
      }
    },
  );

  /**
   * GET /api/stores/:id/events
   * Gets the provisioning event timeline for a store.
   */
  router.get('/:id/events', (req, res, next) => {
    try {
      const store = storeRepo.findById(req.params['id']!);
      if (!store) {
        throw new AppError('Store not found', 404);
      }

      const limit = Math.min(
        parseInt((req.query['limit'] as string) ?? '100', 10),
        500,
      );

      const events = eventRepo.findByStoreId(store.id, limit);
      res.json({ data: events });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
