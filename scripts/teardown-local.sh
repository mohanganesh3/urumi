#!/usr/bin/env bash
# ==============================================================================
# teardown-local.sh — Destroy the local Kind cluster and clean up
#
# This removes the Kind cluster and all resources within it.
# Docker images remain on the host (they're cheap to keep).
# ==============================================================================
set -euo pipefail

CLUSTER_NAME="store-platform"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }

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
read -rp "Delete Kind cluster '${CLUSTER_NAME}' and ALL its resources? [y/N] " confirm
if [[ "$confirm" != [yY] ]]; then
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
read -rp "Also remove locally built Docker images? [y/N] " clean_images
if [[ "$clean_images" == [yY] ]]; then
    log_info "Removing local images..."
    docker rmi store-platform-api:latest 2>/dev/null && log_ok "  Removed store-platform-api" || true
    docker rmi store-platform-dashboard:latest 2>/dev/null && log_ok "  Removed store-platform-dashboard" || true
    docker rmi store-wordpress:latest 2>/dev/null && log_ok "  Removed store-wordpress" || true
    docker rmi store-woo-setup:latest 2>/dev/null && log_ok "  Removed store-woo-setup" || true
fi

# Clean up SQLite database from local dev
if [ -f "./api/data/platform.sqlite" ]; then
    read -rp "Also remove local SQLite database? [y/N] " clean_db
    if [[ "$clean_db" == [yY] ]]; then
        rm -f ./api/data/platform.sqlite
        log_ok "Local database removed"
    fi
fi

echo ""
log_ok "Teardown complete."
echo ""
