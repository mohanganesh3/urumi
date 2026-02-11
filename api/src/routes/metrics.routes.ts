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

/** Histogram bucket boundaries in seconds */
const HISTOGRAM_BUCKETS = [60, 120, 300, 600];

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
      // Computed from actual provisioning durations stored in the database
      const durations = storeRepo.getProvisioningDurations();

      // Compute cumulative bucket counts
      const bucketCounts = HISTOGRAM_BUCKETS.map(
        (boundary) => durations.filter((d) => d <= boundary).length,
      );
      const sum = durations.reduce((a, b) => a + b, 0);

      lines.push(
        '# HELP store_provisioning_duration_seconds Time to provision a store',
      );
      lines.push(
        '# TYPE store_provisioning_duration_seconds histogram',
      );
      for (let i = 0; i < HISTOGRAM_BUCKETS.length; i++) {
        lines.push(
          `store_provisioning_duration_seconds_bucket{le="${HISTOGRAM_BUCKETS[i]}"} ${bucketCounts[i]}`,
        );
      }
      lines.push(
        `store_provisioning_duration_seconds_bucket{le="+Inf"} ${durations.length}`,
      );
      lines.push(
        `store_provisioning_duration_seconds_sum ${sum}`,
      );
      lines.push(
        `store_provisioning_duration_seconds_count ${durations.length}`,
      );

      res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.send(lines.join('\n') + '\n');
    } catch (error) {
      next(error);
    }
  });

  return router;
}
