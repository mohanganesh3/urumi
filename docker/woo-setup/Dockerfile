# WooCommerce setup job image.
# Combines WP-CLI with WordPress core files + WooCommerce plugin so the setup job
# can run `wp core install`, `wp plugin activate woocommerce`, and create products
# by connecting directly to the shared MySQL database.
#
# IMPORTANT: We do NOT use "COPY --from=wordpress-image" to get WordPress files.
# Docker Desktop on macOS has a storage driver issue where files in base image layers
# appear as 0-byte stubs during multi-stage "COPY --from". Instead, we download
# WordPress core and WooCommerce directly using WP-CLI, which produces real files.
#
# The wordpress:cli base image declares VOLUME /var/www/html, so we use /opt/wordpress
# to avoid that path entirely. All WP-CLI commands in setup-job.yaml use --path=/opt/wordpress.
FROM wordpress:cli-2.9-php8.2

USER root
RUN apk add --no-cache curl unzip

# Download WordPress core directly — produces real files, not 0-byte stubs
RUN wp core download --version=6.6 --path=/opt/wordpress --allow-root

# Download WooCommerce plugin (same version as the store-wordpress image)
# Can't use `wp plugin install` during build (needs wp-config.php + MySQL),
# so we download and extract the zip directly.
RUN curl -fsSL -o /tmp/woocommerce.zip "https://downloads.wordpress.org/plugin/woocommerce.9.5.1.zip" \
    && unzip -q /tmp/woocommerce.zip -d /opt/wordpress/wp-content/plugins/ \
    && rm /tmp/woocommerce.zip

# Bundle deterministic sample product images locally so the setup job can
# import them without internet access at runtime.
RUN mkdir -p /opt/setup-assets \
    && cp /opt/wordpress/wp-content/plugins/woocommerce/assets/images/previews/tshirt.jpg \
      /opt/setup-assets/classic-tshirt.jpg \
    && cp /opt/wordpress/wp-content/plugins/woocommerce/assets/images/pattern-placeholders/road-sport-vintage-wheel-retro-old.jpg \
      /opt/setup-assets/running-shoes.jpg \
    && cp /opt/wordpress/wp-content/plugins/woocommerce/assets/images/pattern-placeholders/man-person-music-black-and-white-white-photography.jpg \
      /opt/setup-assets/wireless-headphones.jpg \
    && chown -R www-data:www-data /opt/setup-assets

USER www-data
WORKDIR /opt/wordpress
