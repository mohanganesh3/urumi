/**
 * Reconciliation loop — the self-healing core of the platform.
 *
 * Implements the Kubernetes controller pattern: on every tick (default 30s),
 * compares desired state (SQLite database) against actual state (Helm/K8s)
 * and takes corrective action to converge them.
 *
 * This is the most critical component for reliability. It handles:
 * - Crash recovery: picks up stores stuck in PROVISIONING/DELETING after restart
 * - State convergence: detects mismatches between DB and cluster
 * - Self-healing: retries operations that were interrupted
 *
 * See ARCHITECTURE.md Section 9 for the full reconciliation algorithm.
 */

import type { StoreRepository } from '../repositories/store.repository.js';
import type { EventRepository } from '../repositories/event.repository.js';
import type { AuditRepository } from '../repositories/audit.repository.js';
import type { HelmExecutor } from './helm-executor.js';
import type { KubernetesClient } from './kubernetes-client.js';
import type { ProvisioningService } from './provisioning.service.js';
import type { AppConfig } from '../config.js';
import type { Logger } from 'pino';

/**
 * Periodically reconciles database state against Kubernetes/Helm state.
 * Runs as a background loop within the API process.
 */
export class Reconciler {
  private readonly storeRepo: StoreRepository;
  private readonly helmExecutor: HelmExecutor;
  private readonly kubeClient: KubernetesClient;
  private readonly provisioningService: ProvisioningService;
  private readonly eventRepo: EventRepository;
  private readonly auditRepo: AuditRepository;
  private readonly config: AppConfig;
  private readonly logger: Logger;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;

  /**
   * Creates a Reconciler instance.
   *
   * @param storeRepo - Store data access for querying current state
   * @param helmExecutor - Helm CLI executor for status checks
   * @param kubeClient - Kubernetes client for namespace/pod checks
   * @param provisioningService - Provisioning service for corrective actions
   * @param eventRepo - Event repository for logging reconciliation events
   * @param auditRepo - Audit repository for logging completed deletions
   * @param config - Application configuration
   * @param logger - Pino logger instance
   */
  constructor(
    storeRepo: StoreRepository,
    helmExecutor: HelmExecutor,
    kubeClient: KubernetesClient,
    provisioningService: ProvisioningService,
    eventRepo: EventRepository,
    auditRepo: AuditRepository,
    config: AppConfig,
    logger: Logger,
  ) {
    this.storeRepo = storeRepo;
    this.helmExecutor = helmExecutor;
    this.kubeClient = kubeClient;
    this.provisioningService = provisioningService;
    this.eventRepo = eventRepo;
    this.auditRepo = auditRepo;
    this.config = config;
    this.logger = logger;
  }

  /**
   * Starts the reconciliation loop with the specified interval.
   *
   * @param intervalMs - Time between reconciliation ticks in milliseconds
   */
  start(intervalMs: number): void {
    if (this.intervalHandle !== null) {
      this.logger.warn('Reconciler already running, ignoring start()');
      return;
    }

    this.logger.info(
      { intervalMs },
      'Starting reconciliation loop',
    );

    this.intervalHandle = setInterval(() => {
      void this.tick();
    }, intervalMs);

    // Run first reconciliation immediately (don't wait for first interval)
    void this.tick();
  }

