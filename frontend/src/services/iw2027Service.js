/**
 * Innovation Week 2027 — Dedicated API Client Service
 * Communicates strictly with `/api/iw2027/*` (local Express server / Firebase Emulator)
 * using HttpOnly session cookies, keeping Innovation Week isolated from regular portal records.
 */

import {
  OFFICIAL_IW2027_EVENTS,
  OFFICIAL_IW2027_OPENING_CONFIG
} from '../data/officialIW2027Events';

const BASE = '/api/iw2027';

async function iwFetch(path, options = {}) {
  const { method = 'GET', body, headers = {}, rawResponse = false } = options;
  const url = path.startsWith('/api') ? path : `${BASE}${path}`;
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });

  if (rawResponse) {
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData?.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    const err = new Error('Backend API is unavailable on this deployment.');
    err.status = res.status;
    err.code = 'API_UNAVAILABLE';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.payload = data;
    throw err;
  }
  return data;
}

export function triggerBlobDownload(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

export function base64ToBlob(b64, mimeType = 'application/zip') {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

// 1. Public Event Listing & Details (falls back to bundled 24 official events on static hosting)
export async function fetchPublicEvents() {
  try {
    const data = await iwFetch('/public/events');
    if (Array.isArray(data?.events) && data.events.length > 0) {
      return data;
    }
  } catch {
    // Static hosting (e.g. Firebase Hosting without mounted /api rewrite)
  }
  return {
    events: OFFICIAL_IW2027_EVENTS,
    dates: [],
    openingConfig: OFFICIAL_IW2027_OPENING_CONFIG,
    source: 'bundled'
  };
}

export async function fetchPublicEventDetails(eventId) {
  try {
    const data = await iwFetch(`/public/events/${encodeURIComponent(eventId)}`);
    if (data?.event) return data;
  } catch {
    // Fallback to bundled catalog
  }
  const found = OFFICIAL_IW2027_EVENTS.find((e) => e.id === eventId) || null;
  if (!found) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  return { event: found };
}

// 2. Coordinator Auth & Event-Scoped Scanning
export const activateCoordinatorAccount = (payload) =>
  iwFetch('/coordinator/activate', { method: 'POST', body: payload });

export const loginCoordinator = (payload) =>
  iwFetch('/coordinator/login', { method: 'POST', body: payload });

export const loginCoordinatorWithGoogle = (idToken) =>
  iwFetch('/coordinator/google-login', { method: 'POST', body: { idToken } });

export const logoutCoordinator = () =>
  iwFetch('/coordinator/logout', { method: 'POST' });

export const fetchCoordinatorProfile = () => iwFetch('/coordinator/me');

export const verifyCoordinatorEventAccess = (eventId, sessionId = '') =>
  iwFetch(`/coordinator/events/${encodeURIComponent(eventId)}/access${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`);

export async function submitCoordinatorScan(eventId, { sessionId, regNo, studentName, source, isManualEntry }) {
  const res = await fetch(`${BASE}/coordinator/events/${encodeURIComponent(eventId)}/scan`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, regNo, studentName, source, isManualEntry })
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) {
    return {
      success: false,
      isDuplicate: true,
      existingRecord: data.existingRecord,
      message: data.message || 'Already marked present for this event.'
    };
  }
  if (!res.ok) {
    return {
      success: false,
      unauthorized: Boolean(data?.unauthorized || res.status === 401 || res.status === 403),
      invalidId: Boolean(data?.invalidId),
      message: data?.message || data?.error || `Scan failed (${res.status})`
    };
  }
  return data;
}

export const logInvalidCoordinatorScan = (eventId, { sessionId, rawInput, source }) =>
  iwFetch(`/coordinator/events/${encodeURIComponent(eventId)}/log-invalid`, {
    method: 'POST',
    body: { sessionId, rawInput, source }
  }).catch(() => null);

export const deleteCoordinatorAttendanceRecord = (eventId, recordId) =>
  iwFetch(`/coordinator/events/${encodeURIComponent(eventId)}/attendance/${encodeURIComponent(recordId)}`, {
    method: 'DELETE'
  });

// 3. Admin Auth & Overview
export const loginAdminBackend = (email, password) =>
  iwFetch('/api/auth/login', { method: 'POST', body: { email, password } });

export const loginAdminWithGoogle = (idToken) =>
  iwFetch('/admin/google-login', { method: 'POST', body: { idToken } });

export const fetchAdminOverview = () => iwFetch('/admin/overview');
export const createIWEvent = (payload) => iwFetch('/admin/events', { method: 'POST', body: payload });
export const updateIWEvent = (eventId, payload) => iwFetch(`/admin/events/${encodeURIComponent(eventId)}`, { method: 'PUT', body: payload });
export const deleteIWEvent = (eventId, archiveOnly = false) =>
  iwFetch(`/admin/events/${encodeURIComponent(eventId)}${archiveOnly ? '?archive=true' : ''}`, { method: 'DELETE' });
export const updateIWSettings = (payload) => iwFetch('/admin/settings', { method: 'PATCH', body: payload });

export const createOrAssignCoordinator = (payload) =>
  iwFetch('/admin/coordinators', { method: 'POST', body: payload });
export const updateCoordinator = (coordId, payload) =>
  iwFetch(`/admin/coordinators/${encodeURIComponent(coordId)}`, { method: 'PUT', body: payload });
export const revokeCoordinator = (coordId) =>
  iwFetch(`/admin/coordinators/${encodeURIComponent(coordId)}`, { method: 'DELETE' });

export const fetchAdminAttendance = (params = {}) => {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  return iwFetch(`/admin/attendance?${qs.toString()}`);
};

export async function exportSingleEventExcel(eventId, fallbackName = 'IW2027_Attendance.xlsx') {
  const res = await iwFetch(`/admin/events/${encodeURIComponent(eventId)}/export`, { rawResponse: true });
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const m = disp.match(/filename="?([^"]+)"?/i);
  triggerBlobDownload(blob, m ? m[1] : fallbackName);
}

export const runBulkSegregation = (eventIds) =>
  iwFetch('/admin/bulk-segregate', { method: 'POST', body: { eventIds } });
