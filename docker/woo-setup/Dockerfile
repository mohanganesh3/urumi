# WooCommerce setup job image.
# Combines WP-CLI with WordPress core files + WooCommerce plugin so the setup job
# can run `wp core install`, `wp plugin activate woocommerce`, and create products
# by connecting directly to the shared MySQL database.
#
# The WordPress entrypoint in the main container handles wp-config.php creation,
# but this image needs its own copy of WordPress files for WP-CLI to work.
FROM store-wordpress:latest AS wordpress-source

FROM wordpress:cli-2.9-php8.2

# Copy WordPress core + WooCommerce from the custom WordPress image
COPY --from=wordpress-source /usr/src/wordpress /var/www/html

# Install curl for health-check polling (base image runs as non-root)
USER root
RUN apk add --no-cache curl

# WP-CLI runs as www-data by default in this image
USER www-data
WORKDIR /var/www/html
