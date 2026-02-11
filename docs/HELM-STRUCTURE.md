# Helm Chart Structure

## 1. Overview

The project uses **two independent Helm charts**, not an umbrella chart pattern. This is a deliberate design decision.

```
charts/
├── provisioning-platform/       # The control plane (API + Dashboard)
│   ├── Chart.yaml
│   ├── values.yaml              # Defaults (shared across environments)
│   ├── values-local.yaml        # Kind-specific overrides
│   ├── values-prod.yaml         # k3s/VPS-specific overrides
│   └── templates/
│       ├── _helpers.tpl         # Template helper functions
│       ├── NOTES.txt            # Post-install instructions
│       ├── namespace.yaml
│       ├── configmap.yaml
│       ├── secret.yaml
│       ├── pvc.yaml             # SQLite database storage
│       ├── api-deployment.yaml
│       ├── api-service.yaml
│       ├── dashboard-deployment.yaml
│       ├── dashboard-service.yaml
│       ├── ingress.yaml
│       ├── serviceaccount.yaml
│       ├── clusterrole.yaml
│       ├── clusterrolebinding.yaml
│       └── tests/
│           └── test-api-health.yaml   # Helm test
│
└── woocommerce-store/           # Per-store chart (installed N times, once per store)
    ├── Chart.yaml
    ├── values.yaml              # Default store values
    └── templates/
        ├── _helpers.tpl
        ├── NOTES.txt
        ├── namespace.yaml       # (created by --create-namespace, but template exists for labels)
        ├── resourcequota.yaml
        ├── limitrange.yaml
        ├── networkpolicy-default-deny.yaml
        ├── networkpolicy-allow-ingress.yaml
        ├── networkpolicy-allow-intra-ns.yaml
        ├── networkpolicy-allow-dns.yaml
        ├── networkpolicy-allow-internet.yaml
        ├── mysql-secret.yaml
        ├── mysql-pvc.yaml
        ├── mysql-deployment.yaml
        ├── mysql-service.yaml
        ├── wordpress-secret.yaml
        ├── wordpress-configmap.yaml
        ├── wordpress-pvc.yaml
        ├── wordpress-deployment.yaml
        ├── wordpress-service.yaml
        ├── wordpress-ingress.yaml
        ├── serviceaccount.yaml
        ├── role.yaml
        ├── rolebinding.yaml
        ├── setup-job.yaml       # Helm post-install hook
        └── hpa.yaml             # HorizontalPodAutoscaler (conditional)
```

### Future MedusaJS Stub

```
charts/
└── medusa-store/                # Stub — architecture ready, templates minimal
    ├── Chart.yaml               # name: medusa-store, version: 0.1.0
    ├── values.yaml              # Placeholder values matching woocommerce-store interface
    └── templates/
        ├── _helpers.tpl
        └── NOTES.txt            # "MedusaJS support coming in Round 2"
```

---

## 2. Why Not an Umbrella Chart?

An umbrella chart would package the platform and all stores into a single chart with subcharts. This is **wrong** for our use case:

| Aspect | Umbrella Chart | Independent Charts (our approach) |
|--------|---------------|----------------------------------|
| **Store lifecycle** | All stores deployed/upgraded together | Each store has its own Helm release with independent lifecycle |
| **Per-store install** | Can't install a subchart independently without the parent | `helm install store-{uuid} ./charts/woocommerce-store` — completely independent |
| **Per-store rollback** | Rollback affects ALL stores | Rollback affects only one store |
| **Per-store deletion** | Can't uninstall a single subchart | `helm uninstall store-{uuid}` — removes exactly one store |
| **Dynamic count** | Must know store count at chart install time | Stores created on-demand, no predefined count |
| **Release management** | One release = one version for everything | N+1 releases (1 platform + N stores) = granular control |

**The key insight:** Stores are created dynamically at runtime, not statically at deployment time. An umbrella chart is designed for static compositions (e.g., "deploy frontend + backend + database"). Our stores are ephemeral and user-created — they must be independent Helm releases.

The platform chart IS deployed once (the control plane). Each store IS deployed as a separate Helm release. This maps perfectly to independent charts.

