/**
 * Unified Backend Client
 * - Routes directly to Firebase Auth + Cloud Firestore (`firebaseAppService.js`) on Firebase Spark Hosting & default local dev
 *   so all registrations, users, event assignments, student directories, and scans persist directly in Firebase.
 * - Supports routing to Express Cloud Functions / Node server when `VITE_USE_EXPRESS_API=true` (Blaze/Cloud Run).
 */

import * as fb from './firebaseAppService';

const USE_EXPRESS = import.meta.env.VITE_USE_EXPRESS_API === 'true';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export function buildApiUrl(path) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

async function expressFetch(path, options = {}) {
  const { method = 'GET', body, headers = {}, signal } = options;
  const fetchOptions = {
    method,
    credentials: 'include',
    signal,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    }
  };
  if (body !== undefined) {
    fetchOptions.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  const res = await fetch(buildApiUrl(path), fetchOptions);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : null;

  if (!res.ok) {
    const msg = data?.error || data?.message || `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }
  return data;
}

async function firebaseDispatch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body || {};
  const [rawPath, queryStr] = path.split('?');
  const qs = Object.fromEntries(new URLSearchParams(queryStr || '').entries());

  // Auth
  if (rawPath === '/api/auth/login' && method === 'POST') {
    return fb.firebaseLoginUser(body.email, body.password);
  }
  if (rawPath === '/api/auth/register' && method === 'POST') {
    return fb.firebaseRegisterUser(body);
  }
  if (rawPath === '/api/auth/logout' && method === 'POST') {
    return fb.firebaseLogoutUser();
  }
  if (rawPath === '/api/auth/me' && method === 'GET') {
    return fb.firebaseGetMe();
  }

  // Events & Users
  if (rawPath === '/api/events' && method === 'GET') return fb.firebaseGetEvents();
  if (rawPath === '/api/events' && method === 'POST') return fb.firebaseCreateEvent(body);
  if (rawPath === '/api/users' && method === 'GET') return fb.firebaseListUsers();

  let m = rawPath.match(/^\/api\/users\/([^/]+)\/status$/);
  if (m && method === 'PATCH') return fb.firebaseSetUserStatus(decodeURIComponent(m[1]), body.is_active);

  m = rawPath.match(/^\/api\/events\/([^/]+)$/);
  if (m && method === 'PATCH') return fb.firebaseUpdateEvent(decodeURIComponent(m[1]), body);
  if (m && method === 'DELETE') return fb.firebaseDeleteEvent(decodeURIComponent(m[1]));

  m = rawPath.match(/^\/api\/events\/([^/]+)\/coordinators$/);
  if (m && method === 'GET') return fb.firebaseListEventCoordinators(decodeURIComponent(m[1]));
  if (m && method === 'POST') return fb.firebaseAssignCoordinator(decodeURIComponent(m[1]), body);

  m = rawPath.match(/^\/api\/events\/([^/]+)\/coordinators\/([^/]+)$/);
  if (m && method === 'DELETE') {
    return fb.firebaseUnassignCoordinator(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  }

  // Scanner
  if (rawPath === '/api/scanner/events' && method === 'GET') return fb.firebaseGetScannerEvents();

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/attendance$/);
  if (m && method === 'GET') return fb.firebaseGetEventAttendance(decodeURIComponent(m[1]));

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/scan$/);
  if (m && method === 'POST') return fb.firebaseRecordScan(decodeURIComponent(m[1]), body);

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/scan-batch$/);
  if (m && method === 'POST') return fb.firebaseRecordScanBatch(decodeURIComponent(m[1]), body.scans || []);

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/attendance\/([^/]+)$/);
  if (m && method === 'DELETE') {
    return fb.firebaseDeleteScan(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  }

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/roster$/);
  if (m && method === 'PUT') return fb.firebaseSaveRoster(decodeURIComponent(m[1]), body);
  if (m && method === 'DELETE') return fb.firebaseDeleteRoster(decodeURIComponent(m[1]));

  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/onspot$/);
  if (m && method === 'PATCH') return fb.firebaseSetOnspot(decodeURIComponent(m[1]), body.onspotMode);

  if (rawPath === '/api/scanner/raw-attendance-summary' && method === 'GET') {
    return fb.firebaseGetAllRawAttendanceSummary();
  }
  m = rawPath.match(/^\/api\/scanner\/events\/([^/]+)\/raw-attendance$/);
  if (m && method === 'GET') return fb.firebaseGetRawAttendance(decodeURIComponent(m[1]));
  if (m && method === 'PUT') return fb.firebaseSaveRawAttendance(decodeURIComponent(m[1]), body);
  if (m && method === 'DELETE') return fb.firebaseDeleteRawAttendance(decodeURIComponent(m[1]));

  // Students Directory
  if (rawPath === '/api/students/import' && method === 'POST') {
    return fb.firebaseImportStudentsDirectory(body.students || []);
  }
  if (rawPath === '/api/students/live' && method === 'GET') {
    return fb.firebaseGetLiveStudents(qs);
  }
  m = rawPath.match(/^\/api\/students\/([^/]+)\/involvement$/);
  if (m && method === 'GET') return fb.firebaseGetStudentInvolvement(decodeURIComponent(m[1]));

  throw new ApiError(`Unsupported route: ${method} ${rawPath}`, 404);
}

export async function apiRequest(path, options = {}) {
  if (USE_EXPRESS) {
    return expressFetch(path, options);
  }
  return firebaseDispatch(path, options);
}

export async function loginWithCredentials(email, password) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      email: String(email || '').trim().toLowerCase(),
      password: String(password || '').trim()
    }
  });
}

export async function registerUserAccount({ name, email, reg_no }) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: {
      name: String(name || '').trim(),
      email: String(email || '').trim().toLowerCase(),
      reg_no: String(reg_no || '').trim().toUpperCase()
    }
  });
}

export async function logoutSession() {
  return apiRequest('/api/auth/logout', { method: 'POST' });
}

export async function getCurrentSession() {
  return apiRequest('/api/auth/me');
}

export async function downloadAuthenticatedExcelExport(params = {}) {
  if (!USE_EXPRESS) {
    return fb.firebaseDownloadExcelExport(params);
  }

  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      searchParams.set(k, String(v).trim());
    }
  });

  const url = buildApiUrl(`/api/exports/attendance.xlsx?${searchParams.toString()}`);
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include'
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new ApiError(errJson?.error || `Export failed (${res.status})`, res.status, errJson);
  }

  const blob = await res.blob();
  const headerName = res.headers.get('X-Export-Filename');
  const filename = headerName || `Attendance_Export_${new Date().toISOString().slice(0, 10)}.xlsx`;

  const downloadUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(downloadUrl);
  return filename;
}
