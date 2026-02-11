import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Configuration options for the polling hook.
 */
interface PollingOptions {
  /** Polling interval in ms when stores are in transitional states (default: 3000) */
  fastInterval?: number;
  /** Polling interval in ms when all stores are stable (default: 30000) */
  slowInterval?: number;
  /** Whether polling is currently enabled (default: true) */
  enabled?: boolean;
}

/**
 * Return type of the useStorePolling hook.
 */
interface PollingResult<T> {
  /** The most recent data from the fetch function */
  data: T | null;
  /** Whether the initial load is in progress */
  loading: boolean;
  /** Error from the most recent fetch attempt */
  error: Error | null;
  /** Manually trigger a refetch */
  refetch: () => Promise<void>;
}

/** Interval in ms for fast polling during transitional states */
const DEFAULT_FAST_INTERVAL = 3000;

/** Interval in ms for slow polling when all stores are stable */
const DEFAULT_SLOW_INTERVAL = 30000;

/**
 * Determines whether any item in the data indicates a transitional state.
 * Checks for 'provisioning' or 'deleting' status fields.
 * Works with both arrays of stores and single store objects.
 *
 * @param data - The fetched data to inspect
 * @returns True if any item has a transitional status
 */
function hasTransitionalState<T>(data: T): boolean {
  if (Array.isArray(data)) {
    return data.some(
      (item: unknown) =>
        item !== null &&
        typeof item === 'object' &&
        'status' in item &&
        (item.status === 'provisioning' || item.status === 'deleting'),
    );
  }

  if (data !== null && typeof data === 'object' && 'status' in data) {
    const status = (data as { status: string }).status;
    return status === 'provisioning' || status === 'deleting';
  }

  return false;
}

/**
 * Adaptive polling hook for store data.
 *
 * Polls at a fast interval (3s) when any store is in a transitional state
 * (provisioning or deleting), and a slow interval (30s) when all stores
 * are stable. This balances responsiveness during active operations with
 * minimal network overhead during idle periods.
 *
 * Uses useRef for the interval handle to avoid stale closures.
 * Cleans up the interval on unmount or dependency changes.
 *
 * @param fetchFn - Async function that fetches the data
 * @param dependencies - Array of values that trigger a re-fetch when changed
 * @param options - Polling configuration (intervals, enabled flag)
 * @returns Object with data, loading, error, and refetch function
 */
function useStorePolling<T>(
  fetchFn: () => Promise<T>,
  dependencies: unknown[],
  options: PollingOptions = {},
): PollingResult<T> {
  const {
    fastInterval = DEFAULT_FAST_INTERVAL,
    slowInterval = DEFAULT_SLOW_INTERVAL,
    enabled = true,
  } = options;

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fetchFnRef = useRef(fetchFn);
  const mountedRef = useRef(true);

  // Keep fetchFn ref current to avoid stale closures in the interval callback
  fetchFnRef.current = fetchFn;

  /**
   * Execute the fetch function and update state.
   * Only updates state if the component is still mounted.
   */
  const executeFetch = useCallback(async (): Promise<void> => {
    try {
      const result = await fetchFnRef.current();
      if (mountedRef.current) {
        setData(result);
        setError(null);
        setLoading(false);
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        let fetchError: Error;
        if (err instanceof Error) {
          fetchError = err;
        } else if (
          err !== null &&
          typeof err === 'object' &&
          'message' in err &&
          typeof (err as { message: unknown }).message === 'string'
        ) {
          fetchError = new Error((err as { message: string }).message);
        } else {
          fetchError = new Error(String(err));
        }
        setError(fetchError);
        setLoading(false);
      }
    }
  }, []);

  /**
   * Set up polling with adaptive interval based on data state.
   * Re-runs when data changes (to switch between fast/slow) or when
   * dependencies change.
   */
  useEffect(() => {
    mountedRef.current = true;

    if (!enabled) {
      return;
    }

    // Initial fetch
    void executeFetch();

    return () => {
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, executeFetch, ...dependencies]);

  /**
   * Manage the polling interval. Switches between fast and slow intervals
   * based on whether any store is in a transitional state.
   */
  useEffect(() => {
    if (!enabled) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    // Determine the appropriate polling interval
    const interval = data && hasTransitionalState(data)
      ? fastInterval
      : slowInterval;

    // Clear any existing interval before setting a new one
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    intervalRef.current = setInterval(() => {
      void executeFetch();
    }, interval);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [data, enabled, fastInterval, slowInterval, executeFetch]);

  /**
   * Manual refetch function exposed to consumers.
   * Useful after mutations (create, delete, retry).
   */
  const refetch = useCallback(async (): Promise<void> => {
    await executeFetch();
  }, [executeFetch]);

  return { data, loading, error, refetch };
}

export default useStorePolling;
