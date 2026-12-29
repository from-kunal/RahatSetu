import { configureStore } from '@reduxjs/toolkit';
import authReducer from './slices/authSlice';
import needsReducer from './slices/needsSlice';
import stockReducer from './slices/stockSlice';
import distributionReducer from './slices/distributionSlice';
import shelterReducer from './slices/shelterSlice';
import offlineReducer from './slices/offlineSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    needs: needsReducer,
    stock: stockReducer,
    distribution: distributionReducer,
    shelter: shelterReducer,
    offline: offlineReducer,
  },
});

export default store;
