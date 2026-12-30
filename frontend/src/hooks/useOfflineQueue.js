import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { syncQueue } from '../store/slices/offlineSlice';

const RETRY_DELAY_MS = 3000;

/**
 * Watches connectivity and flushes the localStorage offline queue
 * (key: rahat_offline_queue) whenever the browser comes back online.
 *
 * Used once at App level so the queue drains no matter which page is open.
 */
export default function useOfflineQueue() {
  const dispatch = useDispatch();
  const { queue, syncing } = useSelector((s) => s.offline);
  const { token, user } = useSelector((s) => s.auth);
  const userId = user && (user.id || user._id);
  const visibleQueue = token && userId ? queue.filter((item) => !item.ownerId || item.ownerId === userId) : [];
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);

  useEffect(() => {
    const trySync = () => {
      if (navigator.onLine && token) dispatch(syncQueue());
    };

    const handleOnline = () => {
      setIsOnline(true);
      trySync(); // the demo moment: wifi comes back -> queued SOS flies to the dashboard
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Also try on first load (e.g. page refreshed after regaining signal)
    trySync();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [dispatch, token]);

  useEffect(() => {
    if (!isOnline || !token || visibleQueue.length === 0 || syncing) return undefined;
    const id = setTimeout(() => dispatch(syncQueue()), RETRY_DELAY_MS);
    return () => clearTimeout(id);
  }, [dispatch, isOnline, syncing, token, visibleQueue.length]);

  return { queue: visibleQueue, syncing, isOnline };
}
