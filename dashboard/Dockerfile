# =============================================================================
# Stage 1: Build — Install dependencies and build the React application
# =============================================================================
# Build context must be the PROJECT ROOT (not dashboard/) so tsconfig.base.json
# is accessible.
#   docker build -t store-platform-dashboard:latest -f dashboard/Dockerfile .
# =============================================================================
FROM node:20-alpine AS builder

WORKDIR /build

# Copy root workspace manifests + all workspace package.json files for npm ci.
# npm workspaces requires all referenced workspace dirs to exist.
COPY package.json package-lock.json ./
COPY api/package.json ./api/
COPY dashboard/package.json ./dashboard/

# Install only dashboard workspace dependencies using the root lock file
RUN npm ci --workspace=dashboard

# Copy tsconfig and build config files
COPY tsconfig.base.json ./
COPY dashboard/tsconfig.json dashboard/tsconfig.node.json dashboard/vite.config.ts ./dashboard/
COPY dashboard/tailwind.config.js dashboard/postcss.config.js ./dashboard/
COPY dashboard/index.html ./dashboard/

# Copy source code and build
COPY dashboard/src/ ./dashboard/src/
WORKDIR /build/dashboard
RUN npm run build

# =============================================================================
# Stage 2: Serve — Non-root nginx serving static files on port 8080
# =============================================================================
FROM nginxinc/nginx-unprivileged:alpine AS production

# Remove default static files
USER root
RUN rm -rf /usr/share/nginx/html/*
USER nginx

# Copy built application from builder stage
COPY --from=builder /build/dashboard/dist /usr/share/nginx/html

# Copy custom nginx config for SPA routing + API proxy
COPY dashboard/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
