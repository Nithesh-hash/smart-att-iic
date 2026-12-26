/**
 * Innovation Week 2027 — Free Spark-Plan Direct Firebase Auth + Cloud Firestore Service
 * Runs 100% live on Firebase Hosting without Cloud Functions or a paid Blaze plan.
 * Keeps all Innovation Week data isolated in dedicated `iw2027_*` collections.
 */

import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where
} from 'firebase/firestore';
import { getDb } from '../firebase/firebaseConfig';
import { getStudentAuth } from './studentAuthService';
import {
  OFFICIAL_IW2027_EVENTS,
  OFFICIAL_IW2027_OPENING_CONFIG
} from '../data/officialIW2027Events';

const COLLECTIONS = {
  EVENTS: 'iw2027_events',
  SESSIONS: 'iw2027_sessions',
  COORDINATORS: 'iw2027_coordinators',
  ATTENDANCE: 'iw2027_attendance',
  SETTINGS: 'iw2027_settings'
};

const SEED_ADMIN_EMAIL = 'nitheshkumar.t2024@vitstudent.ac.in';
const SEED_ADMIN_NAME = 'Nithesh Kumar T';
const SEED_ADMIN_REG_NO = '24MIS0319';

const VIT_REG_REGEX = /^\d{2}[A-Z]{3}\d{4}$/;

// In-memory active session (also mirrored to sessionStorage for same-tab reloads during scanning)
const COORD_SESSION_KEY = 'iw2027_active_coord_session';
let memoryCoordSession = null;

