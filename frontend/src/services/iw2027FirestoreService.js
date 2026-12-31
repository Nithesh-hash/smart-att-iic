/**
 * Innovation Week 2027 — Free Spark-Plan Direct Firebase Auth + Cloud Firestore Service
 * Runs 100% live on Firebase Hosting without Cloud Functions or a paid Blaze plan.
 * Keeps all Innovation Week data isolated in dedicated `iw2027_*` collections.
 */

import * as XLSX from 'xlsx';
import { processMultiEventBatch } from './batchProcessor';
import { buildBranchToSchoolMap } from './attendanceProcessor';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot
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
  SETTINGS: 'iw2027_settings',
  ROSTERS: 'event_rosters'
};

const SEED_ADMIN_EMAIL = 'nitheshkumar.t2024@vitstudent.ac.in';
const SEED_ADMIN_NAME = 'Nithesh Kumar T';
const SEED_ADMIN_REG_NO = '24MIS0319';

const VIT_REG_REGEX = /^\d{2}[A-Z]{3}\d{4}$/;

const DEFAULT_SETTINGS = {
  openingDate: '2027-03-15',
  openingTime: '09:00',
  openingIST: '09:00',
  closingTime: '18:00',
  closingIST: '18:00',
  allowGlobalOverride: false,
  globalTimeWindowOverride: false,
  globalKillSwitch: false,
  scanningGloballyEnabled: true,
  policyVersion: 1,
  updatedAt: ''
};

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

function isTBAText(val) {
  const s = String(val || '').trim();
  return !s || /\b(tba|tbd|unscheduled)\b/i.test(s);
}

/**
 * Cleanly formats a session date/time/venue without trailing dashes (never "Time TBA–").
 */
export function formatSessionScheduleLine(sess) {
  const dateRaw = String(sess?.dateIST || sess?.date || '').trim();
  const startRaw = String(sess?.startIST || sess?.startTime || '').trim();
  const endRaw = String(sess?.endIST || sess?.endTime || '').trim();
  const venueRaw = String(sess?.venue || '').trim() || 'VIT Vellore';

  const datePart = isTBAText(dateRaw) ? 'Dates TBA' : dateRaw;
  let timePart = 'Time TBA';
  if (!isTBAText(startRaw) && !isTBAText(endRaw)) {
    timePart = `${startRaw} – ${endRaw}`;
  } else if (!isTBAText(startRaw)) {
    timePart = startRaw;
  }

  return {
    datePart,
    timePart,
    venuePart: venueRaw,
    isTBA: isTBAText(dateRaw) || isTBAText(startRaw),
    summary: `${datePart} · ${timePart} · ${venueRaw}`
  };
}

/**
 * Normalizes a raw session object into the canonical Innovation Week session schema.
 */
function normalizeSession(s, eventId, idx = 0) {
  const dateIST = String(s?.dateIST ?? s?.date ?? '').trim();
  const startIST = String(s?.startIST ?? s?.startTime ?? '').trim();
  const endIST = String(s?.endIST ?? s?.endTime ?? '').trim();
  const isTBA = Boolean(s?.isTBA ?? (isTBAText(dateIST) || isTBAText(startIST)));
  const sessionId = s?.sessionId || s?.id || `${eventId}__s${idx + 1}`;
  return {
    id: sessionId,
    sessionId,
    eventId,
    label: String(s?.label || `Session ${idx + 1}`).trim(),
    date: dateIST,
    dateIST,
    startTime: isTBA && isTBAText(startIST) ? 'Time TBA' : startIST,
    startIST: isTBA && isTBAText(startIST) ? '' : startIST,
    endTime: isTBAText(endIST) ? '' : endIST,
    endIST: isTBAText(endIST) ? '' : endIST,
    venue: String(s?.venue || 'VIT Vellore').trim(),
    isTBA,
    scanningEnabled: s?.scanningEnabled !== false
  };
}

/**
 * Normalizes a raw event object into the canonical Innovation Week Event & Policy schema.
 */
