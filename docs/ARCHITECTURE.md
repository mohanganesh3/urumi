# System Architecture — Store Provisioning Platform

## 1. High-Level Overview

The Store Provisioning Platform is a Kubernetes-native control plane that allows users to create, manage, and tear down isolated ecommerce stores via a React dashboard. Each store is a fully independent WooCommerce (or future MedusaJS) instance running in its own Kubernetes namespace with hard resource and network isolation.

The platform follows the **Kubernetes controller pattern**: it declares desired state in a database, reconciles that state against the actual cluster, and converges toward the desired state on every loop iteration. This makes the system inherently idempotent, crash-recoverable, and self-healing.

---

## 2. Component Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          HOST MACHINE (Dev) / VPS (Prod)                    │
│                                                                             │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                    Kubernetes Cluster (Kind / k3s)                    │   │
│  │                                                                      │   │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │   │
│  │  │                  ingress-nginx namespace                        │ │   │
│  │  │  ┌───────────────────────────────────────────────────────────┐  │ │   │
│  │  │  │           NGINX Ingress Controller                        │  │ │   │
│  │  │  │  Routes *.127.0.0.1.nip.io (local)                       │  │ │   │
│  │  │  │  Routes *.stores.domain.com (prod)                        │  │ │   │
│  │  │  └────────┬──────────────────────────────┬───────────────────┘  │ │   │
│  │  └───────────┼──────────────────────────────┼─────────────────────┘ │   │
│  │              │                              │                       │   │
│  │              ▼                              ▼                       │   │
│  │  ┌──────────────────────┐    ┌──────────────────────────────────┐   │   │
│  │  │ provisioning-platform│    │       store-{uuid} namespace     │   │   │
│  │  │      namespace       │    │      (one per store created)     │   │   │
│  │  │                      │    │                                  │   │   │
│  │  │ ┌──────────────────┐ │    │  ┌────────────┐ ┌────────────┐  │   │   │
│  │  │ │   Platform API   │ │    │  │ WordPress  │ │   MySQL    │  │   │   │
│  │  │ │  (Node/Express)  │─┼────┼─>│    +       │ │  (PVC)     │  │   │   │
│  │  │ │                  │ │    │  │WooCommerce │ │            │  │   │   │
│  │  │ │  - REST API      │ │    │  │  (PVC)     │ │            │  │   │   │
│  │  │ │  - Helm executor │ │    │  └──────┬─────┘ └──────┬─────┘  │   │   │
│  │  │ │  - Reconciler    │ │    │         │    ClusterIP  │        │   │   │
│  │  │ │  - SQLite (PVC)  │ │    │         └──────────────┘        │   │   │
│  │  │ └──────────────────┘ │    │                                  │   │   │
│  │  │ ┌──────────────────┐ │    │  ┌─────────────────────────┐     │   │   │
│  │  │ │    Dashboard     │ │    │  │   WooCommerce Setup     │     │   │   │
│  │  │ │  (React SPA)     │ │    │  │   Job (Helm hook)       │     │   │   │
│  │  │ │  served by nginx │ │    │  │   - wp core install     │     │   │   │
│  │  │ └──────────────────┘ │    │  │   - activate plugins    │     │   │   │
│  │  │                      │    │  │   - create products      │     │   │   │
│  │  └──────────────────────┘    │  │   - generate API keys   │     │   │   │
│  │                              │  └─────────────────────────┘     │   │   │
│  │                              │                                  │   │   │
│  │                              │  ┌─────────────────────────┐     │   │   │
│  │                              │  │ ResourceQuota            │     │   │   │
│  │                              │  │ LimitRange               │     │   │   │
│  │                              │  │ NetworkPolicy            │     │   │   │
│  │                              │  │ ServiceAccount + RBAC    │     │   │   │
│  │                              │  └─────────────────────────┘     │   │   │
│  │                              └──────────────────────────────────┘   │   │
│  │                                                                     │   │
│  │              (repeated for each store created)                      │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Why It Exists |
|-----------|---------------|---------------|
| **Platform API** | Store lifecycle management, Helm orchestration, reconciliation loop, REST API | Central brain — decouples dashboard from Kubernetes complexity |
| **Dashboard** | User-facing React SPA for store CRUD, status monitoring, event viewing | Users should never touch kubectl |
| **NGINX Ingress** | L7 routing from hostnames to per-store WordPress Services | Each store needs a stable, unique URL |
| **WordPress + WooCommerce** | The actual ecommerce application per store | The product being provisioned |
| **MySQL** | Per-store relational database for WordPress/WooCommerce data | WordPress requires MySQL; per-store isolation means per-store DB |
| **WooCommerce Setup Job** | Helm post-install hook that auto-configures a new store | Fully automated provisioning — no manual steps |
| **SQLite** | Platform's own state store (store registry, audit log, events) | Lightweight, embedded, zero-config ACID database |

---

## 3. Data Flows

### 3.1 Create Store Flow

