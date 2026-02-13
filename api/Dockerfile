# =============================================================================
# Stage 1: Builder — Install dependencies and compile TypeScript
# =============================================================================
# Build context must be the PROJECT ROOT (not api/), so tsconfig.base.json
# extends chain and Helm chart files are accessible.
#   docker build -t store-platform-api:latest -f api/Dockerfile .
# =============================================================================
FROM node:20-alpine AS builder

WORKDIR /build

# Copy root workspace manifests + all workspace package.json files for npm ci.
# npm workspaces requires all referenced workspace dirs to exist.
COPY package.json package-lock.json ./
COPY api/package.json ./api/
COPY dashboard/package.json ./dashboard/

# Install only api workspace dependencies using the root lock file
RUN npm ci --workspace=api

# Copy tsconfig files (api/tsconfig.json extends ../tsconfig.base.json)
COPY tsconfig.base.json ./
COPY api/tsconfig.json ./api/

# Copy source code and compile
COPY api/src/ ./api/src/
WORKDIR /build/api
RUN npm run build

# =============================================================================
# Stage 2: Runtime — Production image with Helm, kubectl, and chart files
# =============================================================================
FROM node:20-alpine AS runtime

# Install Helm and kubectl (arch-aware for arm64/amd64)
RUN apk add --no-cache curl bash openssl && \
    ARCH=$(uname -m | sed 's/x86_64/amd64/' | sed 's/aarch64/arm64/') && \
    curl -LO "https://dl.k8s.io/release/$(curl -L -s https://dl.k8s.io/release/stable.txt)/bin/linux/${ARCH}/kubectl" && \
    chmod +x kubectl && mv kubectl /usr/local/bin/ && \
    curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash && \
    apk del curl bash

WORKDIR /app

# Install production dependencies only (need both workspace manifests)
COPY package.json package-lock.json ./
COPY api/package.json ./api/
COPY dashboard/package.json ./dashboard/
RUN npm ci --workspace=api --omit=dev && npm cache clean --force

# Copy compiled output from builder
COPY --from=builder /build/api/dist ./api/dist

# Include the Helm charts for store provisioning.
# The provisioning service shells out to `helm install` using these paths.
COPY helm/store-woocommerce /charts/store-woocommerce
COPY helm/store-medusa /charts/store-medusa

# Create data directory for SQLite with proper ownership
RUN mkdir -p /app/data && chown -R node:node /app/data

# Run as non-root user
USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3001/api/health || exit 1

CMD ["node", "api/dist/index.js"]
