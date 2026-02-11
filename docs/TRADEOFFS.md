# Technical Tradeoffs & Decision Rationale

Every architectural decision in this document is one I can defend in an interview. For each decision, I explain: what I chose, what I rejected, and **why** — including the specific constraints that tipped the balance.

---

## 1. Why Kind (Not Minikube, Not k3d)

### Decision: Kind

### Alternatives Considered

| Tool | How It Works | Pros | Cons |
|------|-------------|------|------|
| **Kind** | Runs K8s nodes as Docker containers | Lightweight, fast startup (~30s), used by K8s SIG for CI testing, multi-node support, no VM overhead | Requires Docker, no built-in GUI dashboard, some networking quirks (needs extraPortMappings for Ingress) |
| **Minikube** | Runs K8s in a VM (or Docker with `--driver=docker`) | Built-in dashboard, add-on ecosystem (metrics-server, ingress with one command), most popular for learning | VM driver is slow and heavy, Docker driver has similar limitations to Kind but more opinionated, add-ons abstract away what we want to learn |
| **k3d** | Runs k3s inside Docker containers | Extremely fast, k3s-compatible (matches our prod target), built-in Traefik, registry support | Less mainstream than Kind, Traefik default conflicts with our NGINX Ingress choice, some K8s API differences from full K8s |

### Why Kind Wins

1. **Assignment mandates Kind** — but that's not a cop-out answer. Kind is a genuinely good choice because:

2. **Full Kubernetes conformance**: Kind runs a complete K8s API. k3d runs k3s which intentionally removes some APIs (e.g., cloud provider integrations, legacy APIs). When we say "runs on Kind AND k3s," we're testing against the full API surface locally and the subset in prod. This is safer than the reverse (testing against the subset locally and hoping the full API in prod works).

3. **Docker-in-Docker simplicity**: Our dev machine already has Docker (needed to build images). Kind uses Docker as both its runtime AND its deployment target. No additional hypervisor (VirtualBox, HyperKit) or separate container runtime needed.

4. **Kubernetes SIG endorsement**: Kind is maintained by `kubernetes-sigs`, the official Kubernetes community special interest groups. It's what the Kubernetes project itself uses for E2E testing. If it's good enough for testing Kubernetes, it's good enough for testing our platform.

5. **Image pre-loading**: `kind load docker-image` injects locally-built images directly into the Kind node's containerd cache. No registry needed. This makes the dev loop fast: `docker build → kind load → helm upgrade`. Minikube supports this too (`minikube image load`), but k3d requires a local registry or `k3d image import` which is slightly more complex.

6. **Multi-node testing**: Kind supports multi-node clusters (`kind create cluster --config` with multiple workers). We use single-node for development, but can test pod anti-affinity and node distribution by adding workers. Minikube's multi-node is experimental; k3d handles this well too.

### The Kind Ingress Gotcha

Kind's biggest pain point is exposing Ingress. Unlike Minikube (which has `minikube tunnel` or `minikube service`), Kind requires explicit port mappings in the cluster config and a Kind-specific NGINX Ingress manifest. This is more configuration, but it's transparent — we see exactly what's happening, which is valuable for learning and debugging.

### If Asked: "Why Not k3d Since Your Prod Is k3s?"

This is a smart question. k3d runs k3s in Docker, so local and prod would use the same K8s distribution. However:
- Kind tests against full K8s, which is a superset of k3s. If it works on Kind, it works on k3s (but not necessarily vice versa).
- Kind's conformance testing gives us higher confidence.
- The Helm charts are the compatibility layer — same charts, different values. The K8s distribution shouldn't matter if we use standard APIs (which we do).

---

## 2. Why Node.js + Express for the Backend (Not Go, Not Python)

### Decision: Node.js + Express + TypeScript

### Alternatives Considered

