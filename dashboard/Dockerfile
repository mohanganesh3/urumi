# =============================================================================
# Stage 1: Build — Install dependencies and build the React application
# =============================================================================
# Build context must be the PROJECT ROOT (not dashboard/) so tsconfig.base.json
# is accessible.
#   docker build -t store-platform-dashboard:latest -f dashboard/Dockerfile .
# =============================================================================
FROM node:20-alpine AS builder

WORKDIR /build

# Copy tsconfig.base.json (dashboard/tsconfig.json extends ../tsconfig.base.json)
COPY tsconfig.base.json ./

# Copy dependency manifests for layer caching
COPY dashboard/package.json dashboard/package-lock.json* ./dashboard/

WORKDIR /build/dashboard
RUN npm ci

# Copy all build configuration and source files
COPY dashboard/tsconfig.json dashboard/tsconfig.node.json dashboard/vite.config.ts ./
COPY dashboard/tailwind.config.js dashboard/postcss.config.js ./
COPY dashboard/index.html ./
COPY dashboard/src/ ./src/

# Build the application (TypeScript check + Vite production build)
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
