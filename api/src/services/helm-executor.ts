/**
 * Helm CLI executor service.
 *
 * Wraps the `helm` binary as a child process. The platform API does not
 * use Helm as a library (no stable Node.js SDK exists) — instead, it
 * shells out to the `helm` CLI installed in the Docker image.
 *
 * Every Helm command is logged, has a configurable timeout, and returns
 * a structured result with stdout, stderr, and exit code.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { logger } from '../middleware/logger.js';
import type { AppConfig } from '../config.js';

const execFileAsync = promisify(execFile);

/** Result of a Helm CLI invocation */
export interface HelmResult {
  /** Whether the command completed with exit code 0 */
  success: boolean;
  /** Standard output from the Helm process */
  stdout: string;
  /** Standard error from the Helm process */
  stderr: string;
  /** Process exit code */
  exitCode: number;
}

/** Possible Helm release statuses returned by `helm status` */
export type HelmReleaseStatus =
  | 'deployed'
  | 'failed'
  | 'pending-install'
  | 'pending-upgrade'
  | 'uninstalling'
  | 'unknown';

/** Summary of a Helm release from `helm list` */
export interface HelmRelease {
  name: string;
  namespace: string;
  revision: string;
  status: string;
  chart: string;
  appVersion: string;
}

/**
 * Executes Helm CLI commands as child processes.
 * Used by the ProvisioningService and Reconciler to install,
 * upgrade, uninstall, and inspect Helm releases.
 */
export class HelmExecutor {
  private readonly config: AppConfig;
  private readonly timeoutMs: number;

  /**
   * Creates a HelmExecutor instance.
   *
   * @param config - Application configuration (for chart path, timeout)
   */
  constructor(config: AppConfig) {
    this.config = config;
    this.timeoutMs = config.PROVISIONING_TIMEOUT_MS;
  }

  /**
   * Installs a new Helm release for a store.
   *
   * Equivalent to:
   * ```
   * helm install <release> <chart> --namespace <ns> --create-namespace \
   *   --set key=val --wait --atomic --timeout 10m
   * ```
   *
   * @param release - Helm release name (e.g., "store-abc123")
   * @param chart - Path to the Helm chart directory
   * @param namespace - Kubernetes namespace for the release
   * @param setValues - Key-value pairs to pass via --set flags
   * @param valuesFiles - Optional paths to Helm values files (applied in order before --set)
   * @returns HelmResult with stdout, stderr, and exit code
   */
  async install(
    release: string,
    chart: string,
    namespace: string,
    setValues: Record<string, string>,
    valuesFiles?: string[],
  ): Promise<HelmResult> {
    const args = [
      'install',
      release,
      chart,
      '--namespace',
      namespace,
      '--create-namespace',
      '--wait',
      '--atomic',
      '--timeout',
      `${Math.floor(this.timeoutMs / 1000)}s`,
    ];

    // Add --values flags for each values file (applied before --set overrides)
    if (valuesFiles) {
      for (const file of valuesFiles) {
        args.push('--values', file);
      }
    }

    // Add --set flags for each value
    for (const [key, value] of Object.entries(setValues)) {
      args.push('--set', `${key}=${value}`);
    }

    logger.info(
      { release, namespace, chart },
      'Executing helm install',
    );

    return this.execute(args);
  }

  /**
   * Upgrades an existing Helm release.
   * Used for retrying failed provisioning — `helm upgrade` is idempotent
   * and works whether the release is in deployed, failed, or pending state.
   *
   * @param release - Helm release name
   * @param chart - Path to the Helm chart directory
   * @param namespace - Kubernetes namespace
   * @param setValues - Key-value pairs to pass via --set flags
   * @param valuesFiles - Optional paths to Helm values files (applied in order before --set)
   * @returns HelmResult with stdout, stderr, and exit code
   */
  async upgrade(
    release: string,
    chart: string,
    namespace: string,
    setValues: Record<string, string>,
    valuesFiles?: string[],
  ): Promise<HelmResult> {
    const args = [
      'upgrade',
      release,
      chart,
      '--namespace',
      namespace,
      '--wait',
      '--atomic',
      '--timeout',
      `${Math.floor(this.timeoutMs / 1000)}s`,
    ];

    // Add --values flags for each values file (applied before --set overrides)
    if (valuesFiles) {
      for (const file of valuesFiles) {
        args.push('--values', file);
      }
    }

    for (const [key, value] of Object.entries(setValues)) {
      args.push('--set', `${key}=${value}`);
    }

    logger.info(
      { release, namespace, chart },
      'Executing helm upgrade',
    );

    return this.execute(args);
  }

