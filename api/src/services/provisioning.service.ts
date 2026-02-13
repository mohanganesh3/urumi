/**
 * Store provisioning orchestrator service.
 *
 * Coordinates the full lifecycle of store provisioning:
 * 1. Sets status to PROVISIONING and logs audit entry
 * 2. Builds Helm values from store metadata
 * 3. Executes `helm install` via HelmExecutor
 * 4. Monitors pods until all are ready
 * 5. Updates status to READY with store/admin URLs
 * 6. On failure, marks FAILED with error message
 *
 * Also handles store deletion and retry flows.
 * Each method is designed to be called by the API routes (for user-initiated
 * actions) or by the Reconciler (for crash recovery and convergence).
 */

import type { Store } from '../types/store.js';
import type { HelmExecutor } from './helm-executor.js';
import type { KubernetesClient } from './kubernetes-client.js';
import type { StoreRepository } from '../repositories/store.repository.js';
import type { EventRepository } from '../repositories/event.repository.js';
import type { AuditRepository } from '../repositories/audit.repository.js';
import type { AppConfig } from '../config.js';
import { logger } from '../middleware/logger.js';

/** Interval in ms between pod readiness checks during provisioning */
const POD_POLL_INTERVAL_MS = 5_000;
/** Timeout for a single HTTP probe against the store URL */
const STORE_HTTP_PROBE_TIMEOUT_MS = 5_000;

/**
 * Orchestrates store provisioning, deletion, and retry operations.
 * This is the core business logic layer that ties together Helm,
 * Kubernetes, and the database.
 */
export class ProvisioningService {
  private readonly helmExecutor: HelmExecutor;
  private readonly kubeClient: KubernetesClient;
  private readonly storeRepo: StoreRepository;
  private readonly eventRepo: EventRepository;
  private readonly auditRepo: AuditRepository;
  private readonly config: AppConfig;

