import type {
  Store,
  StoreEvent,
  AuditLogEntry,
  CreateStoreRequest,
  HealthStatus,
  ApiError,
} from './types';

/**
 * Base URL for API requests.
 * In development, Vite proxies /api to http://localhost:3001.
 * In production, nginx serves both the SPA and proxies /api to the API service.
 */
const API_BASE = '/api';

/**
 * Default user ID for requests.
 * In a real system this would come from authentication.
 * For this platform, we use a static user ID for development.
 */
const DEFAULT_USER_ID = 'user-dashboard-001';

/**
 * Generic fetch wrapper with error handling, JSON parsing, and auth headers.
 * Automatically unwraps the API's `{ data: T }` response envelope.
 *
 * @param path - API path relative to API_BASE (e.g., '/stores')
 * @param options - Standard fetch RequestInit options
 * @returns Unwrapped data payload of type T
 * @throws ApiError on non-OK HTTP responses
 */
async function fetchApi<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE}${path}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-User-Id': DEFAULT_USER_ID,
    ...((options.headers as Record<string, string>) ?? {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorBody: { error?: string; message?: string; code?: string } = {};
    try {
      errorBody = (await response.json()) as { error?: string; message?: string; code?: string };
    } catch {
      // Response body may not be JSON
    }

    const apiError: ApiError = {
      status: response.status,
      message:
        errorBody.error ?? errorBody.message ?? `Request failed with status ${response.status}`,
      code: errorBody.code,
    };

    throw apiError;
  }

  // Handle 204 No Content responses
  if (response.status === 204) {
    return undefined as T;
  }

  const json = (await response.json()) as { data: T };
  return json.data;
}

/**
 * Fetch all stores, optionally filtered by status or user.
 * The API returns paginated results; we extract the data array.
 *
 * @param filters - Optional query parameters for filtering
 * @returns Array of Store objects
 */
export async function getStores(
  filters?: { status?: string; userId?: string },
): Promise<Store[]> {
  const params = new URLSearchParams();
  if (filters?.status) {
    params.set('status', filters.status);
  }
  if (filters?.userId) {
    params.set('userId', filters.userId);
  }

  const query = params.toString();
  const path = query ? `/stores?${query}` : '/stores';
  return fetchApi<Store[]>(path);
}

/**
 * Fetch a single store by ID, including full details.
 *
 * @param id - Store UUID
 * @returns Full Store object with URLs, error messages, etc.
 */
export async function getStore(id: string): Promise<Store> {
  return fetchApi<Store>(`/stores/${id}`);
}

/**
 * Create a new store. Returns immediately with 202 Accepted.
 * The store will be in 'pending' status — poll for updates.
 *
 * @param req - Store creation parameters (name and type)
 * @returns Newly created Store object with pending status
 */
export async function createStore(req: CreateStoreRequest): Promise<Store> {
  return fetchApi<Store>('/stores', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

/**
 * Delete a store. Returns immediately with 202 Accepted.
 * The store transitions to 'deleting' status — poll for updates.
 *
 * @param id - Store UUID to delete
 * @returns Updated Store object with deleting status
 */
export async function deleteStore(id: string): Promise<Store> {
  return fetchApi<Store>(`/stores/${id}`, {
    method: 'DELETE',
  });
}

/**
 * Retry provisioning for a failed store.
 * The store transitions back to 'provisioning' status.
 *
 * @param id - Store UUID to retry
 * @returns Updated Store object
 */
export async function retryStore(id: string): Promise<Store> {
  return fetchApi<Store>(`/stores/${id}/retry`, {
    method: 'POST',
  });
}

/**
 * Fetch provisioning events for a specific store.
 * Events are ordered chronologically (oldest first).
 *
 * @param id - Store UUID
 * @returns Array of StoreEvent objects for the timeline
 */
export async function getStoreEvents(id: string): Promise<StoreEvent[]> {
  return fetchApi<StoreEvent[]>(`/stores/${id}/events`);
}

/**
 * Fetch the audit log, optionally filtered by action type.
 * The API returns paginated results; we extract the data array.
 *
 * @param filters - Optional query parameters
 * @returns Array of AuditLogEntry objects
 */
export async function getAuditLog(
  filters?: {
    action?: string;
    storeId?: string;
    limit?: number;
    page?: number;
    offset?: number;
  },
): Promise<AuditLogEntry[]> {
  const params = new URLSearchParams();
  if (filters?.action) {
    params.set('action', filters.action);
  }
  if (filters?.storeId) {
    params.set('storeId', filters.storeId);
  }
  if (filters?.limit !== undefined) {
    params.set('limit', String(filters.limit));
  }
  if (filters?.page !== undefined) {
    params.set('page', String(filters.page));
  }
  if (filters?.offset !== undefined) {
    // Backward compatibility: server supports offset directly.
    params.set('offset', String(filters.offset));
    // Also send page if caller did not provide one.
    if (filters?.page === undefined) {
      const limit = filters?.limit ?? 50;
      params.set('page', String(Math.floor(filters.offset / limit) + 1));
    }
  }

  const query = params.toString();
  const path = query ? `/audit-log?${query}` : '/audit-log';
  return fetchApi<AuditLogEntry[]>(path);
}

/**
 * Fetch platform health status.
 * Includes cluster connectivity, ingress status, and store counts.
 *
 * @returns HealthStatus object
 */
export async function getHealth(): Promise<HealthStatus> {
  return fetchApi<HealthStatus>('/health');
}