```
User                Dashboard           Platform API         K8s / Helm          Store Namespace
  │                    │                     │                    │                    │
  │  Click "Create"    │                     │                    │                    │
  ├───────────────────>│                     │                    │                    │
  │                    │  POST /api/stores   │                    │                    │
  │                    ├────────────────────>│                    │                    │
  │                    │                     │                    │                    │
  │                    │                     │ 1. Validate quota  │                    │
  │                    │                     │ 2. Generate UUID   │                    │
  │                    │                     │ 3. INSERT store    │                    │
  │                    │                     │    status=PENDING  │                    │
  │                    │                     │ 4. Audit log entry │                    │
  │                    │                     │                    │                    │
  │                    │   202 Accepted      │                    │                    │
  │                    │<────────────────────│                    │                    │
  │  "Provisioning..." │                     │                    │                    │
  │<───────────────────│                     │                    │                    │
  │                    │                     │                    │                    │
  │                    │                     │ 5. Update status   │                    │
  │                    │                     │    =PROVISIONING   │                    │
  │                    │                     │                    │                    │
  │                    │                     │ 6. helm install    │                    │
  │                    │                     │    store-{uuid}    │                    │
  │                    │                     │    --namespace     │                    │
  │                    │                     │    store-{uuid}    │                    │
  │                    │                     │    --create-ns     │                    │
  │                    │                     ├───────────────────>│                    │
  │                    │                     │                    │ Create namespace   │
  │                    │                     │                    │ Create all K8s     │
  │                    │                     │                    │ resources          │
  │                    │                     │                    ├───────────────────>│
  │                    │                     │                    │                    │
  │                    │                     │                    │  Pods starting...  │
  │                    │                     │                    │  MySQL ready       │
  │                    │                     │                    │  WordPress ready   │
  │                    │                     │                    │                    │
  │                    │                     │                    │ post-install hook: │
  │                    │                     │                    │ WooSetup Job runs  │
  │                    │                     │                    │  - wp core install │
  │                    │                     │                    │  - activate WooC   │
  │                    │                     │                    │  - create product  │
  │                    │                     │                    │  - enable payments │
  │                    │                     │                    │                    │
  │                    │                     │ 7. Monitor pods    │                    │
  │                    │                     │    (poll readiness)│                    │
  │                    │                     │<───────────────────│                    │
  │                    │                     │                    │                    │
  │                    │                     │ 8. All ready:      │                    │
  │                    │                     │    status=READY    │                    │
  │                    │                     │    store_url=...   │                    │
  │                    │                     │    admin_url=...   │                    │
  │                    │                     │                    │                    │
  │                    │ GET /api/stores/:id │                    │                    │
  │                    ├────────────────────>│                    │                    │
  │                    │   { status: READY } │                    │                    │
  │                    │<────────────────────│                    │                    │
  │   "Store Ready!"   │                     │                    │                    │
  │<───────────────────│                     │                    │                    │
```

**Key design decisions in this flow:**
- **202 Accepted** (not 201 Created): The store is not ready yet. 202 signals asynchronous processing. The client polls for status. This is the correct HTTP semantic for long-running operations.
- **UUID generated server-side**: Prevents client-side collisions. UUID v4 gives us 122 bits of randomness — collision probability is negligible.
- **Status written to DB before Helm**: If the process crashes between INSERT and `helm install`, the reconciliation loop picks it up on restart.
- **Helm post-install hook for setup**: WooCommerce configuration is atomic with the Helm release. If setup fails, the entire release fails, giving clear feedback.

### 3.2 Place Order Flow (End-to-End)

```
Tester/User          Store Ingress        WordPress/WooCommerce     MySQL
    │                     │                      │                    │
    │  GET store-{uuid}.  │                      │                    │
    │  127.0.0.1.nip.io   │                      │                    │
    ├────────────────────>│                      │                    │
    │                     │  Route to WP Service │                    │
    │                     ├─────────────────────>│                    │
    │                     │                      │  SELECT products   │
    │                     │                      ├───────────────────>│
    │                     │                      │<───────────────────│
    │   Product page      │                      │                    │
    │<────────────────────┤<─────────────────────│                    │
    │                     │                      │                    │
    │  POST /wp-json/wc/  │                      │                    │
    │  v3/orders          │                      │                    │
    │  { line_items,      │                      │                    │
    │    billing,         │                      │                    │
    │    payment_method:  │                      │                    │
    │    "cod" }          │                      │                    │
    ├────────────────────>│                      │                    │
    │                     ├─────────────────────>│                    │
    │                     │                      │  INSERT order      │
    │                     │                      ├───────────────────>│
    │                     │                      │<───────────────────│
    │   201 Order Created │                      │                    │
    │<────────────────────┤<─────────────────────│                    │
```

**Why Cash on Delivery (COD)?**
Real payment gateways (Stripe, PayPal) require merchant accounts and API keys per store. COD is a built-in WooCommerce payment method that requires zero external dependencies, making it perfect for demonstrating end-to-end order flow without third-party coupling.

### 3.3 Delete Store Flow

```
User                Dashboard           Platform API         K8s / Helm
  │                    │                     │                    │
  │  Click "Delete"    │                     │                    │
  │  (confirm dialog)  │                     │                    │
  ├───────────────────>│                     │                    │
  │                    │ DELETE /api/stores/  │                    │
  │                    │ {id}                 │                    │
  │                    ├────────────────────>│                    │
  │                    │                     │                    │
  │                    │                     │ 1. Verify store    │
  │                    │                     │    exists          │
  │                    │                     │ 2. Update status   │
  │                    │                     │    =DELETING       │
  │                    │                     │ 3. Audit log entry │
  │                    │                     │                    │
  │                    │   202 Accepted      │                    │
  │                    │<────────────────────│                    │
  │                    │                     │                    │
  │                    │                     │ 4. helm uninstall  │
  │                    │                     │    store-{uuid}    │
  │                    │                     ├───────────────────>│
  │                    │                     │                    │ Removes all
  │                    │                     │                    │ Helm-managed
  │                    │                     │                    │ resources
  │                    │                     │                    │
  │                    │                     │ 5. kubectl delete  │
  │                    │                     │    namespace       │
  │                    │                     │    store-{uuid}    │
  │                    │                     ├───────────────────>│
  │                    │                     │                    │ Cascades ALL
  │                    │                     │                    │ remaining
  │                    │                     │                    │ resources
  │                    │                     │                    │ (PVCs, secrets,
  │                    │                     │                    │  etc.)
  │                    │                     │                    │
  │                    │                     │ 6. Update status   │
  │                    │                     │    =DELETED        │
  │                    │                     │    (soft delete)   │
  │                    │                     │                    │
  │  "Store Deleted"   │                     │                    │
  │<───────────────────│                     │                    │
```