  /**
   * Creates a ProvisioningService instance.
   *
   * @param helmExecutor - Helm CLI executor for install/upgrade/uninstall
   * @param kubeClient - Kubernetes API client for pod monitoring
   * @param storeRepo - Store data access
   * @param eventRepo - Store event data access
   * @param auditRepo - Audit log data access
   * @param config - Application configuration
   */
  constructor(
    helmExecutor: HelmExecutor,
    kubeClient: KubernetesClient,
    storeRepo: StoreRepository,
    eventRepo: EventRepository,
    auditRepo: AuditRepository,
    config: AppConfig,
  ) {
    this.helmExecutor = helmExecutor;
    this.kubeClient = kubeClient;
    this.storeRepo = storeRepo;
    this.eventRepo = eventRepo;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  /**
   * Provisions a new store by executing the full Helm install flow.
   *
   * This method is async and long-running (2-10 minutes). It is called
   * asynchronously after the API returns 202 Accepted to the client.
   *
   * Flow:
   * 1. Update status to PROVISIONING
   * 2. Log audit entry for provision start
   * 3. Build Helm --set values from store metadata
   * 4. Execute `helm install` with --wait --atomic
   * 5. Monitor pods until all pass readiness probes
   * 6. Update status to READY with computed URLs
   * 7. On error: mark FAILED with captured error message
   *
   * @param store - The store to provision (must be in PENDING state)
   */
  async provisionStore(store: Store): Promise<void> {
    const namespace = store.namespace ?? `store-${store.id}`;
    const helmRelease = store.helmRelease ?? `store-${store.id}`;

    logger.info(
      { storeId: store.id, namespace, helmRelease },
      'Starting store provisioning',
    );

    try {
      // Step 1: Transition to PROVISIONING
      this.storeRepo.updateStatus(store.id, 'provisioning', {
        helmRelease,
        namespace,
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: 'Provisioning started',
        source: 'platform',
      });

      // Step 2: Audit log
      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.provision.start',
        details: JSON.stringify({ namespace, helmRelease }),
      });

      // Step 3: Build Helm values and resolve values files
      const helmValues = this.buildHelmValues(store);
      const valuesFiles = this.getValuesFiles(store.type);
      const chartPath = this.getChartPath(store.type);

      // Step 3.5: Clean up namespace if it exists but has no Helm release
      // This handles cases where previous installs failed with --atomic
      await this.cleanupOrphanedNamespace(namespace, helmRelease);

      // Step 4: Execute helm install
      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: `Helm install initiated for release ${helmRelease}`,
        source: 'helm',
      });

      const installResult = await this.helmExecutor.install(
        helmRelease,
        chartPath,
        namespace,
        helmValues,
        valuesFiles,
      );

      if (!installResult.success) {
        throw new Error(
          `Helm install failed: ${installResult.stderr || installResult.stdout}`,
        );
      }

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: 'Helm install completed successfully',
        source: 'helm',
      });

      // Step 5: Wait for pods to become ready
      await this.waitForPodsReady(store.id, namespace);

      // Step 6: Verify WooCommerce API is reachable before marking READY
      const storeUrl = this.getStoreBaseUrl(store);
      await this.waitForStoreApiReady(store.id, store.type, storeUrl);

      // Step 7: Mark as READY with URLs
      const adminUrl = store.type === 'medusa'
        ? `${storeUrl}/app`
        : `${storeUrl}/wp-admin`;

      this.storeRepo.updateStatus(store.id, 'ready', {
        storeUrl,
        adminUrl,
        provisionedAt: new Date().toISOString(),
        errorMessage: null,
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: `Store ready at ${storeUrl}`,
        source: 'platform',
      });

      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.provision.complete',
        details: JSON.stringify({ storeUrl, adminUrl }),
      });

      logger.info(
        { storeId: store.id, storeUrl },
        'Store provisioning completed successfully',
      );
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      logger.error(
        { storeId: store.id, error: errorMessage },
        'Store provisioning failed',
      );

      // Mark as FAILED with error details and enforce retry cap
      const newRetryCount = store.retryCount + 1;
      const isPermanentlyFailed =
        newRetryCount >= this.config.MAX_PROVISION_RETRIES;
      const finalErrorMessage = isPermanentlyFailed
        ? `Permanently failed after ${newRetryCount} attempts: ${errorMessage}`
        : errorMessage;

      this.storeRepo.updateStatus(store.id, 'failed', {
        errorMessage: finalErrorMessage,
        retryCount: newRetryCount,
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'error',
        message: isPermanentlyFailed
          ? `Permanently failed: ${errorMessage}`
          : `Provisioning failed: ${errorMessage}`,
        source: 'platform',
      });

      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.provision.fail',
        details: JSON.stringify({
          error: errorMessage,
          retryCount: newRetryCount,
          permanent: isPermanentlyFailed,
        }),
      });
    }
  }

  /**
   * Deletes a store by uninstalling its Helm release and deleting
   * its Kubernetes namespace.
   *
   * Flow:
   * 1. Update status to DELETING
   * 2. Execute `helm uninstall`
   * 3. Delete the Kubernetes namespace (catches non-Helm resources)
   * 4. Leave in DELETING state — reconciler confirms namespace is gone before marking DELETED
   *
   * @param store - The store to delete
   */
  async deleteStore(store: Store): Promise<void> {
    const namespace = store.namespace ?? `store-${store.id}`;
    const helmRelease = store.helmRelease ?? `store-${store.id}`;

    logger.info(
      { storeId: store.id, namespace },
      'Starting store deletion',
    );

    try {
      // Step 1: Transition to DELETING
      this.storeRepo.updateStatus(store.id, 'deleting');

      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.delete.start',
        details: JSON.stringify({ namespace, helmRelease }),
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: 'Store deletion started',
        source: 'platform',
      });

      // Step 2: Helm uninstall (removes Helm-managed resources)
      const uninstallResult = await this.helmExecutor.uninstall(
        helmRelease,
        namespace,
      );

      if (!uninstallResult.success) {
        logger.warn(
          { storeId: store.id, stderr: uninstallResult.stderr },
          'Helm uninstall returned non-zero (continuing with namespace deletion)',
        );
      }

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: 'Helm release uninstalled',
        source: 'helm',
      });

      // Step 3: Delete namespace (nuclear cleanup, catches everything)
      await this.kubeClient.deleteNamespace(namespace);

      // Note: Store events are intentionally preserved for audit trail.
      // EventRepository.deleteByStoreId exists but is not called during
      // deletion. Events remain queryable for historical analysis.

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: `Namespace ${namespace} deletion initiated, awaiting cleanup`,
        source: 'kubernetes',
      });

      // Namespace deletion is async — the reconciler will confirm
      // the namespace is actually gone before marking DELETED.
      // We intentionally leave status as 'deleting' here.
      logger.info(
        { storeId: store.id, namespace },
        'Store deletion initiated, reconciler will finalize',
      );
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      logger.error(
        { storeId: store.id, error: errorMessage },
        'Store deletion encountered an error',
      );

      // Keep in DELETING state — reconciler will retry
      this.eventRepo.create({
        storeId: store.id,
        eventType: 'error',
        message: `Deletion error: ${errorMessage}`,
        source: 'platform',
      });
    }
  }

  /**
   * Retries provisioning for a failed store.
   * Uses `helm upgrade` which is idempotent and works even if
   * a partial Helm release exists from a previous attempt.
   *
   * @param store - The store to retry (must be in FAILED state)
   */
  async retryStore(store: Store): Promise<void> {
    const namespace = store.namespace ?? `store-${store.id}`;
    const helmRelease = store.helmRelease ?? `store-${store.id}`;

    logger.info(
      { storeId: store.id, retryCount: store.retryCount },
      'Retrying store provisioning',
    );

    try {
      // Transition to PROVISIONING
      this.storeRepo.updateStatus(store.id, 'provisioning', {
        errorMessage: null,
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'info',
        message: `Provisioning retry #${store.retryCount + 1}`,
        source: 'platform',
      });

      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.provision.retry',
        details: JSON.stringify({ retryCount: store.retryCount + 1 }),
      });

      // Build Helm values and resolve values files
      const helmValues = this.buildHelmValues(store);
      const valuesFiles = this.getValuesFiles(store.type);
      const chartPath = this.getChartPath(store.type);

      // Clean up namespace if it exists but has no Helm release
      await this.cleanupOrphanedNamespace(namespace, helmRelease);

      // Check if release exists to decide between install and upgrade
      const helmStatus = await this.helmExecutor.status(
        helmRelease,
        namespace,
      );

      let result;
      if (helmStatus === 'unknown') {
        // No existing release — do a fresh install
        result = await this.helmExecutor.install(
          helmRelease,
          chartPath,
          namespace,
          helmValues,
          valuesFiles,
        );
      } else {
        // Release exists (possibly failed) — upgrade it
        result = await this.helmExecutor.upgrade(
          helmRelease,
          chartPath,
          namespace,
          helmValues,
          valuesFiles,
        );
      }

      if (!result.success) {
        throw new Error(
          `Helm operation failed: ${result.stderr || result.stdout}`,
        );
      }

      // Wait for pods
      await this.waitForPodsReady(store.id, namespace);

      // Verify store API before marking READY
      const storeUrl = this.getStoreBaseUrl(store);
      await this.waitForStoreApiReady(store.id, store.type, storeUrl);

      // Mark as READY
      const adminUrl = store.type === 'medusa'
        ? `${storeUrl}/app`
        : `${storeUrl}/wp-admin`;

      this.storeRepo.updateStatus(store.id, 'ready', {
        storeUrl,
        adminUrl,
        provisionedAt: new Date().toISOString(),
        errorMessage: null,
      });

      this.auditRepo.log({
        storeId: store.id,
        userId: store.userId,
        action: 'store.provision.complete',
        details: JSON.stringify({ storeUrl, adminUrl, wasRetry: true }),
      });

      logger.info(
        { storeId: store.id },
        'Store retry provisioning completed successfully',
      );
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      logger.error(
        { storeId: store.id, error: errorMessage },
        'Store retry provisioning failed',
      );

      this.storeRepo.updateStatus(store.id, 'failed', {
        errorMessage,
        retryCount: store.retryCount + 1,
      });

      this.eventRepo.create({
        storeId: store.id,
        eventType: 'error',
        message: `Retry failed: ${errorMessage}`,
        source: 'platform',
      });
    }
  }

  /**
   * Cleans up orphaned namespaces left behind by failed Helm installations.
   * When Helm install fails with --atomic, it may leave an empty namespace.
   * This method checks if the namespace exists without a Helm release and deletes it.
   *
   * @param namespace - The namespace to check
   * @param helmRelease - The expected Helm release name
   */
  private async cleanupOrphanedNamespace(
    namespace: string,
    helmRelease: string,
  ): Promise<void> {
    try {
      // Check if namespace exists
      const namespaceExists = await this.kubeClient.namespaceExists(namespace);
      if (!namespaceExists) {
        return; // Nothing to clean up
      }

      // Check if Helm release exists in the namespace
      const helmStatus = await this.helmExecutor.status(helmRelease, namespace);

      if (helmStatus === 'deployed') {
        // Already deployed — nothing to clean up, retry will use upgrade
        return;
      }

      if (helmStatus === 'pending-install' || helmStatus === 'failed') {
        // Stuck or failed release — must uninstall before a fresh install
        logger.info(
          { namespace, helmRelease, helmStatus },
          'Uninstalling stuck/failed Helm release before retry',
        );

        await this.helmExecutor.uninstall(helmRelease, namespace);
        // Wait for uninstall to propagate
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }

      if (helmStatus !== 'unknown') {
        // After uninstall, re-check — delete namespace if release is gone
        const recheckStatus = await this.helmExecutor.status(helmRelease, namespace);
        if (recheckStatus !== 'unknown') {
          logger.warn(
            { namespace, helmRelease, status: recheckStatus },
            'Helm release still exists after uninstall, deleting namespace',
          );
        }
      }

      // Namespace exists but no (or cleaned up) Helm release — delete namespace
      logger.info(
        { namespace, helmRelease },
        'Deleting orphaned namespace left by previous failed install',
      );

      await this.kubeClient.deleteNamespace(namespace);

      // Wait for namespace deletion to propagate
      const maxWaitMs = 30_000;
      const pollMs = 2_000;
      const startTime = Date.now();
      while (Date.now() - startTime < maxWaitMs) {
        const stillExists = await this.kubeClient.namespaceExists(namespace);
        if (!stillExists) {
          logger.info({ namespace }, 'Orphaned namespace deleted successfully');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }

      logger.warn(
        { namespace },
        'Namespace deletion timed out after 30s, proceeding anyway',
      );
    } catch (error: unknown) {
      // Log but don't fail - we'll let Helm handle it
      logger.warn(
        { namespace, error: error instanceof Error ? error.message : String(error) },
        'Failed to cleanup orphaned namespace, proceeding anyway',
      );
    }
  }

  /**
   * Selects the appropriate Helm chart path based on store type.
   *
   * @param storeType - The type of store ('woocommerce' or 'medusa')
   * @returns Absolute path to the Helm chart directory
   */
  private getChartPath(storeType: Store['type']): string {
    return storeType === 'medusa'
      ? this.config.HELM_CHART_MEDUSA_PATH
      : this.config.HELM_CHART_PATH;
  }

  /**
   * Builds the Helm --set values for a store provisioning operation.
   * Environment-specific values (storageClass, resources, etc.) are loaded
   * from values files via getValuesFiles() rather than --set overrides.
   *
   * @param store - Store entity
   * @returns Key-value map of Helm values
   */
  private buildHelmValues(store: Store): Record<string, string> {
    return {
      storeId: store.id,
      storeName: store.name,
      userId: store.userId,
      'global.domain': this.config.CLUSTER_DOMAIN,
    };
  }

  /**
   * Returns the list of Helm values files for the current environment.
   * Base values.yaml is always included, plus the environment-specific file.
   *
   * @param storeType - The type of store to get values files for
   * @returns Array of paths to values files
   */
  private getValuesFiles(storeType: Store['type']): string[] {
    const basePath = this.getChartPath(storeType);
    const files = [`${basePath}/values.yaml`];

    if (this.config.NODE_ENV === 'production') {
      files.push(`${basePath}/values-prod.yaml`);
    } else {
      files.push(`${basePath}/values-local.yaml`);
    }

    return files;
  }

  /**
   * Builds the public base URL for a store.
   * Local runs over HTTP, production runs over HTTPS.
   *
   * @param store - Store entity
   * @returns Store base URL
   */
  private getStoreBaseUrl(store: Store): string {
    const protocol = this.config.NODE_ENV === 'production' ? 'https' : 'http';
    return `${protocol}://store-${store.id}.${this.config.CLUSTER_DOMAIN}`;
  }

  /**
   * Waits for the store API to be functionally ready.
   * For WooCommerce stores, the WooCommerce REST namespace must exist.
   *
   * @param storeId - Store UUID (for logging/events)
   * @param storeType - Store engine type
   * @param storeUrl - Public store URL
   */
  private async waitForStoreApiReady(
    storeId: string,
    storeType: Store['type'],
    storeUrl: string,
  ): Promise<void> {
    // Skip API probe for store types we don't yet have endpoints for
    if (storeType !== 'woocommerce' && storeType !== 'medusa') {
      return;
    }

    if (this.isLoopbackDomain()) {
      this.eventRepo.create({
        storeId,
        eventType: 'info',
        message:
          'Skipping WooCommerce API HTTP probe for loopback local domain; relying on Helm/job readiness',
        source: 'platform',
      });
      return;
    }

    const endpoint = storeType === 'medusa'
      ? `${storeUrl}/health`
      : `${storeUrl}/wp-json/wc/v3`;
    const timeoutMs = this.config.PROVISIONING_TIMEOUT_MS;
    const startedAt = Date.now();

    this.eventRepo.create({
      storeId,
      eventType: 'info',
      message: storeType === 'medusa'
        ? 'Verifying Medusa API readiness'
        : 'Verifying WooCommerce API readiness',
      source: 'platform',
    });

    while (Date.now() - startedAt < timeoutMs) {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        STORE_HTTP_PROBE_TIMEOUT_MS,
      );

      try {
        const response = await fetch(endpoint, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
        });
        const body = await response.text();

        // WooCommerce API can return 200 (public), 401/403 (auth required).
        if (
          response.status === 200 ||
          response.status === 401 ||
          response.status === 403
        ) {
          this.eventRepo.create({
            storeId,
            eventType: 'info',
            message: storeType === 'medusa'
              ? 'Medusa API is reachable'
              : 'WooCommerce API is reachable',
            source: 'platform',
          });
          return;
        }

        logger.debug(
          {
            storeId,
            endpoint,
            status: response.status,
            bodySnippet: body.slice(0, 180),
          },
          'Store API not ready yet',
        );
      } catch (error: unknown) {
        logger.debug(
          { storeId, endpoint, error },
          'Store API readiness probe failed',
        );
      } finally {
        clearTimeout(timer);
      }

      await this.sleep(POD_POLL_INTERVAL_MS);
    }

    throw new Error(
      `Store API did not become ready within ${timeoutMs / 1000}s: ${endpoint}`,
    );
  }

  /**
   * Returns true when the configured cluster domain is loopback-only and
   * not reachable from inside the API pod via ingress hostname.
   */
  private isLoopbackDomain(): boolean {
    return (
      this.config.CLUSTER_DOMAIN.includes('127.0.0.1.nip.io') ||
      this.config.CLUSTER_DOMAIN.includes('localhost')
    );
  }

  /**
   * Polls Kubernetes pod status until all pods in the namespace are ready.
   * Throws if pods do not become ready within the timeout.
   *
   * @param storeId - Store UUID (for event logging)
   * @param namespace - Kubernetes namespace to monitor
   * @throws If pods do not become ready within PROVISIONING_TIMEOUT_MS
   */
  private async waitForPodsReady(
    storeId: string,
    namespace: string,
  ): Promise<void> {
    const startTime = Date.now();
    const timeoutMs = this.config.PROVISIONING_TIMEOUT_MS;

    while (Date.now() - startTime < timeoutMs) {
      const pods = await this.kubeClient.getPodStatus(namespace);

      if (pods.length === 0) {
        // No pods yet — wait for scheduler
        await this.sleep(POD_POLL_INTERVAL_MS);
        continue;
      }

      const allReady = pods.every((pod) => pod.ready);
      const podSummary = pods
        .map((p) => `${p.name}=${p.phase}(ready=${p.ready})`)
        .join(', ');

      logger.debug(
        { storeId, namespace, pods: podSummary },
        'Pod readiness check',
      );

      if (allReady) {
        this.eventRepo.create({
          storeId,
          eventType: 'info',
          message: `All ${pods.length} pods are ready`,
          source: 'kubernetes',
        });
        return;
      }

      // Check for crash-looping pods
      const crashLooping = pods.filter(
        (p) => p.reason === 'CrashLoopBackOff',
      );
      if (crashLooping.length > 0) {
        const names = crashLooping.map((p) => p.name).join(', ');
        this.eventRepo.create({
          storeId,
          eventType: 'warning',
          message: `Pods in CrashLoopBackOff: ${names}`,
          source: 'kubernetes',
        });
      }

      await this.sleep(POD_POLL_INTERVAL_MS);
    }

    throw new Error(
      `Pods in namespace ${namespace} did not become ready within ${timeoutMs / 1000}s`,
    );
  }

  /**
   * Async sleep utility.
   *
   * @param ms - Milliseconds to sleep
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