| Language/Framework | Pros | Cons |
|-------------------|------|------|
| **Node.js + Express** | Fast development, excellent TypeScript support, large ecosystem, `@kubernetes/client-node` library, async I/O model fits our workload (lots of waiting for pods) | Single-threaded (but we're not CPU-bound), `child_process` for Helm execution feels clunky |
| **Go + Gin/Echo** | Native K8s ecosystem language, `client-go` is the gold standard, compiled binary (no node_modules), excellent concurrency | Slower development cycle, more boilerplate, overkill for this scope, team (me) is more productive in TypeScript |
| **Python + FastAPI** | Rapid prototyping, clean syntax, good `kubernetes` client library | Runtime type safety requires extra effort, dependency management (pip/venv) less reliable than npm, FastAPI is async but Python's GIL limits true concurrency |

### Why Node.js Wins for This Project

1. **Async-first architecture**: Our API spends 95% of its time waiting — waiting for Helm to finish, waiting for pods to become ready, waiting for the setup Job to complete. Node.js's event loop is designed exactly for this I/O-bound workload. We can manage multiple concurrent provisioning operations without threads.

2. **TypeScript type safety**: With `strict: true`, TypeScript catches entire categories of bugs at compile time. The Kubernetes client library (`@kubernetes/client-node`) has full TypeScript definitions, so K8s API calls are type-checked. Go would give us similar type safety, but TypeScript is familiar territory.

3. **Shared language with frontend**: The dashboard is React + TypeScript. Sharing the language between frontend and backend means shared types (e.g., `Store` interface used in both API responses and dashboard state), shared tooling (ESLint, Prettier, tsconfig), and a single mental model.

4. **`child_process` for Helm is actually fine**: Yes, we're shelling out to `helm` CLI. This seems inelegant, but:
   - The Helm team doesn't maintain a Node.js SDK (Helm is written in Go)
   - Even in Go, many platforms use the Helm CLI rather than importing Helm as a library (library API is unstable and poorly documented)
   - `child_process.execFile` with proper error handling is a well-established pattern
   - We capture stdout, stderr, and exit codes — full observability

5. **Development speed**: This is an internship assignment with a deadline. Node.js + Express lets me build a working platform faster than Go. The performance difference is irrelevant — we're not handling thousands of requests per second; we're managing a handful of stores.

### If Asked: "Go Is the Kubernetes-Native Language. Why Not Use It?"

Go is the right choice for production Kubernetes operators at scale. For this project:
- We're not building a CRD operator (which would require `controller-runtime` / Go)
- We're building an API server that orchestrates Helm — language doesn't matter much
- Go's explicit error handling (`if err != nil`) adds verbosity without proportional benefit for our scope
- If this were a team project or a long-lived production system, I would choose Go

---

## 3. Why Namespace-Per-Store (Not Label Isolation, Not Virtual Clusters)

### Decision: One Kubernetes namespace per store

### Alternatives Considered

| Isolation Model | Mechanism | Pros | Cons |
|----------------|-----------|------|------|
| **Namespace-per-store** | Each store gets `store-{uuid}` namespace | Hard security boundary, ResourceQuota/LimitRange/NetworkPolicy/RBAC all namespace-scoped, clean cascading delete | More namespaces = more K8s API objects, namespace creation/deletion adds latency |
| **Label isolation** | All stores in one namespace, differentiated by labels | Fewer namespaces, simpler management | No resource quotas per store (quotas are per-namespace), no NetworkPolicy isolation between stores, RBAC can't scope to labels, deletion requires careful label-based filtering instead of cascade |
| **Virtual clusters** (vcluster) | Full virtual K8s cluster per store | Maximum isolation | Extreme overhead (each vcluster runs its own API server), overkill for this use case |

### Why Namespace-Per-Store Is the Only Correct Choice

This isn't even close. Let me walk through why label isolation fails for every "stand out" requirement:

**1. ResourceQuota**: Kubernetes ResourceQuota is namespace-scoped. Period. There is no way to enforce "this store can use at most 2 CPU and 2Gi RAM" with labels. Without namespaces, one store can consume all cluster resources, starving others. This is a hard constraint, not a preference.

**2. NetworkPolicy**: NetworkPolicies can select pods by labels, but inter-store isolation in a shared namespace requires manually maintaining label selectors for every store. With namespaces, it's trivial: default-deny in each namespace, allow only intra-namespace traffic. New stores get isolation automatically without updating existing policies.

**3. RBAC**: Kubernetes Roles are namespace-scoped. A Role in namespace A cannot access resources in namespace B. With label isolation in a shared namespace, any ServiceAccount can access any store's Secrets (including database passwords). This is a security violation.

**4. Clean teardown**: `kubectl delete namespace store-{uuid}` cascades to every resource in that namespace — Deployments, Pods, Services, Secrets, PVCs, ConfigMaps, Jobs, Ingresses, RBAC, NetworkPolicies. One command, guaranteed clean. With label isolation, you'd need: `kubectl delete all,secret,configmap,pvc,ingress,job -l store-id=abc123` — and hope you didn't miss a resource type.

**5. Helm release isolation**: Each Helm release in its own namespace means `helm list -n store-{uuid}` shows exactly one release. Release names don't need to be globally unique, just unique per namespace.

### Performance Concern: "Too Many Namespaces?"

Kubernetes handles hundreds of namespaces easily. The K8s API server is designed for this. Google's Borg (K8s's predecessor) managed millions of containers. A few dozen namespaces is nothing.

