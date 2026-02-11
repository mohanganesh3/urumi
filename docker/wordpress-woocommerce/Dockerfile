# Custom WordPress image with WooCommerce plugin pre-installed.
# The official wordpress:6.4 image copies /usr/src/wordpress to /var/www/html
# during its entrypoint, so placing WooCommerce into /usr/src/wordpress/wp-content/plugins
# ensures it's available on first boot without any manual setup.

# Download in a separate stage to avoid curl/library issues in the WordPress image on arm64
FROM alpine:3 AS downloader
RUN wget -O /tmp/woocommerce.zip "https://downloads.wordpress.org/plugin/woocommerce.9.5.1.zip"

FROM wordpress:6.4-php8.2-apache

COPY --from=downloader /tmp/woocommerce.zip /tmp/woocommerce.zip
RUN apt-get update && \
    apt-get install -y --no-install-recommends unzip && \
    unzip /tmp/woocommerce.zip -d /usr/src/wordpress/wp-content/plugins/ && \
    chown -R www-data:www-data /usr/src/wordpress/wp-content/plugins/woocommerce && \
    rm /tmp/woocommerce.zip && \
    apt-get purge -y unzip && \
    apt-get autoremove -y && \
    rm -rf /var/lib/apt/lists/*
