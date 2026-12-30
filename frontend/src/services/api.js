import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:5001/api'),
  timeout: 12000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// If the token expires, is invalid, or the DB was re-seeded (user no longer exists),
// drop the stale session and tell the app shell to log out (Redux state + socket room).
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response && err.response.status === 401 && localStorage.getItem('token')) {
      const url = err.config && err.config.url ? err.config.url : '';
      if (!url.includes('/auth/login')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.dispatchEvent(new Event('rahat:unauthorized'));
      }
    }
    return Promise.reject(err);
  }
);

/** Pulls a readable message out of an axios error. */
export const apiError = (err, fallback = 'Something went wrong') =>
  (err && err.response && err.response.data && err.response.data.message) || (err && err.message) || fallback;

export default api;
