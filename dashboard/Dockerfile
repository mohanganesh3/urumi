# =============================================================================
# Stage 1: Build — Install dependencies and build the React application
# =============================================================================
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency manifests first for Docker layer caching
COPY package.json package-lock.json* ./

# Install all dependencies (including devDependencies needed for the build)
RUN npm ci

# Copy source code and configuration files
COPY tsconfig.json tsconfig.node.json vite.config.ts tailwind.config.js postcss.config.js ./
COPY index.html ./
COPY src/ ./src/

# Copy the base tsconfig from the parent directory (needed for extends)
COPY ../tsconfig.base.json /tsconfig.base.json

# Build the application (TypeScript check + Vite production build)
RUN npm run build

# =============================================================================
# Stage 2: Serve — Lightweight nginx container serving static files
# =============================================================================
FROM nginx:alpine AS production

# Remove default nginx static files
RUN rm -rf /usr/share/nginx/html/*

# Copy the built application from the builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy custom nginx configuration for SPA routing
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Expose port 80 for the web server
EXPOSE 80

# nginx runs in the foreground by default with the official image
CMD ["nginx", "-g", "daemon off;"]
