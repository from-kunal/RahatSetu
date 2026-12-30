import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, { apiError } from '../../services/api';

// POST /api/distributions/assign  { needId, volunteerId, item, qty }
export const assignNeed = createAsyncThunk('distribution/assignNeed', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post('/distributions/assign', payload);
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not assign volunteer'));
  }
});

// PUT /api/distributions/:id/deliver  { photoUrl: data URL (max 200 KB) }
export const deliverTask = createAsyncThunk(
  'distribution/deliverTask',
  async ({ id, photoUrl = '' }, { rejectWithValue }) => {
    try {
      const { data } = await api.put(`/distributions/${id}/deliver`, { photoUrl });
      return data;
    } catch (err) {
      return rejectWithValue(apiError(err, 'Could not mark delivered'));
    }
  }
);

// GET /api/distributions/mine  (volunteer)
export const fetchMyTasks = createAsyncThunk('distribution/fetchMyTasks', async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get('/distributions/mine');
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not load your tasks'));
  }
});

const distributionSlice = createSlice({
  name: 'distribution',
  initialState: {
    mine: [],
    loading: false,
    error: null,
    lastAssigned: null,
  },
  reducers: {
    clearDistributions(state) {
      state.mine = [];
      state.lastAssigned = null;
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(assignNeed.pending, (state) => {
        state.error = null;
      })
      .addCase(assignNeed.fulfilled, (state, action) => {
        state.lastAssigned = action.payload;
      })
      .addCase(assignNeed.rejected, (state, action) => {
        state.error = action.payload || 'Could not assign volunteer';
      })
      .addCase(fetchMyTasks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchMyTasks.fulfilled, (state, action) => {
        state.loading = false;
        state.mine = action.payload;
      })
      .addCase(fetchMyTasks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Could not load your tasks';
      })
      .addCase(deliverTask.fulfilled, (state, action) => {
        const updated = action.payload;
        const idx = state.mine.findIndex((t) => t._id === updated._id);
        if (idx >= 0) state.mine[idx] = { ...state.mine[idx], ...updated };
      });
  },
});

export const { clearDistributions } = distributionSlice.actions;
export default distributionSlice.reducer;
