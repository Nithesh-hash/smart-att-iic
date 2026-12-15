/**
 * Unified Data Persistence Layer
 * Powered directly by Google Cloud Firestore:
 * - Primary cloud storage in Firestore collections ('events', 'segregation_history', 'config')
 * - Instant synchronous local cache for zero-latency UI updates
 * - Clean production state: No mock/demo records. All records come directly from user registrations and segregations.
 */

import {
  collection,
  getDocs,
  setDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where
} from 'firebase/firestore';
import { getDb, getSavedFirebaseConfig } from '../firebase/firebaseConfig';
import defaultSchoolsConfig from '../config/schools.json';
import { apiRequest } from './apiClient';
import { deleteZipFromCloud, deleteZipFromIndexedDB } from './zipStorageService';

const EVENTS_KEY = 'smart_att_events_store';
const HISTORY_KEY = 'smart_att_history_store';
const SCHOOLS_KEY = 'vit_attendance_custom_schools_mapping';

// Default Institutional Schools
export const SCHOOL_OPTIONS = [
  'SCOPE',
  'SENSE',
  'SCORE',
  'SMEC',
  'SELECT',
  'SAS',
  'SBST',
  'SCE',
  'SHINE',
  'SCHEME',
  'SSL',
  'VITBS',
  'VAIAL',
  'HOT',
  'VSMART',
  'V-SIGN',
  'V-SPARC'
];

export const EVENT_TYPES = [
  'Expert Talk',
  'Mentoring Session',
  'Workshop',
  'Seminar',
  'Boot Camp',
  'Expo',
  'Demo Day / Competition',
  'Tech Fest / Hackathon / Ideathon'
];

/**
 * Check if the active connection is Firestore
 */
export function isUsingFirebase() {
  return Boolean(getDb());
}

/**
 * Identify legacy demo events to permanently filter and purge them
 */
export function isDemoEvent(ev) {
  if (!ev) return false;
  const id = String(ev.id || '');
  const name = String(ev.eventName || '').trim().toLowerCase();
  const coord = String(ev.coordinatorName || '').trim().toLowerCase();
  const school = String(ev.school || '').trim().toLowerCase();

  // Purge only explicit mock IDs and fake demo entries
  if (id.startsWith('ev_mock_') || id === 'ev_1_iic_council' || id === 'ev_2_summer_startup_1' || id === 'ev_3_summer_startup_2' || id === 'ev_4_gyhby') return true;
  if (name === 'gyhby' || coord === 'ybyg' || school === 'ybyv') return true;
  return false;
}

/**
 * Identify legacy demo segregation history to permanently filter and purge them
 */
export function isDemoHistory(h) {
  if (!h) return false;
  const id = String(h.id || '');
  const eventsText = String(h.eventsSegregated || '').toLowerCase();
  const coord = String(h.coordinatorFormatted || '').toLowerCase();
  const zip = String(h.zipName || '').toLowerCase();

  // Purge only explicit mock history IDs and fake demo runs
  if (id === 'hist_1' || id.startsWith('hist_mock_')) return true;
  if (eventsText.includes('gyhby') || coord.includes('ybyg') || coord.includes('ybyv') || zip.includes('all_schools_2026-07-01_120228.zip')) return true;
  return false;
}

/**
 * Recursively sanitize an object for Firestore:
 * - Drops any keys with value `undefined` (which cause Firestore invalid-argument crash)
 * - Ensures safe JSON-compatible values
 */
export function sanitizeForFirestore(obj) {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeForFirestore);
  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined && typeof val !== 'function') {
      clean[key] = (val !== null && typeof val === 'object') ? sanitizeForFirestore(val) : val;
    }
  }
  return clean;
}

function toFirestoreRestValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreRestValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined && typeof v !== 'function') {
        fields[k] = toFirestoreRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function writeDocViaFirestoreRest(collectionName, docId, payload) {
  const cfg = getSavedFirebaseConfig();
  if (!cfg?.projectId) throw new Error('Missing Firebase projectId');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const fields = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (v !== undefined && typeof v !== 'function') {
      fields[k] = toFirestoreRestValue(v);
    }
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields })
  });
  if (!res.ok) {
    throw new Error(`Firestore REST write failed (${res.status}): ${await res.text()}`);
  }
  return true;
}

