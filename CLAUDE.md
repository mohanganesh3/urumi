# Urumi AI SDE Internship — Store Provisioning Platform

## Project Overview
A Kubernetes-native store provisioning platform with a React dashboard.
Users create WooCommerce/MedusaJS ecommerce stores via a dashboard.
Each store runs in its own namespace with full isolation.

## Tech Stack
- Backend API: Node.js + Express + TypeScript
- Dashboard: React + TypeScript + Vite + Tailwind CSS
- Orchestration: Kubernetes (Kind for local, k3s for prod)
- Packaging: Helm 3 (mandatory, no Kustomize)
- Per-Store Database: MySQL 8.0 (WooCommerce), PostgreSQL (MedusaJS — future)
- Platform Database: SQLite (embedded, via better-sqlite3)
- Ingress: NGINX Ingress Controller
- Container Runtime: Docker

## Project Structure
```
/
├── api/                          # Node.js + Express backend
│   ├── src/
│   │   ├── index.ts              # Entry point
│   │   ├── app.ts                # Express app setup
│   │   ├── config.ts             # Environment config
│   │   ├── types/                # TypeScript interfaces
│   │   ├── database/             # SQLite connection + schema
│   │   ├── repositories/         # Data access layer
│   │   ├── services/             # Business logic (provisioning, helm, k8s)
│   │   ├── routes/               # Express route handlers
│   │   └── middleware/           # Error handling, logging, validation
│   ├── Dockerfile
│   └── package.json
├── dashboard/                    # React SPA
│   ├── src/
│   │   ├── App.tsx               # Router setup
│   │   ├── api/                  # API client + types
│   │   ├── components/           # Reusable UI components
│   │   ├── pages/                # Page components
│   │   └── hooks/                # Custom React hooks
│   ├── Dockerfile
│   └── package.json
├── helm/
│   ├── store-platform/           # Platform chart (API + Dashboard)
│   ├── store-woocommerce/        # Per-store WooCommerce chart
│   └── store-medusa/             # MedusaJS stub chart
├── scripts/
│   ├── setup-local.sh            # Kind cluster + Ingress setup
│   ├── teardown-local.sh         # Cluster cleanup
│   └── setup-prod.sh             # k3s production setup
├── docs/
│   ├── ARCHITECTURE.md           # Full system design
│   ├── HELM-STRUCTURE.md         # Chart layout and values strategy
│   ├── TRADEOFFS.md              # Decision rationale
│   └── IMPLEMENTATION-PLAN.md    # Ordered build plan
├── kind-config.yaml              # Kind cluster configuration
├── package.json                  # npm workspaces root
└── tsconfig.base.json            # Shared TypeScript config
```

## Code Style
- Use TypeScript strict mode everywhere
- Use ES modules (import/export), not CommonJS
- Meaningful error messages with context
- All K8s resources must have labels: app, store-id, managed-by
- No hardcoded secrets anywhere — use K8s Secrets
- Every exported function/class must have JSDoc comments

## Commands
- `npm run dev` — Start API + Dashboard concurrently
- `npm run dev:api` — Start API only (tsx watch)
- `npm run dev:dashboard` — Start Dashboard only (vite)
- `npm run build` — Build all packages
- `npm run typecheck` — Type-check all packages
- `./scripts/setup-local.sh` — Create Kind cluster + install Ingress
- `./scripts/teardown-local.sh` — Destroy Kind cluster
- `helm install platform ./helm/store-platform -f ./helm/store-platform/values-local.yaml` — Deploy platform
- `kubectl get pods -A` — Check all pods across namespaces

## Architecture Rules
- Namespace-per-store isolation (format: store-{uuid})
- All provisioning must be idempotent (Helm lookup + randAlphaNum for secrets)
- All cleanup must be complete (namespace deletion cascades)
- Helm values-local.yaml vs values-prod.yaml for environment differences
- Readiness/liveness probes on every deployment
- Resource requests/limits on every container
- NetworkPolicies: default-deny per namespace, explicit allow rules
- ResourceQuota + LimitRange per store namespace
- Non-root containers with dropped capabilities
- Store state machine: PENDING → PROVISIONING → READY/FAILED → DELETING → DELETED
- Reconciliation loop every 30s for crash recovery
- 202 Accepted for async operations (create, delete), client polls for status

## Environment Variables (API)
- `PORT` — API server port (default: 3001)
- `NODE_ENV` — development | production
- `LOG_LEVEL` — debug | info | warn | error
- `DB_PATH` — SQLite database file path
- `CLUSTER_DOMAIN` — Ingress domain (127.0.0.1.nip.io | stores.yourdomain.com)
- `MAX_STORES_PER_USER` — Per-user store quota (default: 3)
- `PROVISIONING_TIMEOUT_MS` — Helm install timeout (default: 600000)
- `RECONCILIATION_INTERVAL_MS` — Reconciler tick interval (default: 30000)
