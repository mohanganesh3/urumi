import { useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Trash2,
  RotateCcw,
  Globe,
  Shield,
  Server,
  Calendar,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { getStore, getStoreEvents, deleteStore, retryStore } from '../api/client';
import type { Store, StoreEvent } from '../api/types';
import useStorePolling from '../hooks/useStorePolling';
import StatusBadge from '../components/StatusBadge';
import EventTimeline from '../components/EventTimeline';
import DeleteConfirmDialog from '../components/DeleteConfirmDialog';

/**
 * Human-readable labels for store types.
 */
const STORE_TYPE_LABELS: Record<string, string> = {
  woocommerce: 'WooCommerce',
  medusa: 'MedusaJS',
};

/**
 * Store detail page showing comprehensive information about a single store.
 * Includes store metadata, URLs, error information, event timeline, and actions.
 * Polls for updates when the store is in a transitional state.
 *
 * Accessible via route /stores/:id.
 */
function StoreDetail(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);

  /**
   * Fetch store data for the polling hook.
   * Returns both store and events in a single object.
   */
  const fetchStoreData = useCallback(async (): Promise<{
    store: Store;
    events: StoreEvent[];
  }> => {
    if (!id) throw new Error('Store ID is required');

    const [store, events] = await Promise.all([
      getStore(id),
      getStoreEvents(id),
    ]);

    return { store, events };
  }, [id]);

  const { data, loading, error, refetch } = useStorePolling(
    fetchStoreData,
    [id],
  );

  const store = data?.store ?? null;
  const events = data?.events ?? [];

  /**
   * Handle store deletion. Transitions store to deleting state
   * and navigates back to the store list.
   */
  async function handleDelete(): Promise<void> {
    if (!id) return;

    try {
      await deleteStore(id);
      navigate('/');
    } catch {
      // Stay on page; error will be visible on next poll
      await refetch();
    } finally {
      setIsDeleteOpen(false);
    }
  }

  /**
   * Handle retry of a failed provisioning.
   * Triggers the retry API call and refetches data.
   */
  async function handleRetry(): Promise<void> {
    if (!id) return;

    setIsRetrying(true);
    try {
      await retryStore(id);
      await refetch();
    } catch {
      // Error visible on next poll
    } finally {
      setIsRetrying(false);
    }
  }

  /**
   * Format a date string for display, with fallback.
   *
   * @param dateStr - ISO 8601 date string or null
   * @param formatStr - date-fns format pattern
   * @returns Formatted date string or dash for null
   */
  function formatDate(dateStr: string | null, formatStr: string = 'MMM d, yyyy HH:mm'): string {
    if (!dateStr) return '-';
    try {
      return format(new Date(dateStr), formatStr);
    } catch {
      return dateStr;
    }
  }

  const isTransitional =
    store?.status === 'provisioning' || store?.status === 'deleting';
  const canDelete =
    store && store.status !== 'deleting' && store.status !== 'deleted';
  const canRetry = store?.status === 'failed';
  const typeLabel = store ? (STORE_TYPE_LABELS[store.type] ?? store.type) : '';

  // Loading State
  if (loading && !store) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
        <span className="ml-3 text-sm text-gray-500">Loading store details...</span>
      </div>
    );
  }

  // Error State
  if (error && !store) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <AlertCircle className="mb-3 h-10 w-10 text-red-400" />
        <p className="text-sm font-medium text-red-700">Failed to load store</p>
        <p className="mt-1 text-xs text-red-500">{error.message}</p>
        <div className="mt-4 flex gap-3">
          <button
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Stores
          </button>
          <button
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <p className="text-sm text-gray-500">Store not found</p>
        <button
          onClick={() => navigate('/')}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Stores
        </button>
      </div>
    );
  }

  return (
    <div>
      {/* Back Button and Actions */}
      <div className="mb-6 flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Stores
        </button>

        <div className="flex items-center gap-3">
          {/* Refresh Button */}
          <button
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${isTransitional ? 'animate-spin' : ''}`} />
          </button>

          {/* Retry Button (failed stores only) */}
          {canRetry && (
            <button
              onClick={() => void handleRetry()}
              disabled={isRetrying}
              className="inline-flex items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 shadow-sm hover:bg-blue-100 disabled:opacity-50"
            >
              {isRetrying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              Retry Provisioning
            </button>
          )}

          {/* Delete Button */}
          {canDelete && (
            <button
              onClick={() => setIsDeleteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 shadow-sm hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          )}
        </div>
      </div>

      {/* Store Header */}
      <div className="mb-8 rounded-xl border border-gray-200 bg-white p-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{store.name}</h1>
            <div className="mt-2 flex items-center gap-3">
              <StatusBadge status={store.status} />
              <span className="rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600">
                {typeLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Error Message (when failed) */}
        {store.error_message && store.status === 'failed' && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
              <div>
                <p className="text-sm font-medium text-red-700">
                  Provisioning Failed
                </p>
                <p className="mt-1 text-sm text-red-600">
                  {store.error_message}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Store Information Grid */}
      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Details Card */}
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-base font-semibold text-gray-900">
            Details
          </h2>
          <dl className="space-y-4">
            <div className="flex items-center gap-3">
              <Server className="h-4 w-4 text-gray-400" />
              <dt className="text-sm text-gray-500">Namespace</dt>
              <dd className="ml-auto font-mono text-sm text-gray-900">
                {store.namespace ?? '-'}
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <Shield className="h-4 w-4 text-gray-400" />
              <dt className="text-sm text-gray-500">Helm Release</dt>
              <dd className="ml-auto font-mono text-sm text-gray-900">
                {store.helm_release ?? '-'}
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <Calendar className="h-4 w-4 text-gray-400" />
              <dt className="text-sm text-gray-500">Created</dt>
              <dd className="ml-auto text-sm text-gray-900">
                {formatDate(store.created_at)}
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <Calendar className="h-4 w-4 text-gray-400" />
              <dt className="text-sm text-gray-500">Provisioned</dt>
              <dd className="ml-auto text-sm text-gray-900">
                {formatDate(store.provisioned_at)}
              </dd>
            </div>
            {store.retry_count > 0 && (
              <div className="flex items-center gap-3">
                <RotateCcw className="h-4 w-4 text-gray-400" />
                <dt className="text-sm text-gray-500">Retry Count</dt>
                <dd className="ml-auto text-sm text-gray-900">
                  {store.retry_count}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* URLs Card */}
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 text-base font-semibold text-gray-900">
            Access URLs
          </h2>
          {store.status === 'ready' && store.store_url ? (
            <dl className="space-y-4">
              <div>
                <dt className="flex items-center gap-2 text-sm text-gray-500">
                  <Globe className="h-4 w-4" />
                  Store URL
                </dt>
                <dd className="mt-1">
                  <a
                    href={store.store_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 hover:underline"
                  >
                    {store.store_url}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </dd>
              </div>
              {store.admin_url && (
                <div>
                  <dt className="flex items-center gap-2 text-sm text-gray-500">
                    <Shield className="h-4 w-4" />
                    Admin URL
                  </dt>
                  <dd className="mt-1">
                    <a
                      href={store.admin_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      {store.admin_url}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <div className="flex flex-col items-center justify-center py-8 text-gray-400">
              <Globe className="mb-2 h-8 w-8" />
              <p className="text-sm">
                {store.status === 'provisioning'
                  ? 'URLs will be available once provisioning completes.'
                  : store.status === 'failed'
                    ? 'URLs unavailable due to provisioning failure.'
                    : 'No URLs available.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Event Timeline */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-5 text-base font-semibold text-gray-900">
          Provisioning Events
        </h2>
        <EventTimeline events={events} />
      </div>

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        isOpen={isDeleteOpen}
        storeName={store.name}
        onConfirm={() => void handleDelete()}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </div>
  );
}

export default StoreDetail;
