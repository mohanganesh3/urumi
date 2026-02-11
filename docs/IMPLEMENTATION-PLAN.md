# Implementation Plan — Ordered Build Sequence

## Guiding Principles

1. **Build vertically, not horizontally**: Get one complete flow working end-to-end before adding features. Don't build all APIs, then all Helm charts, then all UI. Build "create a store" fully across all layers first.
2. **Test at each milestone**: Every phase has a concrete test that proves it works. Don't move to the next phase until the test passes.
3. **Dependencies flow downward**: Each phase builds on the previous one. No phase requires a future phase.

---

## Phase 0: Project Scaffolding

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 0.1 | Initialize monorepo with npm workspaces | `package.json`, `tsconfig.base.json` | Low |
| 0.2 | Create API package scaffold | `packages/api/package.json`, `tsconfig.json`, `src/index.ts` | Low |
| 0.3 | Create Dashboard package scaffold | `packages/dashboard/package.json`, `tsconfig.json`, `src/App.tsx` | Low |
| 0.4 | Set up ESLint + Prettier shared config | `.eslintrc.json`, `.prettierrc` | Low |
| 0.5 | Create `.gitignore`, `.dockerignore` | Root-level config files | Low |
| 0.6 | Create `kind-config.yaml` | Kind cluster configuration with port mappings | Low |

### Dependencies
- None — this is the foundation

### Test at This Milestone
```bash
# API starts and responds
cd packages/api && npm run dev
curl http://localhost:3001/api/health   # { status: "ok" }

# Dashboard builds and shows placeholder
cd packages/dashboard && npm run dev
# Browser: http://localhost:5173 shows React app

# Kind cluster works
kind create cluster --config kind-config.yaml
kubectl get nodes   # Shows one node Ready
```

### Directory Structure After Phase 0
```
/
├── package.json                 # npm workspaces root
├── tsconfig.base.json           # Shared TS config
├── kind-config.yaml
├── .gitignore
├── .dockerignore
├── .eslintrc.json
├── .prettierrc
├── docs/                        # Already created (this phase)
│   ├── ARCHITECTURE.md
│   ├── HELM-STRUCTURE.md
│   ├── TRADEOFFS.md
│   └── IMPLEMENTATION-PLAN.md
└── packages/
    ├── api/
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       └── index.ts         # Express app with /api/health
    └── dashboard/
        ├── package.json
        ├── tsconfig.json
        └── src/
            ├── App.tsx
            └── main.tsx
```

---

## Phase 1: Local Kubernetes Setup

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 1.1 | Kind cluster config with port mappings (80, 443) | `kind-config.yaml` | Low |
| 1.2 | NGINX Ingress Controller installation script | `scripts/setup-kind.sh` | Medium |
| 1.3 | Verify Ingress works with a test deployment | Manual test | Low |

### Dependencies
- Phase 0 (Kind cluster created)

### What `scripts/setup-kind.sh` Does
```bash
#!/bin/bash
set -euo pipefail

# 1. Create Kind cluster (idempotent — skips if exists)
# 2. Install NGINX Ingress Controller (Kind-specific manifest)
# 3. Wait for Ingress controller to be ready
# 4. Verify with a test curl
```

### Test at This Milestone
```bash
./scripts/setup-kind.sh

# Verify Ingress controller is running
kubectl get pods -n ingress-nginx
# NAME                                        READY   STATUS
# ingress-nginx-controller-xxxxx              1/1     Running

# Verify nip.io resolution
curl -s http://test.127.0.0.1.nip.io   # Should reach Ingress (404 is fine)
```

---

## Phase 2: Platform API — Core

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 2.1 | SQLite database setup with better-sqlite3 | `src/database/connection.ts`, `src/database/migrations.ts` | Medium |
| 2.2 | Database schema creation (stores, audit_log, store_events, users) | `src/database/schema.ts` | Medium |
| 2.3 | Store repository (CRUD operations) | `src/repositories/store-repository.ts` | Medium |
| 2.4 | Audit log repository | `src/repositories/audit-repository.ts` | Low |
| 2.5 | Store events repository | `src/repositories/event-repository.ts` | Low |
| 2.6 | User repository with quota logic | `src/repositories/user-repository.ts` | Low |
| 2.7 | Express routes: `POST /api/stores`, `GET /api/stores`, `GET /api/stores/:id`, `DELETE /api/stores/:id` | `src/routes/store-routes.ts` | Medium |
| 2.8 | Express routes: `GET /api/stores/:id/events`, `GET /api/audit-log` | `src/routes/event-routes.ts`, `src/routes/audit-routes.ts` | Low |
| 2.9 | Express routes: `GET /api/health`, `GET /api/metrics` | `src/routes/health-routes.ts`, `src/routes/metrics-routes.ts` | Low |
| 2.10 | Input validation middleware | `src/middleware/validation.ts` | Low |
| 2.11 | Error handling middleware | `src/middleware/error-handler.ts` | Low |
| 2.12 | Rate limiting middleware | `src/middleware/rate-limiter.ts` | Low |
| 2.13 | Request logging middleware | `src/middleware/logger.ts` | Low |

