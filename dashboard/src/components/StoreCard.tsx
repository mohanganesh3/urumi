import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { Trash2, ExternalLink, ShoppingBag } from 'lucide-react';
import StatusBadge from './StatusBadge';
import type { Store } from '../api/types';

/**
 * Props for the StoreCard component.
 */
interface StoreCardProps {
  /** Store object to display */
  store: Store;
  /** Callback when the delete button is clicked */
  onDelete: (id: string) => void;
}

/**
 * Human-readable labels for store types.
 */
const STORE_TYPE_LABELS: Record<string, string> = {
  woocommerce: 'WooCommerce',
  medusa: 'MedusaJS',
};

/**
 * Card component for displaying a store in the list view.
 * Shows store name, type badge, status, URL (when ready), and creation date.
 * Clicking the card navigates to the store detail page.
 * Includes a delete button with a trash icon (stops event propagation).
 *
 * @param props - Store data and delete callback
 * @returns Clickable card element
 */
function StoreCard({ store, onDelete }: StoreCardProps): React.JSX.Element {
  const navigate = useNavigate();

  /**
   * Navigate to the store detail page when the card body is clicked.
   */
  function handleCardClick(): void {
    navigate(`/stores/${store.id}`);
  }

  /**
   * Handle delete button click. Stops propagation so the card click handler
   * does not also fire.
   */
  function handleDeleteClick(event: React.MouseEvent): void {
    event.stopPropagation();
    onDelete(store.id);
  }

  /**
   * Handle store URL click. Stops propagation so the card click handler
   * does not also fire.
   */
  function handleUrlClick(event: React.MouseEvent): void {
    event.stopPropagation();
  }

  /**
   * Format the creation date for display.
   */
  let formattedDate: string;
  try {
    formattedDate = format(new Date(store.created_at), 'MMM d, yyyy');
  } catch {
    formattedDate = store.created_at;
  }

  const typeLabel = STORE_TYPE_LABELS[store.type] ?? store.type;
  const canDelete =
    store.status !== 'deleting' && store.status !== 'deleted';

  return (
    <div
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      role="button"
      tabIndex={0}
      className="group cursor-pointer rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition-all hover:shadow-md hover:border-gray-300"
    >
      {/* Header: Name and Delete Button */}
      <div className="flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-gray-900 group-hover:text-blue-600">
            {store.name}
          </h3>
          <div className="mt-1.5 flex items-center gap-2">
            {/* Type Badge */}
            <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
              <ShoppingBag className="h-3 w-3" />
              {typeLabel}
            </span>
            {/* Status Badge */}
            <StatusBadge status={store.status} />
          </div>
        </div>

        {/* Delete Button */}
        {canDelete && (
          <button
            onClick={handleDeleteClick}
            className="ml-2 rounded-lg p-1.5 text-gray-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-500 group-hover:opacity-100"
            title="Delete store"
            aria-label={`Delete store ${store.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Store URL (only when ready) */}
      {store.store_url && store.status === 'ready' && (
        <div className="mt-3">
          <a
            href={store.store_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleUrlClick}
            className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700 hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="truncate">{store.store_url}</span>
          </a>
        </div>
      )}

      {/* Error message preview (when failed) */}
      {store.error_message && store.status === 'failed' && (
        <div className="mt-3 rounded-md bg-red-50 px-3 py-2">
          <p className="truncate text-xs text-red-600">{store.error_message}</p>
        </div>
      )}

      {/* Footer: Created Date and Namespace */}
      <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
        <span className="text-xs text-gray-400">Created {formattedDate}</span>
        {store.namespace && (
          <span className="rounded bg-gray-50 px-1.5 py-0.5 font-mono text-xs text-gray-400">
            {store.namespace}
          </span>
        )}
      </div>
    </div>
  );
}

export default StoreCard;