The actual limit is etcd storage (all namespace metadata lives in etcd), but each namespace is ~1KB. You'd need tens of thousands of namespaces before this matters.

### If Asked: "What About Soft Multi-Tenancy?"

Namespaces provide soft multi-tenancy (isolation within a shared cluster). Hard multi-tenancy (separate clusters per tenant) is unnecessary here because:
- We control all the workloads (only WooCommerce/MedusaJS, not arbitrary user code)
- Stores don't need to run untrusted code
- NetworkPolicies + RBAC + ResourceQuota give sufficient isolation for ecommerce stores

---

## 4. Why WooCommerce First (Not MedusaJS)

### Decision: Fully implement WooCommerce, stub MedusaJS

### Rationale

| Factor | WooCommerce | MedusaJS |
|--------|-------------|----------|
| **Market share** | ~38% of all ecommerce sites globally | <0.1% (emerging) |
| **Docker image maturity** | Official `wordpress` image with 1B+ pulls, battle-tested | Community images, less standardized |
| **Provisioning complexity** | WordPress + MySQL + WooCommerce setup = more K8s resources to demonstrate | Node.js + PostgreSQL = simpler stack |
| **REST API for orders** | Built-in WooCommerce REST API (v3), well-documented | Built-in REST API, also well-documented |
| **Plugin activation required** | Yes — requires post-install setup Job (demonstrates Helm hooks, K8s Jobs) | No — headless by design, simpler setup |
| **Database** | MySQL | PostgreSQL |

### Why Harder-First Is the Right Strategy

