/**
 * API response types for the provisioning platform REST API.
 *
 * All API endpoints return responses wrapped in these types
 * to provide a consistent contract for the dashboard client.
 */

import type { StoreStatus } from './store.js';

/**
 * Standard API response wrapper.
 * Every endpoint returns either a data payload or an error.
 *
 * @template T - The type of the data payload
 */
export type ApiResponse<T> =
  | { data: T }
  | { error: string; details?: string };

/**
 * Paginated response for list endpoints.
 * Used by GET /api/stores, GET /api/audit-log, etc.
 *
 * @template T - The type of items in the data array
 */
export interface PaginatedResponse<T> {
  /** Array of items for the current page */
  data: T[];

  /** Total number of items across all pages */
  total: number;

  /** Current page number (1-indexed) */
  page: number;

  /** Number of items per page */
  limit: number;
}

/**
 * Health check response returned by GET /api/health.
 * Provides a snapshot of platform health including cluster
 * connectivity and store distribution by status.
 */
export interface HealthResponse {
  /** Overall platform health status */
  status: 'healthy' | 'degraded' | 'unhealthy';

  /** Whether the Kubernetes cluster API is reachable */
  clusterConnected: boolean;

  /** Kubernetes cluster version (e.g., "v1.29.0") */
  clusterVersion?: string;

  /** API uptime in seconds */
  uptime: number;

  /** Store counts broken down by status */
  stores: Record<StoreStatus, number>;
}

/**
 * A single Prometheus metric line.
 * Used internally to build the text/plain metrics response
 * for GET /api/metrics.
 */
export interface MetricLine {
  /** Metric name (e.g., "stores_total") */
  name: string;

  /** Prometheus metric type */
  type: 'gauge' | 'counter' | 'histogram';

  /** HELP description string */
  help: string;

  /** Current metric value */
  value: number;

  /** Label key-value pairs */
  labels: Record<string, string>;
}
