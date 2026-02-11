#!/usr/bin/env bash
# ==============================================================================
# teardown-local.sh — Destroy the local Kind cluster and clean up
#
# This removes the Kind cluster and all resources within it.
# Docker images remain on the host (they're cheap to keep).
#
# Usage:
#   ./scripts/teardown-local.sh          # Interactive (with confirmation)
#   ./scripts/teardown-local.sh --yes    # Non-interactive (skip confirmations)
# ==============================================================================
set -euo pipefail

CLUSTER_NAME="store-platform"
AUTO_YES=false

# Parse flags
for arg in "$@"; do
    case "$arg" in
        --yes|-y) AUTO_YES=true ;;
    esac
done

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }

confirm() {
    if [ "$AUTO_YES" = true ]; then
        return 0
    fi
    local prompt="$1"
    read -rp "$prompt [y/N] " response
    [[ "$response" == [yY] ]]
}

echo ""
echo "================================================"
echo "  Store Provisioning Platform — Teardown"
echo "================================================"
echo ""

# Check if cluster exists
if ! kind get clusters 2>/dev/null | grep -q "^${CLUSTER_NAME}$"; then
    log_warn "Kind cluster '${CLUSTER_NAME}' does not exist. Nothing to tear down."
    exit 0
fi

# Confirm before deleting
if ! confirm "Delete Kind cluster '${CLUSTER_NAME}' and ALL its resources?"; then
    log_info "Aborted."
    exit 0
fi

log_info "Deleting Kind cluster '${CLUSTER_NAME}'..."
kind delete cluster --name "$CLUSTER_NAME"
log_ok "Cluster deleted"

# Clean up kubectl context if it lingers
kubectl config delete-context "kind-${CLUSTER_NAME}" &>/dev/null || true
kubectl config delete-cluster "kind-${CLUSTER_NAME}" &>/dev/null || true

# Optionally clean up Docker images
if confirm "Also remove locally built Docker images?"; then
    log_info "Removing local images..."
    docker rmi store-platform-api:latest 2>/dev/null && log_ok "  Removed store-platform-api" || true
    docker rmi store-platform-dashboard:latest 2>/dev/null && log_ok "  Removed store-platform-dashboard" || true
    docker rmi store-wordpress:latest 2>/dev/null && log_ok "  Removed store-wordpress" || true
    docker rmi store-woo-setup:latest 2>/dev/null && log_ok "  Removed store-woo-setup" || true
fi

echo ""
log_ok "Teardown complete."
echo ""
