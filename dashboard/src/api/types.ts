/**
 * Store status values matching the database CHECK constraint.
 * Follows the state machine: PENDING -> PROVISIONING -> READY/FAILED -> DELETING -> DELETED
 */
export type StoreStatus =
  | 'pending'
  | 'provisioning'
  | 'ready'
  | 'failed'
  | 'deleting'
  | 'deleted';

/**
 * Store type — WooCommerce is supported now, MedusaJS is planned.
 */
export type StoreType = 'woocommerce' | 'medusa';

/**
 * Full store object as returned by the Platform API.
 * Field names match the API's camelCase convention.
 */
export interface Store {
  /** UUID v4 identifier */
  id: string;
  /** User-friendly store name */
  name: string;
  /** Ecommerce platform type */
  type: StoreType;
  /** Current lifecycle status */
  status: StoreStatus;
  /** Owner user ID */
  userId: string;
  /** Helm release name (store-{id}) */
  helmRelease: string | null;
  /** Kubernetes namespace (store-{id}) */
  namespace: string | null;
  /** Public storefront URL (available when ready) */
  storeUrl: string | null;
  /** WordPress admin URL (available when ready) */
  adminUrl: string | null;
  /** Last error message (when status is failed) */
  errorMessage: string | null;
  /** Number of provisioning retry attempts */
  retryCount: number;
  /** ISO 8601 creation timestamp */
  createdAt: string;
  /** ISO 8601 last update timestamp */
  updatedAt: string;
  /** ISO 8601 timestamp when store became ready */
  provisionedAt: string | null;
  /** ISO 8601 timestamp when store was fully deleted */
  deletedAt: string | null;
}

/**
 * Store provisioning event for the timeline display.
 * Maps to the store_events table.
 */
export interface StoreEvent {
  /** Auto-increment ID */
  id: number;
  /** Parent store UUID */
  storeId: string;
  /** Event severity level */
  eventType: 'info' | 'warning' | 'error';
  /** Human-readable event description */
  message: string;
  /** System that generated the event */
  source: 'platform' | 'helm' | 'kubernetes';
  /** ISO 8601 event timestamp */
  createdAt: string;
}

/**
 * Audit log entry for accountability tracking.
 * Maps to the audit_log table.
 */
export interface AuditLogEntry {
  /** Auto-increment ID */
  id: number;
  /** Related store UUID (null for non-store actions) */
  storeId: string | null;
  /** User who performed the action */
  userId: string;
  /** Action identifier (e.g., 'store.create', 'store.delete.start') */
  action: string;
  /** JSON string with additional context */
  details: string | null;
  /** ISO 8601 timestamp */
  createdAt: string;
}

/**
 * Request payload for creating a new store.
 */
export interface CreateStoreRequest {
  /** User-friendly store name */
  name: string;
  /** Ecommerce platform type */
  type: StoreType;
}

/**
 * Platform health status as returned by GET /api/health.
 * Matches the API's HealthResponse shape.
 */
export interface HealthStatus {
  /** Overall platform health */
  status: 'healthy' | 'degraded' | 'unhealthy';
  /** Whether the API can reach the Kubernetes cluster */
  clusterConnected: boolean;
  /** Kubernetes cluster version */
  clusterVersion?: string;
  /** API uptime in seconds */
  uptime: number;
  /** Store counts broken down by status */
  stores: Record<StoreStatus, number>;
}

/**
 * API error response structure.
 */
export interface ApiError {
  /** HTTP status code */
  status: number;
  /** Error message for display */
  message: string;
  /** Optional error code for programmatic handling */
  code?: string;
}