**Why two-step deletion (helm uninstall + delete namespace)?**
- `helm uninstall` removes Helm-managed resources and cleans up the release metadata from Helm's internal storage. But some resources (like manually-created Secrets from the setup Job, or resources with finalizers) may linger.
- `kubectl delete namespace` is the nuclear option: Kubernetes cascades deletion to ALL resources in the namespace. This guarantees clean teardown regardless of what was created.
- The namespace deletion is our safety net. Even if Helm state is corrupted, the namespace delete catches everything.

---

## 4. Kubernetes Resource Types — Complete Inventory

### Per-Store Namespace Resources

| Resource | Name Pattern | Purpose | Why This Resource Type |
|----------|-------------|---------|----------------------|
| **Namespace** | `store-{uuid}` | Isolation boundary | Hard multi-tenancy. ResourceQuotas, NetworkPolicies, and RBAC all bind to namespaces. Deleting the namespace cascades to all contained resources — clean teardown. |
| **ResourceQuota** | `store-quota` | CPU/memory caps per store | Prevents any single store from consuming all cluster resources. Without this, one runaway WordPress instance could OOM-kill other stores. |
| **LimitRange** | `store-limits` | Default container resource requests/limits | If a pod doesn't specify resource requests, it gets the LimitRange defaults. This prevents unbounded containers and ensures the scheduler has information for bin-packing. |
| **NetworkPolicy** | `default-deny-all` | Default deny ingress + egress | Zero-trust baseline. Nothing can communicate until explicitly allowed. |
| **NetworkPolicy** | `allow-ingress-from-nginx` | Allow NGINX → WordPress | Users need to reach WordPress via Ingress. |
| **NetworkPolicy** | `allow-intra-namespace` | Allow WordPress ↔ MySQL | WordPress must connect to MySQL. Both are in the same namespace. |
| **NetworkPolicy** | `allow-dns-egress` | Allow egress to kube-dns | All pods need DNS resolution to find services. Without this, `mysql-service` hostname won't resolve. |
| **NetworkPolicy** | `allow-internet-egress` | Allow WordPress egress to internet | WordPress needs to download updates, WooCommerce needs to reach external APIs. Scoped to WordPress pods only. |
| **Secret** | `mysql-credentials` | MySQL root password, WordPress DB password | Generated per-store. Never hardcoded. Uses Helm `randAlphaNum` + `lookup` for idempotency. |
| **Secret** | `wordpress-credentials` | WordPress admin user/password | Auto-generated for each store. |
| **Secret** | `woocommerce-api-keys` | WooCommerce REST API consumer key/secret | Created by the setup Job. Used to verify order placement works. |
| **ConfigMap** | `wordpress-config` | Non-secret WordPress configuration (site URL, etc.) | Separates configuration from image. Environment-specific values injected via Helm. |
| **PersistentVolumeClaim** | `mysql-data` | MySQL data directory | Database must survive pod restarts. Without PVC, all store data is lost on any pod restart or reschedule. |
| **PersistentVolumeClaim** | `wordpress-data` | WordPress wp-content (uploads, plugins) | User-uploaded media and plugin state must persist. |
| **Deployment** | `wordpress` | WordPress + WooCommerce application | Deployment (not bare Pod) gives us rolling updates, replica management, and automatic restart on failure. |
| **Deployment** | `mysql` | MySQL 8.0 database server | Separate Deployment from WordPress because they have different lifecycle, scaling, and resource needs. |
| **Service** | `mysql-service` | ClusterIP service exposing MySQL port 3306 | WordPress connects to MySQL via this stable DNS name. ClusterIP because MySQL should never be exposed externally. |
| **Service** | `wordpress-service` | ClusterIP service exposing WordPress port 80 | Ingress routes to this Service. ClusterIP (not NodePort) because Ingress handles external access. |
| **Ingress** | `store-ingress` | Maps hostname to WordPress Service | Gives each store a unique, stable URL. Hostname-based routing means all stores share ports 80/443. |
| **ServiceAccount** | `store-sa` | Identity for store pods | Least-privilege principle. Store pods get minimal permissions, separate from the platform's broad permissions. |
| **Role** | `store-role` | Minimal in-namespace permissions | Store pods only need to read their own ConfigMaps/Secrets (if at all). |
| **RoleBinding** | `store-rolebinding` | Binds store-role to store-sa | Completes the RBAC chain. |
| **Job** | `woocommerce-setup` | Helm post-install hook for WooCommerce configuration | Automates: WordPress installation, WooCommerce activation, sample product creation, payment setup, API key generation. |

### Platform Namespace Resources

| Resource | Name Pattern | Purpose |
|----------|-------------|---------|
| **Namespace** | `provisioning-platform` | Isolates platform from stores |
| **Deployment** | `platform-api` | Node.js/Express API server |
| **Deployment** | `platform-dashboard` | Nginx serving React build |
| **Service** | `api-service` | ClusterIP for API (port 3001) |
| **Service** | `dashboard-service` | ClusterIP for dashboard (port 80) |
| **Ingress** | `platform-ingress` | Routes platform.{domain} to dashboard, api.{domain} to API |
| **PersistentVolumeClaim** | `platform-data` | SQLite database file |
| **ConfigMap** | `platform-config` | Runtime configuration (store quotas, timeouts, feature flags) |
| **Secret** | `platform-secrets` | Any platform-level secrets |
| **ServiceAccount** | `platform-sa` | Identity for platform pods |
| **ClusterRole** | `platform-cluster-role` | Broad permissions needed to manage store namespaces |
| **ClusterRoleBinding** | `platform-cluster-rolebinding` | Binds ClusterRole to platform ServiceAccount |

