import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

export const QUEUE_KEY = 'rahat_offline_queue';
const LOCK_KEY = 'rahat_offline_lock';
const LOCK_TTL_MS = 20000;
const TAB_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const loadQueue = () => {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
};

const saveQueue = (queue) => {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // storage full / private mode: queue stays in memory for this session
  }
};

/**
 * Cross-tab lease so two open tabs don't both POST the same queued report
 * when the network returns (localStorage is shared between tabs).
 */
const acquireSyncLock = () => {
  try {
    const now = Date.now();
    const raw = localStorage.getItem(LOCK_KEY);
    if (raw) {
      const lock = JSON.parse(raw);
      if (lock && lock.tabId !== TAB_ID && lock.until > now) return false;
    }
    localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId: TAB_ID, until: now + LOCK_TTL_MS }));
    return true;
  } catch {
    return true; // no localStorage -> single-tab in-memory queue, no cross-tab race
  }
};

const releaseSyncLock = () => {
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    if (raw && JSON.parse(raw).tabId === TAB_ID) localStorage.removeItem(LOCK_KEY);
  } catch {
    // ignore
  }
};

/**
 * Sends the current user's queued reports to POST /api/needs, one by one.
 * - Success            -> remove from queue
 * - 4xx (bad payload)  -> drop it so it never blocks the queue
 * - 401                 -> keep it until the user signs in again
 * - Network error / 5xx -> keep it for the next retry
 *
 * NOTE: the "already syncing / offline / empty" check lives in `condition`, NOT in the
 * payload creator: RTK dispatches `pending` (which sets syncing=true) BEFORE running the
 * payload creator, so reading `syncing` inside it would always see true and skip the sync.
 */
export const syncQueue = createAsyncThunk(
  'offline/syncQueue',
  async (_, { dispatch, getState }) => {
    if (!acquireSyncLock()) return { synced: 0, failed: 0, skipped: true };

    const sessionUser = getState().auth.user;
    const sessionUserId = sessionUser && (sessionUser.id || sessionUser._id);
    let synced = 0;
    let failed = 0;
    const syncedReports = [];
    try {
      // Re-read the shared queue: another tab may have queued or removed items
      const pending = loadQueue();
      for (const item of pending) {
        if (item.ownerId && item.ownerId !== sessionUserId) continue;
        const { localId, queuedAt, ownerId, ...payload } = item;
        try {
          const { data } = await api.post('/needs', payload);
          synced += 1;
          syncedReports.push({
            clientRequestId: payload.clientRequestId,
            houseId: data.houseId,
          });
          dispatch(removeFromQueue(localId));
        } catch (err) {
          const status = err.response && err.response.status;
          if (status === 401) {
            failed += 1;
            break;
          }
          if (status && status >= 400 && status < 500) {
            dispatch(removeFromQueue(localId));
          } else {
            failed += 1;
          }
        }
      }
    } finally {
      releaseSyncLock();
    }

    return { synced, failed, syncedReports };
  },
  {
    condition: (_, { getState }) => {
      const { queue, syncing } = getState().offline;
      if (syncing || queue.length === 0) return false;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
      const { token, user } = getState().auth;
      const userId = user && (user.id || user._id);
      if (!token || !userId) return false;
      if (!queue.some((item) => !item.ownerId || item.ownerId === userId)) return false;
      return true;
    },
  }
);

const offlineSlice = createSlice({
  name: 'offline',
  initialState: {
    queue: loadQueue(),
    syncing: false,
    lastSync: null,
  },
  reducers: {
    addToQueue(state, action) {
      const entry = {
        ...action.payload,
        localId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        queuedAt: new Date().toISOString(),
      };
      // Merge with what is already in shared storage so another tab's items aren't lost
      const next = [...loadQueue().filter((q) => q.localId !== entry.localId), entry];
      state.queue = next;
      saveQueue(next);
    },
    removeFromQueue(state, action) {
      const next = loadQueue().filter((q) => q.localId !== action.payload);
      state.queue = next;
      saveQueue(next);
    },
    clearQueue(state) {
      state.queue = [];
      saveQueue([]);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(syncQueue.pending, (state) => {
        state.syncing = true;
      })
      .addCase(syncQueue.fulfilled, (state, action) => {
        state.syncing = false;
        state.queue = loadQueue(); // reflect the shared queue after the run
        state.lastSync = { ...action.payload, at: new Date().toISOString() };
      })
      .addCase(syncQueue.rejected, (state) => {
        state.syncing = false;
      });
  },
});

export const { addToQueue, removeFromQueue, clearQueue } = offlineSlice.actions;
export default offlineSlice.reducer;
