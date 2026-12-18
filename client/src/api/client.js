import axios from 'axios';

const TOKEN_KEY = 'kubetrim.token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

const http = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

http.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Listeners notified when the server says the session is no longer valid. */
const unauthorizedListeners = new Set();
export const onUnauthorized = (fn) => {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
};

/**
 * Normalise every failure into an Error with `message`, `status` and optional `details`,
 * matching the API's { error: { message, details } } shape.
 */
http.interceptors.response.use(
  (res) => res,
  (err) => {
    const status = err.response?.status;
    const body = err.response?.data?.error;
    let message = body?.message;
    if (!message) {
      message = err.response ? `Request failed (${status})` : 'Cannot reach the KubeTrim API. Is the server running?';
    }
    if (status === 401 && tokenStore.get()) unauthorizedListeners.forEach((fn) => fn());
    const error = new Error(message);
    error.status = status;
    error.details = body?.details;
    return Promise.reject(error);
  },
);

const data = (p) => p.then((r) => r.data);

export const api = {
  register: (body) => data(http.post('/auth/register', body)),
  login: (body) => data(http.post('/auth/login', body)),
  me: () => data(http.get('/auth/me')),

  listClusters: () => data(http.get('/clusters')),
  createCluster: (body) => data(http.post('/clusters', body)),
  getCluster: (id) => data(http.get(`/clusters/${id}`)),
  updateCluster: (id, body) => data(http.patch(`/clusters/${id}`, body)),
  deleteCluster: (id) => data(http.delete(`/clusters/${id}`)),

  uploadManifests: (id, files) => {
    const form = new FormData();
    [...files].forEach((f) => form.append('files', f));
    return data(http.post(`/clusters/${id}/manifests`, form));
  },
  uploadMetrics: (id, file) => {
    const form = new FormData();
    form.append('file', file);
    return data(http.post(`/clusters/${id}/metrics`, form));
  },
  loadDemo: (id) => data(http.post(`/clusters/${id}/demo`)),

  analyze: (id, options = {}) => data(http.post(`/clusters/${id}/analyses`, options)),
  latestAnalysis: (id) => data(http.get(`/clusters/${id}/analyses/latest`)),
  listAnalyses: (id) => data(http.get(`/clusters/${id}/analyses`)),
  usage: (id, workload, bucket = 'hour') => data(http.get(`/clusters/${id}/usage`, { params: { workload, bucket } })),
  simulate: (id, body = {}) => data(http.post(`/clusters/${id}/simulate`, body)),
  exportPreview: (id, statuses) =>
    data(http.get(`/clusters/${id}/export`, { params: statuses ? { statuses: statuses.join(',') } : {} })),
  exportDownload: async (id, statuses) => {
    const res = await http.get(`/clusters/${id}/export/download`, {
      params: statuses ? { statuses: statuses.join(',') } : {},
      responseType: 'blob',
    });
    const match = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '');
    return { blob: res.data, filename: match ? match[1] : 'rightsized.yaml' };
  },
};
