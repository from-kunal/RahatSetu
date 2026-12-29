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

const stockSlice = createSlice({
  name: 'stock',
  initialState: { list: [], loading: false, error: null },
  reducers: {
    applyStockUpdated(state, action) {
      const stock = action.payload;
      if (!stock || !stock._id) return;
      const idx = state.list.findIndex((s) => s._id === stock._id);
      if (idx >= 0) state.list[idx] = { ...state.list[idx], ...stock };
      else state.list.push(stock);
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
        state.list = action.payload;
      })
      .addCase(fetchStocks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Could not load stock';
      })
      .addCase(addStock.fulfilled, (state, action) => {
        const stock = action.payload;
        const idx = state.list.findIndex((s) => s._id === stock._id);
        if (idx >= 0) state.list[idx] = { ...state.list[idx], ...stock };
        else state.list.push(stock);
      });
  },
});

export const { applyStockUpdated } = stockSlice.actions;
export default stockSlice.reducer;
