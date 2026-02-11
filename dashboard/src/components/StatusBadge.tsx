import type { StoreStatus } from '../api/types';

/**
 * Props for the StatusBadge component.
 */
interface StatusBadgeProps {
  /** Current store lifecycle status */
  status: StoreStatus;
}

/**
 * Maps store status values to Tailwind CSS color classes for the badge.
 * Each status has background, text, and ring colors for a polished pill look.
 */
const STATUS_STYLES: Record<
  StoreStatus,
  { bg: string; text: string; ring: string }
> = {
  ready: {
    bg: 'bg-green-50',
    text: 'text-green-700',
    ring: 'ring-green-600/20',
  },
  provisioning: {
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    ring: 'ring-blue-600/20',
  },
  failed: {
    bg: 'bg-red-50',
    text: 'text-red-700',
    ring: 'ring-red-600/20',
  },
  pending: {
    bg: 'bg-yellow-50',
    text: 'text-yellow-700',
    ring: 'ring-yellow-600/20',
  },
  deleting: {
    bg: 'bg-orange-50',
    text: 'text-orange-700',
    ring: 'ring-orange-600/20',
  },
  deleted: {
    bg: 'bg-gray-50',
    text: 'text-gray-600',
    ring: 'ring-gray-500/20',
  },
};

/**
 * Human-readable labels for each store status.
 */
const STATUS_LABELS: Record<StoreStatus, string> = {
  ready: 'Ready',
  provisioning: 'Provisioning',
  failed: 'Failed',
  pending: 'Pending',
  deleting: 'Deleting',
  deleted: 'Deleted',
};

/**
 * Colored pill badge that displays a store's lifecycle status.
 * Uses semantic colors: green for ready, blue for provisioning, red for failed, etc.
 * The provisioning status includes a subtle pulse animation to indicate activity.
 *
 * @param props - Component props containing the store status
 * @returns A styled span element showing the status
 */
function StatusBadge({ status }: StatusBadgeProps): React.JSX.Element {
  const style = STATUS_STYLES[status];
  const label = STATUS_LABELS[status];
  const isAnimated = status === 'provisioning' || status === 'deleting';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${style.bg} ${style.text} ${style.ring}`}
    >
      {/* Animated dot for in-progress statuses */}
      {isAnimated && (
        <span className="relative flex h-2 w-2">
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
              status === 'provisioning' ? 'bg-blue-400' : 'bg-orange-400'
            }`}
          />
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              status === 'provisioning' ? 'bg-blue-500' : 'bg-orange-500'
            }`}
          />
        </span>
      )}
      {label}
    </span>
  );
}

export default StatusBadge;
