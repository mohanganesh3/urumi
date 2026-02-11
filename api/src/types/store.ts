/**
 * Store domain types for the provisioning platform.
 *
 * Defines the core data model for stores, their lifecycle states,
 * events, and audit log entries. These types are used across the
 * entire API layer — repositories, services, and routes.
 */

/**
 * Valid states in the store lifecycle state machine.
 *
 * Transitions:
 *   pending -> provisioning -> ready | failed
 *   failed -> provisioning (retry)
 *   ready -> deleting -> deleted
 */
export type StoreStatus =
  | 'pending'
  | 'provisioning'
  | 'ready'
  | 'failed'
  | 'deleting'
  | 'deleted';

/**
 * Supported ecommerce platform types.
 * MedusaJS is planned for a future phase.
 */
export type StoreType = 'woocommerce' | 'medusa';

/**
 * The core store entity representing a provisioned ecommerce instance.
 * Each store maps to a Kubernetes namespace (store-{id}) with its own
 * WordPress + WooCommerce + MySQL stack.
 */
export interface Store {
  /** UUID v4 primary key */
  readonly id: string;

  /** User-friendly display name (e.g., "My Fashion Store") */
  name: string;

  /** Ecommerce platform type */
  type: StoreType;

  /** Current lifecycle state */
  status: StoreStatus;

  /** Owner user ID for quota enforcement */
  userId: string;

  /** Helm release name (store-{id}) */
  helmRelease: string | null;

  /** Kubernetes namespace (store-{id}) */
  namespace: string | null;

  /** Public storefront URL (set when status=ready) */
  storeUrl: string | null;

  /** WordPress admin panel URL (set when status=ready) */
  adminUrl: string | null;

  /** Last error message (set when status=failed) */
  errorMessage: string | null;

  /** Number of provisioning retry attempts */
  retryCount: number;

  /** ISO 8601 timestamp of store creation */
  createdAt: string;

  /** ISO 8601 timestamp of last update */
  updatedAt: string;

  /** ISO 8601 timestamp when store became ready (null if not yet ready) */
  provisionedAt: string | null;

  /** ISO 8601 timestamp when store was fully deleted (null if not deleted) */
  deletedAt: string | null;
}

/**
 * Request body for creating a new store.
 * The API generates the id, namespace, helmRelease, and other fields.
 */
export interface CreateStoreRequest {
  /** User-friendly store name (1-63 characters, DNS-safe) */
  name: string;

  /** Ecommerce platform type to provision */
  type: StoreType;
}

/**
 * Granular provisioning events displayed in the dashboard timeline.
 * Events are append-only and provide a detailed log of what happened
 * during store provisioning, including Helm and Kubernetes activity.
 */
export interface StoreEvent {
  /** Auto-incremented integer primary key */
  readonly id: number;

  /** Store this event belongs to */
  storeId: string;

  /** Severity/category of the event */
  eventType: 'info' | 'warning' | 'error';

  /** Human-readable description of what happened */
  message: string;

  /** Which subsystem generated this event */
  source: 'platform' | 'helm' | 'kubernetes';

  /** ISO 8601 timestamp */
  createdAt: string;
}

/**
 * Immutable audit log entry for accountability and compliance.
 * Every significant action (create, delete, retry, status change)
 * is recorded with the acting user and contextual details.
 */
export interface AuditLogEntry {
  /** Auto-incremented integer primary key */
  readonly id: number;

  /** Associated store ID (null for non-store actions) */
  storeId: string | null;

  /** User who performed the action */
  userId: string;

  /** Action identifier (e.g., 'store.create', 'store.delete.start') */
  action: string;

  /** JSON-serialized context and details */
  details: string | null;

  /** ISO 8601 timestamp */
  createdAt: string;
}

/**
 * User entity for quota enforcement and tracking.
 * Lightweight — authentication is handled externally.
 */
export interface User {
  /** UUID v4 primary key */
  readonly id: string;

  /** User email address (unique) */
  email: string;

  /** Maximum number of non-deleted stores this user can have */
  maxStores: number;

  /** ISO 8601 timestamp of user creation */
  createdAt: string;
}
