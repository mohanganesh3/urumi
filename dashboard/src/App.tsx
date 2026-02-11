import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import StoreList from './pages/StoreList';
import StoreDetail from './pages/StoreDetail';
import AuditLog from './pages/AuditLog';

/**
 * Root application component.
 * Defines route structure with Layout as the parent wrapper.
 * All pages render inside the Layout's Outlet.
 */
function App(): React.JSX.Element {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<StoreList />} />
        <Route path="/stores/:id" element={<StoreDetail />} />
        <Route path="/audit-log" element={<AuditLog />} />
      </Route>
    </Routes>
  );
}

export default App;