WooCommerce provisioning is **more complex** than MedusaJS:
- Two containers (WordPress + MySQL) vs. one (MedusaJS + PostgreSQL is also two, but MedusaJS's setup is simpler)
- Requires a post-install setup Job (WP-CLI to activate WooCommerce, create products, enable payments)
- WordPress's `wp-config.php` generation via environment variables
- WordPress image needs non-root user configuration (www-data, UID 33)
- WooCommerce REST API key generation requires WordPress to be running first

By starting with the harder provisioning story, we:
1. **Prove the architecture handles complexity** — if WooCommerce works, MedusaJS is straightforward
2. **Demonstrate more K8s concepts** — Jobs, Helm hooks, init containers, multi-container coordination
3. **Build reusable infrastructure** — the setup Job pattern, secret generation pattern, and ingress routing all transfer to MedusaJS

### MedusaJS Stub Design

The stub is not empty. It includes:
- `Chart.yaml` with correct metadata
- `values.yaml` with the same interface as the WooCommerce chart (storeId, storeName, userId, global.domain, etc.)
- `_helpers.tpl` with the same helper functions
- `NOTES.txt` explaining it's pending implementation

This means the platform API already has the code path for `type: 'medusa'` — it just picks a different chart directory. Adding MedusaJS is purely a Helm chart implementation task, no API changes needed.

### If Asked: "How Long to Add MedusaJS?"

Given the existing architecture:
1. Create `Dockerfile` for MedusaJS (extend official Node.js image, install Medusa) — 2 hours
2. Create `medusa-store` Helm chart templates (copy WooCommerce, replace MySQL with PostgreSQL, replace WordPress with MedusaJS) — 4 hours
3. Create MedusaJS setup job (seed data, create admin user) — 2 hours
4. Test end-to-end — 2 hours

Roughly one working day, because the architecture is designed for store type extensibility.

---

## 5. Idempotency Strategy — Design Choices

### The Problem

Provisioning can fail at any point: network timeout, image pull failure, OOM kill, API process crash, user closes laptop. When the user (or the reconciler) retries, the system must not create duplicate stores, corrupt existing data, or leave orphaned resources.

### Decision: Database + Helm + Controller Pattern

Three layers of idempotency:

### Layer 1: API Level — UUID Deduplication

```
POST /api/stores { name: "My Store", type: "woocommerce", user_id: "user-1" }
```

The API generates a UUID v4 for every new store. The UUID is the primary key. If the same user submits the same store name while one is already PENDING/PROVISIONING, the API returns the existing store (HTTP 200) instead of creating a new one. This handles double-clicks and network retries.

**Why not client-generated UUIDs (idempotency keys)?** Client-generated IDs are standard for payment APIs (Stripe uses this), but they add complexity to the dashboard. For our scope, server-side dedup by name+user+status is simpler and sufficient. If this were a public API, I'd add an `Idempotency-Key` header.

### Layer 2: Helm Level — Release Name as Primary Key

Each Helm release is named `store-{uuid}`. Helm enforces uniqueness per namespace.

- `helm install store-abc123 ...` — if release `store-abc123` doesn't exist, creates it
- `helm install store-abc123 ...` — if release exists, **fails with "already exists"**
- `helm upgrade store-abc123 ...` — if release exists, updates it in place

Our retry flow uses `helm upgrade --install` (install-or-upgrade), which is inherently idempotent:
- First call: installs
- Subsequent calls: upgrades (which is a no-op if nothing changed)

### Layer 3: Reconciliation Loop — Convergence

The reconciler runs every 30 seconds and compares DB state to cluster state:

```
IF db.status == PROVISIONING AND helm.status == deployed AND pods.healthy:
    db.status = READY    # Converge DB to match reality
ELIF db.status == PROVISIONING AND helm.status == failed:
    db.status = FAILED   # Converge DB to match reality
ELIF db.status == PROVISIONING AND helm.release == null:
    helm.install(...)    # Converge reality to match DB
```

This is the Kubernetes controller pattern. Even if the API crashes during provisioning:
1. The Helm install may have completed (pods running, but DB not updated)
2. On restart, the reconciler detects this and updates the DB
3. No duplicate install, no orphaned resources

### Secret Idempotency: Helm `lookup` Pattern

See ARCHITECTURE.md Section 8. The `lookup` function in Helm templates checks if a Secret exists before generating a new one. This prevents password regeneration on `helm upgrade`.

### What I Rejected

**Event sourcing**: Store every state change as an immutable event, derive current state by replaying events. This is academically elegant but overkill for 10 stores. The audit log gives us event history without the complexity of event replay.

**Distributed locks (Redis/etcd)**: Locking the provisioning operation to prevent concurrent attempts. Unnecessary because: (a) single API instance, (b) SQLite serializes writes, (c) Helm itself rejects duplicate installs. Adding Redis for locking would be complexity without benefit.

**Two-phase commit**: Coordinating between the DB write and the Helm install atomically. Impractical because Helm install takes minutes. Instead, we use the **saga pattern**: write PENDING to DB, attempt Helm install, update DB to READY or FAILED. The reconciler acts as the compensating mechanism.

---

## 6. Storage Class Decisions

### Decision: Use Default StorageClass, Configure via Helm Values

| Environment | StorageClass | Provisioner | Reclaim Policy | Why |
|-------------|-------------|-------------|----------------|-----|
| Local (Kind) | `standard` | `rancher.io/local-path` | Delete | Kind's built-in provisioner. Creates directories on the Kind Docker container's filesystem. Simple, works out of the box. |
| Prod (k3s) | `local-path` | `rancher.io/local-path` | Delete | k3s ships with local-path-provisioner. For a single-node VPS, local storage is appropriate. For multi-node, would use Longhorn. |

### Why Not Longhorn for Everything?

Longhorn is a distributed storage system for Kubernetes. It replicates data across nodes, provides snapshots, and supports ReadWriteMany. It's excellent for production multi-node clusters.

For our use case:
- **Local (Kind)**: Single node. Distributed storage on one node is pointless overhead.
- **Prod (k3s VPS)**: Typically single node for an assignment. Longhorn adds ~500MB RAM overhead for its controller, replica, and engine components. On a budget VPS (2-4GB RAM), this is significant.

**When Longhorn makes sense:** If the assignment scaled to a multi-node k3s cluster where stores need to survive node failures, Longhorn would provide data replication. This is documented in the scaling plan.

### Reclaim Policy: Delete (Not Retain)

When a PVC is deleted (via namespace deletion during store teardown), the underlying storage is automatically freed. We use `Delete` because:
- Store deletion should be complete — no orphaned data
- Retaining storage after deletion would require a separate garbage collection process
- If data recovery is needed, backups should be implemented separately (not via reclaim policy)

**If asked about data loss:** "The platform explicitly warns users before deletion. The audit log records who deleted what and when. For production, I'd add a backup strategy (e.g., VolumeSnapshot before deletion), but for the assignment scope, clean teardown is the priority."

### PVC Sizing

| PVC | Size | Rationale |
|-----|------|-----------|
| MySQL data | 5Gi | WordPress database for a small store. 5Gi handles thousands of products and orders. Generous to avoid resize operations. |
| WordPress data | 2Gi | wp-content directory (uploads, plugins). WooCommerce is pre-installed in the image, so plugins are minimal. |
| Platform SQLite | 1Gi | Platform database for store registry, audit log, events. 1Gi holds millions of rows. |

**Why not dynamic sizing?** PVC resize (volume expansion) requires the StorageClass to have `allowVolumeExpansion: true` and a CSI driver that supports it. Kind's local-path provisioner doesn't support expansion. Fixed generous sizes are simpler and predictable.

---

## 7. Ingress Controller Choice: NGINX (Not Traefik, Not HAProxy)

### Decision: NGINX Ingress Controller

| Controller | Pros | Cons |
|-----------|------|------|
| **NGINX Ingress** | Most widely deployed K8s Ingress, extensive documentation, stable release cycle, battle-tested at scale, Kind has first-class support | Configuration via annotations can be verbose |
| **Traefik** | Built into k3s by default, auto-discovery of services, middleware chain, modern architecture | Different configuration model (IngressRoute CRD vs standard Ingress resource), using it in Kind requires separate installation |
| **HAProxy** | High performance, detailed stats | Less K8s-native, smaller community |

### Why NGINX Wins

1. **Consistency across environments**: k3s ships with Traefik, but Kind doesn't. If we used Traefik, we'd need to install it on Kind. If we use NGINX, we install it on both Kind and k3s (after disabling Traefik on k3s with `--disable=traefik`). Same controller, same behavior, same debugging experience.

2. **Standard Ingress resource**: NGINX uses the standard `networking.k8s.io/v1 Ingress` resource. Traefik v2 introduced `IngressRoute` CRDs which are non-standard. Using standard resources means our Helm charts work with any Ingress controller that supports the Ingress spec — we're not locked in.

3. **Kind-optimized deployment**: The NGINX project maintains a [Kind-specific deployment manifest](https://kind.sigs.k8s.io/docs/user/ingress/#ingress-nginx) that handles the Kind networking quirks (hostNetwork, nodeSelector for `ingress-ready=true` label).

4. **Proven at scale**: NGINX Ingress handles millions of requests/second at companies like GitLab, Datadog, and Salesforce. Not that our assignment needs this, but it means every configuration option is well-documented and edge cases are covered.

### Traefik Coexistence on k3s

When deploying to k3s, we must disable the built-in Traefik:

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="--disable=traefik" sh -
```

Then install NGINX Ingress via Helm:

```bash
helm install ingress-nginx ingress-nginx/ingress-nginx \
  --namespace ingress-nginx --create-namespace
```

**Why not just use Traefik on k3s?** Because then we'd have different Ingress controllers in local and prod, with different annotation APIs, different debugging tools, and different behavior. One of the core requirements is that the same Helm charts work across environments. Same Ingress controller is part of that promise.

---

## 8. SQLite vs PostgreSQL for Platform State

### Decision: SQLite with PVC

### Why SQLite

| Factor | SQLite | PostgreSQL |
|--------|--------|------------|
| **Deployment complexity** | Zero — embedded in API process | Requires separate Deployment, Service, PVC, Secret, health checks |
| **Operational overhead** | None — no connection pool, no vacuum, no replication config | Monitoring, backups, connection pool tuning, version upgrades |
| **ACID compliance** | Full (WAL mode for concurrent reads) | Full |
| **Performance** | ~50K inserts/second, ~500K reads/second | Similar, but with network overhead |
| **Horizontal scaling** | Single writer limitation | Multiple writers via connection pool |
| **Persistence in K8s** | File on PVC | Process with PVC for data directory |

**The deciding factor:** The platform API is a **single instance**. There is no horizontal scaling of the API in the current scope. SQLite's single-writer limitation is irrelevant when there's only one writer.

Adding PostgreSQL would mean:
- One more Deployment to manage in the platform namespace
- One more PVC for PostgreSQL data
- One more Secret for PostgreSQL credentials
- One more Service for PostgreSQL networking
- Health checks and readiness probes for PostgreSQL
- Connection pool configuration in the API
- Migration tooling for schema changes

All of this complexity for zero benefit, since we have one API instance.

### Migration Path to PostgreSQL

If we needed multiple API replicas (horizontal scaling), the migration path is:
1. The data access layer uses a **repository pattern** (interface + implementation)
2. `SqliteStoreRepository` implements `StoreRepository` interface
3. Create `PostgresStoreRepository` implementing the same interface
4. Swap the implementation via configuration
5. Write a data migration script (SQLite → PostgreSQL)

This is documented, not implemented. YAGNI.

### Why Not "Just Use PostgreSQL From the Start?"

"But PostgreSQL isn't that hard to set up" — true. But every component we add is a component that can fail. In an interview demo, if PostgreSQL fails to start due to a PVC issue, the entire platform is down. With SQLite, the platform starts even if the cluster has storage problems (SQLite can use an emptyDir if the PVC isn't ready, though we lose persistence). Fewer moving parts = more reliable demo.

---

## 9. Polling vs WebSocket for Dashboard Status Updates

### Decision: HTTP Polling

| Approach | Pros | Cons |
|----------|------|------|
| **HTTP polling** (3-5 second interval) | Simple to implement, works through all proxies/firewalls, no persistent connection management, automatic retry (just make another request), easy to debug | Slightly higher bandwidth usage, not truly real-time (3-5s delay) |
| **WebSocket** | True real-time updates, lower bandwidth after connection established | Connection management (reconnection on disconnect, heartbeats), state synchronization complexity, some proxies interfere with WebSocket upgrades, more complex testing |
| **Server-Sent Events (SSE)** | Simpler than WebSocket (one-way), built on HTTP, automatic reconnection | One-way only (server → client), limited browser connection pool (6 per domain) |

### Why Polling Wins

1. **Provisioning takes minutes**: The difference between "status updates every 3 seconds" (polling) and "instant" (WebSocket) is irrelevant when the user is waiting 3-5 minutes for pods to start. The user experience is identical.

2. **Simpler failure mode**: If the API restarts during polling, the next poll just fails and the next one succeeds. With WebSocket, the client needs to detect disconnect, reconnect, re-authenticate, and re-synchronize state. This reconnection logic is more code than the entire polling implementation.

3. **Stateless API**: Polling keeps the API stateless (each request is independent). WebSocket requires the API to maintain connection state, which complicates horizontal scaling (sticky sessions or shared state). Even though we're single-instance now, I'd rather not build architectural debt.

4. **Debugging**: `curl http://api:3001/api/stores/abc123` shows you exactly what the dashboard sees. WebSocket debugging requires tools like `wscat` or browser DevTools → Network → WS tab.

### Polling Strategy

```
if (store.status === 'provisioning' || store.status === 'deleting') {
    pollInterval = 3000;   // 3 seconds during active operations
} else {
    pollInterval = 30000;  // 30 seconds when stable
}
```

Adaptive polling: aggressive during provisioning (user is watching), relaxed when stable (save resources).

---

## 10. Custom WordPress Image vs Runtime Plugin Install

### Decision: Custom Docker Image with WooCommerce Pre-Baked

### Alternatives

| Approach | Pros | Cons |
|----------|------|------|
| **Custom image** (WooCommerce files pre-copied) | Deterministic builds, faster provisioning, immutable infrastructure, version-locked | Need to maintain Dockerfile, rebuild on WooCommerce version bump |
| **Runtime install** (download WooCommerce on container start) | No custom image needed, always latest version | Non-deterministic (network-dependent), slow provisioning (download each time), what if wordpress.org is down? |
| **Init container** (downloads plugin before WordPress starts) | Separates concerns | Same network dependency issue, adds container to every store |

### Why Custom Image (Build-Time Download)

The setup job image (`store-woo-setup`) downloads WordPress core and WooCommerce **during Docker build**, not at runtime:

```dockerfile
FROM wordpress:cli-2.9-php8.2

# Download WordPress core at build time
RUN wp core download --version=6.4 --path=/opt/wordpress --allow-root

# Download WooCommerce plugin at build time
RUN curl -fsSL -o /tmp/woocommerce.zip \
      https://downloads.wordpress.org/plugin/woocommerce.9.5.1.zip \
    && unzip -q /tmp/woocommerce.zip -d /opt/wordpress/wp-content/plugins/ \
    && rm /tmp/woocommerce.zip
```

> **Implementation note**: Files are stored at `/opt/wordpress`, not `/var/www/html`. The `wordpress:cli` base image declares `VOLUME /var/www/html`, which silently discards any files `COPY`'d there during build. Additionally, `COPY --from=<image>` produces 0-byte file stubs on Docker Desktop for macOS due to a storage driver interaction. Downloading directly via `wp core download` and `curl` avoids both issues.

**Immutable infrastructure principle**: The container image contains everything needed to run. No runtime downloads, no external dependencies during provisioning. If we can build the image, we can provision a store — regardless of network conditions, wordpress.org availability, or CDN caching issues.

**Version locking**: `woocommerce.9.5.1.zip` and WordPress 6.4 are explicit. We know exactly what version every store gets. With runtime install, stores provisioned on different days might get different versions, leading to inconsistent behavior.

**Why we still need the Setup Job**: The image has WordPress core and WooCommerce **files**, but WordPress isn't **installed** and WooCommerce isn't **activated**. WordPress setup requires:
1. MySQL to be running (installation writes to the database)
2. `wp core install` (creates tables, admin user)
3. `wp plugin activate woocommerce` (activates the pre-baked plugin)
4. Sample products and API key generation

This is what the Helm post-install hook (Setup Job) handles.

---

## 11. Helm post-install Hook vs Platform API Orchestration for Store Setup

### Decision: Helm Post-Install Hook (Kubernetes Job)

### Alternatives

| Approach | Pros | Cons |
|----------|------|------|
| **Helm post-install hook** | Atomic with Helm release (if hook fails, release fails), runs in-cluster (fast), Helm manages Job lifecycle, no API orchestration needed | Debugging hook failures requires `kubectl logs`, hook deletion policy needs consideration |
| **Platform API orchestration** | Centralized logic (all setup code in one place), easier debugging (logs in API), direct error reporting to dashboard | API must wait for WordPress to be ready (polling), network call from API namespace to store namespace, more complex error handling, more API responsibility |
| **WordPress mu-plugins** | Auto-activate on WordPress load, no external Job needed | Complex PHP scripting, hard to make idempotent, can't generate K8s Secrets from inside WordPress |

### Why Helm Hook Wins

1. **Atomicity**: With `--atomic` flag on `helm install`, if the post-install hook fails, Helm automatically rolls back the entire release. The store doesn't end up in a half-provisioned state (WordPress running but WooCommerce not configured). The store either fully works or fully doesn't exist.

2. **In-cluster execution**: The Setup Job runs inside the store's namespace, on the cluster network. It connects to WordPress via the ClusterIP Service (`wordpress-service:80`). No Ingress needed, no external DNS, no network traversal. Fast and reliable.

3. **Separation of concerns**: The platform API's job is to manage store lifecycle (create, monitor, delete). The Helm chart's job is to define what a store looks like. The setup logic belongs with the chart, not the API.

4. **Reusability**: If someone installs the WooCommerce chart manually (without the platform), the setup hook still runs. The chart is self-contained.

### Hook Configuration

```yaml
annotations:
  "helm.sh/hook": post-install
  "helm.sh/hook-weight": "5"         # Runs after other post-install resources (weight 0)
  "helm.sh/hook-delete-policy": hook-succeeded   # Clean up Job after success
```

- `post-install`: Runs after all chart resources are created (MySQL running, WordPress ready)
- `hook-weight: 5`: Higher weight = runs later. Ensures MySQL and WordPress are created first.
- `hook-delete-policy: hook-succeeded`: Deletes the Job pod after successful completion. If the hook fails, the pod stays for debugging (`kubectl logs`).

---

## 12. Authentication Model — Simplified vs Full

### Decision: Simplified (X-User-Id Header)

For the assignment scope, implementing full authentication (JWT, OAuth, sessions) would be scope creep that doesn't demonstrate Kubernetes skills. Instead:

- API accepts `X-User-Id` header to identify the user
- A default user is auto-created on first platform startup
- Quotas are enforced per user ID
- No login page, no password, no token management

**This is explicitly acknowledged as a simplification.** In an interview:

> "I chose to simplify authentication because the assignment's focus is Kubernetes provisioning, not user management. The quota system works with any user identifier — swapping the header-based approach for JWT or OAuth requires changing only the authentication middleware, not the quota enforcement logic. The `user_id` column in the stores table and the quota check in the create endpoint are the same regardless of how we identify the user."

### What Would Change for Real Auth

1. Add `/api/auth/login` and `/api/auth/register` endpoints
2. Replace `X-User-Id` header parsing with JWT validation middleware
3. Add `sessions` or `tokens` table to SQLite
4. Add login page to dashboard
5. Store user passwords hashed with bcrypt

Lines of code: ~200. Architecture impact: zero. The store provisioning system doesn't change.