### Dependencies
- Phase 0 (API scaffold exists)
- No K8s dependency yet — stores are created in DB only, status stays PENDING

### Test at This Milestone
```bash
npm run dev  # Start API

# Create a store (stays in PENDING status — no provisioner yet)
curl -X POST http://localhost:3001/api/stores \
  -H "Content-Type: application/json" \
  -H "X-User-Id: default-user" \
  -d '{"name": "Test Store", "type": "woocommerce"}'
# → 202 { id: "...", status: "pending" }

# List stores
curl http://localhost:3001/api/stores
# → [{ id: "...", name: "Test Store", status: "pending" }]

# Check quota enforcement (create 3 stores, 4th should fail)
# → 429 { error: "Store quota exceeded" }

# Delete store
curl -X DELETE http://localhost:3001/api/stores/{id}
# → 202 { status: "deleting" } (immediately becomes "deleted" since no K8s)

# Check audit log
curl http://localhost:3001/api/audit-log
# → [{ action: "store.create", ... }, { action: "store.delete.start", ... }]
```

---

## Phase 3: WooCommerce Helm Chart

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 3.1 | Chart.yaml and values.yaml | `charts/woocommerce-store/Chart.yaml`, `values.yaml` | Low |
| 3.2 | Template helpers (_helpers.tpl) | `charts/woocommerce-store/templates/_helpers.tpl` | Medium |
| 3.3 | MySQL Secret (with lookup pattern) | `charts/woocommerce-store/templates/mysql-secret.yaml` | Medium |
| 3.4 | MySQL PVC | `charts/woocommerce-store/templates/mysql-pvc.yaml` | Low |
| 3.5 | MySQL Deployment + readiness/liveness probes | `charts/woocommerce-store/templates/mysql-deployment.yaml` | Medium |
| 3.6 | MySQL Service (ClusterIP) | `charts/woocommerce-store/templates/mysql-service.yaml` | Low |
| 3.7 | WordPress Secret | `charts/woocommerce-store/templates/wordpress-secret.yaml` | Low |
| 3.8 | WordPress ConfigMap | `charts/woocommerce-store/templates/wordpress-configmap.yaml` | Low |
| 3.9 | WordPress PVC | `charts/woocommerce-store/templates/wordpress-pvc.yaml` | Low |
| 3.10 | WordPress Deployment + probes + security context | `charts/woocommerce-store/templates/wordpress-deployment.yaml` | High |
| 3.11 | WordPress Service (ClusterIP) | `charts/woocommerce-store/templates/wordpress-service.yaml` | Low |
| 3.12 | Ingress (hostname-based) | `charts/woocommerce-store/templates/wordpress-ingress.yaml` | Medium |
| 3.13 | ServiceAccount + Role + RoleBinding | `charts/woocommerce-store/templates/serviceaccount.yaml`, `role.yaml`, `rolebinding.yaml` | Low |
| 3.14 | ResourceQuota | `charts/woocommerce-store/templates/resourcequota.yaml` | Low |
| 3.15 | LimitRange | `charts/woocommerce-store/templates/limitrange.yaml` | Low |
| 3.16 | NetworkPolicies (all 5) | `charts/woocommerce-store/templates/networkpolicy-*.yaml` | Medium |
| 3.17 | HPA (conditional on autoscaling.enabled) | `charts/woocommerce-store/templates/hpa.yaml` | Low |
| 3.18 | NOTES.txt | `charts/woocommerce-store/templates/NOTES.txt` | Low |

### Dependencies
- Phase 1 (Kind cluster with Ingress)
- No dependency on Phase 2 (can test Helm chart independently)