function saveHistoryListToLocalStorageSafe(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    // Retry compacting bulky student arrays when localStorage hits 5MB quota
    try {
      const compact = list.map((item, idx) => {
        if (idx === 0) return item;
        const { studentsBySchool: _s, allStudents: _a, ...rest } = item || {};
        return rest;
      });
      localStorage.setItem(HISTORY_KEY, JSON.stringify(compact));
      return true;
    } catch {
      try {
        const superCompact = list.map((item) => {
          const { studentsBySchool: _s, allStudents: _a, downloadUrl: _u, ...rest } = item || {};
          return rest;
        });
        localStorage.setItem(HISTORY_KEY, JSON.stringify(superCompact));
        return true;
      } catch (err2) {
        console.warn('LocalStorage history write failed even after compaction:', err2);
        return false;
      }
    }
  }
}

/**
 * Helper: Run promise with a timeout so Firestore never hangs the UI
 */
function withTimeout(promise, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), ms))
  ]);
}

/**
 * --- EVENTS CRUD (Direct Firestore + Instant Local Cache) ---
 */
export function getEventsSync() {
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(e => !isDemoEvent(e));
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(EVENTS_KEY, JSON.stringify(cleaned));
        }
        return cleaned;
      }
    }
  } catch (e) {
    console.error('LocalStorage events read error:', e);
  }

  return [];
}

const ROSTER_CACHE_PREFIX = 'smart_att_event_roster_';
const ATTENDANCE_CACHE_PREFIX = 'smart_att_event_att_';

/**
 * Merge authoritative Firestore records with only explicitly pending offline local writes.
 * Prevents deleted Firestore records from ever being resurrected out of stale localStorage.
 */
function mergeAuthoritativeRecords(cleanRemote, localList, enrichRemoteFn = null) {
  const remoteIds = new Set(cleanRemote.map(item => item.id));
  const pendingLocal = localList.filter(l => l && l._pendingSync === true && !remoteIds.has(l.id));
  const finalRemote = enrichRemoteFn ? cleanRemote.map(enrichRemoteFn) : cleanRemote;
  return [...pendingLocal, ...finalRemote];
}

export async function getEvents() {
  const localList = getEventsSync();

  try {
    const res = await apiRequest('/api/events');
    if (res && Array.isArray(res.events)) {
      const cleanRemote = res.events.filter(e => !isDemoEvent(e));
      cleanRemote.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      try {
        localStorage.setItem(EVENTS_KEY, JSON.stringify(cleanRemote));
      } catch (e) {}
      return cleanRemote;
    }
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      try {
        localStorage.removeItem(EVENTS_KEY);
      } catch (e) {}
      throw err;
    }
    console.warn('API getEvents failed, fallback to cached events:', err.message);
  }

  return localList;
}

/**
 * Real-time subscriber for Registered Events (polls server-scoped list + window events)
 */
export function subscribeToEvents(callback) {
  const initial = getEventsSync();
  if (callback && typeof callback === 'function') {
    callback(initial);
  }

  getEvents()
    .then((list) => {
      if (callback && typeof callback === 'function') callback(list);
    })
    .catch(() => {});

  const handleLocalChange = () => {
    const list = getEventsSync();
    if (callback && typeof callback === 'function') {
      callback(list);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('smart_att_events_changed', handleLocalChange);
    window.addEventListener('storage', handleLocalChange);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('smart_att_events_changed', handleLocalChange);
      window.removeEventListener('storage', handleLocalChange);
    }
  };
}

export async function addEvent(eventData) {
  const res = await apiRequest('/api/events', {
    method: 'POST',
    body: eventData
  });
  const saved = res?.event;
  if (!saved) {
    throw new Error('Server did not return created event.');
  }

  const current = getEventsSync();
  const updated = [saved, ...current.filter(e => e.id !== saved.id && !isDemoEvent(e))];
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(updated));
  } catch (e) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_events_changed', { detail: saved }));
    try {
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }

  return saved;
}