  /**
   * Uninstalls a Helm release, removing all Helm-managed resources.
   * Note: namespace deletion is handled separately by KubernetesClient
   * to catch any non-Helm resources.
   *
   * @param release - Helm release name to uninstall
   * @param namespace - Kubernetes namespace of the release
   * @returns HelmResult with stdout, stderr, and exit code
   */
  async uninstall(
    release: string,
    namespace: string,
  ): Promise<HelmResult> {
    const args = [
      'uninstall',
      release,
      '--namespace',
      namespace,
    ];

    logger.info(
      { release, namespace },
      'Executing helm uninstall',
    );

    return this.execute(args);
  }

  /**
   * Gets the status of a Helm release.
   * Parses the JSON output of `helm status` to extract the release state.
   *
   * @param release - Helm release name
   * @param namespace - Kubernetes namespace
   * @returns The release status or 'unknown' if the release is not found
   */
  async status(
    release: string,
    namespace: string,
  ): Promise<HelmReleaseStatus> {
    const args = [
      'status',
      release,
      '--namespace',
      namespace,
      '-o',
      'json',
    ];

    const result = await this.execute(args);

    if (!result.success) {
      // Release not found or other error
      logger.debug(
        { release, namespace, stderr: result.stderr },
        'Helm status check returned non-zero exit code',
      );
      return 'unknown';
    }

    try {
      const parsed = JSON.parse(result.stdout) as { info?: { status?: string } };
      const statusStr = parsed.info?.status ?? 'unknown';

      // Map Helm status strings to our enum
      const validStatuses: HelmReleaseStatus[] = [
        'deployed',
        'failed',
        'pending-install',
        'pending-upgrade',
        'uninstalling',
      ];

      if (validStatuses.includes(statusStr as HelmReleaseStatus)) {
        return statusStr as HelmReleaseStatus;
      }
      return 'unknown';
    } catch {
      logger.warn(
        { release, stdout: result.stdout },
        'Failed to parse helm status JSON output',
      );
      return 'unknown';
    }
  }

  /**
   * Lists all Helm releases, optionally filtered by namespace.
   *
   * @param namespace - Optional namespace filter. If omitted, lists all namespaces.
   * @returns Array of Helm release summaries
   */
  async list(namespace?: string): Promise<HelmRelease[]> {
    const args = ['list', '-o', 'json'];

    if (namespace) {
      args.push('--namespace', namespace);
    } else {
      args.push('--all-namespaces');
    }

    const result = await this.execute(args);

    if (!result.success) {
      logger.warn(
        { stderr: result.stderr },
        'Helm list returned non-zero exit code',
      );
      return [];
    }

    try {
      const parsed = JSON.parse(result.stdout) as Array<{
        name: string;
        namespace: string;
        revision: string;
        status: string;
        chart: string;
        app_version: string;
      }>;

      return parsed.map((r) => ({
        name: r.name,
        namespace: r.namespace,
        revision: r.revision,
        status: r.status,
        chart: r.chart,
        appVersion: r.app_version,
      }));
    } catch {
      logger.warn(
        { stdout: result.stdout },
        'Failed to parse helm list JSON output',
      );
      return [];
    }
  }

  /**
   * Executes a helm command with the configured timeout.
   *
   * @param args - Arguments to pass to the helm binary
   * @returns Structured HelmResult
   */
  private async execute(args: string[]): Promise<HelmResult> {
    logger.debug({ command: 'helm', args }, 'Executing helm command');

    try {
      const { stdout, stderr } = await execFileAsync('helm', args, {
        timeout: this.timeoutMs,
        maxBuffer: 10 * 1024 * 1024, // 10 MB buffer for large outputs
        env: {
          ...process.env,
          // Ensure Helm uses the correct kubeconfig context
          ...(this.config.KUBE_CONTEXT
            ? { HELM_KUBECONTEXT: this.config.KUBE_CONTEXT }
            : {}),
        },
      });

      return {
        success: true,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: 0,
      };
    } catch (error: unknown) {
      // execFile throws on non-zero exit code
      const execError = error as {
        stdout?: string;
        stderr?: string;
        code?: number;
        killed?: boolean;
      };

      if (execError.killed) {
        logger.error(
          { args, timeoutMs: this.timeoutMs },
          'Helm command killed due to timeout',
        );
      }

      return {
        success: false,
        stdout: (execError.stdout ?? '').trim(),
        stderr: (execError.stderr ?? '').trim(),
        exitCode: execError.code ?? 1,
      };
    }
  }
}
