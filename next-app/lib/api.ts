import axios from 'axios';
import { toast } from 'sonner';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error.response?.data?.message || error.message || 'An unexpected error occurred';
    // Same id, same toast: a page whose requests all fail, or are retried, shows it once
    if (error.response?.status !== 401) toast.error(message, { id: message });
    // Being signed out is normal when loading a page, but not when trying to save something
    else if (error.config?.method !== 'get')
      toast.error('You are signed out. Sign in again to save your changes.', { id: 'signed-out' });
    return Promise.reject(error);
  },
);

export default api;
