#!/usr/bin/env bash
# ==============================================================================
# setup-local.sh — Set up the local Kind cluster with NGINX Ingress
#
# This script is idempotent: safe to run multiple times.
# It creates a Kind cluster, installs NGINX Ingress Controller,
# builds Docker images, loads them into the cluster, and deploys
# the platform via Helm.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CLUSTER_NAME="store-platform"
KIND_CONFIG="$PROJECT_ROOT/kind-config.yaml"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

# ─────────────────────────────────────────────────────────────
# Step 0: Check prerequisites
# ─────────────────────────────────────────────────────────────
check_prerequisites() {
    log_info "Checking prerequisites..."

    local missing=()

    command -v docker  &>/dev/null || missing+=("docker")
    command -v kind    &>/dev/null || missing+=("kind")
    command -v kubectl &>/dev/null || missing+=("kubectl")
    command -v helm    &>/dev/null || missing+=("helm")

    if [ ${#missing[@]} -gt 0 ]; then
        log_error "Missing required tools: ${missing[*]}"
        echo ""
        echo "Install them:"
        echo "  docker:  https://docs.docker.com/get-docker/"
        echo "  kind:    brew install kind"
        echo "  kubectl: brew install kubectl"
        echo "  helm:    brew install helm"
        exit 1
    fi

    # Verify Docker is running
    if ! docker info &>/dev/null; then
        log_error "Docker daemon is not running. Start Docker Desktop first."
        exit 1
    fi

    log_ok "All prerequisites satisfied"
}

# ─────────────────────────────────────────────────────────────
# Step 1: Create Kind cluster (idempotent)
# ─────────────────────────────────────────────────────────────
create_cluster() {
    if kind get clusters 2>/dev/null | grep -q "^${CLUSTER_NAME}$"; then
        log_ok "Kind cluster '${CLUSTER_NAME}' already exists"

        # Ensure kubectl context is set
        kubectl cluster-info --context "kind-${CLUSTER_NAME}" &>/dev/null || {
            log_warn "Cluster exists but context is broken. Recreating..."
            kind delete cluster --name "$CLUSTER_NAME"
            kind create cluster --config "$KIND_CONFIG"
        }
    else
        log_info "Creating Kind cluster '${CLUSTER_NAME}'..."
        kind create cluster --config "$KIND_CONFIG"
        log_ok "Kind cluster created"
    fi

    # Set kubectl context
    kubectl config use-context "kind-${CLUSTER_NAME}" &>/dev/null
    log_ok "kubectl context set to kind-${CLUSTER_NAME}"
}

# ─────────────────────────────────────────────────────────────
# Step 2: Install NGINX Ingress Controller (idempotent)
# ─────────────────────────────────────────────────────────────
install_ingress() {
    if kubectl get namespace ingress-nginx &>/dev/null; then
        log_ok "NGINX Ingress namespace already exists"
    else
        log_info "Installing NGINX Ingress Controller (Kind-specific manifest)..."
        kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml
        log_ok "NGINX Ingress Controller installed"
    fi

    log_info "Waiting for Ingress Controller pods to exist..."
    for i in $(seq 1 30); do
        if kubectl get pods -n ingress-nginx -l app.kubernetes.io/component=controller 2>/dev/null | grep -q .; then
            break
        fi
        sleep 2
    done

    log_info "Waiting for Ingress Controller to be ready (up to 120s)..."
    kubectl wait --namespace ingress-nginx \
        --for=condition=ready pod \
        --selector=app.kubernetes.io/component=controller \
        --timeout=120s

    log_ok "NGINX Ingress Controller is ready"
}

# ─────────────────────────────────────────────────────────────
# Step 3: Build Docker images
# API and Dashboard Dockerfiles expect the project root as
# build context (they COPY tsconfig.base.json, helm charts, etc).
# WordPress images use their own directory as context.
# ─────────────────────────────────────────────────────────────
build_images() {
    log_info "Building Docker images..."

    # Platform API (built from project root for tsconfig + helm chart access)
    log_info "  Building store-platform-api..."
    docker build -t store-platform-api:latest \
        -f "$PROJECT_ROOT/api/Dockerfile" \
        "$PROJECT_ROOT"
    log_ok "  store-platform-api built"

    # Dashboard (built from project root for tsconfig access)
    log_info "  Building store-platform-dashboard..."
    docker build -t store-platform-dashboard:latest \
        -f "$PROJECT_ROOT/dashboard/Dockerfile" \
        "$PROJECT_ROOT"
    log_ok "  store-platform-dashboard built"

    # Custom WordPress + WooCommerce image
    log_info "  Building store-wordpress..."
    docker build -t store-wordpress:latest \
        "$PROJECT_ROOT/docker/wordpress-woocommerce"
    log_ok "  store-wordpress built"

    # WooCommerce setup job image (depends on store-wordpress:latest)
    log_info "  Building store-woo-setup..."
    docker build -t store-woo-setup:latest \
        "$PROJECT_ROOT/docker/woo-setup"
    log_ok "  store-woo-setup built"

    # MedusaJS setup job image
    log_info "  Building store-medusa-setup..."
    docker build -t store-medusa-setup:latest \
        "$PROJECT_ROOT/docker/medusa-setup"
    log_ok "  store-medusa-setup built"
}

# ─────────────────────────────────────────────────────────────
# Step 4: Load images into Kind cluster
# ─────────────────────────────────────────────────────────────
load_images() {
    log_info "Loading images into Kind cluster..."

    local images=(
        "store-platform-api:latest"
        "store-platform-dashboard:latest"
        "store-wordpress:latest"
        "store-woo-setup:latest"
        "store-medusa-setup:latest"
    )

    for img in "${images[@]}"; do
        if docker image inspect "$img" &>/dev/null; then
            kind load docker-image "$img" --name "$CLUSTER_NAME"
            log_ok "  Loaded $img"
        else
            log_warn "  Image $img not found locally — skipping"
        fi
    done
}

# ─────────────────────────────────────────────────────────────
# Step 5: Deploy platform via Helm
# ─────────────────────────────────────────────────────────────
deploy_platform() {
    local chart_dir="$PROJECT_ROOT/helm/store-platform"

    if [ ! -f "$chart_dir/Chart.yaml" ]; then
        log_error "Platform Helm chart not found at $chart_dir"
        exit 1
    fi

    log_info "Deploying platform via Helm..."

    helm upgrade --install platform "$chart_dir" \
        --namespace provisioning-platform \
        --create-namespace \
        --values "$chart_dir/values.yaml" \
        --values "$chart_dir/values-local.yaml" \
        --timeout 5m \
        --wait

    log_ok "Platform deployed"
}

# ─────────────────────────────────────────────────────────────
# Step 6: Wait for platform pods to be ready
# ─────────────────────────────────────────────────────────────
wait_for_platform() {
    log_info "Waiting for platform pods to be ready (up to 120s)..."

    kubectl wait --namespace provisioning-platform \
        --for=condition=ready pod \
        --selector=app.kubernetes.io/component=api \
        --timeout=120s

    kubectl wait --namespace provisioning-platform \
        --for=condition=ready pod \
        --selector=app.kubernetes.io/component=dashboard \
        --timeout=120s

    log_ok "Platform pods are ready"
}

# ─────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────
main() {
    echo ""
    echo "================================================"
    echo "  Store Provisioning Platform — Local Setup"
    echo "================================================"
    echo ""

    check_prerequisites
    create_cluster
    install_ingress
    build_images
    load_images
    deploy_platform
    wait_for_platform

    echo ""
    echo "================================================"
    log_ok "Local environment is ready!"
    echo "================================================"
    echo ""
    echo "  Cluster:     kind-${CLUSTER_NAME}"
    echo ""
    echo "  Dashboard:   http://platform.127.0.0.1.nip.io"
    echo "  API:         http://api.127.0.0.1.nip.io/api/health"
    echo ""
    echo "  DNS:         Using nip.io (no /etc/hosts needed)"
    echo "               All *.127.0.0.1.nip.io resolves to 127.0.0.1"
    echo ""
    echo "  Usage:"
    echo "    1. Open http://platform.127.0.0.1.nip.io in your browser"
    echo "    2. Click 'Create Store' to provision a WooCommerce store"
    echo "    3. Wait for status to change from Provisioning -> Ready"
    echo "    4. Click the store URL to visit the storefront"
    echo ""
    echo "  Useful commands:"
    echo "    kubectl get pods -n provisioning-platform    # Platform pods"
    echo "    kubectl get ns                               # All namespaces"
    echo "    helm list -A                                 # All Helm releases"
    echo "    ./scripts/teardown-local.sh                  # Destroy everything"
    echo ""
}

main "$@"