### Test at This Milestone
```bash
# Install chart manually (without platform API)
helm install test-store ./charts/woocommerce-store \
  --namespace store-test \
  --create-namespace \
  --set storeId=test \
  --set storeName="Manual Test" \
  --set userId=test-user \
  --timeout 10m \
  --wait

# Verify all resources created
kubectl get all -n store-test
# Should show: mysql deployment, wordpress deployment, services

# Verify Ingress
kubectl get ingress -n store-test
# HOST: store-test.127.0.0.1.nip.io

# Verify ResourceQuota
kubectl describe resourcequota -n store-test

# Verify NetworkPolicies
kubectl get networkpolicies -n store-test

# Access WordPress (without WooCommerce setup yet)
curl -I http://store-test.127.0.0.1.nip.io
# Should get 302 redirect to /wp-admin/install.php (WordPress not yet installed)

# Clean up
helm uninstall test-store -n store-test
kubectl delete namespace store-test
```

---

## Phase 4: Custom Docker Images

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 4.1 | WordPress + WooCommerce Dockerfile | `docker/wordpress-woocommerce/Dockerfile` | Medium |
| 4.2 | WooCommerce Setup Job image (WP-CLI) | `docker/woo-setup/Dockerfile`, `docker/woo-setup/setup.sh` | High |
| 4.3 | Build and load images into Kind | `scripts/build-images.sh` | Low |

### Dependencies
- Phase 3 (Helm chart exists to deploy these images)

### Custom WordPress Image
```dockerfile
FROM wordpress:6.4-php8.2-apache
# Copy WooCommerce plugin files (not activated — needs DB)
# Configure PHP settings for WooCommerce
```

### Setup Job Image
```dockerfile
FROM wordpress:cli-2.9-php8.2
# Contains WP-CLI for scripted WordPress management
# setup.sh: wait for WordPress → install → activate WooCommerce → create products → enable COD → generate API keys
```

### setup.sh Script Logic
```
1. Wait for WordPress to respond on wordpress-service:80 (retry loop with backoff)
2. wp core install --url=... --title=... --admin_user=... --admin_password=... --admin_email=...
3. wp plugin activate woocommerce
4. wp option update woocommerce_store_address "123 Demo Street"
5. wp option update woocommerce_currency "USD"
6. wp wc product create --name="Sample T-Shirt" --type=simple --regular_price=19.99 --status=publish
7. wp wc product create --name="Sample Mug" --type=simple --regular_price=9.99 --status=publish
8. wp wc payment_gateway update cod --enabled=true  (Cash on Delivery)
9. Generate consumer key/secret for REST API access
10. Create Kubernetes Secret with API keys (using kubectl or output to mounted volume)
```

### Test at This Milestone
```bash
# Build images
./scripts/build-images.sh

# Verify images loaded into Kind
docker exec kind-control-plane crictl images | grep provisioning

# Re-install Helm chart with setup Job
helm install test-store ./charts/woocommerce-store \
  --namespace store-test \
  --create-namespace \
  --set storeId=test \
  --set storeName="Full Test" \
  --set userId=test-user \
  --timeout 10m \
  --wait

# Wait for setup Job to complete
kubectl wait --for=condition=complete job/woocommerce-setup -n store-test --timeout=300s

# Access store — should show WooCommerce storefront
curl -s http://store-test.127.0.0.1.nip.io | grep -i "woocommerce"

# Place a test order via WooCommerce REST API
# (Using API keys from the Secret)
CONSUMER_KEY=$(kubectl get secret woocommerce-api-keys -n store-test -o jsonpath='{.data.consumer-key}' | base64 -d)
CONSUMER_SECRET=$(kubectl get secret woocommerce-api-keys -n store-test -o jsonpath='{.data.consumer-secret}' | base64 -d)

curl -X POST "http://store-test.127.0.0.1.nip.io/wp-json/wc/v3/orders" \
  -u "$CONSUMER_KEY:$CONSUMER_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "payment_method": "cod",
    "billing": { "first_name": "Test", "last_name": "User", "email": "test@example.com" },
    "line_items": [{ "product_id": 1, "quantity": 1 }]
  }'
# → 201 Created { id: 1, status: "processing" }

# THIS IS THE CRITICAL MILESTONE: End-to-end order placement works!

# Clean up
helm uninstall test-store -n store-test
kubectl delete namespace store-test
```

---