---

## 3. Chart.yaml Details

### provisioning-platform/Chart.yaml

```yaml
apiVersion: v2
name: provisioning-platform
description: >-
  Control plane for the Store Provisioning Platform.
  Includes the API server and React dashboard.
type: application
version: 0.1.0          # Chart version (incremented on chart changes)
appVersion: "1.0.0"     # Application version (incremented on code changes)
keywords:
  - provisioning
  - ecommerce
  - platform
maintainers:
  - name: Mohan Ganesh
```

### woocommerce-store/Chart.yaml

```yaml
apiVersion: v2
name: woocommerce-store
description: >-
  A single WooCommerce store instance with WordPress, MySQL,
  and automated WooCommerce setup. Installed once per store.
type: application
version: 0.1.0
appVersion: "6.4"        # WordPress version
keywords:
  - woocommerce
  - wordpress
  - ecommerce
maintainers:
  - name: Mohan Ganesh
```

**Why `apiVersion: v2`?** Helm 3 requires v2 charts. v1 charts are Helm 2 format (which supported the now-removed Tiller server). Since Helm 3 is mandatory per the assignment, all charts use v2.

**Why `type: application`?** The alternative is `type: library`. Library charts provide reusable template helpers but can't be installed directly. Both our charts need to be installable, so they're `application` type.

---

## 4. Values Files — What Goes Where

### Design Principle

```
values.yaml          = Sane defaults that work everywhere
values-local.yaml    = Only what DIFFERS for Kind
values-prod.yaml     = Only what DIFFERS for k3s/VPS
```

Values files are **layered**. Helm merges them with later files overriding earlier ones:

```bash
# Local development:
helm install platform ./charts/provisioning-platform \
  -f ./charts/provisioning-platform/values.yaml \
  -f ./charts/provisioning-platform/values-local.yaml

# Production:
helm install platform ./charts/provisioning-platform \
  -f ./charts/provisioning-platform/values.yaml \
  -f ./charts/provisioning-platform/values-prod.yaml
```

### provisioning-platform/values.yaml (Defaults)

```yaml
# ============================================================
# Global settings (shared across all templates)
# ============================================================
global:
  domain: "127.0.0.1.nip.io"     # Overridden per environment
  storageClass: "standard"
  labels:
    managed-by: "provisioning-platform"

# ============================================================
# Platform API
# ============================================================
api:
  replicaCount: 1
  image:
    repository: provisioning-api
    tag: "latest"
    pullPolicy: IfNotPresent
  service:
    type: ClusterIP
    port: 3001
  resources:
    requests:
      memory: "128Mi"
      cpu: "100m"
    limits:
      memory: "512Mi"
      cpu: "500m"
  config:
    maxStoresPerUser: 3
    provisioningTimeoutMinutes: 10
    reconciliationIntervalSeconds: 30
    logLevel: "info"
  probes:
    readiness:
      path: /api/health
      initialDelaySeconds: 5
      periodSeconds: 10
    liveness:
      path: /api/health
      initialDelaySeconds: 15
      periodSeconds: 30

# ============================================================
# Dashboard
# ============================================================
dashboard:
  replicaCount: 1
  image:
    repository: provisioning-dashboard
    tag: "latest"
    pullPolicy: IfNotPresent
  service:
    type: ClusterIP
    port: 80
  resources:
    requests:
      memory: "64Mi"
      cpu: "50m"
    limits:
      memory: "128Mi"
      cpu: "100m"

# ============================================================
# Ingress
# ============================================================
ingress:
  enabled: true
  className: nginx
  annotations: {}
  hosts:
    platform: "platform"      # Full: platform.{global.domain}
    api: "api"                # Full: api.{global.domain}
  tls:
    enabled: false

# ============================================================
# Persistence
# ============================================================
persistence:
  enabled: true
  size: "1Gi"
  accessMode: ReadWriteOnce

# ============================================================
# Service Account
# ============================================================
serviceAccount:
  create: true
  name: "platform-sa"
```

### provisioning-platform/values-local.yaml (Kind Overrides)