### Cluster-Level Resources

| Resource | Purpose |
|----------|---------|
| **IngressClass** | `nginx` — defines NGINX as the default Ingress controller |
| **StorageClass** | `standard` (Kind) / `local-path` (k3s) — how PVCs get provisioned |

---

## 5. Database Schema (Platform State Store — SQLite)

### Why SQLite?

The platform API is a single-instance process. SQLite is:
- **Embedded**: No separate database process to deploy, monitor, or secure
- **ACID-compliant**: Full transaction support for state consistency
- **Zero-config**: No connection strings, users, or permissions to manage
- **Persistent via PVC**: The SQLite file lives on a PersistentVolumeClaim, surviving pod restarts

**If we needed horizontal API scaling**, we would migrate to PostgreSQL. The data access layer uses a repository pattern, so swapping the storage backend requires changing only the repository implementations, not the business logic. This is documented but not implemented (YAGNI — the assignment is single-instance).

### Schema

```sql
-- ============================================================
-- stores: The core registry of all provisioned stores
-- ============================================================
CREATE TABLE stores (
    id              TEXT PRIMARY KEY,                       -- UUID v4
    name            TEXT NOT NULL,                          -- User-friendly name ("My Fashion Store")
    type            TEXT NOT NULL CHECK(type IN ('woocommerce', 'medusa')),
    status          TEXT NOT NULL CHECK(status IN (
                        'pending',        -- Created in DB, not yet sent to Helm
                        'provisioning',   -- Helm install in progress
                        'ready',          -- All pods healthy, setup complete
                        'failed',         -- Provisioning failed (retryable)
                        'deleting',       -- Helm uninstall / namespace delete in progress
                        'deleted'         -- Fully cleaned up (soft delete for audit)
                    )),
    user_id         TEXT NOT NULL,                          -- Owner (for quota enforcement)
    helm_release    TEXT UNIQUE,                            -- Helm release name = store-{id}
    namespace       TEXT UNIQUE,                            -- K8s namespace = store-{id}
    store_url       TEXT,                                   -- Public URL when ready
    admin_url       TEXT,                                   -- WordPress admin URL
    error_message   TEXT,                                   -- Last error (if status=failed)
    retry_count     INTEGER NOT NULL DEFAULT 0,             -- Provisioning retry attempts
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    provisioned_at  TEXT,                                   -- Timestamp when status became 'ready'
    deleted_at      TEXT                                    -- Timestamp when fully deleted
);

CREATE INDEX idx_stores_status ON stores(status);
CREATE INDEX idx_stores_user_id ON stores(user_id);

-- ============================================================
-- audit_log: Immutable record of every action for accountability
-- ============================================================
CREATE TABLE audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    TEXT,                                       -- NULL for non-store actions
    user_id     TEXT NOT NULL,
    action      TEXT NOT NULL,                              -- 'store.create', 'store.provision.start',
                                                           -- 'store.provision.complete', 'store.provision.fail',
                                                           -- 'store.delete.start', 'store.delete.complete'
    details     TEXT,                                       -- JSON blob with context
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (store_id) REFERENCES stores(id)
);

CREATE INDEX idx_audit_store ON audit_log(store_id);
CREATE INDEX idx_audit_action ON audit_log(action);

-- ============================================================
-- store_events: Granular provisioning events for dashboard display
-- ============================================================
CREATE TABLE store_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    TEXT NOT NULL,
    event_type  TEXT NOT NULL CHECK(event_type IN ('info', 'warning', 'error')),
    message     TEXT NOT NULL,                              -- Human-readable event description
    source      TEXT NOT NULL CHECK(source IN ('platform', 'helm', 'kubernetes')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (store_id) REFERENCES stores(id)
);

CREATE INDEX idx_events_store ON store_events(store_id);

-- ============================================================
-- users: Lightweight user tracking for quota enforcement
-- ============================================================
CREATE TABLE users (
    id          TEXT PRIMARY KEY,                           -- UUID v4
    email       TEXT UNIQUE NOT NULL,                       -- Identifier
    max_stores  INTEGER NOT NULL DEFAULT 3,                 -- Per-user quota (configurable)
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### State Machine

```
                ┌─────────┐
                │ PENDING  │
                └────┬─────┘
                     │ Provisioning worker picks up
                     ▼
              ┌──────────────┐
         ┌───>│ PROVISIONING │<───┐
         │    └──────┬───────┘    │
         │           │            │
         │     ┌─────┴─────┐     │
         │     ▼           ▼     │
     ┌───────┐       ┌────────┐  │
     │ READY │       │ FAILED ├──┘  (retry → back to PROVISIONING)
     └───┬───┘       └────────┘
         │
         │  User requests delete
         ▼
    ┌──────────┐
    │ DELETING │
    └────┬─────┘
         │
         ▼
    ┌──────────┐
    │ DELETED  │  (soft delete — row preserved for audit)
    └──────────┘
