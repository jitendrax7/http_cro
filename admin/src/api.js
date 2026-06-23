import axios from 'axios';

// In dev: Vite proxies /admin and /api to the Express server
// In production: same origin serves everything
const api = axios.create({
  baseURL: '/',
  withCredentials: true,
  timeout: 15000,
});

// Auto-redirect to /login on 401
api.interceptors.response.use(
  r => r,
  err => {
    if (err?.response?.status === 401) {
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(err);
  }
);

export default api;