function makeError(message, status = 400, code = '') {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeRegNo(reg) {
  return String(reg || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isValidVitStudentEmail(email) {
  const clean = normalizeEmail(email);
  return /^[a-z0-9._%+-]+@vitstudent\.ac\.in$/.test(clean);
}

function isValidVitRegNo(reg) {
  return VIT_REG_REGEX.test(normalizeRegNo(reg));
}

function formatISTDateTime(date = new Date()) {
  const ist = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const dd = String(ist.getDate()).padStart(2, '0');
  const mm = String(ist.getMonth() + 1).padStart(2, '0');
  const yyyy = ist.getFullYear();
  let hours = ist.getHours();
  const mins = String(ist.getMinutes()).padStart(2, '0');
  const secs = String(ist.getSeconds()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return {
    attendanceDate: `${dd}-${mm}-${yyyy}`,
    attendanceTime: `${String(hours).padStart(2, '0')}:${mins}:${secs} ${ampm}`,
    iso: date.toISOString()
  };
}

function setCoordSession(coord) {
  memoryCoordSession = coord;
  try {
    if (coord) {
      sessionStorage.setItem(COORD_SESSION_KEY, JSON.stringify(coord));
    } else {
      sessionStorage.removeItem(COORD_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function getCoordSession() {
  if (memoryCoordSession) return memoryCoordSession;
  try {
    const raw = sessionStorage.getItem(COORD_SESSION_KEY);
    if (raw) {
      memoryCoordSession = JSON.parse(raw);
      return memoryCoordSession;
    }
  } catch {
    // ignore
  }
  return null;
}

function buildSanitizedCoordinator(c) {
  return {
    id: c.id,
    name: c.name || 'Coordinator',
    email: normalizeEmail(c.email),
    regNo: normalizeRegNo(c.regNo),
    isActive: c.isActive !== false,
    isGlobalAdmin: Boolean(c.isGlobalAdmin),
    role: c.isGlobalAdmin ? 'admin' : 'coordinator',
    assignedEventIds: Array.isArray(c.assignedEventIds) ? c.assignedEventIds : []
  };
}

function triggerBlobDownload(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

// --------------------------------------------------------------------------
// 1. Seed & Event Helpers
// --------------------------------------------------------------------------

let seedChecked = false;
let seedPromise = null;

async function ensureOfficialEventsInFirestore(db) {
  if (seedChecked) return;
  if (seedPromise) {
    await seedPromise;
    return;
  }

  seedPromise = (async () => {
    try {
      const evSnap = await getDocs(collection(db, COLLECTIONS.EVENTS));
      const existingIds = new Set(evSnap.docs.map((d) => d.id));
      const missing = OFFICIAL_IW2027_EVENTS.filter((ev) => !existingIds.has(ev.id));

      if (missing.length > 0) {
        const now = new Date().toISOString();
        await Promise.all(
          missing.map(async (ev) => {
            const { sessions = [], ...eventFields } = ev;
            await setDoc(doc(db, COLLECTIONS.EVENTS, ev.id), {
              ...eventFields,
              archived: false,
              scanningEnabled: true,
              createdAt: now,
              updatedAt: now
            }, { merge: true });
            await Promise.all(
              sessions.map((sess) =>
                setDoc(doc(db, COLLECTIONS.SESSIONS, sess.id), {
                  ...sess,
                  eventId: ev.id,
                  scanningEnabled: true,
                  createdAt: now,
                  updatedAt: now
                }, { merge: true })
              )
            );
          })
        );
      }
      seedChecked = true;
    } catch (err) {
      console.warn('IW2027 Firestore seed check warning:', err?.message);
    } finally {
      seedPromise = null;
    }
  })();

  await seedPromise;
}

async function loadAllEventsWithSessions(db, includeArchived = false) {
  await ensureOfficialEventsInFirestore(db);
  const [evSnap, sessSnap, attSnap] = await Promise.all([
    getDocs(collection(db, COLLECTIONS.EVENTS)),
    getDocs(collection(db, COLLECTIONS.SESSIONS)),
    getDocs(collection(db, COLLECTIONS.ATTENDANCE))
  ]);

  const countByEvent = new Map();
  attSnap.docs.forEach((d) => {
    const data = d.data();
    if (data?.status !== 'invalid') {
      countByEvent.set(data.eventId, (countByEvent.get(data.eventId) || 0) + 1);
    }
  });

  const sessionsByEvent = new Map();
  sessSnap.docs.forEach((d) => {
    const s = { id: d.id, ...d.data() };
    const list = sessionsByEvent.get(s.eventId) || [];
    list.push(s);
    sessionsByEvent.set(s.eventId, list);
  });

  let events = evSnap.docs.map((d) => {
    const ev = { id: d.id, ...d.data() };
    const sessList = (sessionsByEvent.get(ev.id) || []).sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );
    const firstSess = sessList[0] || {};
    return {
      ...ev,
      sessions: sessList.length > 0 ? sessList : (Array.isArray(ev.sessions) ? ev.sessions : []),
      primaryDate: ev.primaryDate || firstSess.date || '',
      totalScanned: countByEvent.get(ev.id) || 0
    };
  });

  if (events.length === 0) {
    events = OFFICIAL_IW2027_EVENTS.map((ev) => ({
      ...ev,
      totalScanned: countByEvent.get(ev.id) || 0
    }));
  }

  if (!includeArchived) {
    events = events.filter((e) => !e.archived);
  }

  events.sort((a, b) => (a.order || 999) - (b.order || 999));
  return events;
}

// --------------------------------------------------------------------------
// 2. Public Events
// --------------------------------------------------------------------------

export async function fsFetchPublicEvents() {
  try {
    const db = getDb();
    const events = await loadAllEventsWithSessions(db, false);
    const dates = Array.from(
      new Set(
        events
          .flatMap((e) => (e.sessions || []).map((s) => s.date))
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
      )
    ).sort();
    return {
      events,
      dates,
      openingConfig: OFFICIAL_IW2027_OPENING_CONFIG,
      source: 'firestore'
    };
  } catch (err) {
    console.warn('IW2027 public events Firestore fallback:', err?.message);
    return {
      events: OFFICIAL_IW2027_EVENTS,
      dates: [],
      openingConfig: OFFICIAL_IW2027_OPENING_CONFIG,
      source: 'bundled'
    };
  }
}

export async function fsFetchPublicEventDetails(eventId) {
  const db = getDb();
  const events = await loadAllEventsWithSessions(db, false);
  const found = events.find((e) => e.id === eventId);
  if (!found) throw makeError('Event not found.', 404);
  return { event: found };
}

// --------------------------------------------------------------------------
// 3. Google Sign-In (Coordinator & Admin — Free Spark Plan)
// --------------------------------------------------------------------------

async function getVerifiedGoogleEmail() {
  const auth = getStudentAuth();
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw makeError('Please sign in with your VIT Google account.', 401);
  }
  const email = normalizeEmail(user.email);
  if (!isValidVitStudentEmail(email)) {
    throw makeError('Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.', 403);
  }
  return { user, email };
}

export async function fsLoginCoordinatorWithGoogle() {
  const { user, email } = await getVerifiedGoogleEmail();
  const db = getDb();

  if (email === SEED_ADMIN_EMAIL) {
    const adminCoord = buildSanitizedCoordinator({
      id: `iwc_${SEED_ADMIN_REG_NO}`,
      name: user.displayName || SEED_ADMIN_NAME,
      email: SEED_ADMIN_EMAIL,
      regNo: SEED_ADMIN_REG_NO,
      isActive: true,
      isGlobalAdmin: true,
      assignedEventIds: []
    });
    setCoordSession(adminCoord);
    return { success: true, coordinator: adminCoord };
  }

  const snap = await getDocs(
    query(collection(db, COLLECTIONS.COORDINATORS), where('email', '==', email))
  );
  if (snap.empty) {
    throw makeError(
      'This VIT Google account is not activated as an event coordinator. Please approach the Admin.',
      403
    );
  }

  const docSnap = snap.docs[0];
  const data = { id: docSnap.id, ...docSnap.data(), isGlobalAdmin: false };
  if (data.isActive !== true) {
    throw makeError('Your coordinator access has been revoked by an administrator.', 403);
  }

  const coord = buildSanitizedCoordinator(data);
  setCoordSession(coord);
  return { success: true, coordinator: coord };
}

export async function fsLoginAdminWithGoogle() {
  const { user, email } = await getVerifiedGoogleEmail();
  const db = getDb();

  if (email === SEED_ADMIN_EMAIL) {
    const adminUser = {
      id: `iw_admin_${SEED_ADMIN_REG_NO}`,
      name: user.displayName || SEED_ADMIN_NAME,
      email: SEED_ADMIN_EMAIL,
      reg_no: SEED_ADMIN_REG_NO,
      role: 'admin'
    };
    return { success: true, user: adminUser };
  }

  const usersSnap = await getDocs(
    query(collection(db, 'users'), where('email', '==', email))
  );
  if (usersSnap.empty) {
    throw makeError('This VIT Google account does not have Administrator access.', 403);
  }
  const uData = { id: usersSnap.docs[0].id, ...usersSnap.docs[0].data() };
  if (uData.is_active === false || uData.role !== 'admin') {
    throw makeError('This VIT Google account does not have Administrator access.', 403);
  }
  return { success: true, user: uData };
}

export async function fsLogoutCoordinator() {
  setCoordSession(null);
  return { success: true };
}

export async function fsFetchCoordinatorProfile() {
  const coord = getCoordSession();
  if (!coord) {
    throw makeError('Coordinator authentication required.', 401);
  }
  const db = getDb();
  const allEvents = await loadAllEventsWithSessions(db, false);
  if (coord.isGlobalAdmin) {
    return { coordinator: coord, events: allEvents };
  }

  // Refresh coordinator assignments from Firestore
  const cSnap = await getDoc(doc(db, COLLECTIONS.COORDINATORS, coord.id));
  if (!cSnap.exists() || cSnap.data()?.isActive !== true) {
    setCoordSession(null);
    throw makeError('Your coordinator access has been revoked.', 403);
  }
  const freshCoord = buildSanitizedCoordinator({ id: cSnap.id, ...cSnap.data(), isGlobalAdmin: false });
  setCoordSession(freshCoord);
  const assignedSet = new Set(freshCoord.assignedEventIds || []);
  return {
    coordinator: freshCoord,
    events: allEvents.filter((e) => assignedSet.has(e.id))
  };
}

// --------------------------------------------------------------------------
// 4. Coordinator Scanning & Attendance (Atomic Duplicate-Safe)
// --------------------------------------------------------------------------

export async function fsVerifyCoordinatorEventAccess(eventId, sessionId = '') {
  const coord = getCoordSession();
  if (!coord) throw makeError('Coordinator authentication required.', 401);

  const db = getDb();
  const allEvents = await loadAllEventsWithSessions(db, true);
  const ev = allEvents.find((e) => e.id === eventId);
  if (!ev) throw makeError('Event not found.', 404);

  if (!coord.isGlobalAdmin && !(coord.assignedEventIds || []).includes(eventId)) {
    throw makeError('This event is not assigned to you.', 403);
  }

  const sess = (ev.sessions || []).find((s) => s.id === sessionId) || ev.sessions?.[0] || {
    id: `${eventId}__default`,
    label: 'Main Session',
    date: ev.primaryDate || 'Dates TBA',
    startTime: 'Time TBA',
    endTime: '',
    venue: 'VIT Vellore'
  };

  const attSnap = await getDocs(
    query(collection(db, COLLECTIONS.ATTENDANCE), where('eventId', '==', eventId))
  );
  const recentRecords = attSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== 'invalid')
    .sort((a, b) => String(b.scannedAt || '').localeCompare(String(a.scannedAt || '')));

  return {
    allowed: true,
    session: sess,
    adminOverride: Boolean(coord.isGlobalAdmin),
    recentRecords
  };
}

export async function fsSubmitCoordinatorScan(eventId, { sessionId, regNo, studentName = '', source = 'Mobile Barcode Scanner', isManualEntry = false }) {
  const coord = getCoordSession();
  if (!coord) return { success: false, unauthorized: true, message: 'Coordinator authentication required.' };
  if (!coord.isGlobalAdmin && !(coord.assignedEventIds || []).includes(eventId)) {
    return { success: false, unauthorized: true, message: 'This event is not assigned to you.' };
  }

  const cleanReg = normalizeRegNo(regNo);
  if (!isValidVitRegNo(cleanReg)) {
    return { success: false, invalidId: true, message: `Invalid registration number: ${regNo}` };
  }

  const db = getDb();
  const safeSessId = sessionId || `${eventId}__default`;
  const recordId = `${eventId}__${safeSessId}__${cleanReg}`;
  const docRef = doc(db, COLLECTIONS.ATTENDANCE, recordId);

  const existing = await getDoc(docRef);
  if (existing.exists()) {
    return {
      success: false,
      isDuplicate: true,
      existingRecord: { id: existing.id, ...existing.data() },
      message: 'Already marked present for this event.'
    };
  }

  const dt = formatISTDateTime(new Date());
  const record = {
    id: recordId,
    eventId,
    sessionId: safeSessId,
    regNo: cleanReg,
    studentName: String(studentName || '').trim(),
    source: source || 'Mobile Barcode Scanner',
    isManualEntry: Boolean(isManualEntry),
    attendanceDate: dt.attendanceDate,
    attendanceTime: dt.attendanceTime,
    scannedAt: dt.iso,
    coordinatorEmail: coord.email,
    coordinatorName: coord.name,
    coordinatorRegNo: coord.regNo,
    status: 'present'
  };

  try {
    await setDoc(docRef, record);
    return { success: true, record, message: `Marked ${cleanReg} present.` };
  } catch (err) {
    if (err?.code === 'permission-denied') {
      return {
        success: false,
        isDuplicate: true,
        message: 'Already marked present for this event.'
      };
    }
    return { success: false, message: err?.message || 'Failed to save attendance record.' };
  }
}

export async function fsLogInvalidCoordinatorScan() {
  return null;
}

export async function fsDeleteCoordinatorAttendanceRecord(eventId, recordId) {
  const coord = getCoordSession();
  if (!coord?.isGlobalAdmin) {
    throw makeError('Only an Administrator can delete attendance records.', 403);
  }
  const db = getDb();
  await deleteDoc(doc(db, COLLECTIONS.ATTENDANCE, recordId));
  return { success: true };
}

// --------------------------------------------------------------------------
// 5. Admin Dashboard CRUD & Overview
// --------------------------------------------------------------------------

export async function fsFetchAdminOverview() {
  const db = getDb();
  const [events, coordSnap, attSnap, settingsSnap] = await Promise.all([
    loadAllEventsWithSessions(db, true),
    getDocs(collection(db, COLLECTIONS.COORDINATORS)),
    getDocs(collection(db, COLLECTIONS.ATTENDANCE)),
    getDoc(doc(db, COLLECTIONS.SETTINGS, 'global'))
  ]);

  const coordinators = coordSnap.docs
    .map((d) => buildSanitizedCoordinator({ id: d.id, ...d.data() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const validScans = attSnap.docs.filter((d) => d.data()?.status !== 'invalid').length;
  const activeEvents = events.filter((e) => !e.archived);
  const totalSessions = activeEvents.reduce((sum, e) => sum + (e.sessions?.length || 0), 0);

  return {
    events,
    coordinators,
    settings: settingsSnap.exists()
      ? settingsSnap.data()
      : { scanningGloballyEnabled: true, allowTimeOverride: false },
    stats: {
      totalEvents: activeEvents.length,
      totalSessions,
      totalCoordinators: coordinators.filter((c) => c.isActive).length,
      totalScans: validScans,
      duplicateScans: 0,
      invalidScans: 0
    }
  };
}

export async function fsCreateIWEvent(payload) {
  const db = getDb();
  const id = `iw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const { sessions = [], ...fields } = payload || {};
  const evDoc = {
    ...fields,
    id,
    archived: false,
    scanningEnabled: fields.scanningEnabled !== false,
    status: fields.status || 'Upcoming',
    createdAt: now,
    updatedAt: now
  };
  await setDoc(doc(db, COLLECTIONS.EVENTS, id), evDoc);
  const savedSessions = [];
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    const sid = s.id || `${id}__s${i + 1}`;
    const sDoc = { ...s, id: sid, eventId: id, scanningEnabled: true, createdAt: now, updatedAt: now };
    await setDoc(doc(db, COLLECTIONS.SESSIONS, sid), sDoc);
    savedSessions.push(sDoc);
  }
  return { success: true, event: { ...evDoc, sessions: savedSessions } };
}

export async function fsUpdateIWEvent(eventId, payload) {
  const db = getDb();
  const now = new Date().toISOString();
  const { sessions, ...fields } = payload || {};
  await setDoc(doc(db, COLLECTIONS.EVENTS, eventId), { ...fields, updatedAt: now }, { merge: true });
  if (Array.isArray(sessions)) {
    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      const sid = s.id || `${eventId}__s${i + 1}`;
      await setDoc(
        doc(db, COLLECTIONS.SESSIONS, sid),
        { ...s, id: sid, eventId, updatedAt: now },
        { merge: true }
      );
    }
  }
  return { success: true };
}

export async function fsDeleteIWEvent(eventId, archiveOnly = false) {
  const db = getDb();
  if (archiveOnly) {
    await updateDoc(doc(db, COLLECTIONS.EVENTS, eventId), {
      archived: true,
      updatedAt: new Date().toISOString()
    });
  } else {
    await deleteDoc(doc(db, COLLECTIONS.EVENTS, eventId));
  }
  return { success: true };
}

export async function fsUpdateIWSettings(payload) {
  const db = getDb();
  await setDoc(
    doc(db, COLLECTIONS.SETTINGS, 'global'),
    { ...payload, updatedAt: new Date().toISOString() },
    { merge: true }
  );
  return { success: true };
}

export async function fsCreateOrAssignCoordinator(payload) {
  const db = getDb();
  const cleanEmail = normalizeEmail(payload?.email);
  const cleanReg = normalizeRegNo(payload?.regNo);
  if (!isValidVitStudentEmail(cleanEmail)) {
    throw makeError('Only @vitstudent.ac.in email addresses are permitted.', 400);
  }
  const id = `iwc_${cleanReg || cleanEmail.split('@')[0].replace(/[^a-z0-9]/gi, '_')}`;
  const now = new Date().toISOString();
  const coordDoc = {
    id,
    name: String(payload?.name || cleanEmail.split('@')[0]).trim(),
    email: cleanEmail,
    regNo: cleanReg,
    assignedEventIds: Array.isArray(payload?.assignedEventIds) ? payload.assignedEventIds : [],
    isActive: true,
    createdAt: now,
    updatedAt: now
  };
  await setDoc(doc(db, COLLECTIONS.COORDINATORS, id), coordDoc, { merge: true });
  return { success: true, coordinator: buildSanitizedCoordinator(coordDoc) };
}

export async function fsUpdateCoordinator(coordId, payload) {
  const db = getDb();
  const clean = { ...payload, updatedAt: new Date().toISOString() };
  if (clean.email) clean.email = normalizeEmail(clean.email);
  if (clean.regNo) clean.regNo = normalizeRegNo(clean.regNo);
  await setDoc(doc(db, COLLECTIONS.COORDINATORS, coordId), clean, { merge: true });
  return { success: true };
}

export async function fsRevokeCoordinator(coordId) {
  const db = getDb();
  await setDoc(
    doc(db, COLLECTIONS.COORDINATORS, coordId),
    { isActive: false, updatedAt: new Date().toISOString() },
    { merge: true }
  );
  return { success: true };
}

export async function fsFetchAdminAttendance(params = {}) {
  const db = getDb();
  const snap = await getDocs(collection(db, COLLECTIONS.ATTENDANCE));
  let records = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== 'invalid');

  if (params.eventId) records = records.filter((r) => r.eventId === params.eventId);
  if (params.date) records = records.filter((r) => r.attendanceDate === params.date);
  if (params.search) {
    const q = String(params.search).toLowerCase().trim();
    records = records.filter(
      (r) =>
        String(r.regNo || '').toLowerCase().includes(q) ||
        String(r.studentName || '').toLowerCase().includes(q) ||
        String(r.coordinatorEmail || '').toLowerCase().includes(q)
    );
  }
  records.sort((a, b) => String(b.scannedAt || '').localeCompare(String(a.scannedAt || '')));

  const page = Number(params.page || 1);
  const pageSize = Number(params.pageSize || 50);
  const start = (page - 1) * pageSize;
  return {
    records: records.slice(start, start + pageSize),
    total: records.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(records.length / pageSize))
  };
}

export async function fsExportSingleEventExcel(eventId, fallbackName = 'IW2027_Attendance.xlsx') {
  const db = getDb();
  const [evSnap, attSnap] = await Promise.all([
    getDoc(doc(db, COLLECTIONS.EVENTS, eventId)),
    getDocs(query(collection(db, COLLECTIONS.ATTENDANCE), where('eventId', '==', eventId)))
  ]);
  const evName = evSnap.exists() ? evSnap.data()?.name : eventId;
  const rows = [
    [evName],
    ['Reg. No', 'Name', 'Date', 'Time', 'Source', 'Coordinator']
  ];
  attSnap.docs
    .map((d) => d.data())
    .filter((r) => r.status !== 'invalid')
    .sort((a, b) => String(a.regNo || '').localeCompare(String(b.regNo || '')))
    .forEach((r) => {
      rows.push([r.regNo, r.studentName || '', r.attendanceDate || '', r.attendanceTime || '', r.source || '', r.coordinatorEmail || '']);
    });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  triggerBlobDownload(blob, fallbackName || `${evName.replace(/[^a-z0-9]/gi, '_')}.xlsx`);
}

export async function fsRunBulkSegregation(eventIds = []) {
  const db = getDb();
  const [allEvents, attSnap] = await Promise.all([
    loadAllEventsWithSessions(db, true),
    getDocs(collection(db, COLLECTIONS.ATTENDANCE))
  ]);
  const evMap = new Map(allEvents.map((e) => [e.id, e]));
  const selectedSet = new Set(eventIds);
  const validRecords = attSnap.docs
    .map((d) => d.data())
    .filter((r) => r.status !== 'invalid' && (selectedSet.size === 0 || selectedSet.has(r.eventId)));

  const byBranch = new Map();
  validRecords.forEach((r) => {
    const code = String(r.regNo || '').slice(2, 5).toUpperCase() || 'OTHER';
    const list = byBranch.get(code) || [];
    list.push({
      regNo: r.regNo,
      name: r.studentName || '',
      event: evMap.get(r.eventId)?.name || r.eventId,
      date: r.attendanceDate || '',
      time: r.attendanceTime || ''
    });
    byBranch.set(code, list);
  });

  const zip = new JSZip();
  byBranch.forEach((list, branchCode) => {
    const rows = [['Reg. No', 'Name', 'Event', 'Date', 'Time']];
    list.forEach((item) => rows.push([item.regNo, item.name, item.event, item.date, item.time]));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, branchCode);
    const arr = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    zip.file(`${branchCode}_IW2027_OD.xlsx`, arr);
  });

  const zipBase64 = await zip.generateAsync({ type: 'base64' });
  return {
    success: true,
    zipBase64,
    filename: `IW2027_Segregated_${new Date().toISOString().slice(0, 10)}.zip`,
    summary: {
      totalEventsSelected: eventIds.length || allEvents.length,
      totalRecords: validRecords.length,
      validRecords: validRecords.length,
      invalidRecords: 0,
      totalSchools: byBranch.size,
      totalFiles: byBranch.size
    }
  };
}
