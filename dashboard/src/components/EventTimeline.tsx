import { format } from 'date-fns';
import { Info, AlertTriangle, XCircle, Clock } from 'lucide-react';
import type { StoreEvent } from '../api/types';

/**
 * Props for the EventTimeline component.
 */
interface EventTimelineProps {
  /** Array of store provisioning events to display */
  events: StoreEvent[];
}

/**
 * Maps event types to their icon component and color scheme.
 */
const EVENT_TYPE_CONFIG: Record<
  StoreEvent['event_type'],
  {
    icon: typeof Info;
    iconColor: string;
    dotColor: string;
    lineColor: string;
  }
> = {
  info: {
    icon: Info,
    iconColor: 'text-blue-500',
    dotColor: 'bg-blue-500',
    lineColor: 'bg-blue-200',
  },
  warning: {
    icon: AlertTriangle,
    iconColor: 'text-yellow-500',
    dotColor: 'bg-yellow-500',
    lineColor: 'bg-yellow-200',
  },
  error: {
    icon: XCircle,
    iconColor: 'text-red-500',
    dotColor: 'bg-red-500',
    lineColor: 'bg-red-200',
  },
};

/**
 * Maps event source values to badge styling.
 */
const SOURCE_STYLES: Record<StoreEvent['source'], { bg: string; text: string }> = {
  platform: { bg: 'bg-purple-100', text: 'text-purple-700' },
  helm: { bg: 'bg-indigo-100', text: 'text-indigo-700' },
  kubernetes: { bg: 'bg-cyan-100', text: 'text-cyan-700' },
};

/**
 * Vertical timeline displaying store provisioning events.
 * Each event shows a timestamp, type-specific icon, message, and source badge.
 * Events are connected by a vertical line for visual continuity.
 * Shows an empty state when no events are available.
 *
 * @param props - Array of StoreEvent objects
 * @returns Timeline list or empty state message
 */
function EventTimeline({ events }: EventTimelineProps): React.JSX.Element {
  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-gray-400">
        <Clock className="mb-3 h-10 w-10" />
        <p className="text-sm font-medium">No events yet</p>
        <p className="mt-1 text-xs">
          Events will appear here as the store is provisioned.
        </p>
      </div>
    );
  }

  return (
    <div className="flow-root">
      <ul className="-mb-8" role="list">
        {events.map((event, index) => {
          const config = EVENT_TYPE_CONFIG[event.event_type];
          const sourceStyle = SOURCE_STYLES[event.source];
          const IconComponent = config.icon;
          const isLast = index === events.length - 1;

          /**
           * Format the event timestamp for display.
           * Uses date-fns for consistent formatting.
           */
          let formattedTime: string;
          try {
            formattedTime = format(new Date(event.created_at), 'MMM d, HH:mm:ss');
          } catch {
            formattedTime = event.created_at;
          }

          return (
            <li key={event.id}>
              <div className="relative pb-8">
                {/* Vertical connecting line */}
                {!isLast && (
                  <span
                    className="absolute left-4 top-8 -ml-px h-full w-0.5 bg-gray-200"
                    aria-hidden="true"
                  />
                )}

                <div className="relative flex items-start space-x-3">
                  {/* Event type icon */}
                  <div className="relative">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-full bg-white ring-4 ring-white ${config.iconColor}`}
                    >
                      <IconComponent className="h-4 w-4" />
                    </div>
                  </div>

                  {/* Event content */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {/* Source badge */}
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${sourceStyle.bg} ${sourceStyle.text}`}
                      >
                        {event.source}
                      </span>
                      {/* Timestamp */}
                      <span className="text-xs text-gray-400">
                        {formattedTime}
                      </span>
                    </div>
                    {/* Event message */}
                    <p className="mt-1 text-sm text-gray-700">
                      {event.message}
                    </p>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default EventTimeline;
