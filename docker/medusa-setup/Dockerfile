# Medusa Setup Job Image
# Includes Node.js 20, Medusa CLI, psql, redis-cli for initialization
FROM node:20-alpine

# Install PostgreSQL client, Redis CLI, and curl
RUN apk add --no-cache \
    postgresql-client \
    redis \
    curl

# Install Medusa CLI globally
RUN npm install -g @medusajs/medusa-cli

# Create app directory
WORKDIR /app

# Create sample products seed file
RUN mkdir -p /app/data && \
    cat > /app/data/seed.json <<'EOF'
{
  "store": {
    "default_currency_code": "usd",
    "currencies": ["usd"]
  },
  "regions": [
    {
      "name": "North America",
      "currency_code": "usd",
      "countries": ["us", "ca"],
      "tax_rate": 0,
      "payment_providers": ["manual"],
      "fulfillment_providers": ["manual"]
    }
  ],
  "products": [
    {
      "title": "Classic T-Shirt",
      "description": "A comfortable cotton t-shirt perfect for everyday wear",
      "handle": "classic-tshirt",
      "is_giftcard": false,
      "status": "published",
      "variants": [
        {
          "title": "Medium",
          "prices": [{"amount": 2999, "currency_code": "usd"}],
          "options": [{"option_id": "size", "value": "M"}],
          "inventory_quantity": 100
        }
      ]
    },
    {
      "title": "Running Shoes",
      "description": "Lightweight running shoes for everyday athletes",
      "handle": "running-shoes",
      "is_giftcard": false,
      "status": "published",
      "variants": [
        {
          "title": "Size 9",
          "prices": [{"amount": 8999, "currency_code": "usd"}],
          "options": [{"option_id": "size", "value": "9"}],
          "inventory_quantity": 50
        }
      ]
    },
    {
      "title": "Wireless Headphones",
      "description": "Bluetooth wireless headphones with noise cancellation",
      "handle": "wireless-headphones",
      "is_giftcard": false,
      "status": "published",
      "variants": [
        {
          "title": "Black",
          "prices": [{"amount": 4999, "currency_code": "usd"}],
          "options": [{"option_id": "color", "value": "Black"}],
          "inventory_quantity": 75
        }
      ]
    }
  ]
}
EOF

# Set the entrypoint to sh (scripts will be provided via job command)
ENTRYPOINT ["/bin/sh"]