```yaml
# Kind-specific overrides — only what differs from defaults
global:
  domain: "127.0.0.1.nip.io"
  storageClass: "standard"        # Kind's default StorageClass

api:
  image:
    pullPolicy: Never             # Images pre-loaded into Kind via `kind load`
  config:
    maxStoresPerUser: 3           # Lower limit for local dev
    logLevel: "debug"             # Verbose logging for development

dashboard:
  image:
    pullPolicy: Never

ingress:
  tls:
    enabled: false                # No TLS locally
```

### provisioning-platform/values-prod.yaml (k3s VPS Overrides)

```yaml
# Production-specific overrides
global:
  domain: "stores.yourdomain.com"
  storageClass: "local-path"      # k3s default StorageClass

api:
  image:
    repository: registry.yourdomain.com/provisioning-api   # Private registry
    pullPolicy: Always
  resources:
    requests:
      memory: "256Mi"
      cpu: "200m"
    limits:
      memory: "1Gi"
      cpu: "1000m"
  config:
    maxStoresPerUser: 10
    logLevel: "warn"

dashboard:
  image:
    repository: registry.yourdomain.com/provisioning-dashboard
    pullPolicy: Always

ingress:
  tls:
    enabled: true
  annotations:
    cert-manager.io/cluster-issuer: "letsencrypt-prod"
```

### woocommerce-store/values.yaml (Store Defaults)

```yaml
# ============================================================
# Store identity (overridden per-store via --set)
# ============================================================
storeId: ""                       # REQUIRED: UUID, passed via --set
storeName: ""                     # REQUIRED: human-readable name
userId: ""                        # REQUIRED: owner user ID

# ============================================================
# Global settings
# ============================================================
global:
  domain: "127.0.0.1.nip.io"
  storageClass: "standard"

# ============================================================
# WordPress + WooCommerce
# ============================================================
wordpress:
  image:
    repository: provisioning-wordpress  # Custom image with WooCommerce pre-installed
    tag: "latest"
    pullPolicy: IfNotPresent
  replicaCount: 1
  resources:
    requests:
      memory: "256Mi"
      cpu: "200m"
    limits:
      memory: "512Mi"
      cpu: "500m"
  persistence:
    enabled: true
    size: "2Gi"
    accessMode: ReadWriteOnce
  probes:
    readiness:
      path: /wp-login.php
      initialDelaySeconds: 30
      periodSeconds: 10
      timeoutSeconds: 5
    liveness:
      path: /wp-login.php
      initialDelaySeconds: 60
      periodSeconds: 30
      timeoutSeconds: 5
  autoscaling:
    enabled: false
    minReplicas: 1
    maxReplicas: 3
    targetCPUUtilizationPercentage: 70
  securityContext:
    runAsUser: 33                 # www-data
    runAsGroup: 33
    fsGroup: 33

# ============================================================
# MySQL
# ============================================================
mysql:
  image:
    repository: mysql
    tag: "8.0"
    pullPolicy: IfNotPresent
  resources:
    requests:
      memory: "256Mi"
      cpu: "100m"
    limits:
      memory: "512Mi"
      cpu: "500m"
  persistence:
    enabled: true
    size: "5Gi"
    accessMode: ReadWriteOnce
  probes:
    readiness:
      initialDelaySeconds: 15
      periodSeconds: 10
      timeoutSeconds: 5
    liveness:
      initialDelaySeconds: 30
      periodSeconds: 30
      timeoutSeconds: 5
  securityContext:
    runAsUser: 999                # mysql user
    runAsGroup: 999
    fsGroup: 999

# ============================================================
# WooCommerce Setup Job
# ============================================================
setup:
  image:
    repository: provisioning-woo-setup  # Custom image with WP-CLI
    tag: "latest"
    pullPolicy: IfNotPresent
  timeoutSeconds: 300             # 5 minute timeout for setup
  sampleProducts: true            # Create sample products

# ============================================================
# Ingress
# ============================================================
ingress:
  enabled: true
  className: nginx
  annotations: {}
  tls:
    enabled: false

# ============================================================
# Resource Quotas (per-namespace)
# ============================================================
quota:
  enabled: true
  cpu: "2"                        # Total CPU for the namespace
  memory: "2Gi"                   # Total memory for the namespace
  pods: "10"                      # Max pods in namespace
  persistentvolumeclaims: "5"     # Max PVCs
  services: "5"                   # Max Services

# ============================================================
# Limit Range (default container limits)
# ============================================================
limitRange:
  enabled: true
  default:
    cpu: "500m"
    memory: "512Mi"
  defaultRequest:
    cpu: "100m"
    memory: "128Mi"
  max:
    cpu: "1"
    memory: "1Gi"

# ============================================================
# Network Policies
# ============================================================
networkPolicies:
  enabled: true
  ingressNamespace: "ingress-nginx"   # Namespace where NGINX Ingress runs

# ============================================================
# RBAC
# ============================================================
rbac:
  create: true

# ============================================================
# Labels applied to all resources
# ============================================================
commonLabels:
  managed-by: "provisioning-platform"
```