```

**Why soft deletes?** The audit log references `store_id`. If we hard-deleted stores, we'd have orphaned foreign keys. Soft deletes also let us answer questions like "how many stores has this user deleted in the past month?" — useful for abuse detection.

**Why CHECK constraints?** SQLite supports CHECK constraints that enforce valid state values at the database level, not just the application level. If a bug in the API tries to set an invalid status, the database rejects it. Defense in depth.

---

## 6. REST API Design

### Endpoints

| Method | Path | Request Body | Response | Description |
|--------|------|-------------|----------|-------------|
| `POST` | `/api/stores` | `{ name, type, user_id }` | `202 { id, status }` | Create a new store (async) |
| `GET` | `/api/stores` | — | `200 [{ id, name, type, status, store_url, created_at }]` | List all stores (filterable by user_id, status) |
| `GET` | `/api/stores/:id` | — | `200 { full store object }` | Get store details including URLs and error info |
| `DELETE` | `/api/stores/:id` | — | `202 { id, status: 'deleting' }` | Delete a store (async) |
| `GET` | `/api/stores/:id/events` | — | `200 [{ event_type, message, source, created_at }]` | Get store provisioning events |
| `POST` | `/api/stores/:id/retry` | — | `202 { id, status }` | Retry a failed provisioning |
| `GET` | `/api/health` | — | `200 { status, cluster_connected, uptime }` | Platform health check |
| `GET` | `/api/metrics` | — | `200 (text/plain)` | Prometheus-format metrics |
| `GET` | `/api/audit-log` | — | `200 [{ action, store_id, user_id, details, created_at }]` | Query audit trail |

### API Design Rationale

**Why 202 for create and delete?** These operations take 2-10 minutes (pulling images, waiting for pods, running setup). Returning 201 or 200 would imply the operation is complete. 202 says "I've accepted your request and I'm working on it." The client polls `GET /api/stores/:id` for status updates. This is the standard REST pattern for asynchronous operations.

**Why no WebSocket?** Polling every 3-5 seconds during provisioning is simple and sufficient. WebSockets add complexity (connection management, reconnection logic, state synchronization). The provisioning flow is minutes-long; the overhead of a few extra HTTP requests is negligible. WebSocket can be added later if real-time requirements grow.

**Why a separate `/retry` endpoint instead of re-POSTing to `/stores`?** Semantically different operations. POST to `/stores` is "create a new store." POST to `/stores/:id/retry` is "retry the provisioning of an existing store." The retry reuses the existing UUID, namespace, and potentially partially-completed Helm release (via `helm upgrade`).

### Request/Response Examples

**Create Store:**
```json
// POST /api/stores
// Request
{
  "name": "My Fashion Store",
  "type": "woocommerce",
  "user_id": "user-abc123"
}

// Response (202 Accepted)
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "My Fashion Store",
  "type": "woocommerce",
  "status": "pending",
  "namespace": "store-550e8400",
  "created_at": "2025-01-15T10:30:00Z"
}
```

**Get Store (Ready):**
```json
// GET /api/stores/550e8400-e29b-41d4-a716-446655440000
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "My Fashion Store",
  "type": "woocommerce",
  "status": "ready",
  "namespace": "store-550e8400",
  "store_url": "http://store-550e8400.127.0.0.1.nip.io",
  "admin_url": "http://store-550e8400.127.0.0.1.nip.io/wp-admin",
  "created_at": "2025-01-15T10:30:00Z",
  "provisioned_at": "2025-01-15T10:34:22Z",
  "retry_count": 0
}
```

---

## 7. Ingress Routing Strategy

### The Problem

Every provisioned store needs a unique, stable URL. We can't use path-based routing (`/store-1/`, `/store-2/`) because WordPress assumes it's at the root path. We need **hostname-based routing**.

### Local (Kind) — nip.io

[nip.io](https://nip.io) is a wildcard DNS service that maps any IP address embedded in a hostname back to that IP. No configuration required.

```
store-{uuid}.127.0.0.1.nip.io → resolves to 127.0.0.1
                                → Kind Ingress on port 80
                                → NGINX routes to WordPress Service
```

**Kind configuration requirement:** Kind doesn't expose ports by default. We need `extraPortMappings` in the Kind config to map container ports 80/443 to the host:

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  kubeadmConfigPatches:
  - |
    kind: InitConfiguration
    nodeRegistration:
      kubeletExtraArgs:
        node-labels: "ingress-ready=true"
  extraPortMappings:
  - containerPort: 80
    hostPort: 80
    protocol: TCP
  - containerPort: 443
    hostPort: 443
    protocol: TCP
```

**NGINX Ingress for Kind** uses a special manifest that runs as a DaemonSet with `hostNetwork: true` on nodes labeled `ingress-ready=true`.

### Production (k3s on VPS) — Real Domain

```
*.stores.example.com  →  A record → VPS IP
                      →  k3s NGINX Ingress
                      →  Routes to correct store Service
```

- Wildcard DNS (`*.stores.example.com`) configured once in domain registrar
- cert-manager deployed on k3s for automatic Let's Encrypt TLS certificates
- k3s ships with Traefik by default; we **disable Traefik** and install NGINX Ingress for consistency with local dev

### Ingress Resource Template (per store)

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: store-ingress
  namespace: store-{{ .Values.storeId }}
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: "50m"  # WordPress upload limit
spec:
  ingressClassName: nginx
  rules:
  - host: store-{{ .Values.storeId }}.{{ .Values.global.domain }}
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: wordpress-service
            port:
              number: 80
```

### Why Not Path-Based Routing?

WordPress hardcodes its site URL in the database. Running it under a subpath (`/store-123/`) requires constant URL rewriting and breaks many plugins. Host-based routing gives each store a clean root URL, which is how WordPress is designed to run.

---

## 8. Secret Management

### Principles
1. **No secrets in source code** — not in values files, not in Dockerfiles, not in scripts
2. **No secrets in Helm values files** — values files are committed to git
3. **Secrets generated at provisioning time** — unique per store
4. **Kubernetes Secrets as the source of truth** — encrypted at rest if etcd encryption is configured

### How Secrets Are Generated

In the WooCommerce Helm chart templates, secrets use the **lookup + generate** pattern:

```yaml
{{- $existingSecret := lookup "v1" "Secret" .Release.Namespace "mysql-credentials" -}}
apiVersion: v1
kind: Secret
metadata:
  name: mysql-credentials
