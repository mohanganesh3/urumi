import { useState, useCallback } from 'react';
import { Plus, RefreshCw, AlertCircle, Package } from 'lucide-react';
import { getStores, createStore, deleteStore } from '../api/client';
import type { CreateStoreRequest } from '../api/types';
import useStorePolling from '../hooks/useStorePolling';
import StoreCard from '../components/StoreCard';
import CreateStoreDialog from '../components/CreateStoreDialog';
import DeleteConfirmDialog from '../components/DeleteConfirmDialog';

/**
 * Skeleton placeholder for loading state.
 * Mimics the StoreCard layout with animated pulse effect.
 */
function SkeletonCard(): React.JSX.Element {
  return (
    <div className="animate-pulse rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="h-5 w-40 rounded bg-gray-200" />
          <div className="mt-2 flex gap-2">
            <div className="h-5 w-24 rounded bg-gray-200" />
            <div className="h-5 w-20 rounded bg-gray-200" />
          </div>
        </div>
      </div>
      <div className="mt-4 border-t border-gray-100 pt-3">
        <div className="h-3 w-28 rounded bg-gray-200" />
      </div>
    </div>
  );
}

/**
 * Main store list page.
 * Displays all stores in a responsive grid with polling for live updates.
 * Provides store creation and deletion via modal dialogs.
 * Shows loading skeletons, empty state, and error state with retry.
 *
 * Uses the useStorePolling hook for adaptive polling:
 * - Fast polling (3s) when stores are provisioning or deleting
 * - Slow polling (30s) when all stores are stable
 */
function StoreList(): React.JSX.Element {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  /**
   * Fetch stores function passed to the polling hook.
   */
  const fetchStores = useCallback(() => getStores(), []);

  const { data: stores, loading, error, refetch } = useStorePolling(
    fetchStores,
    [],
  );

  /**
   * Handle store creation form submission.
   * Creates the store via API and triggers a refetch.
   *
   * @param request - Store name and type from the form
   */
  async function handleCreateStore(request: CreateStoreRequest): Promise<void> {
    await createStore(request);
    await refetch();
  }

  /**
   * Handle store deletion confirmation.
   * Deletes the store via API and triggers a refetch.
   */
  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return;

    try {
      await deleteStore(deleteTarget.id);
      await refetch();
    } catch {
      // Error is handled by the polling hook on next refetch
    } finally {
      setDeleteTarget(null);
    }
  }

  /**
   * Open the delete confirmation dialog for a specific store.
   *
   * @param id - Store UUID to delete
   */
  function handleDeleteRequest(id: string): void {
    const store = stores?.find((s) => s.id === id);
    if (store) {
      setDeleteTarget({ id: store.id, name: store.name });
    }
  }

  // Filter out soft-deleted stores from the display
  const visibleStores = stores?.filter((s) => s.status !== 'deleted') ?? [];

  return (
    <div>
      {/* Page Header */}
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Stores</h1>
          {stores && (
            <p className="mt-1 text-sm text-gray-500">
              {visibleStores.length} store{visibleStores.length !== 1 ? 's' : ''} total
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* Refresh Button */}
          <button
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
            title="Refresh stores"
          >
            <RefreshCw className="h-4 w-4" />
          </button>

          {/* Create Store Button */}
          <button
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <Plus className="h-4 w-4" />
            Create Store
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && !stores && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      )}

      {/* Error State */}
      {error && !stores && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 py-16">
          <AlertCircle className="mb-3 h-10 w-10 text-red-400" />
          <p className="text-sm font-medium text-red-700">
            Failed to load stores
          </p>
          <p className="mt-1 text-xs text-red-500">{error.message}</p>
          <button
            onClick={() => void refetch()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {stores && visibleStores.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 py-16">
          <Package className="mb-3 h-12 w-12 text-gray-300" />
          <p className="text-base font-medium text-gray-600">No stores yet</p>
          <p className="mt-1 text-sm text-gray-400">
            Create your first store to get started!
          </p>
          <button
            onClick={() => setIsCreateOpen(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Create Store
          </button>
        </div>
      )}

      {/* Store Grid */}
      {stores && visibleStores.length > 0 && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {visibleStores.map((store) => (
            <StoreCard
              key={store.id}
              store={store}
              onDelete={handleDeleteRequest}
            />
          ))}
        </div>
      )}

      {/* Create Store Dialog */}
      <CreateStoreDialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateStore}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        isOpen={deleteTarget !== null}
        storeName={deleteTarget?.name ?? ''}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export default StoreList;