## Phase 5: Provisioning Engine (Connect API to Helm)

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 5.1 | Helm executor service (spawn helm CLI) | `src/services/helm-executor.ts` | High |
| 5.2 | Kubernetes client service (pod monitoring, namespace ops) | `src/services/kubernetes-client.ts` | High |
| 5.3 | Provisioning service (orchestrates create flow) | `src/services/provisioning-service.ts` | High |
| 5.4 | Deletion service (orchestrates delete flow) | `src/services/deletion-service.ts` | Medium |
| 5.5 | Reconciliation loop | `src/services/reconciler.ts` | High |
| 5.6 | Store event emitter (captures K8s events → store_events table) | `src/services/event-emitter.ts` | Medium |
| 5.7 | Connect routes to provisioning/deletion services | Update `src/routes/store-routes.ts` | Medium |
| 5.8 | Configuration service (env-aware: local vs prod) | `src/services/config.ts` | Low |

### Dependencies
- Phase 2 (API with database)
- Phase 3 + 4 (Helm chart and Docker images ready)

### Helm Executor Design
```typescript
interface HelmResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
}

class HelmExecutor {
  async install(release: string, chart: string, namespace: string, values: Record<string, string>): Promise<HelmResult>;
  async upgrade(release: string, chart: string, namespace: string, values: Record<string, string>): Promise<HelmResult>;
  async uninstall(release: string, namespace: string): Promise<HelmResult>;
  async status(release: string, namespace: string): Promise<HelmReleaseStatus>;
  async list(namespace?: string): Promise<HelmRelease[]>;
}
```

### Reconciler Design
```typescript
class Reconciler {
  private interval: NodeJS.Timer;

  start(intervalMs: number): void;
  stop(): void;

  // Called on each tick
  private async reconcile(): Promise<void> {
    // 1. Get all stores in transitional states
    // 2. For each, compare DB state vs cluster state
    // 3. Take corrective action
  }

  // Called once on startup
  async reconcileOnStartup(): Promise<void> {
    // Handle stores that were mid-operation when API last stopped
  }
}
```

### Test at This Milestone
```bash
# Start API (connected to Kind cluster)
npm run dev

# Create a store via API
curl -X POST http://localhost:3001/api/stores \
  -H "Content-Type: application/json" \
  -H "X-User-Id: default-user" \
  -d '{"name": "API Test Store", "type": "woocommerce"}'
# → 202 { id: "abc123", status: "pending" }

# Poll for status
watch -n 5 'curl -s http://localhost:3001/api/stores/abc123 | jq .status'
# pending → provisioning → ready (after ~3-5 minutes)

# Verify store is accessible
curl -I http://store-abc123.127.0.0.1.nip.io

# Check events
curl http://localhost:3001/api/stores/abc123/events
# → Timeline of provisioning events

# Delete store
curl -X DELETE http://localhost:3001/api/stores/abc123
# → 202 { status: "deleting" }

# Verify namespace deleted
kubectl get namespace store-abc123
# → NotFound

# Test crash recovery:
# 1. Create a store
# 2. Kill the API process mid-provisioning (Ctrl+C)
# 3. Restart the API
# 4. Reconciler should pick up and complete/recover the store
```

---

## Phase 6: React Dashboard

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 6.1 | Tailwind CSS setup | `tailwind.config.js`, `src/index.css` | Low |
| 6.2 | API client (fetch wrapper with types) | `src/api/client.ts`, `src/api/types.ts` | Medium |
| 6.3 | Store list page (main view) | `src/pages/StoreList.tsx` | Medium |
| 6.4 | Create store modal/form | `src/components/CreateStoreModal.tsx` | Medium |
| 6.5 | Store detail page (status, events, URLs) | `src/pages/StoreDetail.tsx` | Medium |
| 6.6 | Delete confirmation dialog | `src/components/DeleteConfirmDialog.tsx` | Low |
| 6.7 | Store status badge component | `src/components/StatusBadge.tsx` | Low |
| 6.8 | Event timeline component | `src/components/EventTimeline.tsx` | Medium |
| 6.9 | Health status indicator | `src/components/HealthIndicator.tsx` | Low |
| 6.10 | Polling hook (useStorePolling) | `src/hooks/useStorePolling.ts` | Medium |
| 6.11 | Layout + navigation | `src/components/Layout.tsx` | Low |
| 6.12 | Audit log page | `src/pages/AuditLog.tsx` | Low |
| 6.13 | Error/empty state components | `src/components/EmptyState.tsx`, `src/components/ErrorState.tsx` | Low |

