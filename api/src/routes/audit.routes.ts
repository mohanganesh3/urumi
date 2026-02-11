/**
 * Audit log routes.
 *
 * GET /api/audit-log returns a paginated, filterable list of
 * audit log entries. Every significant platform action is recorded
 * in the audit log for accountability and debugging.
 */

import { Router } from 'express';
import type { AuditRepository } from '../repositories/audit.repository.js';
import type { PaginatedResponse } from '../types/api.js';
import type { AuditLogEntry } from '../types/store.js';

/**
 * Creates and returns the audit log routes Router.
 *
 * @param auditRepo - Audit log data access
 * @returns Express Router with audit endpoints
 */
export function createAuditRoutes(
  auditRepo: AuditRepository,
): Router {
  const router = Router();

  /**
   * GET /api/audit-log
   * Lists audit log entries with optional filtering and pagination.
   *
   * Query parameters:
   * - storeId: Filter by store UUID
   * - userId: Filter by user ID
   * - action: Filter by action type (e.g., 'store.create')
   * - page: Page number (1-indexed, default: 1)
   * - limit: Items per page (default: 50, max: 200)
   */
  router.get('/', (req, res, next) => {
    try {
      const filters: {
        storeId?: string;
        userId?: string;
        action?: string;
      } = {};

      if (typeof req.query['storeId'] === 'string') {
        filters.storeId = req.query['storeId'];
      }
      if (typeof req.query['userId'] === 'string') {
        filters.userId = req.query['userId'];
      }
      if (typeof req.query['action'] === 'string') {
        filters.action = req.query['action'];
      }

      const page = Math.max(
        1,
        parseInt((req.query['page'] as string) ?? '1', 10),
      );
      const limit = Math.min(
        200,
        Math.max(1, parseInt((req.query['limit'] as string) ?? '50', 10)),
      );
      const offset = (page - 1) * limit;

      const entries = auditRepo.findAll(filters, limit, offset);
      const total = auditRepo.count(filters);

      const response: PaginatedResponse<AuditLogEntry> = {
        data: entries,
        total,
        page,
        limit,
      };

      res.json(response);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
