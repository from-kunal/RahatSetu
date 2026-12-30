import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import Navbar from './components/Navbar';
import HomePage from './pages/HomePage';
import ReportPage from './pages/ReportPage';
import DashboardPage from './pages/DashboardPage';
import VolunteerPage from './pages/VolunteerPage';
import TransparencyPage from './pages/TransparencyPage';
import ArchivePage from './pages/ArchivePage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import VerifyPage from './pages/VerifyPage';
import useOfflineQueue from './hooks/useOfflineQueue';
import { logout, syncAuthFromStorage } from './store/slices/authSlice';

function Protected({ roles, children }) {
  const { token, user } = useSelector((s) => s.auth);
  const location = useLocation();
  if (!token || !user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  const dispatch = useDispatch();
  const { queue, syncing, isOnline } = useOfflineQueue();

  // Keep the session consistent across tabs and when the server rejects a stale token
  useEffect(() => {
    const onUnauthorized = () => dispatch(logout());
    const onStorage = (e) => {
      if (e.key === 'token' || e.key === 'user' || e.key === null) dispatch(syncAuthFromStorage());
    };
    window.addEventListener('rahat:unauthorized', onUnauthorized);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('rahat:unauthorized', onUnauthorized);
      window.removeEventListener('storage', onStorage);
    };
  }, [dispatch]);

  return (
    <>
      <ScrollToTop />
      <Navbar />
      {!isOnline ? (
        <div className="net-banner net-off" role="status">
          You are offline. Signed-in reports are saved on this device and send when the network returns.
        </div>
      ) : queue.length > 0 ? (
        <div className="net-banner net-sync" role="status">
          {syncing
            ? `Syncing ${queue.length} saved report${queue.length === 1 ? '' : 's'}...`
            : `${queue.length} saved report${queue.length === 1 ? '' : 's'} waiting to sync...`}
        </div>
      ) : null}
      <main className="page">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/report"
            element={
              <Protected>
                <ReportPage />
              </Protected>
            }
          />
          <Route path="/transparency" element={<TransparencyPage />} />
          <Route path="/archive" element={<ArchivePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyPage />} />
          <Route
            path="/dashboard"
            element={
              <Protected roles={['wardAdmin']}>
                <DashboardPage />
              </Protected>
            }
          />
          <Route
            path="/volunteer"
            element={
              <Protected roles={['volunteer']}>
                <VolunteerPage />
              </Protected>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Shell />
    </BrowserRouter>
  );
}