### Dependencies
- Phase 5 (API endpoints working, stores provisionable)

### Test at This Milestone
```bash
# Start both API and Dashboard
npm run dev  # Starts both via npm workspaces

# Browser: http://localhost:5173
# 1. See empty store list
# 2. Click "Create Store" → fill form → submit
# 3. See store appear with "Provisioning" status
# 4. Status automatically updates to "Ready" (polling)
# 5. Click store → see detail page with events timeline
# 6. Click store URL → opens WooCommerce storefront in new tab
# 7. Click "Delete" → confirm → store removed

# Full end-to-end:
# Create store → wait for ready → visit store URL → browse products → place order via API
```

---

## Phase 7: Dockerize and Deploy to Kind

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 7.1 | API Dockerfile (multi-stage build) | `packages/api/Dockerfile` | Medium |
| 7.2 | Dashboard Dockerfile (build → nginx serve) | `packages/dashboard/Dockerfile` | Medium |
| 7.3 | Platform Helm chart templates | `charts/provisioning-platform/templates/*.yaml` | High |
| 7.4 | Platform Helm values files | `charts/provisioning-platform/values.yaml`, `values-local.yaml`, `values-prod.yaml` | Medium |
| 7.5 | Full deployment script | `scripts/deploy-local.sh` | Medium |

### Dependencies
- Phase 6 (Dashboard working)
- Phase 1 (Kind cluster with Ingress)

### API Dockerfile Strategy
```dockerfile
# Stage 1: Build TypeScript
FROM node:20-alpine AS builder
# Install deps, compile TypeScript

# Stage 2: Production image
FROM node:20-alpine AS runtime
# Copy compiled JS + node_modules (production only)
# Include helm and kubectl binaries
# Run as non-root user
```

**Why multi-stage?** Build dependencies (TypeScript compiler, dev dependencies) don't belong in the production image. Multi-stage builds keep the final image small and reduce attack surface.

**Including helm/kubectl in API image:** The API needs to execute `helm install` and `kubectl delete namespace`. These binaries are downloaded in the Dockerfile and verified with checksums.

### Test at This Milestone
```bash
# Full local deployment
./scripts/deploy-local.sh

# This script:
# 1. Creates Kind cluster (if not exists)
# 2. Installs NGINX Ingress
# 3. Builds all Docker images
# 4. Loads images into Kind
# 5. Deploys platform via Helm
# 6. Waits for platform to be ready

# Access platform
curl http://platform.127.0.0.1.nip.io         # Dashboard
curl http://api.127.0.0.1.nip.io/api/health   # API

# Create store via dashboard → verify end-to-end flow
# All components running IN the cluster, no localhost processes
```

---

## Phase 8: Security Hardening

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 8.1 | Platform ClusterRole with least-privilege permissions | `charts/provisioning-platform/templates/clusterrole.yaml` | Medium |
| 8.2 | Verify all containers run as non-root | Audit all Deployment templates | Medium |
| 8.3 | Verify all containers drop all capabilities | Audit securityContext in all templates | Low |
| 8.4 | Verify NetworkPolicies actually block cross-namespace traffic | Network test script | Medium |
| 8.5 | Verify ResourceQuota prevents resource exhaustion | Quota test | Low |
| 8.6 | Scan Docker images for vulnerabilities (trivy) | CI script / manual | Low |

### Dependencies
- Phase 7 (everything deployed in cluster)

### Test at This Milestone
```bash
# Create two stores: store-a and store-b

# Test network isolation: store-a cannot reach store-b
kubectl exec -n store-a deploy/wordpress -- \
  curl -s --connect-timeout 5 mysql-service.store-b.svc.cluster.local:3306
# → Should timeout/fail (NetworkPolicy blocks cross-namespace)

# Test resource quota enforcement
kubectl run resource-hog -n store-a --image=nginx --requests="cpu=10,memory=100Gi"
# → Should be rejected by ResourceQuota

# Verify non-root
kubectl exec -n store-a deploy/wordpress -- id
# → uid=33(www-data) — NOT root

# Verify no unnecessary capabilities
kubectl exec -n store-a deploy/wordpress -- cat /proc/1/status | grep Cap
# → Should show minimal capabilities
```

