import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { useAuthToken } from './lib/auth';
import CalendarPage from './pages/CalendarPage';
import LoginPage from './pages/LoginPage';
import NotesPage from './pages/NotesPage';
import SettingsPage from './pages/SettingsPage';

function RequireAuth() {
  const token = useAuthToken();
  if (!token) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function LoginRoute() {
  const token = useAuthToken();
  if (token) return <Navigate to="/notes" replace />;
  return <LoginPage />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<LoginRoute />} />

          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Navigate to="/notes" replace />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/notes" replace />} />
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  );
}