---

## 5. Template Naming Conventions

### File Naming

```
{resource-type}-{component}.yaml
```

Examples:
- `mysql-deployment.yaml` — Deployment for MySQL
- `mysql-service.yaml` — Service for MySQL
- `mysql-secret.yaml` — Secret for MySQL
- `wordpress-deployment.yaml` — Deployment for WordPress
- `networkpolicy-default-deny.yaml` — NetworkPolicy for default deny
- `networkpolicy-allow-ingress.yaml` — NetworkPolicy allowing ingress

**Why this convention?** When debugging, you run `ls templates/` and instantly see what resources exist for which component. Grouping by resource type (all deployments first) is less useful than grouping by component (all MySQL resources together) because you typically troubleshoot one component at a time.

### Kubernetes Resource Naming

All Kubernetes resources follow this pattern in their metadata:

```yaml
metadata:
  name: {{ include "chart.fullname" . }}-{component}
  namespace: {{ .Release.Namespace }}
  labels:
    {{- include "chart.labels" . | nindent 4 }}
    app.kubernetes.io/component: {component}
```

Where `chart.fullname` is defined in `_helpers.tpl`:

```yaml
{{- define "chart.fullname" -}}
{{- if .Values.storeId }}
{{- printf "store-%s" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
```

### Standard Labels

Every resource gets these labels (defined in `_helpers.tpl`):

```yaml
{{- define "chart.labels" -}}
app.kubernetes.io/name: {{ include "chart.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ include "chart.chartName" . }}
{{- if .Values.storeId }}
store-id: {{ .Values.storeId }}
{{- end }}
{{- if .Values.userId }}
user-id: {{ .Values.userId }}
{{- end }}
{{- with .Values.commonLabels }}
{{ toYaml . }}
{{- end }}
{{- end }}
```

**Why `app.kubernetes.io/*` labels?** These are the [Kubernetes recommended labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/). Tools like `kubectl`, dashboards, and monitoring systems understand them. Using custom labels instead would mean losing built-in tooling support.

**Why `store-id` and `user-id` custom labels?** These are domain-specific. No standard label exists for them. They enable queries like `kubectl get all -l store-id=abc123` to see all resources for a specific store, or `kubectl get all -l user-id=user-1` to see all resources owned by a user.

---

## 6. _helpers.tpl — Template Helpers

### provisioning-platform/templates/_helpers.tpl

```yaml
{{/* Chart name */}}
{{- define "platform.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Fully qualified name */}}
{{- define "platform.fullname" -}}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- printf "%s" $name | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Chart label */}}
{{- define "platform.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Standard labels */}}
{{- define "platform.labels" -}}
helm.sh/chart: {{ include "platform.chart" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/* Selector labels */}}
{{- define "platform.selectorLabels" -}}
app.kubernetes.io/name: {{ include "platform.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Service account name */}}
{{- define "platform.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "platform.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/* Full domain for a hostname */}}
{{- define "platform.domain" -}}
{{- printf "%s.%s" . $.Values.global.domain }}
{{- end }}
```

### woocommerce-store/templates/_helpers.tpl