---

## Phase 9: Observability, Abuse Prevention, and Polish

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 9.1 | Provisioning duration metrics (histogram) | Update `src/services/provisioning-service.ts` | Medium |
| 9.2 | Store count metrics (gauge) | Update `src/routes/metrics-routes.ts` | Low |
| 9.3 | Operation count metrics (counter) | Update `src/routes/metrics-routes.ts` | Low |
| 9.4 | Provisioning timeout enforcement | Update `src/services/provisioning-service.ts` | Medium |
| 9.5 | Per-user quota enforcement (already in Phase 2, verify in cluster) | Verify `src/routes/store-routes.ts` | Low |
| 9.6 | Dashboard: show metrics/health on main page | `src/components/MetricsSummary.tsx` | Low |
| 9.7 | Dashboard: clear failure messages with actionable guidance | Update `src/pages/StoreDetail.tsx` | Low |

### Dependencies
- Phase 7 (platform in cluster)

### Test at This Milestone
```bash
# Check metrics endpoint
curl http://api.127.0.0.1.nip.io/api/metrics
# → Prometheus-format metrics

# Verify quota
# Create 3 stores → 4th fails with quota error → verify in audit log

# Verify timeout
# Set timeout to 1 second → create store → should fail with timeout → status=failed
```

---

## Phase 10: Production Deployment Story

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 10.1 | Complete values-prod.yaml for both charts | `charts/*/values-prod.yaml` | Medium |
| 10.2 | k3s setup documentation | `docs/PRODUCTION-DEPLOYMENT.md` | Medium |
| 10.3 | Document exact Helm value differences local → prod | Table in docs | Low |
| 10.4 | Document DNS and TLS setup | In deployment doc | Low |

### Dependencies
- Phase 7 (local deployment verified)

### What the Production Doc Covers
1. VPS provisioning (Ubuntu 22.04, minimum specs)
2. k3s installation with Traefik disabled
3. NGINX Ingress installation via Helm
4. cert-manager installation for Let's Encrypt
5. DNS configuration (wildcard A record)
6. Docker image push to registry
7. `helm install` commands with `values-prod.yaml`
8. Verification steps

### Test at This Milestone
This is a documentation phase. Testing means:
- `helm template` with values-prod.yaml renders correctly
- All prod values are reasonable and documented
- A reviewer can follow the doc to deploy on a real VPS

```bash
# Verify prod values render without errors
helm template platform ./charts/provisioning-platform \
  -f ./charts/provisioning-platform/values-prod.yaml \
  --debug

helm template test-store ./charts/woocommerce-store \
  -f ./charts/woocommerce-store/values.yaml \
  --set storeId=test --set storeName=test --set userId=test \
  --set global.domain=stores.example.com \
  --debug
```

---

## Phase 11: Helm Upgrade/Rollback Demonstration

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 11.1 | API endpoint for store upgrade | `src/routes/store-routes.ts` (add `POST /api/stores/:id/upgrade`) | Medium |
| 11.2 | API endpoint for store rollback | `src/routes/store-routes.ts` (add `POST /api/stores/:id/rollback`) | Medium |
| 11.3 | API endpoint for store history | `src/routes/store-routes.ts` (add `GET /api/stores/:id/history`) | Low |
| 11.4 | Dashboard: upgrade/rollback buttons on store detail | Update `src/pages/StoreDetail.tsx` | Low |
| 11.5 | Demo script showing upgrade + rollback | `scripts/demo-upgrade-rollback.sh` | Low |

### Dependencies
- Phase 7 (stores deployed via Helm)

### Test at This Milestone
```bash
# 1. Create store
# 2. Note revision 1
helm history store-{uuid} -n store-{uuid}

# 3. Upgrade (change resource limits)
curl -X POST http://api.127.0.0.1.nip.io/api/stores/{id}/upgrade \
  -H "Content-Type: application/json" \
  -d '{"wordpress.resources.requests.memory": "512Mi"}'

# 4. Verify revision 2 exists
helm history store-{uuid} -n store-{uuid}

# 5. Rollback to revision 1
curl -X POST http://api.127.0.0.1.nip.io/api/stores/{id}/rollback \
  -H "Content-Type: application/json" \
  -d '{"revision": 1}'

# 6. Verify rollback succeeded (revision 3 = copy of revision 1)
helm history store-{uuid} -n store-{uuid}
```

---

