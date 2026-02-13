/**
 * Kubernetes API client wrapper.
 *
 * Provides a typed interface over @kubernetes/client-node for operations
 * the platform needs: namespace checks, pod status monitoring, event
 * retrieval, and cluster health checks.
 *
 * Loads kubeconfig from the default location (~/.kube/config) for local
 * development, or from the in-cluster service account when running
 * inside Kubernetes.
 */

import * as k8s from '@kubernetes/client-node';
import { logger } from '../middleware/logger.js';
import type { AppConfig } from '../config.js';

/** Status of a single pod in a namespace */
export interface PodStatus {
  /** Pod name */
  name: string;
  /** Pod phase (Running, Pending, Succeeded, Failed, Unknown) */
  phase: string;
  /** Whether all containers have passed their readiness probes */
  ready: boolean;
  /** Number of container restarts */
  restarts: number;
  /** Reason for current state (e.g., CrashLoopBackOff) */
  reason?: string;
}

/** Kubernetes event summary */
export interface K8sEvent {
  /** Event type (Normal, Warning) */
  type: string;
  /** Short reason string */
  reason: string;
  /** Human-readable message */
  message: string;
  /** Name of the involved object */
  involvedObject: string;
  /** ISO timestamp of the event */
  timestamp: string;
}

/**
 * Wraps the Kubernetes JavaScript client for platform operations.
 * Handles kubeconfig loading and provides high-level methods
 * used by the provisioning service and reconciler.
 */
export class KubernetesClient {
  private readonly coreApi: k8s.CoreV1Api;
  private readonly versionApi: k8s.VersionApi;
  private readonly kubeConfig: k8s.KubeConfig;

  /**
   * Creates a KubernetesClient instance and loads kubeconfig.
   *
   * @param config - Application configuration (for KUBE_CONTEXT)
   */
  constructor(config: AppConfig) {
    this.kubeConfig = new k8s.KubeConfig();

    try {
      // Try in-cluster config first (when running inside K8s)
      this.kubeConfig.loadFromCluster();
      logger.info('Loaded in-cluster Kubernetes configuration');
    } catch {
      // Fall back to default kubeconfig file (~/.kube/config)
      this.kubeConfig.loadFromDefault();
      logger.info('Loaded Kubernetes configuration from default kubeconfig');
    }

    // Set specific context if configured
    if (config.KUBE_CONTEXT) {
      this.kubeConfig.setCurrentContext(config.KUBE_CONTEXT);
      logger.info(
        { context: config.KUBE_CONTEXT },
        'Set Kubernetes context',
      );
    }

    this.coreApi = this.kubeConfig.makeApiClient(k8s.CoreV1Api);
    this.versionApi = this.kubeConfig.makeApiClient(k8s.VersionApi);
  }

  /**
   * Gets the status of all pods in a namespace.
   * Used to monitor provisioning progress and health.
   *
   * @param namespace - Kubernetes namespace to query
   * @returns Array of pod status summaries
   */
  async getPodStatus(namespace: string): Promise<PodStatus[]> {
    try {
      const response = await this.coreApi.listNamespacedPod(namespace);
      const pods = response.body.items;

      return pods.map((pod: k8s.V1Pod) => {
        const containerStatuses = pod.status?.containerStatuses ?? [];
        const restarts = containerStatuses.reduce(
          (sum: number, cs: k8s.V1ContainerStatus) => sum + (cs.restartCount ?? 0),
          0,
        );
        const allReady = containerStatuses.every(
          (cs: k8s.V1ContainerStatus) => cs.ready === true,
        );
        const waitingReason = containerStatuses
          .map((cs: k8s.V1ContainerStatus) => cs.state?.waiting?.reason)
          .find((r: string | undefined) => r !== undefined);

        return {
          name: pod.metadata?.name ?? 'unknown',
          phase: pod.status?.phase ?? 'Unknown',
          ready: allReady && containerStatuses.length > 0,
          restarts,
          reason: waitingReason,
        };
      });
    } catch (error) {
      logger.error(
        { namespace, error },
        'Failed to get pod status from Kubernetes',
      );
      return [];
    }
  }

  /**
   * Checks whether a Kubernetes namespace exists.
   *
   * @param name - Namespace name to check
   * @returns True if the namespace exists, false otherwise
   */
  async namespaceExists(name: string): Promise<boolean> {
    try {
      await this.coreApi.readNamespace(name);
      return true;
    } catch (error: unknown) {
      const statusCode = (error as { response?: { statusCode?: number } })
        .response?.statusCode;
      if (statusCode === 404) {
        return false;
      }
      logger.error(
        { namespace: name, error },
        'Failed to check namespace existence',
      );
      return false;
    }
  }

  /**
   * Deletes a Kubernetes namespace and all resources within it.
   * This is the nuclear cleanup option — cascades to everything
   * in the namespace (pods, services, secrets, PVCs, etc.).
   *
   * @param name - Namespace name to delete
   */
  async deleteNamespace(name: string): Promise<void> {
    try {
      await this.coreApi.deleteNamespace(name);
      logger.info({ namespace: name }, 'Namespace deletion initiated');
    } catch (error: unknown) {
      const statusCode = (error as { response?: { statusCode?: number } })
        .response?.statusCode;
      if (statusCode === 404) {
        logger.debug(
          { namespace: name },
          'Namespace already deleted (404)',
        );
        return;
      }
      logger.error(
        { namespace: name, error },
        'Failed to delete namespace',
      );
      throw error;
    }
  }

  /**
   * Retrieves recent events from a namespace.
   * Events provide insight into pod scheduling, image pulls,
   * readiness probe failures, etc.
   *
   * @param namespace - Kubernetes namespace to query
   * @returns Array of event summaries
   */
  async getEvents(namespace: string): Promise<K8sEvent[]> {
    try {
      const response = await this.coreApi.listNamespacedEvent(namespace);
      const events = response.body.items;

      return events.map((event: k8s.CoreV1Event) => ({
        type: event.type ?? 'Normal',
        reason: event.reason ?? 'Unknown',
        message: event.message ?? '',
        involvedObject: event.involvedObject?.name ?? 'unknown',
        timestamp:
          event.lastTimestamp?.toISOString() ??
          event.eventTime?.toISOString() ??
          new Date().toISOString(),
      }));
    } catch (error) {
      logger.error(
        { namespace, error },
        'Failed to get events from Kubernetes',
      );
      return [];
    }
  }

  /**
   * Checks whether the Kubernetes cluster API is reachable.
   * Used by the health check endpoint.
   *
   * @returns True if the cluster API responds successfully
   */
  async isClusterConnected(): Promise<boolean> {
    try {
      await this.versionApi.getCode();
      return true;
    } catch (error) {
      logger.warn({ error }, 'Kubernetes cluster not reachable');
      return false;
    }
  }

  /**
   * Gets the Kubernetes cluster version string.
   *
   * @returns Version string (e.g., "v1.29.0") or "unknown" on failure
   */
  async getClusterVersion(): Promise<string> {
    try {
      const versionInfo = await this.versionApi.getCode();
      return `v${versionInfo.body.major}.${versionInfo.body.minor}`;
    } catch (error) {
      logger.warn({ error }, 'Failed to get cluster version');
      return 'unknown';
    }
  }
}