```yaml
{{/* Store-specific resource name */}}
{{- define "store.fullname" -}}
{{- printf "store-%s" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Standard labels for store resources */}}
{{- define "store.labels" -}}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 }}
store-id: {{ .Values.storeId | quote }}
user-id: {{ .Values.userId | quote }}
managed-by: provisioning-platform
{{- end }}

{{/* Selector labels for a component */}}
{{- define "store.selectorLabels" -}}
app: {{ . }}
{{- end }}

{{/* MySQL hostname (internal service name) */}}
{{- define "store.mysqlHost" -}}
mysql-service
{{- end }}

{{/* Store URL */}}
{{- define "store.url" -}}
{{- printf "store-%s.%s" .Values.storeId .Values.global.domain }}
{{- end }}

{{/* Generate secret if not exists (idempotent) */}}
{{- define "store.secretValue" -}}
{{- $secret := lookup "v1" "Secret" .Release.Namespace .secretName -}}
{{- if $secret -}}
{{ index $secret.data .key }}
{{- else -}}
{{ randAlphaNum 24 | b64enc }}
{{- end -}}
{{- end -}}
```

---

## 7. How the Platform API Invokes Helm

The platform API doesn't use Helm as a library (no stable Node.js SDK exists). Instead, it executes the `helm` CLI as a child process. The API Docker image includes `helm` and `kubectl` binaries.

### Install (Create Store)

```bash
helm install store-{uuid} ./charts/woocommerce-store \
  --namespace store-{uuid} \
  --create-namespace \
  --values ./charts/woocommerce-store/values.yaml \
  --values ./charts/woocommerce-store/values-{env}.yaml \
  --set storeId={uuid} \
  --set storeName="{name}" \
  --set userId="{userId}" \
  --set global.domain="{domain}" \
  --timeout 10m \
  --wait \
  --atomic
```

**Key flags:**
- `--create-namespace`: Creates the namespace if it doesn't exist
- `--wait`: Waits for all resources to be ready before returning success
- `--atomic`: If install fails, automatically runs `helm uninstall` to clean up. This prevents partial installs from cluttering the cluster.
- `--timeout 10m`: Gives pods up to 10 minutes to become ready (image pulls can be slow)

### Upgrade (Retry / Modify Store)

```bash
helm upgrade store-{uuid} ./charts/woocommerce-store \
  --namespace store-{uuid} \
  --values ./charts/woocommerce-store/values.yaml \
  --values ./charts/woocommerce-store/values-{env}.yaml \
  --set storeId={uuid} \
  --set storeName="{name}" \
  --set userId="{userId}" \
  --timeout 10m \
  --wait
```

### Uninstall (Delete Store)

```bash
helm uninstall store-{uuid} --namespace store-{uuid}
```

Followed by namespace deletion to catch any non-Helm resources:

```bash
kubectl delete namespace store-{uuid} --ignore-not-found
```

### Status Check (Reconciliation)

```bash
helm status store-{uuid} --namespace store-{uuid} -o json
```

Returns release status: `deployed`, `failed`, `pending-install`, `pending-upgrade`, etc.

---

## 8. Helm Tests

### Platform Health Test

```yaml
# provisioning-platform/templates/tests/test-api-health.yaml
apiVersion: v1
kind: Pod
metadata:
  name: "{{ include "platform.fullname" . }}-test-health"
  labels:
    {{- include "platform.labels" . | nindent 4 }}
  annotations:
    "helm.sh/hook": test
spec:
  containers:
  - name: test
    image: curlimages/curl:latest
    command: ['curl', '-f', 'http://api-service:{{ .Values.api.service.port }}/api/health']
  restartPolicy: Never
```

Run with `helm test platform` to verify the API is healthy after install.

---

## 9. Chart Versioning Strategy

```
Chart version (version field):    Incremented when chart templates or structure change
App version (appVersion field):   Incremented when application code changes
```

Both follow SemVer. For this assignment:
- Chart version starts at `0.1.0` (pre-release, not yet stable)
- App version starts at `1.0.0` (application version)

**Why separate versions?** A chart change (e.g., adding a new NetworkPolicy template) is independent from an app change (e.g., fixing a bug in the API). They have different lifecycles.
