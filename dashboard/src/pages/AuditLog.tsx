import { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  ClipboardList,
  RefreshCw,
  AlertCircle,
  ChevronDown,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { getAuditLog } from '../api/client';
import useStorePolling from '../hooks/useStorePolling';

/**
 * Available audit log action types for filtering.
 */
const ACTION_FILTERS = [
  { value: '', label: 'All Actions' },
  { value: 'store.create', label: 'Store Created' },
  { value: 'store.provision.start', label: 'Provisioning Started' },
  { value: 'store.provision.complete', label: 'Provisioning Complete' },
  { value: 'store.provision.fail', label: 'Provisioning Failed' },
  { value: 'store.delete.start', label: 'Deletion Started' },
  { value: 'store.delete.complete', label: 'Deletion Complete' },
];

/**
 * Maps audit log action strings to human-readable labels and badge colors.
 */
const ACTION_STYLES: Record<
  string,
  { label: string; bg: string; text: string }
> = {
  'store.create': {
    label: 'Created',
    bg: 'bg-green-50',
    text: 'text-green-700',
  },
  'store.provision.start': {
    label: 'Provisioning',
    bg: 'bg-blue-50',
    text: 'text-blue-700',
  },
  'store.provision.complete': {
    label: 'Provisioned',
    bg: 'bg-green-50',
    text: 'text-green-700',
  },
  'store.provision.fail': {
    label: 'Failed',
    bg: 'bg-red-50',
    text: 'text-red-700',
  },
  'store.delete.start': {
    label: 'Deleting',
    bg: 'bg-orange-50',
    text: 'text-orange-700',
  },
  'store.delete.complete': {
    label: 'Deleted',
    bg: 'bg-gray-100',
    text: 'text-gray-600',
  },
};

/** Number of entries to load per page */
const PAGE_SIZE = 25;

/**
 * Audit log page displaying an immutable record of all platform actions.
 * Features:
 * - Filterable by action type
 * - Sortable by date (newest first by default)
 * - "Load more" pagination
 * - Store ID links to store detail page
 * - Expandable details column
 */
function AuditLog(): React.JSX.Element {
  const [actionFilter, setActionFilter] = useState('');
  const [sortDesc, setSortDesc] = useState(true);
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE);

  /**
   * Fetch audit log entries with current filter.
   */
  const fetchAuditLog = useCallback(
    () => getAuditLog({ action: actionFilter || undefined }),
    [actionFilter],
  );

  const { data: entries, loading, error, refetch } = useStorePolling(
    fetchAuditLog,
    [actionFilter],
    { slowInterval: 30000, fastInterval: 30000 },
  );

  /**
   * Sort entries by date.
   */
  const sortedEntries = entries
    ? [...entries].sort((a, b) => {
        const dateA = new Date(a.created_at).getTime();
        const dateB = new Date(b.created_at).getTime();
        return sortDesc ? dateB - dateA : dateA - dateB;
      })
    : [];

  const visibleEntries = sortedEntries.slice(0, displayCount);
  const hasMore = sortedEntries.length > displayCount;

  /**
   * Format timestamp for table display.
   */
  function formatTimestamp(dateStr: string): string {
    try {
      return format(new Date(dateStr), 'MMM d, yyyy HH:mm:ss');
    } catch {
      return dateStr;
    }
  }

  /**
   * Get display style for an action value.
   */
  function getActionStyle(action: string): {
    label: string;
    bg: string;
    text: string;
  } {
    return (
      ACTION_STYLES[action] ?? {
        label: action,
        bg: 'bg-gray-50',
        text: 'text-gray-600',
      }
    );
  }

  /**
   * Parse and format the details JSON for display.
   */
  function formatDetails(details: string | null): string {
    if (!details) return '-';
    try {
      const parsed: unknown = JSON.parse(details);
      if (typeof parsed === 'object' && parsed !== null) {
        return JSON.stringify(parsed, null, 2);
      }
      return String(parsed);
    } catch {
      return details;
    }
  }

  /**
   * Handle filter change — reset pagination.
   */
  function handleFilterChange(value: string): void {
    setActionFilter(value);
    setDisplayCount(PAGE_SIZE);
  }

  return (
    <div>
      {/* Page Header */}
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Audit Log</h1>
          <p className="mt-1 text-sm text-gray-500">
            Immutable record of all platform actions
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Action Filter */}
          <div className="relative">
            <select
              value={actionFilter}
              onChange={(e) => handleFilterChange(e.target.value)}
              className="appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-8 text-sm text-gray-700 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {ACTION_FILTERS.map((filter) => (
                <option key={filter.value} value={filter.value}>
                  {filter.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
          </div>

          {/* Refresh Button */}
          <button
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
            title="Refresh audit log"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && !entries && (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
          <span className="ml-3 text-sm text-gray-500">
            Loading audit log...
          </span>
        </div>
      )}

      {/* Error State */}
      {error && !entries && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 py-16">
          <AlertCircle className="mb-3 h-10 w-10 text-red-400" />
          <p className="text-sm font-medium text-red-700">
            Failed to load audit log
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
      {entries && sortedEntries.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 py-16">
          <ClipboardList className="mb-3 h-12 w-12 text-gray-300" />
          <p className="text-base font-medium text-gray-600">
            No audit log entries
          </p>
          <p className="mt-1 text-sm text-gray-400">
            {actionFilter
              ? 'No entries match the selected filter.'
              : 'Actions will be logged here as you manage stores.'}
          </p>
        </div>
      )}

      {/* Audit Log Table */}
      {entries && sortedEntries.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th
                  scope="col"
                  className="cursor-pointer px-6 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-500 hover:text-gray-700"
                  onClick={() => setSortDesc(!sortDesc)}
                >
                  <div className="flex items-center gap-1">
                    Timestamp
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        sortDesc ? '' : 'rotate-180'
                      }`}
                    />
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-6 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
                >
                  Action
                </th>
                <th
                  scope="col"
                  className="px-6 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
                >
                  Store
                </th>
                <th
                  scope="col"
                  className="px-6 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
                >
                  User
                </th>
                <th
                  scope="col"
                  className="px-6 py-3.5 text-left text-xs font-semibold uppercase tracking-wider text-gray-500"
                >
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visibleEntries.map((entry) => {
                const actionStyle = getActionStyle(entry.action);
                const details = formatDetails(entry.details);

                return (
                  <tr
                    key={entry.id}
                    className="transition-colors hover:bg-gray-50"
                  >
                    {/* Timestamp */}
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                      {formatTimestamp(entry.created_at)}
                    </td>

                    {/* Action Badge */}
                    <td className="whitespace-nowrap px-6 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${actionStyle.bg} ${actionStyle.text}`}
                      >
                        {actionStyle.label}
                      </span>
                    </td>

                    {/* Store ID (linked) */}
                    <td className="whitespace-nowrap px-6 py-4">
                      {entry.store_id ? (
                        <Link
                          to={`/stores/${entry.store_id}`}
                          className="inline-flex items-center gap-1 font-mono text-sm text-blue-600 hover:text-blue-700 hover:underline"
                        >
                          {entry.store_id.substring(0, 8)}...
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="text-sm text-gray-400">-</span>
                      )}
                    </td>

                    {/* User */}
                    <td className="whitespace-nowrap px-6 py-4 font-mono text-sm text-gray-600">
                      {entry.user_id}
                    </td>

                    {/* Details */}
                    <td className="max-w-xs truncate px-6 py-4 text-sm text-gray-500">
                      <span title={details}>{details}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Load More */}
          {hasMore && (
            <div className="border-t border-gray-200 bg-gray-50 px-6 py-3 text-center">
              <button
                onClick={() => setDisplayCount((prev) => prev + PAGE_SIZE)}
                className="text-sm font-medium text-blue-600 hover:text-blue-700"
              >
                Load more ({sortedEntries.length - displayCount} remaining)
              </button>
            </div>
          )}

          {/* Entry Count Footer */}
          <div className="border-t border-gray-200 bg-gray-50 px-6 py-2.5">
            <p className="text-xs text-gray-400">
              Showing {visibleEntries.length} of {sortedEntries.length} entries
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuditLog;
