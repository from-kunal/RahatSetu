import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api, { apiError } from '../../services/api';

export const fetchShelters = createAsyncThunk('shelter/fetchShelters', async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get('/shelters');
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not load shelters'));
  }
});

export const addShelter = createAsyncThunk('shelter/addShelter', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post('/shelters', payload);
    return data;
  } catch (err) {
    return rejectWithValue(apiError(err, 'Could not add shelter'));
  }
});

const shelterSlice = createSlice({
  name: 'shelter',
  initialState: { list: [], loading: false, error: null },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchShelters.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchShelters.fulfilled, (state, action) => {
        state.loading = false;
        state.list = action.payload;
      })
      .addCase(fetchShelters.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Could not load shelters';
      })
      .addCase(addShelter.fulfilled, (state, action) => {
        state.list.push(action.payload);
      });
  },
});

export default shelterSlice.reducer;
