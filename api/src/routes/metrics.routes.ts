/**
 * Prometheus metrics endpoint.
 *
 * GET /api/metrics returns metrics in Prometheus text exposition format.
 * These metrics can be scraped by Prometheus for monitoring and alerting.
 *
 * Exposed metrics:
 * - stores_total (gauge): Number of stores by status
 * - store_operations_total (counter): Cumulative store operations
 * - store_provisioning_duration_seconds (histogram): Provisioning time
 */

import { Router } from 'express';
import type { StoreRepository } from '../repositories/store.repository.js';
import type { AuditRepository } from '../repositories/audit.repository.js';

/**
 * In-memory counters for operations.
 * These are reset on process restart — for production, use a proper
 * Prometheus client library (prom-client).
 */
const operationCounts: Record<string, number> = {
  create: 0,
  delete: 0,
  retry: 0,
};

/**
 * Records a store operation for metrics tracking.
 * Called by route handlers when operations occur.
 *
 * @param operation - Operation type (create, delete, retry)
 */
export function recordOperation(
  operation: 'create' | 'delete' | 'retry',
): void {
  operationCounts[operation] = (operationCounts[operation] ?? 0) + 1;
}

/**
 * Creates and returns the metrics routes Router.
 *
 * @param storeRepo - Store data access for status gauges
 * @param auditRepo - Audit log data access for operation counters
 * @returns Express Router with the metrics endpoint
 */
export function createMetricsRoutes(
  storeRepo: StoreRepository,
  auditRepo: AuditRepository,
): Router {
  const router = Router();

  /**
   * GET /api/metrics
   * Returns Prometheus-format metrics as text/plain.
   */
  router.get('/', (_req, res, next) => {
    try {
      const statusCounts = storeRepo.countByStatus();
      const lines: string[] = [];

      // stores_total gauge — number of stores by status
      lines.push('# HELP stores_total Total number of stores by status');
      lines.push('# TYPE stores_total gauge');
      for (const [status, count] of Object.entries(statusCounts)) {
        lines.push(`stores_total{status="${status}"} ${count}`);
      }
      lines.push('');

      // store_operations_total counter — cumulative operations
      // Count from audit log for persistence across restarts
      const createCount = auditRepo.count({ action: 'store.create' });
      const deleteStartCount = auditRepo.count({
        action: 'store.delete.start',
      });
      const retryCount = auditRepo.count({
        action: 'store.provision.retry',
      });

      lines.push(
        '# HELP store_operations_total Total store operations by type',
      );
      lines.push('# TYPE store_operations_total counter');
      lines.push(`store_operations_total{operation="create"} ${createCount}`);
      lines.push(`store_operations_total{operation="delete"} ${deleteStartCount}`);
      lines.push(`store_operations_total{operation="retry"} ${retryCount}`);
      lines.push('');

      // store_provisioning_duration_seconds histogram
      // TODO: Implement actual histogram tracking. For now, output placeholder
      // structure. A proper implementation would use prom-client's Histogram.
      lines.push(
        '# HELP store_provisioning_duration_seconds Time to provision a store',
      );
      lines.push(
        '# TYPE store_provisioning_duration_seconds histogram',
      );
      lines.push(
        'store_provisioning_duration_seconds_bucket{type="woocommerce",le="60"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_bucket{type="woocommerce",le="120"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_bucket{type="woocommerce",le="300"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_bucket{type="woocommerce",le="600"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_bucket{type="woocommerce",le="+Inf"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_sum{type="woocommerce"} 0',
      );
      lines.push(
        'store_provisioning_duration_seconds_count{type="woocommerce"} 0',
      );

      res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.send(lines.join('\n') + '\n');
    } catch (error) {
      next(error);
    }
  });

  return router;
}
