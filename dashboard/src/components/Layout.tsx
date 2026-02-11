import { useState, useEffect } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Store, ClipboardList, Activity, Server } from 'lucide-react';
import { getHealth } from '../api/client';
import type { HealthStatus } from '../api/types';

/**
 * Application shell layout with sidebar navigation and health indicator.
 * Wraps all pages via react-router Outlet.
 * Fetches platform health on mount and polls every 30 seconds.
 */
function Layout(): React.JSX.Element {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    let mounted = true;

    /**
     * Fetch platform health status and update state.
     * Runs on mount and every 30 seconds.
     */
    async function checkHealth(): Promise<void> {
      try {
        const status = await getHealth();
        if (mounted) {
          setHealth(status);
          setHealthError(false);
        }
      } catch {
        if (mounted) {
          setHealthError(true);
        }
      }
    }

    void checkHealth();
    const interval = setInterval(() => void checkHealth(), 30000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  /**
   * Determine the health indicator color based on API response.
   */
  const healthColor = healthError
    ? 'bg-red-500'
    : health?.status === 'healthy'
      ? 'bg-green-500'
      : 'bg-yellow-500';

  const healthLabel = healthError
    ? 'Disconnected'
    : health?.status === 'healthy'
      ? 'Connected'
      : 'Checking...';

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar Navigation */}
      <aside className="flex w-64 flex-col border-r border-gray-200 bg-white">
        {/* Logo and Title */}
        <div className="flex h-16 items-center gap-3 border-b border-gray-200 px-6">
          <Server className="h-6 w-6 text-blue-600" />
          <h1 className="text-lg font-bold text-gray-900">Store Platform</h1>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 px-3 py-4">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
              }`
            }
          >
            <Store className="h-5 w-5" />
            Stores
          </NavLink>

          <NavLink
            to="/audit-log"
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
              }`
            }
          >
            <ClipboardList className="h-5 w-5" />
            Audit Log
          </NavLink>
        </nav>

        {/* Health Indicator */}
        <div className="border-t border-gray-200 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-gray-500" />
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${healthColor}`}
                title={healthLabel}
              />
              <span className="text-xs text-gray-500">{healthLabel}</span>
            </div>
          </div>
          {health && !healthError && (
            <div className="mt-1.5 text-xs text-gray-400">
              {Object.values(health.stores).reduce((a, b) => a + b, 0)} store{Object.values(health.stores).reduce((a, b) => a + b, 0) !== 1 ? 's' : ''} total
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-auto">
        <div className="mx-auto max-w-7xl px-6 py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export default Layout;
