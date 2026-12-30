import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, { apiError } from '../../services/api';

export const fetchStocks = createAsyncThunk('stock/fetchStocks', async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get('/stocks');
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not load stock'));
  }
});

export const addStock = createAsyncThunk('stock/addStock', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post('/stocks', payload);
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not add stock'));
  }
});

// PUT /api/stocks/setup - admin sets starting/corrected quantities for the godown
export const saveStockSetup = createAsyncThunk('stock/saveStockSetup', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.put('/stocks/setup', payload);
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not save stock setup'));
  }
});

const upsertStock = (state, stock) => {
  if (!stock || !stock._id) return;
  const idx = state.list.findIndex((s) => s._id === stock._id);
  if (idx >= 0) state.list[idx] = { ...state.list[idx], ...stock };
  else state.list.push(stock);
};

const stockSlice = createSlice({
  name: 'stock',
  initialState: { list: [], loading: false, loaded: false, error: null },
  reducers: {
    applyStockUpdated(state, action) {
      upsertStock(state, action.payload);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStocks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchStocks.fulfilled, (state, action) => {
        state.loading = false;
        state.loaded = true;
        state.list = action.payload;
      })
      .addCase(fetchStocks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Could not load stock';
      })
      .addCase(addStock.fulfilled, (state, action) => {
        upsertStock(state, action.payload);
      })
      .addCase(saveStockSetup.fulfilled, (state, action) => {
        state.loaded = true;
        state.list = action.payload;
      });
  },
});

export const { applyStockUpdated } = stockSlice.actions;
export default stockSlice.reducer;