type: Opaque
data:
  {{- if $existingSecret }}
  # Reuse existing secret (idempotent — helm upgrade won't regenerate passwords)
  mysql-root-password: {{ index $existingSecret.data "mysql-root-password" }}
  mysql-password: {{ index $existingSecret.data "mysql-password" }}
  {{- else }}
  # Generate new random passwords on first install
  mysql-root-password: {{ randAlphaNum 24 | b64enc }}
  mysql-password: {{ randAlphaNum 24 | b64enc }}
  {{- end }}
```

**Why this pattern?** Plain `randAlphaNum` regenerates on every `helm upgrade`, breaking the MySQL password. The `lookup` function checks if the Secret already exists in the cluster. If it does, it reuses the existing value. If not (first install), it generates a fresh password. This makes `helm upgrade` safe — it won't reset passwords.

### Secret Flow

1. `helm install` → Helm template renders → `randAlphaNum` generates passwords → Kubernetes Secret created
2. MySQL Deployment mounts Secret as environment variable → uses generated password
3. WordPress Deployment mounts same Secret → connects to MySQL with correct password
4. WooCommerce Setup Job reads credentials from Secret → configures WordPress
5. Setup Job generates WooCommerce API keys → stores in separate `woocommerce-api-keys` Secret
6. `helm upgrade` → `lookup` finds existing Secret → reuses passwords → no disruption

### Platform-Level Secrets

The platform API itself has minimal secrets:
- Kubernetes API access: handled automatically via in-cluster ServiceAccount (no token management needed)
- SQLite: no password (file-based, access controlled by filesystem permissions and namespace isolation)

---

## 9. Failure Modes and Recovery

| # | Failure Scenario | Detection Method | Impact | Recovery Strategy |
|---|-----------------|------------------|--------|-------------------|
| 1 | **Helm install fails** (invalid template, image pull error) | Helm exit code ≠ 0, stderr captured | Store stuck in PROVISIONING | Store marked FAILED with error message. User can retry via `/retry`. Retry runs `helm upgrade` which is idempotent. |
| 2 | **Helm install times out** (pods never become ready) | `--timeout 10m` flag on helm install | Store stuck in PROVISIONING | Same as #1. Timeout treated as failure. Helm release exists in pending state; upgrade can fix it. |
| 3 | **MySQL pod crashloops** | Readiness probe fails, K8s events show CrashLoopBackOff | WordPress can't connect to DB | Reconciler detects unhealthy pods. Store event logged. User sees "MySQL unhealthy" in dashboard. Usually caused by PVC issues or resource limits — error message guides fix. |
| 4 | **PVC not bound** (no StorageClass, disk full) | Pod stuck in Pending, PVC status is Pending | Store can't start | Event watcher captures PVC pending event. Dashboard shows "Storage not available." Requires cluster admin intervention. |
| 5 | **API process crashes during provisioning** | Process exits. PM2/K8s restarts it. | Store in PROVISIONING but no worker managing it | **Reconciliation loop on startup**: queries all stores with status PROVISIONING or DELETING, checks actual Helm/K8s state, resumes or retries operations. This is the core of crash recovery. |
| 6 | **Namespace stuck in Terminating** | Namespace status check during deletion | Store in DELETING state indefinitely | Reconciler detects stuck namespace. After configurable timeout, logs warning. Can be resolved by removing finalizers (manual or automated). |
| 7 | **WooCommerce Setup Job fails** | Job status check, Helm hook failure | Store has WordPress but WooCommerce not configured | Helm release fails (hook failure = release failure). Store marked FAILED. Retry re-runs the hook. |
| 8 | **Ingress controller not running** | Health check on Ingress controller pods | All stores unreachable via URL | Platform health check reports unhealthy Ingress. Dashboard shows warning. Stores are running internally but not accessible. |
| 9 | **Kind cluster deleted/recreated** | API can't connect to K8s API | All stores lost | Platform DB still has store records. Reconciler detects orphaned records (DB says READY, cluster says nothing exists). Marks stores as FAILED. User can delete and recreate. |
| 10 | **Duplicate create request** (user double-clicks) | Same store name + user_id within time window | Could create duplicate stores | API enforces: one PENDING/PROVISIONING store per name per user. Second request returns existing store (idempotent). |

### The Reconciliation Loop

This is the most critical component for reliability. It runs on a configurable interval (default: 30 seconds).

```
On each tick:
  1. Query stores WHERE status IN ('provisioning', 'deleting', 'ready')
  2. For each store:
     a. Check Helm release status (helm status store-{uuid})
     b. Check pod health (kubectl get pods -n store-{uuid})
     c. Compare desired state (DB) vs actual state (cluster)
     d. Take corrective action:
        - DB=provisioning, Helm=deployed, pods=ready → Update DB to READY
        - DB=provisioning, Helm=failed → Update DB to FAILED, record error
        - DB=provisioning, no Helm release → Retry helm install
        - DB=deleting, namespace exists → Retry namespace deletion
        - DB=deleting, namespace gone → Update DB to DELETED
        - DB=ready, pods unhealthy → Log warning event, keep status READY
          (transient issues shouldn't flip status; only user action changes it)
```

**Why not Kubernetes-native CRDs and operators?** A custom operator (using operator-sdk or kubebuilder) would be the "Kubernetes way" but adds massive complexity:
- Requires Go development
- CRD schema design and versioning
- Operator lifecycle management
- Overkill for this scope

The API-with-reconciliation-loop is the controller pattern without the ceremony. It achieves the same crash-recovery and self-healing properties, implemented in the same language as the rest of the platform.

---

## 10. Local vs. Production — Configuration Differences

| Aspect | Local (Kind) | Production (k3s VPS) | Helm Value |
|--------|-------------|----------------------|------------|
| **Cluster type** | Kind (K8s in Docker) | k3s (lightweight K8s) | N/A (infra) |
| **Ingress domain** | `127.0.0.1.nip.io` | `stores.yourdomain.com` | `global.domain` |
| **TLS** | Disabled (HTTP only) | Let's Encrypt via cert-manager | `global.tls.enabled` |
| **StorageClass** | `standard` | `local-path` | `global.storageClass` |
| **Image pull policy** | `IfNotPresent` (pre-loaded) | `Always` | `*.image.pullPolicy` |
| **WordPress replicas** | 1 | 1-3 (configurable) | `wordpress.replicaCount` |
| **MySQL resource requests** | 128Mi RAM, 100m CPU | 512Mi RAM, 250m CPU | `mysql.resources.*` |
| **WordPress resource requests** | 256Mi RAM, 200m CPU | 512Mi RAM, 500m CPU | `wordpress.resources.*` |
| **ResourceQuota (per namespace)** | 1Gi RAM, 1 CPU total | 4Gi RAM, 2 CPU total | `quota.memory`, `quota.cpu` |
| **Max stores per user** | 3 | 10 | `platform.maxStoresPerUser` |
| **Provisioning timeout** | 10m | 15m | `platform.provisioningTimeout` |
| **Reconciliation interval** | 30s | 30s | `platform.reconciliationInterval` |
| **NGINX Ingress install method** | Kind-specific manifest | Helm chart | N/A (setup script) |
| **Container registry** | Local (kind load) | Docker Hub / private registry | `*.image.repository` |
| **HPA** | Disabled | Enabled for WordPress | `wordpress.autoscaling.enabled` |
| **cert-manager** | Not installed | Installed | N/A (setup script) |

**Key insight:** The same Helm charts, same container images, same application code. Only the values file changes. This is the power of Helm's parameterization — environment differences are captured entirely in values files, not in code or templates.

---

## 11. Observability Architecture

### Store-Level Events

Every significant action during provisioning generates an event stored in `store_events` and displayed in the dashboard:

```
[10:30:01] INFO     platform    Store creation requested
[10:30:02] INFO     platform    Provisioning started
[10:30:03] INFO     helm        Helm install initiated for release store-550e8400
[10:30:15] INFO     kubernetes  Namespace store-550e8400 created
[10:30:20] INFO     kubernetes  MySQL pod scheduled
[10:30:35] INFO     kubernetes  MySQL pod running, readiness probe passing
[10:30:40] INFO     kubernetes  WordPress pod scheduled
[10:31:10] INFO     kubernetes  WordPress pod running
[10:31:15] INFO     helm        Post-install hook running: WooCommerce setup
[10:32:00] INFO     helm        WooCommerce setup complete
[10:32:01] INFO     platform    Store ready at http://store-550e8400.127.0.0.1.nip.io
```

### Provisioning Metrics (Prometheus Format)

```
# HELP stores_total Total number of stores by status
# TYPE stores_total gauge
stores_total{status="ready"} 5
stores_total{status="provisioning"} 1
stores_total{status="failed"} 0

# HELP store_provisioning_duration_seconds Time to provision a store
# TYPE store_provisioning_duration_seconds histogram
store_provisioning_duration_seconds_bucket{type="woocommerce",le="60"} 0
store_provisioning_duration_seconds_bucket{type="woocommerce",le="120"} 3
store_provisioning_duration_seconds_bucket{type="woocommerce",le="300"} 8

# HELP store_operations_total Total store operations by type
# TYPE store_operations_total counter
store_operations_total{operation="create"} 12
store_operations_total{operation="delete"} 7
store_operations_total{operation="retry"} 2
```

### Health Check

```json
// GET /api/health
{
  "status": "healthy",
  "cluster_connected": true,
  "cluster_version": "v1.29.0",
  "ingress_controller": "running",
  "database": "connected",
  "uptime_seconds": 86400,
  "stores": {
    "total": 6,
    "ready": 5,
    "provisioning": 1,
    "failed": 0
  }
}
```

---

## 12. Security Architecture

### RBAC — Least Privilege

**Platform API ServiceAccount** needs cluster-wide permissions because it creates namespaces:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: platform-cluster-role
rules:
  # Namespace management (create/delete store namespaces)
  - apiGroups: [""]
    resources: ["namespaces"]
    verbs: ["create", "get", "list", "delete"]
  # Pod monitoring (readiness checks across namespaces)
  - apiGroups: [""]
    resources: ["pods", "events"]
    verbs: ["get", "list", "watch"]
  # Service/Ingress monitoring
  - apiGroups: [""]
    resources: ["services"]
    verbs: ["get", "list"]
  - apiGroups: ["networking.k8s.io"]
    resources: ["ingresses"]
    verbs: ["get", "list"]
  # Secret reading (WooCommerce API keys)
  - apiGroups: [""]
    resources: ["secrets"]
    verbs: ["get", "list"]
  # PVC monitoring
  - apiGroups: [""]
    resources: ["persistentvolumeclaims"]
    verbs: ["get", "list"]
  # Helm needs these to manage releases
  - apiGroups: [""]
    resources: ["configmaps", "secrets"]
    verbs: ["create", "get", "list", "update", "delete"]
  - apiGroups: ["apps"]
    resources: ["deployments"]
    verbs: ["create", "get", "list", "update", "delete"]
  - apiGroups: ["batch"]
    resources: ["jobs"]
    verbs: ["create", "get", "list", "delete"]
  - apiGroups: ["networking.k8s.io"]
    resources: ["ingresses", "networkpolicies"]
    verbs: ["create", "get", "list", "update", "delete"]
  - apiGroups: [""]
    resources: ["resourcequotas", "limitranges", "serviceaccounts"]
    verbs: ["create", "get", "list", "update", "delete"]
  - apiGroups: ["rbac.authorization.k8s.io"]
    resources: ["roles", "rolebindings"]
    verbs: ["create", "get", "list", "update", "delete"]
```

**Why so many permissions?** The platform API is essentially a Kubernetes controller. It needs to create and manage resources across multiple namespaces. Each permission is justified:
- Namespaces: create/delete store namespaces
- Pods/Events: monitor provisioning progress
- Secrets: read WooCommerce API keys generated by setup Job
- Deployments, Services, etc.: Helm creates these when installing store charts

**Store pods ServiceAccount** gets minimal permissions:

```yaml
rules:
  # WordPress/MySQL don't need Kubernetes API access
  # Empty rules = no permissions
  []
```

Store pods have no reason to call the Kubernetes API. An empty ClusterRole means even if the container is compromised, the attacker can't interact with the cluster.

### Non-Root Containers

All containers run as non-root:

```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  runAsGroup: 1000
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true  # Where possible (MySQL needs writable data dir)
  capabilities:
    drop: ["ALL"]
```

**WordPress caveat:** The official WordPress image runs as `www-data` (UID 33). We set `runAsUser: 33` and ensure the PVC is writable by this user. MySQL uses UID 999. Both need writable data directories, so `readOnlyRootFilesystem` applies only to certain paths via `emptyDir` mounts for `/tmp`.

### Network Policies

See Section 4 for the full list. The key principle: **default deny, explicit allow**. Every namespace starts with zero connectivity and we add only what's needed.

---

## 13. Horizontal Scaling Plan

### What's Implemented

1. **WordPress HPA** (HorizontalPodAutoscaler):
   ```yaml
   apiVersion: autoscaling/v2
   kind: HorizontalPodAutoscaler
   metadata:
     name: wordpress-hpa
   spec:
     scaleTargetRef:
       apiVersion: apps/v1
       kind: Deployment
       name: wordpress
     minReplicas: 1
     maxReplicas: 3
     metrics:
     - type: Resource
       resource:
         name: cpu
         target:
           type: Utilization
           averageUtilization: 70
   ```
   - Enabled via `wordpress.autoscaling.enabled=true` in values-prod.yaml
   - WordPress is stateless (session state in DB), so horizontal scaling is safe
   - MySQL stays single-instance (primary-replica is out of scope)

2. **Pod Anti-Affinity** (in production, with multiple nodes):
   ```yaml
   affinity:
     podAntiAffinity:
       preferredDuringSchedulingIgnoredDuringExecution:
       - weight: 100
         podAffinityTerm:
           labelSelector:
             matchLabels:
               app: wordpress
               store-id: {{ .Values.storeId }}
           topologyKey: kubernetes.io/hostname
   ```

3. **Resource Requests** on every container — enables the Kubernetes scheduler to make informed bin-packing decisions and is a prerequisite for cluster autoscaler.

4. **Helm `replicaCount` parameter** — platform Deployment and WordPress Deployment both accept configurable replica counts.

### What's Documented (Scaling Path)

| Component | Current | Scaling Path |
|-----------|---------|-------------|
| Platform API | 1 replica, SQLite | Migrate to PostgreSQL → multiple API replicas behind Service |
| Dashboard | 1 replica, static files | Already stateless → increase replicaCount |
| WordPress (per store) | 1-3 via HPA | Already implemented |
| MySQL (per store) | 1 replica | Add read replicas via MySQL InnoDB Cluster (operator) |
| Cluster nodes | 1 (Kind) / 1 (k3s) | Add worker nodes → pods auto-schedule to new nodes |
| Ingress | 1 NGINX replica | NGINX Ingress supports multiple replicas natively |

---

## 14. Helm Upgrade / Rollback Story

### Upgrade Flow

The API can trigger a Helm upgrade on any store:

```bash
helm upgrade store-{uuid} ./charts/woocommerce-store \
  --namespace store-{uuid} \
  --values values-local.yaml \
  --set wordpress.image.tag=6.5 \
  --set wordpress.resources.requests.memory=512Mi
```

**What can be upgraded?**
- WordPress version (image tag)
- Resource limits (more/less memory/CPU)
- Replica count
- WooCommerce configuration
- Ingress annotations (e.g., adding rate limiting)

### Rollback Flow

```bash
helm rollback store-{uuid} 1  # Roll back to revision 1
```

**What Helm rollback does:**
1. Retrieves the manifest from revision 1
2. Applies it to the cluster (like `kubectl apply`)
3. Kubernetes performs rolling update to match old spec
4. Creates a new revision (revision 3 = copy of revision 1)

**Limitations of rollback:**
- Database schema changes are NOT rolled back (WordPress DB migrations are one-way)
- PVC data is NOT rolled back (uploaded files stay)
- This is standard Kubernetes behavior — Helm manages K8s resources, not application state

### History

```bash
helm history store-{uuid}
REVISION  STATUS      DESCRIPTION
1         superseded  Install complete
2         deployed    Upgrade complete
```

Each store's Helm history is visible in the dashboard under the store detail view.
