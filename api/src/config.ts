/**
 * Application configuration loaded from environment variables.
 *
 * Every configuration value has a sensible default for local development.
 * In production, values are injected via Kubernetes ConfigMap/Secret
 * environment variables. The exported config object is frozen to prevent
 * accidental mutation at runtime.
 */

/**
 * Shape of the application configuration.
 */
export interface AppConfig {
  /** HTTP port for the Express server */
  readonly PORT: number;

  /** Runtime environment identifier */
  readonly NODE_ENV: 'development' | 'production' | 'test';

  /** Pino log level */
  readonly LOG_LEVEL: string;

  /** File path for the SQLite database */
  readonly DB_PATH: string;

  /** Path to the WooCommerce Helm chart directory */
  readonly HELM_CHART_PATH: string;

  /** Path to the MedusaJS Helm chart directory */
  readonly HELM_CHART_MEDUSA_PATH: string;

  /** Kubernetes context to use (empty = current context) */
  readonly KUBE_CONTEXT: string;

  /** Base domain for store URLs (nip.io for local, real domain for prod) */
  readonly CLUSTER_DOMAIN: string;

  /** Maximum number of active (non-deleted) stores per user */
  readonly MAX_STORES_PER_USER: number;

  /** Timeout in milliseconds for a single provisioning attempt */
  readonly PROVISIONING_TIMEOUT_MS: number;

  /** Interval in milliseconds between reconciliation loop ticks */
  readonly RECONCILIATION_INTERVAL_MS: number;

  /** Allowed CORS origin (default '*' for development) */
  readonly CORS_ORIGIN: string;

  /** Maximum provisioning retry attempts before permanently failing a store */
  readonly MAX_PROVISION_RETRIES: number;
}

/**
 * Reads an environment variable and returns its value or a default.
 *
 * @param key - Environment variable name
 * @param defaultValue - Fallback value if the variable is not set
 * @returns The environment variable value or the default
 */
function env(key: string, defaultValue: string): string {
  return process.env[key] ?? defaultValue;
}

/**
 * Reads an environment variable as an integer.
 *
 * @param key - Environment variable name
 * @param defaultValue - Fallback numeric value
 * @returns The parsed integer or the default
 */
function envInt(key: string, defaultValue: number): number {
  const raw = process.env[key];
  if (raw === undefined) return defaultValue;
  const parsed = parseInt(raw, 10);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

/**
 * Frozen application configuration object.
 * All values are resolved once at import time from environment variables.
 * No secrets are hardcoded — they are injected via K8s Secrets as env vars.
 */
export const config: AppConfig = Object.freeze({
  PORT: envInt('PORT', 3001),
  NODE_ENV: env('NODE_ENV', 'development') as AppConfig['NODE_ENV'],
  LOG_LEVEL: env('LOG_LEVEL', 'info'),
  DB_PATH: env('DB_PATH', './data/platform.sqlite'),
  HELM_CHART_PATH: env('HELM_CHART_PATH', '/charts/store-woocommerce'),
  HELM_CHART_MEDUSA_PATH: env('HELM_CHART_MEDUSA_PATH', '/charts/store-medusa'),
  KUBE_CONTEXT: env('KUBE_CONTEXT', ''),
  CLUSTER_DOMAIN: env('CLUSTER_DOMAIN', '127.0.0.1.nip.io'),
  MAX_STORES_PER_USER: envInt('MAX_STORES_PER_USER', 3),
  PROVISIONING_TIMEOUT_MS: envInt('PROVISIONING_TIMEOUT_MS', 600_000),
  RECONCILIATION_INTERVAL_MS: envInt('RECONCILIATION_INTERVAL_MS', 30_000),
  CORS_ORIGIN: env('CORS_ORIGIN', '*'),
  MAX_PROVISION_RETRIES: envInt('MAX_PROVISION_RETRIES', 3),
});
