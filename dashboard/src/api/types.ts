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
 * Maps directly to the stores table in SQLite.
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
  user_id: string;
  /** Helm release name (store-{id}) */
  helm_release: string | null;
  /** Kubernetes namespace (store-{id}) */
  namespace: string | null;
  /** Public storefront URL (available when ready) */
  store_url: string | null;
  /** WordPress admin URL (available when ready) */
  admin_url: string | null;
  /** Last error message (when status is failed) */
  error_message: string | null;
  /** Number of provisioning retry attempts */
  retry_count: number;
  /** ISO 8601 creation timestamp */
  created_at: string;
  /** ISO 8601 last update timestamp */
  updated_at: string;
  /** ISO 8601 timestamp when store became ready */
  provisioned_at: string | null;
  /** ISO 8601 timestamp when store was fully deleted */
  deleted_at: string | null;
}

/**
 * Store provisioning event for the timeline display.
 * Maps to the store_events table.
 */
export interface StoreEvent {
  /** Auto-increment ID */
  id: number;
  /** Parent store UUID */
  store_id: string;
  /** Event severity level */
  event_type: 'info' | 'warning' | 'error';
  /** Human-readable event description */
  message: string;
  /** System that generated the event */
  source: 'platform' | 'helm' | 'kubernetes';
  /** ISO 8601 event timestamp */
  created_at: string;
}

/**
 * Audit log entry for accountability tracking.
 * Maps to the audit_log table.
 */
export interface AuditLogEntry {
  /** Auto-increment ID */
  id: number;
  /** Related store UUID (null for non-store actions) */
  store_id: string | null;
  /** User who performed the action */
  user_id: string;
  /** Action identifier (e.g., 'store.create', 'store.delete.start') */
  action: string;
  /** JSON string with additional context */
  details: string | null;
  /** ISO 8601 timestamp */
  created_at: string;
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
 */
export interface HealthStatus {
  /** Overall platform health */
  status: 'healthy' | 'unhealthy';
  /** Whether the API can reach the Kubernetes cluster */
  cluster_connected: boolean;
  /** Kubernetes cluster version */
  cluster_version?: string;
  /** Ingress controller status */
  ingress_controller?: string;
  /** Database connection status */
  database?: string;
  /** Platform uptime in seconds */
  uptime_seconds: number;
  /** Store count summary */
  stores: {
    total: number;
    ready: number;
    provisioning: number;
    failed: number;
  };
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