export async function updateEvent(eventId, updates) {
  if (!eventId) throw new Error('Event ID is required to update event.');

  const res = await apiRequest(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: updates
  });
  const mergedEvent = res?.event;
  if (!mergedEvent) {
    throw new Error('Failed to update event on server.');
  }

  const current = getEventsSync();
  const updatedList = current.some(e => e.id === eventId)
    ? current.map(e => (e.id === eventId ? mergedEvent : e))
    : [mergedEvent, ...current];

  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(updatedList));
  } catch (e) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_events_changed', { detail: mergedEvent }));
    try {
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }

  return mergedEvent;
}

export async function deleteEvent(eventId) {
  await apiRequest(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE'
  });

  const current = getEventsSync();
  const updated = current.filter(e => e.id !== eventId);
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(updated));
    localStorage.removeItem(`${ROSTER_CACHE_PREFIX}${eventId}`);
    localStorage.removeItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`);
  } catch (e) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_events_changed', { detail: { deletedId: eventId } }));
    window.dispatchEvent(new CustomEvent('smart_att_roster_updated', { detail: { eventId, roster: null } }));
    window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', { detail: { eventId, records: [] } }));
    try {
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }

  return true;
}

/**
 * --- SEGREGATION HISTORY CRUD (Direct Firestore + Instant Local Cache) ---
 */
export function getSegregationHistorySync() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (raw !== null) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const cleaned = list.filter(h => !isDemoHistory(h));
        if (cleaned.length !== list.length) {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(cleaned));
        }
        return cleaned.sort((a, b) => new Date(b.timestamp || b.createdAt || 0) - new Date(a.timestamp || a.createdAt || 0));
      }
    }
  } catch (e) {
    console.error('LocalStorage history read error:', e);
  }

  return [];
}

function fromFirestoreRestValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFirestoreRestValue);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFirestoreRestValue(val);
    }
    return out;
  }
  return null;
}

async function readCollectionViaFirestoreRest(collectionName) {
  const cfg = getSavedFirebaseConfig();
  if (!cfg?.projectId) throw new Error('Missing Firebase projectId');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/${encodeURIComponent(collectionName)}?pageSize=200`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Firestore REST read failed (${res.status})`);
  const data = await res.json();
  return (data.documents || []).map((d) => {
    const obj = { id: d.name.split('/').pop() };
    for (const [k, v] of Object.entries(d.fields || {})) {
      obj[k] = fromFirestoreRestValue(v);
    }
    return obj;
  });
}

export async function getSegregationHistory() {
  const localList = getSegregationHistorySync();
  let remoteList = null;

  const db = getDb();
  if (db) {
    try {
      const snap = await withTimeout(getDocs(collection(db, 'segregation_history')), 10000);
      remoteList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Purge any old demo records found in Firestore
      remoteList.forEach(item => {
        if (isDemoHistory(item)) {
          deleteDoc(doc(db, 'segregation_history', item.id)).catch(() => {});
        }
      });
    } catch (err) {
      console.warn('Firestore SDK getSegregationHistory failed, trying REST API:', err);
    }
  }

  if (remoteList === null) {
    try {
      remoteList = await readCollectionViaFirestoreRest('segregation_history');
    } catch (restErr) {
      console.warn('Firestore REST getSegregationHistory failed, fallback to LocalStorage:', restErr);
      return localList;
    }
  }

  if (remoteList.length > 0) {
    const cleanRemote = remoteList.filter(h => !isDemoHistory(h));
    const localMap = new Map(localList.map(h => [h.id, h]));

    const merged = mergeAuthoritativeRecords(cleanRemote, localList, (r) => {
      const localItem = localMap.get(r.id);
      return {
        ...r,
        downloadUrl: localItem?.downloadUrl || r.downloadUrl || null
      };
    });
    merged.sort((a, b) => new Date(b.timestamp || b.createdAt || 0) - new Date(a.timestamp || a.createdAt || 0));

    saveHistoryListToLocalStorageSafe(merged);
    return merged;
  } else {
    const pendingOnly = localList.filter(l => l && l._pendingSync === true);
    saveHistoryListToLocalStorageSafe(pendingOnly);
    return pendingOnly;
  }
}

/**
 * Real-time subscriber for Segregation History (Firestore onSnapshot + window events)
 */
export function subscribeToSegregationHistory(callback) {
  // 1. Immediately emit current local cache
  const initial = getSegregationHistorySync();
  if (callback && typeof callback === 'function') {
    callback(initial);
  }

  let unsubFirestore = null;
  const db = getDb();
  if (db) {
    try {
      unsubFirestore = onSnapshot(collection(db, 'segregation_history'), (snap) => {
        const remoteList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        const cleanRemote = remoteList.filter(h => !isDemoHistory(h));

        const local = getSegregationHistorySync();
        const localMap = new Map(local.map(h => [h.id, h]));

        const merged = mergeAuthoritativeRecords(cleanRemote, local, (r) => {
          const localItem = localMap.get(r.id);
          return {
            ...r,
            downloadUrl: localItem?.downloadUrl || r.downloadUrl || null
          };
        });
        merged.sort((a, b) => new Date(b.timestamp || b.createdAt || 0) - new Date(a.timestamp || a.createdAt || 0));

        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(merged));
        } catch (e) {}

        if (callback && typeof callback === 'function') {
          callback(merged);
        }
      }, (err) => {
        console.warn('Firestore segregation_history onSnapshot listener warning:', err);
      });
    } catch (err) {
      console.warn('Failed to attach onSnapshot to segregation_history:', err);
    }
  }

  const handleLocalChange = () => {
    const list = getSegregationHistorySync();
    if (callback && typeof callback === 'function') {
      callback(list);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('smart_att_history_changed', handleLocalChange);
    window.addEventListener('storage', handleLocalChange);
  }

  return () => {
    if (unsubFirestore) {
      try { unsubFirestore(); } catch (e) {}
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('smart_att_history_changed', handleLocalChange);
      window.removeEventListener('storage', handleLocalChange);
    }
  };
}

export async function updateSegregationHistory(historyId, updates) {
  if (!historyId) return null;

  const current = getSegregationHistorySync();
  const index = current.findIndex(h => h.id === historyId);

  let updatedItem = null;
  if (index !== -1) {
    updatedItem = {
      ...current[index],
      ...updates
    };
    const updated = [...current];
    updated[index] = updatedItem;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    } catch (e) {}
  }

  // Dispatch global event for instant UI reflection
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_history_changed', { detail: updatedItem || { id: historyId, ...updates } }));
    try { window.dispatchEvent(new Event('storage')); } catch (e) {}
  }

  const db = getDb();
  if (db) {
    try {
      const { blob, downloadUrl, ...firestoreData } = updates;
      let sanitized = sanitizeForFirestore(firestoreData);
      if (sanitized && JSON.stringify(sanitized).length > 850000) {
        const { studentsBySchool: _sbs, allStudents: _all, ...compact } = sanitized;
        sanitized = compact;
      }
      if (sanitized && Object.keys(sanitized).length > 0) {
        await setDoc(doc(db, 'segregation_history', historyId), sanitized, { merge: true });
        console.log('✅ Segregation History updated in Firestore:', historyId);
      }
    } catch (err) {
      console.warn('Failed to update segregation history in Firestore:', err);
    }
  }

  return updatedItem;
}

export async function addSegregationHistory(historyRecord) {
  const id = historyRecord.id || `hist_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hoursStr = String(hours).padStart(2, '0');
  const formattedSegregatedOn = `${day}-${month}-${year} ${hoursStr}:${minutes} ${ampm}`;

  // Strip non-serializable properties (blob) before writing to Firestore
  const { blob, downloadUrl, ...firestoreData } = historyRecord;

  const saved = {
    id,
    ...firestoreData,
    segregatedOn: historyRecord.segregatedOn || formattedSegregatedOn,
    timestamp: historyRecord.timestamp || now.toISOString()
  };

  const itemToStoreLocally = {
    ...saved,
    downloadUrl: downloadUrl || null,
    _pendingSync: true
  };

  const current = getSegregationHistorySync();
  const updated = [
    itemToStoreLocally,
    ...current.filter(h => h.id !== id && !isDemoHistory(h))
  ];
  saveHistoryListToLocalStorageSafe(updated);

  // ⚡ INSTANT DISPATCH: Fire local UI updates with 0 latency
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_history_changed', { detail: itemToStoreLocally }));
    try {
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }

  let cloudSynced = false;
  let cloudError = null;
  let sanitized = sanitizeForFirestore(saved);
  if (JSON.stringify(sanitized).length > 850000) {
    const { studentsBySchool: _sbs, allStudents: _all, ...compact } = sanitized;
    sanitized = compact;
  }

  // Direct Firestore persistence (SDK with timeout -> REST HTTPS fallback)
  const db = getDb();
  if (db) {
    try {
      await withTimeout(setDoc(doc(db, 'segregation_history', id), sanitized), 10000);
      cloudSynced = true;
    } catch (sdkErr) {
      console.warn('Firestore SDK segregation_history write failed/timed out, trying REST API:', sdkErr);
      try {
        await writeDocViaFirestoreRest('segregation_history', id, sanitized);
        cloudSynced = true;
      } catch (restErr) {
        cloudError = restErr?.message || sdkErr?.message || 'Cloud sync failed';
        console.error('❌ Firestore history write error (SDK + REST):', restErr);
      }
    }
  } else {
    try {
      await writeDocViaFirestoreRest('segregation_history', id, sanitized);
      cloudSynced = true;
    } catch (restErr) {
      cloudError = restErr?.message || 'No Firebase connection';
    }
  }

  const finalRecord = cloudSynced
    ? { ...saved, downloadUrl: downloadUrl || null, cloudSynced: true }
    : { ...itemToStoreLocally, cloudSynced: false, cloudError };

  if (cloudSynced) {
    const latest = getSegregationHistorySync();
    const cleared = latest.map(h => (h.id === id ? finalRecord : h));
    saveHistoryListToLocalStorageSafe(cleared);
    console.log('✅ Segregation History written to Firestore:', id);
  }

  // Fire second dispatch after cloud write completes
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_history_changed', { detail: finalRecord }));
  }

  return finalRecord;
}