## Phase 12: MedusaJS Stub

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 12.1 | MedusaJS chart scaffold | `charts/medusa-store/Chart.yaml`, `values.yaml` | Low |
| 12.2 | Template helpers matching WooCommerce interface | `charts/medusa-store/templates/_helpers.tpl` | Low |
| 12.3 | NOTES.txt explaining stub status | `charts/medusa-store/templates/NOTES.txt` | Low |
| 12.4 | API handling for type="medusa" (returns "coming soon") | Update store routes | Low |

### Dependencies
- Phase 5 (API routes exist)

### Test at This Milestone
```bash
# Create medusa store — should return graceful error
curl -X POST http://localhost:3001/api/stores \
  -H "Content-Type: application/json" \
  -H "X-User-Id: default-user" \
  -d '{"name": "Medusa Store", "type": "medusa"}'
# → 400 or 501 { error: "MedusaJS provisioning coming in Round 2" }

# Helm template renders
helm template medusa-test ./charts/medusa-store \
  --set storeId=test --set storeName=test --set userId=test
```

---

## Phase 13: End-to-End Demo and README

### What to Build
| # | Task | Files | Complexity |
|---|------|-------|------------|
| 13.1 | End-to-end demo script | `scripts/demo.sh` | Medium |
| 13.2 | Comprehensive README | `README.md` | Medium |
| 13.3 | Screenshots for README | `docs/screenshots/` | Low |
| 13.4 | Final test: fresh machine setup → create store → place order → delete store | Manual | Medium |

### Dependencies
- All previous phases

### What `scripts/demo.sh` Does
```bash
#!/bin/bash
# 1. Create Kind cluster + Ingress (idempotent)
# 2. Build + load all images
# 3. Deploy platform via Helm
# 4. Wait for platform ready
# 5. Create a WooCommerce store via API
# 6. Wait for store to be ready
# 7. Browse store (open in browser or curl)
# 8. Place an order via WooCommerce REST API
# 9. Show the order in WordPress admin
# 10. Delete the store
# 11. Verify clean teardown
# 12. Print summary
```

### Final Verification Checklist
- [ ] Fresh `kind create cluster` → `./scripts/demo.sh` → everything works
- [ ] Create 3 stores → quota blocks 4th
- [ ] Kill API mid-provisioning → restart → reconciler recovers
- [ ] `helm upgrade` a store → rollback → original state
- [ ] Two stores cannot reach each other's MySQL
- [ ] All containers run as non-root
- [ ] `kubectl get all -n store-{uuid}` shows only expected resources
- [ ] Delete store → `kubectl get namespace store-{uuid}` → NotFound
- [ ] Audit log contains all operations
- [ ] Metrics endpoint returns valid Prometheus data
- [ ] `helm template` with values-prod.yaml renders correctly

---

## Complexity Summary

| Phase | Description | Estimated Complexity | Cumulative |
|-------|-------------|---------------------|------------|
| 0 | Project scaffolding | Low | Foundation |
| 1 | Local K8s setup | Low | Cluster ready |
| 2 | Platform API core | Medium | API functional (DB only) |
| 3 | WooCommerce Helm chart | High | Chart deployable |
| 4 | Custom Docker images | High | Stores fully functional |
| 5 | Provisioning engine | **Very High** | API provisions stores |
| 6 | React dashboard | Medium | UI complete |
| 7 | Dockerize + cluster deploy | High | Platform in K8s |
| 8 | Security hardening | Medium | Production-secure |
| 9 | Observability + abuse prevention | Medium | Monitoring ready |
| 10 | Production deployment story | Medium | Prod documented |
| 11 | Helm upgrade/rollback | Low | Lifecycle complete |
| 12 | MedusaJS stub | Low | Architecture extensible |
| 13 | Demo + README | Medium | Presentation ready |

### Critical Path

The longest dependency chain is:
```
Phase 0 → Phase 1 → Phase 3 → Phase 4 → Phase 5 → Phase 7 → Phase 8
```

Phase 2 (API core) can be built in parallel with Phases 1, 3, and 4 since it doesn't depend on Kubernetes.

Phase 6 (Dashboard) can start as soon as Phase 5 is complete but can be prototyped earlier with mock data.

**Phase 5 (Provisioning Engine) is the highest-risk component.** It connects the API to Helm/Kubernetes and is where most integration bugs will surface. Allocate extra time here.