  /**
   * Stops the reconciliation loop.
   * Called during graceful shutdown.
   */
  stop(): void {
    if (this.intervalHandle !== null) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
      this.logger.info('Reconciliation loop stopped');
    }
  }

  /**
   * Runs a one-time reconciliation pass on startup.
   * Checks for stores that were in transitional states when the API
   * last shut down and resumes their operations.
   */
  async reconcileOnStartup(): Promise<void> {
    this.logger.info('Running startup reconciliation');
    await this.reconcile();
  }

  /**
   * A single reconciliation tick.
   * Guards against concurrent execution — if a previous tick is still
   * running, the new tick is skipped.
   */
  private async tick(): Promise<void> {
    if (this.isRunning) {
      this.logger.debug('Reconciliation tick skipped (previous still running)');
      return;
    }

    this.isRunning = true;
    try {
      await this.reconcile();
    } catch (error) {
      this.logger.error({ error }, 'Reconciliation tick failed');
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Core reconciliation logic.
   *
   * Algorithm:
   * 1. Query stores in transitional states (pending, provisioning, deleting)
   * 2. For each store, compare DB state vs Helm/K8s state
   * 3. Take corrective action based on the mismatch:
   *    - DB=pending, no Helm release -> trigger provisioning
   *    - DB=provisioning, Helm=deployed, pods=ready -> update DB to READY
   *    - DB=provisioning, Helm=failed -> update DB to FAILED
   *    - DB=provisioning, no Helm release -> retry helm install (with retry cap)
   *    - DB=deleting, namespace exists -> retry namespace deletion
   *    - DB=deleting, namespace gone -> update DB to DELETED with audit log
   *    - DB=ready, pods unhealthy -> log warning (don't change status)
   */
  private async reconcile(): Promise<void> {
    const transitionalStores = this.storeRepo.findTransitional();

    if (transitionalStores.length === 0) {
      this.logger.debug('No stores in transitional state');
      return;
    }

    this.logger.info(
      { count: transitionalStores.length },
      'Reconciling stores in transitional states',
    );

    for (const store of transitionalStores) {
      try {
        await this.reconcileStore(store);
      } catch (error) {
        this.logger.error(
          { storeId: store.id, error },
          'Failed to reconcile store',
        );
      }
    }
  }

  /**
   * Reconciles a single store by comparing its DB state with the
   * actual Helm/Kubernetes state and taking corrective action.
   *
   * @param store - Store to reconcile
   */
  private async reconcileStore(
    store: import('../types/store.js').Store,
  ): Promise<void> {
    const namespace = store.namespace ?? `store-${store.id}`;
    const helmRelease = store.helmRelease ?? `store-${store.id}`;

    this.logger.debug(
      { storeId: store.id, status: store.status, namespace },
      'Reconciling store',
    );

    switch (store.status) {
      case 'pending': {
        // Store created but provisioning never started — trigger it
        this.logger.info(
          { storeId: store.id },
          'Found pending store, triggering provisioning',
        );
        // Fire and forget — don't await within reconciliation loop
        void this.provisioningService.provisionStore(store);
        break;
      }

      case 'provisioning': {
        // Check Helm release status to see if it completed while we weren't watching
        const helmStatus = await this.helmExecutor.status(
          helmRelease,
          namespace,
        );

        if (helmStatus === 'deployed') {
          // Helm says deployed — check if pods are actually ready
          const pods = await this.kubeClient.getPodStatus(namespace);
          const allReady =
            pods.length > 0 && pods.every((p) => p.ready);

          if (allReady) {
            const storeUrl = this.getStoreBaseUrl(store.id);
            const adminUrl = `${storeUrl}/wp-admin`;
            const apiReady = await this.isStoreApiReady(store.type, storeUrl);

            if (!apiReady) {
              this.logger.info(
                { storeId: store.id, storeUrl },
                'Pods are ready but store API is not ready yet; keeping provisioning state',
              );
              break;
            }

            // Everything is ready — update DB to READY
            this.storeRepo.updateStatus(store.id, 'ready', {
              storeUrl,
              adminUrl,
              provisionedAt: new Date().toISOString(),
              errorMessage: null,
            });

            this.eventRepo.create({
              storeId: store.id,
              eventType: 'info',
              message: 'Reconciler detected store is ready',
              source: 'platform',
            });

            this.logger.info(
              { storeId: store.id },
              'Reconciler marked store as READY',
            );
          }
          // else: deployed but pods not ready yet — wait for next tick
        } else if (helmStatus === 'failed') {
          // Helm release failed
          this.storeRepo.updateStatus(store.id, 'failed', {
            errorMessage: 'Helm release is in failed state',
            retryCount: store.retryCount + 1,
          });

          this.eventRepo.create({
            storeId: store.id,
            eventType: 'error',
            message: 'Reconciler detected Helm release failure',
            source: 'platform',
          });

          this.logger.warn(
            { storeId: store.id },
            'Reconciler marked store as FAILED',
          );
        } else if (helmStatus === 'unknown') {
          // No Helm release exists — might have been interrupted before install
          // Check retry cap before re-triggering
          if (store.retryCount >= this.config.MAX_PROVISION_RETRIES) {
            this.storeRepo.updateStatus(store.id, 'failed', {
              errorMessage: `Permanently failed: no Helm release found after ${store.retryCount} attempts`,
              retryCount: store.retryCount,
            });

            this.eventRepo.create({
              storeId: store.id,
              eventType: 'error',
              message: `Permanently failed: exceeded ${this.config.MAX_PROVISION_RETRIES} retry attempts`,
              source: 'platform',
            });

            this.logger.warn(
              { storeId: store.id, retryCount: store.retryCount },
              'Store exceeded max retries, marking permanently failed',
            );
          } else {
            this.logger.info(
              { storeId: store.id },
              'No Helm release found for provisioning store, re-triggering',
            );
            void this.provisioningService.provisionStore(store);
          }
        }
        // else: pending-install, pending-upgrade — still in progress, wait
        break;
      }

      case 'deleting': {
        // Check if namespace still exists
        const namespaceExists =
          await this.kubeClient.namespaceExists(namespace);

        if (!namespaceExists) {
          // Namespace is gone — mark as DELETED
          this.storeRepo.updateStatus(store.id, 'deleted', {
            deletedAt: new Date().toISOString(),
          });

          this.eventRepo.create({
            storeId: store.id,
            eventType: 'info',
            message: 'Reconciler confirmed namespace deleted',
            source: 'platform',
          });

          // Audit log for completed deletion
          this.auditRepo.log({
            storeId: store.id,
            userId: store.userId,
            action: 'store.delete.complete',
            details: JSON.stringify({ namespace, confirmedBy: 'reconciler' }),
          });

          this.logger.info(
            { storeId: store.id },
            'Reconciler marked store as DELETED',
          );
        } else {
          // Namespace still exists — retry deletion
          this.logger.info(
            { storeId: store.id, namespace },
            'Namespace still exists during deletion, retrying',
          );
          void this.provisioningService.deleteStore(store);
        }
        break;
      }

      default:
        // No action needed for ready, failed, deleted states in reconciliation
        break;
    }
  }

  /**
   * Builds the public base URL for a store.
   *
   * @param storeId - Store UUID
   * @returns Store base URL
   */
  private getStoreBaseUrl(storeId: string): string {
    const protocol = this.config.NODE_ENV === 'production' ? 'https' : 'http';
    return `${protocol}://store-${storeId}.${this.config.CLUSTER_DOMAIN}`;
  }

  /**
   * Checks whether a store API is ready enough to be marked READY.
   * WooCommerce stores must expose /wp-json/wc/v3 (200/401/403).
   *
   * @param storeType - Store engine type
   * @param storeUrl - Public store URL
   * @returns True when store API is ready
   */
  private async isStoreApiReady(
    storeType: import('../types/store.js').Store['type'],
    storeUrl: string,
  ): Promise<boolean> {
    if (storeType !== 'woocommerce') {
      return true;
    }

    if (this.isLoopbackDomain()) {
      return true;
    }

    const endpoint = `${storeUrl}/wp-json/wc/v3`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);

    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
      });
      return (
        response.status === 200 ||
        response.status === 401 ||
        response.status === 403
      );
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Returns true when ingress hostnames resolve to loopback in local mode,
   * which are not reachable from inside pods.
   */
  private isLoopbackDomain(): boolean {
    return (
      this.config.CLUSTER_DOMAIN.includes('127.0.0.1.nip.io') ||
      this.config.CLUSTER_DOMAIN.includes('localhost')
    );
  }
}