export async function deleteSegregationHistory(historyId) {
  const current = getSegregationHistorySync();
  const updated = current.filter(h => h.id !== historyId);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('LocalStorage write error:', e);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_history_changed', { detail: { deletedId: historyId } }));
    try {
      window.dispatchEvent(new Event('storage'));
    } catch (e) {}
  }

  const db = getDb();
  if (db) {
    try {
      await deleteDoc(doc(db, 'segregation_history', historyId));
      await deleteZipFromCloud(historyId);
    } catch (err) {
      console.warn('Firestore history delete error:', err);
    }
  }
  deleteZipFromIndexedDB(historyId).catch(() => {});

  return true;
}

/**
 * --- SCHOOLS MAPPING CRUD ---
 */
export function getSchoolMappings() {
  try {
    const raw = localStorage.getItem(SCHOOLS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn('School mapping read error:', e);
  }
  return defaultSchoolsConfig;
}

export function saveSchoolMappings(mappings) {
  localStorage.setItem(SCHOOLS_KEY, JSON.stringify(mappings));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_mappings_changed', { detail: mappings }));
  }

  const db = getDb();
  if (db) {
    try {
      setDoc(doc(db, 'config', 'schools_mapping'), { mappings, updatedAt: new Date().toISOString() }).catch(() => {});
    } catch (e) {}
  }
}

/**
 * Clean seeder (no mock data)
 */
export async function seedInitialData() {
  return true;
}

// Self-executing cleanup of legacy demo items on initialization
if (typeof window !== 'undefined') {
  try {
    getEventsSync();
    getSegregationHistorySync();
  } catch (e) {}
}
