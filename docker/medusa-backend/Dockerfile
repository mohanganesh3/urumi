# MedusaJS Backend - Minimal Working Setup
FROM node:18-bullseye-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    python3 \
    make \
    g++ \
    postgresql-client \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

# Install Medusa CLI globally
RUN npm install -g @medusajs/medusa-cli@1.3.22

# Create medusa-config.js
RUN cat > /app/medusa-config.js <<'EOF'
module.exports = {
  projectConfig: {
    redis_url: process.env.REDIS_URL || "redis://localhost:6379",
    database_url: process.env.DATABASE_URL,
    database_type: "postgres",
    store_cors: process.env.STORE_CORS || "*",
    admin_cors: process.env.ADMIN_CORS || "*",
    database_extra: {},
  },
  modules: {},
  plugins: [
    {
      resolve: "medusa-fulfillment-manual",
      options: {},
    },
    {
      resolve: "medusa-payment-manual",
      options: {},
    },
  ],
};
EOF

# Create package.json with stable working versions
RUN cat > /app/package.json <<'EOF'
{
  "name": "medusa-store",
  "version": "0.1.0",
  "description": "Medusa Store",
  "scripts": {
    "serve": "medusa start",
    "start": "medusa develop",
    "build": "medusa-admin build",
    "seed": "medusa seed -f ./data/seed.json"
  },
  "dependencies": {
    "@medusajs/admin": "7.1.11",
    "@medusajs/cache-inmemory": "^1.8.10",
    "@medusajs/cache-redis": "^1.9.1",
    "@medusajs/event-bus-local": "^1.9.9",
    "@medusajs/event-bus-redis": "^1.8.13",
    "@medusajs/file-local": "^1.0.4",
    "@medusajs/medusa": "1.20.9",
    "body-parser": "^1.20.2",
    "cors": "^2.8.5",
    "dotenv": "16.4.5",
    "express": "^4.21.2",
    "medusa-fulfillment-manual": "^1.1.41",
    "medusa-interfaces": "^1.3.10",
    "medusa-payment-manual": "^1.0.24",
    "medusa-payment-stripe": "^6.0.9",
    "prism-react-renderer": "^2.4.0",
    "typeorm": "0.3.17"
  },
  "devDependencies": {
    "@babel/cli": "^7.25.9",
    "@babel/core": "^7.26.0",
    "@babel/preset-typescript": "^7.26.0",
    "@medusajs/medusa-cli": "^1.3.22",
    "@types/express": "^4.17.21",
    "@types/node": "^22.10.2"
  }
}
EOF

# Install all dependencies
RUN npm install --legacy-peer-deps --loglevel=error

# Create necessary directories
RUN mkdir -p /app/data /app/uploads /app/dist

# Create startup script
RUN cat > /app/start.sh <<'STARTEOF'
#!/bin/bash
set -e

echo "Waiting for PostgreSQL..."
until pg_isready -d "$DATABASE_URL" > /dev/null 2>&1; do
  echo "  PostgreSQL not ready, waiting..."
  sleep 2
done
echo "✓ PostgreSQL is ready!"

echo "Running Medusa CLI migrations..."
npx medusa migrations run 2>&1

echo "Setting up store defaults (payment/fulfillment providers, region, admin user)..."
PGPASSWORD="${DATABASE_PASSWORD:-postgres}" psql "$DATABASE_URL" <<'SQLEOF'
-- Insert payment provider if not exists
INSERT INTO payment_provider (id, is_installed)
VALUES ('manual', true)
ON CONFLICT (id) DO UPDATE SET is_installed = true;

-- Insert fulfillment provider if not exists  
INSERT INTO fulfillment_provider (id, is_installed)
VALUES ('manual', true)
ON CONFLICT (id) DO UPDATE SET is_installed = true;

-- Insert default region if not exists
DO $$
DECLARE
    region_uuid UUID;
    store_uuid UUID;
    country_id INT;
BEGIN
    -- Check if region exists
    SELECT id INTO region_uuid FROM region WHERE name = 'Default Region' LIMIT 1;
    
    IF region_uuid IS NULL THEN
        -- Create region
        region_uuid := gen_random_uuid();
        INSERT INTO region (id, name, currency_code, tax_rate, created_at, updated_at)
        VALUES (region_uuid, 'Default Region', 'usd', 0, NOW(), NOW());
        
        -- Link USD currency to region
        INSERT INTO currency (code, symbol, symbol_native, name, created_at, updated_at)
        VALUES ('usd', '$', '$', 'US Dollar', NOW(), NOW())
        ON CONFLICT (code) DO NOTHING;
        
        -- Link country to region (USA)
        UPDATE country SET region_id = region_uuid WHERE iso_2 = 'us';
        
        -- Create default store and link to region
        SELECT id INTO store_uuid FROM store LIMIT 1;
        IF store_uuid IS NULL THEN
            store_uuid := gen_random_uuid();
            INSERT INTO store (id, name, default_currency_code, created_at, updated_at)
            VALUES (store_uuid, 'Medusa Store', 'usd', NOW(), NOW());
        END IF;
        
        -- Link payment provider to region
        INSERT INTO region_payment_provider (region_id, provider_id, created_at, updated_at)
        VALUES (region_uuid, 'manual', NOW(), NOW())
        ON CONFLICT DO NOTHING;
        
        -- Link fulfillment provider to region
        INSERT INTO region_fulfillment_provider (region_id, provider_id, created_at, updated_at)
        VALUES (region_uuid, 'manual', NOW(), NOW())
        ON CONFLICT DO NOTHING;
        
        RAISE NOTICE '✓ Default region and store created';
    ELSE
        RAISE NOTICE '✓ Default region already exists';
    END IF;
    
    -- Create admin user if not exists
    IF NOT EXISTS (SELECT 1 FROM "user" WHERE email = '${ADMIN_EMAIL:-admin@medusajs.com}') THEN
        INSERT INTO "user" (id, email, password_hash, role, created_at, updated_at)
        VALUES (
            gen_random_uuid(),
            '${ADMIN_EMAIL:-admin@medusajs.com}',
            '$2b$10$kJW8K9ZKqC3HcZQzM9vH3.N8YZG5xqhYrJQPvmqK3gJZKQGKBFyLO',
            'admin',
            NOW(),
            NOW()
        );
        RAISE NOTICE '✓ Admin user created (default password: supersecret)';
    ELSE
        RAISE NOTICE '✓ Admin user already exists';
    END IF;
END $$;
SQLEOF

echo "✓ Store setup complete!"
echo "Starting Medusa server on port 9000..."
exec npx medusa start
STARTEOF

RUN chmod +x /app/start.sh

# Run as non-root user (node user already exists with UID 1000)
RUN chown -R node:node /app
USER node

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=5 \
  CMD curl -f http://localhost:9000/health || exit 1

CMD ["/app/start.sh"]
