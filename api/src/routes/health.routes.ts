/**
 * Health check route.
 *
 * GET /api/health returns the platform's overall health status,
 * including Kubernetes cluster connectivity, API uptime, and
 * store distribution by status. Used by:
 * - Kubernetes readiness/liveness probes
 * - Dashboard status indicator
 * - Monitoring systems
 */

import { Router } from 'express';
import type { StoreRepository } from '../repositories/store.repository.js';
import type { KubernetesClient } from '../services/kubernetes-client.js';
import type { HealthResponse } from '../types/api.js';
import type { StoreStatus } from '../types/store.js';

/** Timestamp when the API process started */
const startTime = Date.now();

/**
 * Creates and returns the health routes Router.
 *
 * @param storeRepo - Store data access for status counts
 * @param kubeClient - Kubernetes client for cluster connectivity check
 * @returns Express Router with the health endpoint
 */
export function createHealthRoutes(
  storeRepo: StoreRepository,
  kubeClient: KubernetesClient,
): Router {
  const router = Router();

  /**
   * GET /api/health
   * Returns the platform health status.
   * This endpoint is intentionally lightweight and fast — it's hit
   * every 10-30 seconds by K8s probes.
   */
  router.get('/', async (_req, res, next) => {
    try {
      // Check cluster connectivity (cached result for 10s would be ideal)
      const clusterConnected = await kubeClient.isClusterConnected();
      const clusterVersion = clusterConnected
        ? await kubeClient.getClusterVersion()
        : undefined;

      // Get store counts by status
      const statusCounts = storeRepo.countByStatus();

      // Determine overall health
      let status: HealthResponse['status'] = 'healthy';
      if (!clusterConnected) {
        status = 'unhealthy';
      } else if (statusCounts['failed'] > 0) {
        status = 'degraded';
      }

      const uptimeSeconds = Math.floor((Date.now() - startTime) / 1000);

      const healthResponse: HealthResponse = {
        status,
        clusterConnected,
        clusterVersion,
        uptime: uptimeSeconds,
        stores: {
          pending: statusCounts['pending'] ?? 0,
          provisioning: statusCounts['provisioning'] ?? 0,
          ready: statusCounts['ready'] ?? 0,
          failed: statusCounts['failed'] ?? 0,
          deleting: statusCounts['deleting'] ?? 0,
          deleted: statusCounts['deleted'] ?? 0,
        } as Record<StoreStatus, number>,
      };

      res.json({ data: healthResponse });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