function normalizeEvent(ev, sessList = [], stats = {}, assignedRegNos = []) {
  const eventId = ev.eventId || ev.id;
  const sessions = (sessList.length > 0 ? sessList : (Array.isArray(ev.sessions) ? ev.sessions : []))
    .map((s, idx) => normalizeSession(s, eventId, idx))
    .sort((a, b) => String(a.dateIST || '9999').localeCompare(String(b.dateIST || '9999')));
  const firstSess = sessions[0] || {};
  const primaryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(ev.primaryDate || firstSess.dateIST || ''))
    ? String(ev.primaryDate || firstSess.dateIST)
    : '';
  const isTBA = !primaryDate || sessions.every((s) => s.isTBA);

  const allowOutsideTimeWindow = Boolean(
    ev.allowOutsideTimeWindow ?? ev.adminScanningOverride ?? false
  );
  const dedupeScope = ev.dedupeScope === 'per_session' ? 'per_session' : 'per_event';
  const scanningEnabled = ev.scanningEnabled !== false;

  const successfulScans = stats.successful || 0;
  const duplicateScans = stats.duplicate || 0;
  const invalidScans = stats.invalid || 0;
  const distinctOdScanned = stats.distinctRegs ? stats.distinctRegs.size : successfulScans;
  const registeredCount = stats.registeredCount || 0;

  return {
    ...ev,
    id: eventId,
    eventId,
    name: ev.title || ev.name || 'Untitled Event',
    title: ev.title || ev.name || 'Untitled Event',
    description: ev.shortDescription || ev.description || '',
    shortDescription: ev.shortDescription || ev.description || '',
    category: ev.category || 'Innovation Week 2027',
    status: ev.status || 'Upcoming',
    sessions,
    primaryDate,
    isTBA,
    scanningEnabled,
    allowOutsideTimeWindow,
    adminScanningOverride: allowOutsideTimeWindow,
    dedupeScope,
    assignedCoordinatorRegNos: Array.from(new Set([
      ...(Array.isArray(ev.assignedCoordinatorRegNos) ? ev.assignedCoordinatorRegNos : []),
      ...assignedRegNos
    ].map(normalizeRegNo).filter(Boolean))),
    policyVersion: Number(ev.policyVersion || 1),
    updatedAt: ev.updatedAt || '',
    totalScanned: successfulScans,
    successfulScans,
    duplicateScans,
    invalidScans,
    distinctOdScanned,
    registeredCount
  };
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
      localStorage.setItem(COORD_SESSION_KEY, JSON.stringify(coord));
    } else {
      localStorage.removeItem(COORD_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function getCoordSession() {
  if (memoryCoordSession) return memoryCoordSession;
  try {
    const raw = localStorage.getItem(COORD_SESSION_KEY);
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
// 1. Seed & Event Helpers (Atomic Mutex)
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
              eventId: ev.id,
              title: ev.name,
              shortDescription: ev.description || '',
              archived: false,
              scanningEnabled: true,
              allowOutsideTimeWindow: false,
              adminScanningOverride: false,
              dedupeScope: 'per_event',
              assignedCoordinatorRegNos: [],
              policyVersion: 1,
              createdAt: now,
              updatedAt: now
            }, { merge: true });
            await Promise.all(
              sessions.map((sess, idx) =>
                setDoc(doc(db, COLLECTIONS.SESSIONS, sess.id), {
                  ...normalizeSession(sess, ev.id, idx),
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

function normalizeSettings(raw = {}) {
  const openingIST = raw.openingIST || raw.openingTime || DEFAULT_SETTINGS.openingIST;
  const closingIST = raw.closingIST || raw.closingTime || DEFAULT_SETTINGS.closingIST;
  const globalTimeWindowOverride = Boolean(
    raw.globalTimeWindowOverride ?? raw.allowGlobalOverride ?? false
  );
  const globalKillSwitch = Boolean(raw.globalKillSwitch ?? false);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    openingTime: openingIST,
    openingIST,
    closingTime: closingIST,
    closingIST,
    allowGlobalOverride: globalTimeWindowOverride,
    globalTimeWindowOverride,
    globalKillSwitch,
    scanningGloballyEnabled: !globalKillSwitch,
    policyVersion: Number(raw.policyVersion || 1),
    updatedAt: raw.updatedAt || ''
  };
}

async function fetchRegisteredRegsByEvent(db) {
  const map = new Map();
  const allRegs = new Set();
  try {
    const snap = await getDocs(collection(db, COLLECTIONS.ROSTERS));
    snap.docs.forEach((d) => {
      const data = d.data() || {};
      const list = Array.isArray(data.students)
        ? data.students
        : data.studentsMap
          ? Object.values(data.studentsMap)
          : [];
      const regs = new Set();
      list.forEach((s) => {
        const rn = normalizeRegNo(s?.regNo);
        if (rn) {
          regs.add(rn);
          allRegs.add(rn);
        }
      });
      map.set(d.id, regs);
    });
  } catch {
    // ignore if roster collection unreadable
  }
  return { byEvent: map, globalDistinct: allRegs };
}

async function loadAllEventsWithSessions(db, includeArchived = false) {
  await ensureOfficialEventsInFirestore(db);
  const [evSnap, sessSnap, attSnap, coordSnap, rostersInfo] = await Promise.all([
    getDocs(collection(db, COLLECTIONS.EVENTS)),
    getDocs(collection(db, COLLECTIONS.SESSIONS)),
    getDocs(collection(db, COLLECTIONS.ATTENDANCE)),
    getDocs(collection(db, COLLECTIONS.COORDINATORS)).catch(() => ({ docs: [] })),
    fetchRegisteredRegsByEvent(db)
  ]);

  const statsByEvent = new Map();
  const globalDistinctOd = new Set();
  const globalSchoolSets = new Map();
  const byEventSchoolSets = new Map();
  const globalRegSchoolSets = new Map();
  const byEventRegSchoolSets = new Map();
  const dailyScanSetsByEvent = new Map();
  const coordAggMap = new Map();
  const { branchMap: branchToSchool } = buildBranchToSchoolMap();
  let totalSuccessfulScans = 0;
  let totalDuplicateScans = 0;
  let totalInvalidScans = 0;
  let unattributedValidScans = 0;
  let unattributedFailedScans = 0;

  const resolveSchoolFromReg = (rn) => {
    const branchCode = String(rn || '').slice(2, 5).toUpperCase();
    return branchToSchool.get(branchCode) || 'OTHER';
  };

  const toIsoScanDate = (data) => {
    const attDate = String(data?.attendanceDate || '').trim();
    const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(attDate);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(attDate)) return attDate;
    const rawIso = String(data?.scannedAt || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(rawIso)) return rawIso.slice(0, 10);
    return '';
  };

  const ensureCoordEntry = (email, name, regNo) => {
    const cleanEmail = normalizeEmail(email);
    const cleanReg = normalizeRegNo(regNo);
    const key = cleanEmail || cleanReg;
    if (!key) return null;
    if (!coordAggMap.has(key)) {
      coordAggMap.set(key, {
        key,
        email: cleanEmail,
        regNo: cleanReg,
        name: String(name || '').trim() || cleanEmail || cleanReg,
        successfulRegsByEvent: new Map(),
        successfulScans: 0,
        duplicateScans: 0,
        invalidScans: 0,
        hasAttribution: true
      });
    }
    return coordAggMap.get(key);
  };

  // Build registered school counts from existing event_rosters
  rostersInfo.byEvent.forEach((regSet, evId) => {
    if (!byEventRegSchoolSets.has(evId)) byEventRegSchoolSets.set(evId, new Map());
    const evRegMap = byEventRegSchoolSets.get(evId);
    regSet.forEach((rn) => {
      const sch = resolveSchoolFromReg(rn);
      if (!globalRegSchoolSets.has(sch)) globalRegSchoolSets.set(sch, new Set());
      globalRegSchoolSets.get(sch).add(rn);
      if (!evRegMap.has(sch)) evRegMap.set(sch, new Set());
      evRegMap.get(sch).add(rn);
    });
  });

  attSnap.docs.forEach((d) => {
    const data = d.data() || {};
    const evId = data.eventId;
    if (!evId) return;
    if (!statsByEvent.has(evId)) {
      statsByEvent.set(evId, {
        successful: 0,
        duplicate: 0,
        invalid: 0,
        distinctRegs: new Set(),
        registeredCount: rostersInfo.byEvent.get(evId)?.size || 0
      });
    }
    const st = statsByEvent.get(evId);
    const coordEntry = ensureCoordEntry(
      data.coordinatorEmail,
      data.coordinatorName,
      data.coordinatorRegNo
    );

    if (data.status === 'invalid') {
      st.invalid += 1;
      totalInvalidScans += 1;
      if (coordEntry) coordEntry.invalidScans += 1;
      else unattributedFailedScans += 1;
    } else if (data.status === 'duplicate') {
      st.duplicate += 1;
      totalDuplicateScans += 1;
      if (coordEntry) coordEntry.duplicateScans += 1;
      else unattributedFailedScans += 1;
    } else {
      st.successful += 1;
      totalSuccessfulScans += 1;
      const rn = normalizeRegNo(data.regNo);
      if (rn) {
        const isFirstForEvent = !st.distinctRegs.has(rn);
        st.distinctRegs.add(rn);
        globalDistinctOd.add(rn);

        const schoolName = resolveSchoolFromReg(rn);
        if (!globalSchoolSets.has(schoolName)) globalSchoolSets.set(schoolName, new Set());
        globalSchoolSets.get(schoolName).add(rn);

        if (!byEventSchoolSets.has(evId)) byEventSchoolSets.set(evId, new Map());
        const evSchMap = byEventSchoolSets.get(evId);
        if (!evSchMap.has(schoolName)) evSchMap.set(schoolName, new Set());
        evSchMap.get(schoolName).add(rn);

        const isoDay = toIsoScanDate(data);
        if (isoDay) {
          if (!dailyScanSetsByEvent.has(isoDay)) dailyScanSetsByEvent.set(isoDay, new Map());
          const dayMap = dailyScanSetsByEvent.get(isoDay);
          if (!dayMap.has(evId)) dayMap.set(evId, new Set());
          dayMap.get(evId).add(rn);
        }

        if (coordEntry) {
          if (!coordEntry.successfulRegsByEvent.has(evId)) {
            coordEntry.successfulRegsByEvent.set(evId, new Set());
          }
          if (isFirstForEvent || !coordEntry.successfulRegsByEvent.get(evId).has(rn)) {
            coordEntry.successfulRegsByEvent.get(evId).add(rn);
            coordEntry.successfulScans += 1;
          }
        } else {
          unattributedValidScans += 1;
        }
      }
    }
  });

  // Attach registered count even for events with 0 scans
  rostersInfo.byEvent.forEach((regSet, evId) => {
    if (!statsByEvent.has(evId)) {
      statsByEvent.set(evId, {
        successful: 0,
        duplicate: 0,
        invalid: 0,
        distinctRegs: new Set(),
        registeredCount: regSet.size
      });
    }
  });

  const assignedRegNosByEvent = new Map();
  coordSnap.docs.forEach((d) => {
    const c = d.data() || {};
    if (c.isActive === false) return;
    const rn = normalizeRegNo(c.regNo);
    if (!rn) return;
    (Array.isArray(c.assignedEventIds) ? c.assignedEventIds : []).forEach((evId) => {
      const list = assignedRegNosByEvent.get(evId) || [];
      list.push(rn);
      assignedRegNosByEvent.set(evId, list);
    });
  });

  const sessionsByEvent = new Map();
  sessSnap.docs.forEach((d) => {
    const s = { id: d.id, ...d.data() };
    const list = sessionsByEvent.get(s.eventId) || [];
    list.push(s);
    sessionsByEvent.set(s.eventId, list);
  });

  let events = evSnap.docs.map((d) => {
    const rawEv = { id: d.id, ...d.data() };
    return normalizeEvent(
      rawEv,
      sessionsByEvent.get(rawEv.id) || [],
      statsByEvent.get(rawEv.id) || {},
      assignedRegNosByEvent.get(rawEv.id) || []
    );
  });

  if (events.length === 0) {
    events = OFFICIAL_IW2027_EVENTS.map((ev) =>
      normalizeEvent(ev, ev.sessions || [], statsByEvent.get(ev.id) || [], [])
    );
  }

  if (!includeArchived) {
    events = events.filter((e) => !e.archived);
  }

  events.sort((a, b) => (a.order || 999) - (b.order || 999));

  const globalSchoolCounts = {};
  globalSchoolSets.forEach((set, sch) => {
    globalSchoolCounts[sch] = set.size;
  });
  const byEventSchoolCounts = {};
  byEventSchoolSets.forEach((schMap, evId) => {
    byEventSchoolCounts[evId] = {};
    schMap.forEach((set, sch) => {
      byEventSchoolCounts[evId][sch] = set.size;
    });
  });

  const registeredSchoolCounts = {};
  globalRegSchoolSets.forEach((set, sch) => {
    registeredSchoolCounts[sch] = set.size;
  });
  const byEventRegisteredSchoolCounts = {};
  byEventRegSchoolSets.forEach((schMap, evId) => {
    byEventRegisteredSchoolCounts[evId] = {};
    schMap.forEach((set, sch) => {
      byEventRegisteredSchoolCounts[evId][sch] = set.size;
    });
  });

  const dailyScannedByEvent = {};
  dailyScanSetsByEvent.forEach((evMap, isoDay) => {
    dailyScannedByEvent[isoDay] = {};
    evMap.forEach((set, evId) => {
      dailyScannedByEvent[isoDay][evId] = set.size;
    });
  });

  const coordPerformanceByKey = Array.from(coordAggMap.values()).map((entry) => {
    const byEvent = {};
    entry.successfulRegsByEvent.forEach((set, evId) => {
      byEvent[evId] = set.size;
    });
    const failedScans = entry.duplicateScans + entry.invalidScans;
    const totalAttempts = entry.successfulScans + failedScans;
    return {
      key: entry.key,
      name: entry.name,
      email: entry.email,
      regNo: entry.regNo,
      successfulScans: entry.successfulScans,
      duplicateScans: entry.duplicateScans,
      invalidScans: entry.invalidScans,
      failedScans,
      totalAttempts,
      byEvent,
      hasAttribution: true
    };
  });

  return {
    events,
    aggregates: {
      totalSuccessfulScans,
      totalDuplicateScans,
      totalInvalidScans,
      registeredCount: rostersInfo.globalDistinct.size,
      odScannedCount: globalDistinctOd.size,
      schoolCounts: globalSchoolCounts,
      byEventSchoolCounts,
      registeredSchoolCounts,
      byEventRegisteredSchoolCounts,
      dailyScannedByEvent,
      coordinatorScanAttribution: {
        rows: coordPerformanceByKey,
        unattributedValidScans,
        unattributedFailedScans
      },
      byEventDistinct: Object.fromEntries(
        Array.from(statsByEvent.entries()).map(([evId, st]) => [
          evId,
          {
            registeredCount: st.registeredCount,
            odScannedCount: st.distinctRegs.size
          }
        ])
      )
    }
  };
}

// --------------------------------------------------------------------------
// 2. Public Events
// --------------------------------------------------------------------------

export async function fsFetchPublicEvents() {
  try {
    const db = getDb();
    const { events } = await loadAllEventsWithSessions(db, false);
    const dates = Array.from(
      new Set(
        events
          .flatMap((e) => (e.sessions || []).map((s) => s.dateIST || s.date))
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
  const { events } = await loadAllEventsWithSessions(db, false);
  const found = events.find((e) => e.id === eventId);
  if (!found) throw makeError('Event not found.', 404);
  return { event: found };
}

// --------------------------------------------------------------------------
// 3. Live Policy Subscription Contract (Admin ↔ Coordinator Site Sync)
// --------------------------------------------------------------------------

export function fsSubscribeToIWPolicy(callback) {
  let active = true;
  let latestSettings = normalizeSettings(DEFAULT_SETTINGS);
  let latestEventsById = {};

  const emit = () => {
    if (!active) return;
    callback({
      policyVersion: latestSettings.policyVersion,
      globalKillSwitch: latestSettings.globalKillSwitch,
      globalTimeWindowOverride: latestSettings.globalTimeWindowOverride,
      openingIST: latestSettings.openingIST,
      closingIST: latestSettings.closingIST,
      updatedAt: latestSettings.updatedAt,
      eventsById: latestEventsById
    });
  };

  try {
    const db = getDb();
    const unsubSettings = onSnapshot(
      doc(db, COLLECTIONS.SETTINGS, 'global'),
      (snap) => {
        latestSettings = normalizeSettings(snap.exists() ? snap.data() : {});
        emit();
      },
      () => emit()
    );

    const unsubEvents = onSnapshot(
      collection(db, COLLECTIONS.EVENTS),
      (snap) => {
        const map = {};
        snap.docs.forEach((d) => {
          const ev = d.data() || {};
          map[d.id] = {
            eventId: d.id,
            scanningEnabled: ev.scanningEnabled !== false,
            allowOutsideTimeWindow: Boolean(ev.allowOutsideTimeWindow ?? ev.adminScanningOverride ?? false),
            dedupeScope: ev.dedupeScope === 'per_session' ? 'per_session' : 'per_event',
            policyVersion: Number(ev.policyVersion || 1),
            archived: Boolean(ev.archived),
            updatedAt: ev.updatedAt || ''
          };
        });
        latestEventsById = map;
        emit();
      },
      () => emit()
    );

    return () => {
      active = false;
      unsubSettings();
      unsubEvents();
    };
  } catch {
    emit();
    return () => {
      active = false;
    };
  }
}

// --------------------------------------------------------------------------
// 4. Google Sign-In (Coordinator & Admin — Free Spark Plan)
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
    let realAssignedEventIds = [];
    try {
      const adminSnap = await getDocs(
        query(collection(db, COLLECTIONS.COORDINATORS), where('email', '==', SEED_ADMIN_EMAIL))
      );
      if (!adminSnap.empty) {
        const data = adminSnap.docs[0].data() || {};
        realAssignedEventIds = Array.isArray(data.assignedEventIds) ? data.assignedEventIds : [];
      }
    } catch {
      // keep empty fallback if lookup fails
    }
    const adminCoord = buildSanitizedCoordinator({
      id: `iwc_${SEED_ADMIN_REG_NO}`,
      name: user.displayName || SEED_ADMIN_NAME,
      email: SEED_ADMIN_EMAIL,
      regNo: SEED_ADMIN_REG_NO,
      isActive: true,
      isGlobalAdmin: true,
      assignedEventIds: realAssignedEventIds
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
    return {
      success: true,
      user: {
        id: `iw_admin_${SEED_ADMIN_REG_NO}`,
        name: user.displayName || SEED_ADMIN_NAME,
        email: SEED_ADMIN_EMAIL,
        reg_no: SEED_ADMIN_REG_NO,
        role: 'admin'
      }
    };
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
  const { events } = await loadAllEventsWithSessions(db, false);
  if (coord.isGlobalAdmin) {
    let realAssignedEventIds = Array.isArray(coord.assignedEventIds) ? coord.assignedEventIds : [];
    try {
      const adminSnap = await getDocs(
        query(collection(db, COLLECTIONS.COORDINATORS), where('email', '==', coord.email || SEED_ADMIN_EMAIL))
      );
      if (!adminSnap.empty) {
        const data = adminSnap.docs[0].data() || {};
        realAssignedEventIds = Array.isArray(data.assignedEventIds) ? data.assignedEventIds : [];
      }
    } catch {
      // ignore fallback
    }
    const refreshedAdmin = buildSanitizedCoordinator({
      ...coord,
      isGlobalAdmin: true,
      assignedEventIds: realAssignedEventIds
    });
    setCoordSession(refreshedAdmin);
    return { coordinator: refreshedAdmin, events };
  }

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
    events: events.filter((e) => assignedSet.has(e.id))
  };
}

// --------------------------------------------------------------------------
// 5. Coordinator Scanning & Attendance (Policy-Gated + Dedupe Scope)
// --------------------------------------------------------------------------

export async function fsVerifyCoordinatorEventAccess(eventId, sessionId = '') {
  const coord = getCoordSession();
  if (!coord) throw makeError('Coordinator authentication required.', 401);

  const db = getDb();
  const [{ events }, settingsSnap] = await Promise.all([
    loadAllEventsWithSessions(db, true),
    getDoc(doc(db, COLLECTIONS.SETTINGS, 'global'))
  ]);
  const settings = normalizeSettings(settingsSnap.exists() ? settingsSnap.data() : {});
  const ev = events.find((e) => e.id === eventId);
  if (!ev) throw makeError('Event not found.', 404);

  if (!coord.isGlobalAdmin && !(coord.assignedEventIds || []).includes(eventId)) {
    throw makeError('This event is not assigned to you.', 403);
  }

  if (settings.globalKillSwitch && !coord.isGlobalAdmin) {
    throw makeError('Scanning is temporarily paused globally by the Administrator (Kill-Switch active).', 403);
  }
  if (ev.scanningEnabled === false && !coord.isGlobalAdmin) {
    throw makeError('Scanning is currently disabled for this event by the Administrator.', 403);
  }

  const sess = (ev.sessions || []).find((s) => s.id === sessionId) || ev.sessions?.[0] || {
    id: `${eventId}__default`,
    sessionId: `${eventId}__default`,
    label: 'Main Session',
    date: ev.primaryDate || 'Dates TBA',
    dateIST: ev.primaryDate || 'Dates TBA',
    startTime: 'Time TBA',
    endTime: '',
    venue: 'VIT Vellore',
    isTBA: true
  };

  const attSnap = await getDocs(
    query(collection(db, COLLECTIONS.ATTENDANCE), where('eventId', '==', eventId))
  );
  const recentRecords = attSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== 'invalid' && r.status !== 'duplicate')
    .sort((a, b) => String(b.scannedAt || '').localeCompare(String(a.scannedAt || '')));

  return {
    allowed: true,
    session: sess,
    eventPolicy: {
      scanningEnabled: ev.scanningEnabled !== false,
      allowOutsideTimeWindow: Boolean(ev.allowOutsideTimeWindow),
      dedupeScope: ev.dedupeScope || 'per_event',
      policyVersion: ev.policyVersion || 1
    },
    globalPolicy: {
      globalKillSwitch: settings.globalKillSwitch,
      globalTimeWindowOverride: settings.globalTimeWindowOverride,
      openingIST: settings.openingIST,
      closingIST: settings.closingIST,
      policyVersion: settings.policyVersion
    },
    adminOverride: Boolean(coord.isGlobalAdmin),
    recentRecords
  };
}

export async function fsSubmitCoordinatorScan(
  eventId,
  { sessionId, regNo, studentName = '', source = 'Mobile Barcode Scanner', isManualEntry = false }
) {
  const coord = getCoordSession();
  if (!coord) return { success: false, unauthorized: true, message: 'Coordinator authentication required.' };
  if (!coord.isGlobalAdmin && !(coord.assignedEventIds || []).includes(eventId)) {
    return { success: false, unauthorized: true, message: 'This event is not assigned to you.' };
  }

  const db = getDb();
  const [settingsSnap, evSnap] = await Promise.all([
    getDoc(doc(db, COLLECTIONS.SETTINGS, 'global')),
    getDoc(doc(db, COLLECTIONS.EVENTS, eventId))
  ]);
  const settings = normalizeSettings(settingsSnap.exists() ? settingsSnap.data() : {});
  const evData = evSnap.exists() ? evSnap.data() : {};

  if (settings.globalKillSwitch && !coord.isGlobalAdmin) {
    return {
      success: false,
      unauthorized: true,
      message: 'Global Scanning Kill-Switch is active. Scanning is paused across all events.'
    };
  }
  if (evData.scanningEnabled === false && !coord.isGlobalAdmin) {
    return {
      success: false,
      unauthorized: true,
      message: 'Scanning is disabled for this event by the Administrator.'
    };
  }

  const cleanReg = normalizeRegNo(regNo);
  if (!isValidVitRegNo(cleanReg)) {
    return { success: false, invalidId: true, message: `Invalid registration number: ${regNo}` };
  }

  const dedupeScope = evData.dedupeScope === 'per_session' ? 'per_session' : 'per_event';
  const safeSessId = sessionId || `${eventId}__default`;
  const recordId = dedupeScope === 'per_session'
    ? `${eventId}__${safeSessId}__${cleanReg}`
    : `${eventId}__${cleanReg}`;
  const docRef = doc(db, COLLECTIONS.ATTENDANCE, recordId);

  const existing = await getDoc(docRef);
  if (existing.exists()) {
    return {
      success: false,
      isDuplicate: true,
      existingRecord: { id: existing.id, ...existing.data() },
      message:
        dedupeScope === 'per_session'
          ? 'Already marked present for this session.'
          : 'Already marked present for this event.'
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
    dedupeScope,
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

export async function fsLogInvalidCoordinatorScan(eventId, { sessionId, rawInput, source }) {
  try {
    const db = getDb();
    const dt = formatISTDateTime(new Date());
    const logId = `inv_${eventId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, COLLECTIONS.ATTENDANCE, logId), {
      id: logId,
      eventId,
      sessionId: sessionId || '',
      regNo: String(rawInput || '').slice(0, 40),
      source: source || 'Scanner',
      attendanceDate: dt.attendanceDate,
      attendanceTime: dt.attendanceTime,
      scannedAt: dt.iso,
      status: 'invalid'
    });
  } catch {
    // non-fatal
  }
  return null;
}

export function fsSubscribeToEventAttendance(eventId, callback) {
  if (!eventId || typeof callback !== 'function') return () => {};
  try {
    const db = getDb();
    const q = query(collection(db, COLLECTIONS.ATTENDANCE), where('eventId', '==', eventId));
    return onSnapshot(
      q,
      (snap) => {
        const records = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => r.status !== 'invalid' && r.status !== 'duplicate')
          .sort((a, b) => String(b.scannedAt || '').localeCompare(String(a.scannedAt || '')));
        callback(records);
      },
      (err) => {
        console.warn('[IW2027] Attendance live listener error:', err?.message || err);
      }
    );
  } catch {
    return () => {};
  }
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
// 6. Admin Dashboard CRUD, Policy Versioning & Overview
// --------------------------------------------------------------------------

export async function fsFetchAdminOverview() {
  const db = getDb();
  const [{ events, aggregates }, coordSnap, settingsSnap] = await Promise.all([
    loadAllEventsWithSessions(db, true),
    getDocs(collection(db, COLLECTIONS.COORDINATORS)),
    getDoc(doc(db, COLLECTIONS.SETTINGS, 'global'))
  ]);

  const coordinators = coordSnap.docs
    .map((d) => buildSanitizedCoordinator({ id: d.id, ...d.data() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const activeEvents = events.filter((e) => !e.archived);
  const scheduledEventsCount = activeEvents.filter((e) => !e.isTBA).length;
  const tbaEventsCount = activeEvents.filter((e) => e.isTBA).length;
  const totalSessions = activeEvents.reduce((sum, e) => sum + (e.sessions?.length || 0), 0);
  const settings = normalizeSettings(settingsSnap.exists() ? settingsSnap.data() : {});

  return {
    events,
    coordinators,
    settings,
    policy: {
      policyVersion: settings.policyVersion,
      globalKillSwitch: settings.globalKillSwitch,
      globalTimeWindowOverride: settings.globalTimeWindowOverride,
      openingIST: settings.openingIST,
      closingIST: settings.closingIST,
      registeredCount: aggregates.registeredCount,
      odScannedCount: aggregates.odScannedCount
    },
    stats: {
      totalEvents: activeEvents.length,
      scheduledEvents: scheduledEventsCount,
      tbaEvents: tbaEventsCount,
      totalSessions,
      totalCoordinators: coordinators.filter((c) => c.isActive).length,
      totalScans: aggregates.totalSuccessfulScans,
      totalSuccessfulScans: aggregates.totalSuccessfulScans,
      duplicateScans: aggregates.totalDuplicateScans,
      totalDuplicateScans: aggregates.totalDuplicateScans,
      invalidScans: aggregates.totalInvalidScans,
      totalInvalidScans: aggregates.totalInvalidScans,
      registeredCount: aggregates.registeredCount,
      odScannedCount: aggregates.odScannedCount,
      byEventDistinct: aggregates.byEventDistinct,
      schoolCounts: aggregates.schoolCounts,
      byEventSchoolCounts: aggregates.byEventSchoolCounts,
      registeredSchoolCounts: aggregates.registeredSchoolCounts,
      byEventRegisteredSchoolCounts: aggregates.byEventRegisteredSchoolCounts,
      dailyScannedByEvent: aggregates.dailyScannedByEvent,
      coordinatorScanAttribution: aggregates.coordinatorScanAttribution
    }
  };
}

export async function fsCreateIWEvent(payload) {
  const db = getDb();
  const id = `iw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const { sessions = [], ...fields } = payload || {};
  const allowOutsideTimeWindow = Boolean(
    fields.allowOutsideTimeWindow ?? fields.adminScanningOverride ?? false
  );
  const evDoc = {
    ...fields,
    id,
    eventId: id,
    name: fields.title || fields.name || 'Untitled Event',
    title: fields.title || fields.name || 'Untitled Event',
    description: fields.shortDescription || fields.description || '',
    shortDescription: fields.shortDescription || fields.description || '',
    archived: false,
    scanningEnabled: fields.scanningEnabled !== false,
    allowOutsideTimeWindow,
    adminScanningOverride: allowOutsideTimeWindow,
    dedupeScope: fields.dedupeScope === 'per_session' ? 'per_session' : 'per_event',
    assignedCoordinatorRegNos: Array.isArray(fields.assignedCoordinatorRegNos) ? fields.assignedCoordinatorRegNos : [],
    policyVersion: 1,
    status: fields.status || 'Upcoming',
    createdAt: now,
    updatedAt: now
  };
  await setDoc(doc(db, COLLECTIONS.EVENTS, id), evDoc);
  const savedSessions = [];
  for (let i = 0; i < sessions.length; i++) {
    const norm = normalizeSession(sessions[i], id, i);
    await setDoc(doc(db, COLLECTIONS.SESSIONS, norm.id), { ...norm, createdAt: now, updatedAt: now });
    savedSessions.push(norm);
  }
  return { success: true, event: { ...evDoc, sessions: savedSessions } };
}

export async function fsUpdateIWEvent(eventId, payload) {
  const db = getDb();
  const now = new Date().toISOString();
  const evRef = doc(db, COLLECTIONS.EVENTS, eventId);
  const snap = await getDoc(evRef);
  const current = snap.exists() ? snap.data() : {};
  const nextVersion = Number(current.policyVersion || 1) + 1;

  const { sessions, ...fields } = payload || {};
  const patch = {
    ...fields,
    policyVersion: nextVersion,
    updatedAt: now
  };
  if ('adminScanningOverride' in patch && !('allowOutsideTimeWindow' in patch)) {
    patch.allowOutsideTimeWindow = Boolean(patch.adminScanningOverride);
  }
  if ('allowOutsideTimeWindow' in patch) {
    patch.adminScanningOverride = Boolean(patch.allowOutsideTimeWindow);
  }
  if ('dedupeScope' in patch) {
    patch.dedupeScope = patch.dedupeScope === 'per_session' ? 'per_session' : 'per_event';
  }
  if ('name' in patch) patch.title = patch.name;
  if ('description' in patch) patch.shortDescription = patch.description;

  await setDoc(evRef, patch, { merge: true });
  if (Array.isArray(sessions)) {
    for (let i = 0; i < sessions.length; i++) {
      const norm = normalizeSession(sessions[i], eventId, i);
      await setDoc(doc(db, COLLECTIONS.SESSIONS, norm.id), { ...norm, updatedAt: now }, { merge: true });
    }
  }
  return { success: true, policyVersion: nextVersion };
}

export async function fsDeleteIWEvent(eventId, archiveOnly = false) {
  const db = getDb();
  if (archiveOnly) {
    const snap = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
    const nextVersion = Number(snap.data()?.policyVersion || 1) + 1;
    await updateDoc(doc(db, COLLECTIONS.EVENTS, eventId), {
      archived: true,
      scanningEnabled: false,
      policyVersion: nextVersion,
      updatedAt: new Date().toISOString()
    });
    return { success: true, archived: true };
  }

  // Gate hard delete strictly on zero recorded valid scans
  const attSnap = await getDocs(
    query(collection(db, COLLECTIONS.ATTENDANCE), where('eventId', '==', eventId))
  );
  const validCount = attSnap.docs.filter((d) => {
    const st = d.data()?.status;
    return st !== 'invalid' && st !== 'duplicate';
  }).length;
  if (validCount > 0) {
    throw makeError(
      `Cannot permanently delete: this event has ${validCount} recorded OD scan(s). Use Archive instead to preserve attendance history.`,
      400
    );
  }

  await deleteDoc(doc(db, COLLECTIONS.EVENTS, eventId));
  return { success: true, deleted: true };
}

export async function fsUpdateIWSettings(payload) {
  const db = getDb();
  const ref = doc(db, COLLECTIONS.SETTINGS, 'global');
  const snap = await getDoc(ref);
  const current = normalizeSettings(snap.exists() ? snap.data() : {});
  const nextVersion = current.policyVersion + 1;

  const openingIST = payload.openingIST ?? payload.openingTime ?? current.openingIST;
  const closingIST = payload.closingIST ?? payload.closingTime ?? current.closingIST;
  const globalTimeWindowOverride = Boolean(
    payload.globalTimeWindowOverride ?? payload.allowGlobalOverride ?? current.globalTimeWindowOverride
  );
  const globalKillSwitch = Boolean(payload.globalKillSwitch ?? current.globalKillSwitch);

  const nextSettings = {
    ...current,
    ...payload,
    openingTime: openingIST,
    openingIST,
    closingTime: closingIST,
    closingIST,
    allowGlobalOverride: globalTimeWindowOverride,
    globalTimeWindowOverride,
    globalKillSwitch,
    scanningGloballyEnabled: !globalKillSwitch,
    policyVersion: nextVersion,
    updatedAt: new Date().toISOString()
  };

  await setDoc(ref, nextSettings, { merge: true });
  return { success: true, settings: nextSettings, policyVersion: nextVersion };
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
    .filter((r) => r.status !== 'invalid' && r.status !== 'duplicate');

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
  const sliced = records.slice(start, start + pageSize).map((r) => ({
    ...r,
    scanType: r.status === 'invalid' ? 'INVALID_ID' : r.status === 'duplicate' ? 'DUPLICATE' : 'VALID',
    eventName: r.eventName || r.eventId || 'Event',
    sessionLabel: r.sessionLabel || r.sessionId || 'Main Session',
    sessionDate: r.sessionDate || r.attendanceDate || '—',
    school: r.school || (String(r.regNo || '').slice(2, 5).toUpperCase() || '—'),
    timestamp: r.scannedAt || r.attendanceTime || ''
  }));
  return {
    items: sliced,
    records: sliced,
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
  const evName = evSnap.exists() ? (evSnap.data()?.title || evSnap.data()?.name) : eventId;
  const rows = [
    [evName],
    ['Reg. No', 'Name', 'Date', 'Time', 'Source', 'Coordinator']
  ];
  attSnap.docs
    .map((d) => d.data())
    .filter((r) => r.status !== 'invalid' && r.status !== 'duplicate')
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
  const [{ events: allEvents }, attSnap] = await Promise.all([
    loadAllEventsWithSessions(db, true),
    getDocs(collection(db, COLLECTIONS.ATTENDANCE))
  ]);
  const selectedSet = new Set(eventIds);
  const targetEvents = allEvents.filter((e) =>
    selectedSet.size === 0 ? !e.archived : selectedSet.has(e.id)
  );

  const recordsByEvent = new Map();
  let totalValidRecords = 0;

  attSnap.docs.forEach((d) => {
    const r = d.data() || {};
    if (r.status === 'invalid' || r.status === 'duplicate') return;
    if (selectedSet.size > 0 && !selectedSet.has(r.eventId)) return;
    const rn = normalizeRegNo(r.regNo);
    if (!rn) return;
    const list = recordsByEvent.get(r.eventId) || [];
    list.push({ ...r, regNo: rn });
    recordsByEvent.set(r.eventId, list);
    totalValidRecords += 1;
  });

  // Build eventSlots compatible with the existing Smart Attendance Segregator batchProcessor
  // so generated Excel files & ZIP match Excel Segregation / Quick Segregation identically.
  const eventSlots = [];
  for (const ev of targetEvents) {
    const evRecords = recordsByEvent.get(ev.id) || [];
    if (evRecords.length === 0) continue;

    const firstSess = ev.sessions?.[0] || {};
    const fmt = formatSessionScheduleLine(firstSess);
    const eventDate = !fmt.isTBA && firstSess.dateIST
      ? firstSess.dateIST
      : (ev.primaryDate || new Date().toISOString().split('T')[0]);
    const startTime = firstSess.startIST && !isTBAText(firstSess.startIST) ? firstSess.startIST : '';
    const endTime = firstSess.endIST && !isTBAText(firstSess.endIST) ? firstSess.endIST : '';
    const venue = firstSess.venue || 'VIT Vellore';

    // Convert scanned reg numbers into an in-memory .xlsx File for processMultiEventBatch
    const aoa = [['Reg. No'], ...evRecords.map((r) => [r.regNo])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File(
      [buf],
      `${String(ev.name || ev.id).replace(/[^a-z0-9_-]/gi, '_')}.xlsx`,
      { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
    );

    eventSlots.push({
      event: {
        id: ev.id,
        eventName: ev.title || ev.name,
        name: ev.title || ev.name,
        date: eventDate,
        venue,
        startTime,
        endTime,
        days: [
          {
            dayIndex: 1,
            date: eventDate,
            venue,
            startTime,
            endTime
          }
        ]
      },
      dayUploads: { 1: [file] }
    });
  }

  if (eventSlots.length === 0) {
    throw makeError('No scanned attendance records found in the selected event(s) to segregate.', 400);
  }

  const batchResult = await processMultiEventBatch(eventSlots);

  // Convert ZIP Blob to base64 for IWAdminDashboard's Download ZIP button
  const arrayBuf = await batchResult.blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  const zipBase64 = btoa(binary);

  return {
    success: true,
    zipBase64,
    filename: batchResult.zipName,
    zipFilename: batchResult.zipName,
    summary: {
      totalEventsSelected: eventSlots.length,
      totalRecords: totalValidRecords,
      totalAttendanceRecords: totalValidRecords,
      validRecords: batchResult.totalStudents,
      totalValidRecords: batchResult.totalStudents,
      invalidRecords: 0,
      totalInvalidRecords: 0,
      totalSchools: batchResult.schoolsCount,
      totalSchoolsIdentified: batchResult.schoolsCount,
      totalFiles: batchResult.schoolFiles?.length || batchResult.schoolsCount,
      totalExcelFilesGenerated: batchResult.schoolFiles?.length || batchResult.schoolsCount
    }
  };
}
