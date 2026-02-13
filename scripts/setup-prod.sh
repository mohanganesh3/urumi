#!/usr/bin/env bash
# ==============================================================================
# setup-prod.sh — Production deployment guide for k3s VPS
#
# This script documents the production setup steps. It can be run on a fresh
# Ubuntu 22.04+ VPS to set up k3s, NGINX Ingress, cert-manager, and deploy
# the Store Provisioning Platform.
#
# Prerequisites:
#   - Ubuntu 22.04 LTS VPS (2+ vCPU, 4+ GB RAM, 40+ GB disk)
#   - A domain with wildcard DNS: *.stores.yourdomain.com → VPS IP
#   - SSH access as root or sudo user
#
# Usage:
#   1. Update DOMAIN and EMAIL variables below
#   2. scp this script to your VPS
#   3. ssh to VPS and run: sudo bash setup-prod.sh
# ==============================================================================
set -euo pipefail

# ─────────────────────────────────────────────────────────────
# CONFIGURATION — Update these before running
# ─────────────────────────────────────────────────────────────
DOMAIN="${DOMAIN:-stores.yourdomain.com}"
EMAIL="${EMAIL:-admin@yourdomain.com}"
REGISTRY="${REGISTRY:-docker.io/yourusername}"
IMAGE_TAG="${IMAGE_TAG:-latest}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

echo ""
echo "================================================"
echo "  Store Provisioning Platform — Prod Setup"
echo "================================================"
echo ""
echo "  Domain:   ${DOMAIN}"
echo "  Email:    ${EMAIL}"
echo "  Registry: ${REGISTRY}"
echo "  ImageTag: ${IMAGE_TAG}"
echo ""

# ─────────────────────────────────────────────────────────────
# Step 1: Install k3s (without Traefik — we use NGINX Ingress)
# ─────────────────────────────────────────────────────────────
install_k3s() {
    if command -v k3s &>/dev/null; then
        log_ok "k3s is already installed"
        return
    fi

    log_info "Installing k3s (without Traefik)..."
    curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="--disable=traefik" sh -

    # Configure kubectl for the current user
    mkdir -p ~/.kube
    sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
    sudo chown "$(id -u):$(id -g)" ~/.kube/config
    export KUBECONFIG=~/.kube/config

    log_ok "k3s installed and configured"
}

# ─────────────────────────────────────────────────────────────
# Step 2: Install Helm
# ─────────────────────────────────────────────────────────────
install_helm() {
    if command -v helm &>/dev/null; then
        log_ok "Helm is already installed"
        return
    fi

    log_info "Installing Helm 3..."
    curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash
    log_ok "Helm installed"
}

# ─────────────────────────────────────────────────────────────
# Step 3: Install NGINX Ingress Controller
# ─────────────────────────────────────────────────────────────
install_ingress() {
    if kubectl get namespace ingress-nginx &>/dev/null; then
        log_ok "NGINX Ingress already installed"
        return
    fi

    log_info "Installing NGINX Ingress Controller via Helm..."
    helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx
    helm repo update

    helm install ingress-nginx ingress-nginx/ingress-nginx \
        --namespace ingress-nginx \
        --create-namespace \
        --set controller.publishService.enabled=true

    log_info "Waiting for Ingress Controller..."
    kubectl wait --namespace ingress-nginx \
        --for=condition=ready pod \
        --selector=app.kubernetes.io/component=controller \
        --timeout=120s

    log_ok "NGINX Ingress Controller ready"
}

# ─────────────────────────────────────────────────────────────
# Step 4: Install cert-manager for Let's Encrypt TLS
# ─────────────────────────────────────────────────────────────
install_cert_manager() {
    if kubectl get namespace cert-manager &>/dev/null; then
        log_ok "cert-manager already installed"
        return
    fi

    log_info "Installing cert-manager..."
    helm repo add jetstack https://charts.jetstack.io
    helm repo update

    helm install cert-manager jetstack/cert-manager \
        --namespace cert-manager \
        --create-namespace \
        --set crds.enabled=true

    log_info "Waiting for cert-manager..."
    kubectl wait --namespace cert-manager \
        --for=condition=ready pod \
        --selector=app.kubernetes.io/instance=cert-manager \
        --timeout=120s

    # Create Let's Encrypt ClusterIssuer
    kubectl apply -f - <<EOF
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt-prod
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory
    email: ${EMAIL}
    privateKeySecretRef:
      name: letsencrypt-prod
    solvers:
    - http01:
        ingress:
          class: nginx
EOF

    log_ok "cert-manager installed with Let's Encrypt production issuer"
}

# ─────────────────────────────────────────────────────────────
# Step 5: Deploy the platform
# ─────────────────────────────────────────────────────────────
deploy_platform() {
    log_info "Deploying Store Provisioning Platform..."

    # Ensure Helm chart exists
    if [ ! -f "./helm/store-platform/Chart.yaml" ]; then
        log_error "Helm chart not found. Clone the repo first."
        exit 1
    fi

    helm upgrade --install platform ./helm/store-platform \
        --namespace provisioning-platform \
        --create-namespace \
        --values ./helm/store-platform/values.yaml \
        --values ./helm/store-platform/values-prod.yaml \
        --set global.domain="${DOMAIN}" \
        --set api.image.repository="${REGISTRY}/store-platform-api" \
        --set api.image.tag="${IMAGE_TAG}" \
        --set dashboard.image.repository="${REGISTRY}/store-platform-dashboard" \
        --set dashboard.image.tag="${IMAGE_TAG}" \
        --timeout 5m \
        --wait

    log_ok "Platform deployed"
}

# ─────────────────────────────────────────────────────────────
# Step 6: Verify
# ─────────────────────────────────────────────────────────────
verify() {
    echo ""
    echo "================================================"
    log_ok "Production setup complete!"
    echo "================================================"
    echo ""
    echo "  Platform Dashboard: https://platform.${DOMAIN}"
    echo "  Platform API:       https://api.${DOMAIN}"
    echo ""
    echo "  Useful commands:"
    echo "    kubectl get pods -A                   # All pods"
    echo "    kubectl get ingress -A                # All ingress rules"
    echo "    helm list -A                          # All Helm releases"
    echo "    kubectl logs -n provisioning-platform deploy/platform-api  # API logs"
    echo ""
    echo "  DNS setup required:"
    echo "    Add wildcard A record: *.${DOMAIN} → $(curl -s ifconfig.me)"
    echo ""
}

# ─────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────
main() {
    install_k3s
    install_helm
    install_ingress
    install_cert_manager
    deploy_platform
    verify
}

main "$@"
