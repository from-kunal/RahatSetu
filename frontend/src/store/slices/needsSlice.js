import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, { apiError } from '../../services/api';
import { addToQueue } from './offlineSlice';
import { assignNeed, deliverTask } from './distributionSlice';

const URGENCY_RANK = { high: 0, medium: 1, low: 2 };

const sortNeeds = (list) =>
  [...list].sort((a, b) => {
    const r = (URGENCY_RANK[a.urgency] ?? 3) - (URGENCY_RANK[b.urgency] ?? 3);
    if (r !== 0) return r;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

// GET /api/needs?ward=6&status=pending   (wardAdmin)
export const fetchNeeds = createAsyncThunk('needs/fetchNeeds', async (params = {}, { rejectWithValue }) => {
  try {
    const { data } = await api.get('/needs', { params });
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not load needs'));
  }
});

/**
 * POST /api/needs with the offline-first path:
 *   no authenticated user                -> reject without queueing
 *   navigator.onLine === false           -> save to localStorage queue, return { offline: true }
 *   network error / 5xx from the server  -> also save to queue, return { offline: true }
 *   server 4xx                           -> real validation error, reject
 */
export const createNeed = createAsyncThunk('needs/createNeed', async (payload, { dispatch, getState, rejectWithValue }) => {
  const { token, user } = getState().auth;
  if (!token || !user) {
    return rejectWithValue('Log in or register to submit a report.');
  }
  const queuedPayload = { ...payload, ownerId: user.id || user._id };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    dispatch(addToQueue(queuedPayload));
    return { offline: true, payload };
  }
  try {
    const { data } = await api.post('/needs', payload);
    return { offline: false, need: data };
  } catch (err) {
    if (!err.response || err.response.status >= 500) {
      dispatch(addToQueue(queuedPayload));
      return { offline: true, payload };
    }
    return rejectWithValue(apiError(err, 'Could not submit report'));
  }
});

// PUT /api/needs/:id/status
export const updateStatus = createAsyncThunk('needs/updateStatus', async ({ id, status }, { rejectWithValue }) => {
  try {
    const { data } = await api.put(`/needs/${id}/status`, { status });
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not update status'));
  }
});

const needsSlice = createSlice({
  name: 'needs',
  initialState: {
    list: [],
    loading: false,
    error: null,
    lastCreated: null,
  },
  reducers: {
    prependNeed(state, action) {
      const need = action.payload;
      if (!need || !need._id) return;
      if (state.list.some((n) => n._id === need._id)) return;
      // `_fresh` marks a socket-pushed need so an in-flight fetchNeeds can't wipe it
      state.list = sortNeeds([{ ...need, _fresh: true }, ...state.list]);
    },
    applyNeedUpdated(state, action) {
      const need = action.payload;
      if (!need || !need._id) return;
      const idx = state.list.findIndex((n) => n._id === need._id);
      if (idx >= 0) state.list[idx] = { ...state.list[idx], ...need };
    },
    clearNeeds(state) {
      state.list = [];
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNeeds.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchNeeds.fulfilled, (state, action) => {
        state.loading = false;
        // Merge instead of replace: a socket `new-need` / `need-updated` that arrived while
        // this fetch was in flight must not be wiped by the slightly older server snapshot.
        const byId = new Map(action.payload.map((n) => [n._id, n]));
        for (const local of state.list) {
          const server = byId.get(local._id);
          if (!server) {
            if (local._fresh) byId.set(local._id, local);
          } else if (local.updatedAt && server.updatedAt && new Date(local.updatedAt) > new Date(server.updatedAt)) {
            byId.set(local._id, { ...server, ...local });
          }
        }
        state.list = sortNeeds([...byId.values()]);
      })
      .addCase(fetchNeeds.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Could not load needs';
      })
      .addCase(createNeed.fulfilled, (state, action) => {
        state.lastCreated = action.payload;
        if (!action.payload.offline && action.payload.need) {
          state.list = sortNeeds([{ ...action.payload.need, _fresh: true }, ...state.list]);
        }
      })
      .addCase(updateStatus.fulfilled, (state, action) => {
        const idx = state.list.findIndex((n) => n._id === action.payload._id);
        if (idx >= 0) state.list[idx] = { ...state.list[idx], ...action.payload };
      })
      // Assigning a volunteer moves the need pending -> assigned
      .addCase(assignNeed.fulfilled, (state, action) => {
        const needId = action.payload && action.payload.needId && action.payload.needId._id;
        const idx = state.list.findIndex((n) => n._id === needId);
        if (idx >= 0) {
          state.list[idx] = { ...state.list[idx], status: 'assigned', updatedAt: new Date().toISOString() };
        }
      })
      // Delivering with OTP moves the need assigned -> delivered
      .addCase(deliverTask.fulfilled, (state, action) => {
        const needId = action.payload && action.payload.needId && action.payload.needId._id;
        const idx = state.list.findIndex((n) => n._id === needId);
        if (idx >= 0) {
          state.list[idx] = {
            ...state.list[idx],
            status: 'delivered',
            deliveredAt: action.payload.deliveredAt,
            updatedAt: new Date().toISOString(),
          };
        }
      });
  },
});

export const { prependNeed, applyNeedUpdated, clearNeeds } = needsSlice.actions;
export default needsSlice.reducer;
