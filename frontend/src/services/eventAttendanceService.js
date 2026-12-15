/**
 * Event-Based Attendance Service
 * Handles recording, retrieving, real-time subscription, duplicate prevention,
 * student lookup, and Excel report generation for the Mobile ID Scanner module.
 */

import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  query,
  where,
  onSnapshot
} from 'firebase/firestore';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { getDb } from '../firebase/firebaseConfig';
import { getSchoolMappings } from './dataService';
import { apiRequest } from './apiClient';
import { enqueueScanForRetry } from './scanQueueService';
import defaultSchoolsConfig from '../config/schools.json';
import iicMembersList from '../config/iicMembers.json';

const ATTENDANCE_CACHE_PREFIX = 'smart_att_event_attendance_';
const ROSTER_CACHE_PREFIX = 'smart_att_event_roster_';
const RAW_ATT_CACHE_PREFIX = 'smart_att_event_raw_';

/**
 * Validates 9-character VIT Registration Number format (e.g. 21BCE1234, 24MIS0319)
 */
export function isValidVitRegNo(regNo) {
  if (!regNo) return false;
  const str = String(regNo).trim().toUpperCase();
  return /^\d{2}[A-Z]{3}\d{4}$/.test(str);
}

/**
 * Extract 9-character VIT registration number from raw scanned text
 * (Handles potential barcode wrapper characters, spaces, or URLs)
 */
export function extractRegNoFromScannedText(rawText) {
  if (!rawText) return null;
  const str = String(rawText).trim().toUpperCase();

  // 1. Direct match: exactly 9 chars
  if (/^\d{2}[A-Z]{3}\d{4}$/.test(str)) {
    return str;
  }

  // 2. Embedded match (e.g. "*24MIS0319*", "ID: 24MIS0319", "http://.../24MIS0319")
  const matches = str.match(/\b\d{2}[A-Z]{3}\d{4}\b/g);
  if (matches && matches.length > 0) {
    return matches[0];
  }

  return null;
}

/**
 * Resolve school name from branch code using official institutional mapping
 */
export function resolveSchoolFromBranch(branchCode) {
  if (!branchCode) return 'VIT';
  const cleanBranch = String(branchCode).trim().toUpperCase();

  let mappings = null;
  try {
    mappings = getSchoolMappings();
  } catch {
    mappings = defaultSchoolsConfig;
  }
  if (!mappings) mappings = defaultSchoolsConfig;

  for (const [school, branches] of Object.entries(mappings)) {
    if (Array.isArray(branches) && branches.includes(cleanBranch)) {
      return school;
    }
  }

  return 'VIT';
}

let sharedAudioCtx = null;
let cachedBeepBuffer = null;
let beepFetchPromise = null;

/**
 * Preload & decode the single shop-scanner beep (/scanner-beep.wav) into Web Audio memory
 */
async function ensureBeepBufferLoaded(ctx) {
  if (cachedBeepBuffer) return cachedBeepBuffer;
  if (!beepFetchPromise) {
    beepFetchPromise = fetch('/scanner-beep.wav')
      .then((res) => {
        if (!res.ok) throw new Error('Audio fetch failed');
        return res.arrayBuffer();
      })
      .then((arrBuf) => ctx.decodeAudioData(arrBuf))
      .then((decoded) => {
        cachedBeepBuffer = decoded;
        return decoded;
      })
      .catch((err) => {
        console.warn('Beep preload warning:', err);
        beepFetchPromise = null;
        return null;
      });
  }
  return beepFetchPromise;
}

/**
 * Unlock / resume Web Audio API inside a direct user gesture (tap/click)
 * and preload /scanner-beep.wav so barcode scan beeps play instantaneously on mobile & desktop.
 */
export function unlockScannerAudio() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioContextClass();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    ensureBeepBufferLoaded(sharedAudioCtx);
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Play the strong, crisp single shop-scanner beep (/scanner-beep.wav) once on scan
 */
export function playScanSuccessSound() {
  try {
    const ctx = unlockScannerAudio();

    const playViaHtmlAudio = () => {
      try {
        const audio = new Audio('/scanner-beep.wav');
        audio.volume = 1.0;
        audio.play().catch(() => {});
      } catch {}
    };

    if (ctx) {
      const triggerDecodedBuffer = async () => {
        const buf = cachedBeepBuffer || (await ensureBeepBufferLoaded(ctx));
        if (!buf) {
          playViaHtmlAudio();
          return;
        }
        const source = ctx.createBufferSource();
        const gainNode = ctx.createGain();
        source.buffer = buf;
        gainNode.gain.setValueAtTime(1.0, ctx.currentTime);
        source.connect(gainNode);
        gainNode.connect(ctx.destination);
        source.start(0);
      };

      if (ctx.state === 'suspended') {
        ctx.resume().then(triggerDecodedBuffer).catch(playViaHtmlAudio);
      } else {
        triggerDecodedBuffer();
      }
    } else {
      playViaHtmlAudio();
    }

    // Haptic vibration where supported on mobile
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([85]);
    }
  } catch (err) {
    console.warn('Audio feedback error:', err);
  }
}

/**
 * Play strong distinct alert beep for duplicate or invalid ID scans
 */
export function playScanWarningSound() {
  try {
    const ctx = unlockScannerAudio();
    if (!ctx) return;

    const triggerTone = () => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.setValueAtTime(240, now + 0.11);

      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.24);
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(triggerTone).catch(() => {});
    } else {
      triggerTone();
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([150, 50, 150]);
    }
  } catch (err) {
    console.warn('Audio warning error:', err);
  }
}

/**
 * Get attendance records synchronously from LocalStorage cache
 */
export function getEventAttendanceSync(eventId) {
  if (!eventId) return [];
  try {
    const raw = localStorage.getItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.sort((a, b) => new Date(b.scannedAt || 0) - new Date(a.scannedAt || 0));
      }
    }
  } catch (e) {
    console.warn('LocalStorage attendance read error:', e);
  }
  return [];
}

/**
 * Fetch all attendance records for a specific event via authorized backend API
 */
export async function getEventAttendance(eventId) {
  if (!eventId) return [];
  const localList = getEventAttendanceSync(eventId);

  try {
    const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/attendance`);
    const remoteList = Array.isArray(res?.records) ? res.records : [];
    remoteList.sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));

    try {
      localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`, JSON.stringify(remoteList));
      if (res?.roster) {
        localStorage.setItem(`${ROSTER_CACHE_PREFIX}${eventId}`, JSON.stringify(res.roster));
      }
    } catch (e) {}

    return remoteList;
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      throw err;
    }
    console.warn('API attendance fetch warning, using local cache:', err.message);
  }

  return localList;
}

/**
 * Subscriber for attendance updates of an active event (local events + background refresh)
 */
export function subscribeToEventAttendance(eventId, callback) {
  if (!eventId || !callback || typeof callback !== 'function') return () => {};

  const initial = getEventAttendanceSync(eventId);
  callback(initial);

  getEventAttendance(eventId)
    .then((list) => callback(list))
    .catch(() => {});

  const refreshTimer = setInterval(() => {
    getEventAttendance(eventId)
      .then((list) => callback(list))
      .catch(() => {});
  }, 15000);

  const handleLocalChange = (e) => {
    if (!e.detail || !e.detail.eventId || e.detail.eventId === eventId) {
      if (e.detail?.syncedFromQueue) {
        getEventAttendance(eventId).then((list) => callback(list)).catch(() => {});
      } else {
        callback(getEventAttendanceSync(eventId));
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('smart_att_attendance_updated', handleLocalChange);
    window.addEventListener('storage', handleLocalChange);
  }

  return () => {
    clearInterval(refreshTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('smart_att_attendance_updated', handleLocalChange);
      window.removeEventListener('storage', handleLocalChange);
    }
  };
}

/**
 * Lookup student information by registration number across Firestore and local caches
 */
export async function lookupStudentByRegNo(cleanRegNo) {
  const normReg = String(cleanRegNo || '').trim().toUpperCase();
  const branchCode = normReg.substring(2, 5);
  const detectedSchool = resolveSchoolFromBranch(branchCode);

  const defaultInfo = {
    regNo: normReg,
    name: 'VIT Student',
    school: detectedSchool,
    branch: branchCode,
    isRegisteredInPortal: false
  };

  const db = getDb();
  if (db) {
    try {
      // 1. Query 'students' collection
      const q = query(
        collection(db, 'students'),
        where('normalizedRegistrationNumber', '==', normReg)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const studentDoc = snap.docs[0].data();
        return {
          regNo: normReg,
          name: studentDoc.name || studentDoc.fullName || 'VIT Student',
          email: studentDoc.email || '',
          school: detectedSchool,
          branch: branchCode,
          isRegisteredInPortal: true,
          profileData: studentDoc
        };
      }

      // 2. Query 'unique_reg_numbers' lock table
      const lockSnap = await getDoc(doc(db, 'unique_reg_numbers', normReg));
      if (lockSnap.exists()) {
        const lockData = lockSnap.data();
        return {
          regNo: normReg,
          name: lockData.name || 'VIT Student',
          email: lockData.email || '',
          school: detectedSchool,
          branch: branchCode,
          isRegisteredInPortal: true
        };
      }
    } catch (err) {
      console.warn('Student lookup error:', err);
    }
  }

  // Check local profile cache
  try {
    const raw = localStorage.getItem('smart_att_student_profile');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.normalizedRegistrationNumber === normReg || parsed.registrationNumber === normReg) {
        return {
          regNo: normReg,
          name: parsed.name || 'VIT Student',
          email: parsed.email || '',
          school: detectedSchool,
          branch: branchCode,
          isRegisteredInPortal: true
        };
      }
    }
  } catch (e) {}

  return defaultInfo;
}

/**
 * Record student attendance for the selected event
 * Enforces composite key `eventId_regNo` to guarantee server-side idempotency and prevent duplicates
 */
export async function recordStudentAttendance({
  event,
  regNo,
  method = 'Mobile Barcode Scanner',
  session = '',
  recordedBy = 'Event Coordinator',
  bypassRosterCheck = false
}) {
  if (!event || !event.id) {
    throw new Error('No event selected. Please select an event before scanning.');
  }

  const cleanRegNo = extractRegNoFromScannedText(regNo);
  if (!cleanRegNo || !isValidVitRegNo(cleanRegNo)) {
    throw new Error(`Invalid registration number: "${regNo}". Must be a 9-character VIT ID (e.g. 24MIS0319).`);
  }

  const recordId = `${event.id}__${cleanRegNo}`;
  const currentLocal = getEventAttendanceSync(event.id);
  const existingLocal = currentLocal.find(r => r.regNo === cleanRegNo || r.reg_no === cleanRegNo || r.id === recordId);
  if (existingLocal) {
    return {
      success: false,
      isDuplicate: true,
      existingRecord: existingLocal,
      message: `Already checked in: ${cleanRegNo} at ${existingLocal.attendanceTime || 'earlier today'}.`
    };
  }

  const clientScanId = `cs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const isManualEntry =
    Boolean(bypassRosterCheck) ||
    String(method || '').toLowerCase().includes('manual');

  try {
    const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(event.id)}/scan`, {
      method: 'POST',
      body: {
        regNo: cleanRegNo,
        source: method,
        method,
        session,
        isManualEntry,
        bypassRosterCheck: Boolean(bypassRosterCheck),
        client_scan_id: clientScanId
      }
    });

    if (res && res.notRegistered) {
      return res;
    }

    if (res && res.success && res.record) {
      const updatedList = [res.record, ...currentLocal.filter(r => r.id !== res.record.id && r.regNo !== cleanRegNo)];
      try {
        localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${event.id}`, JSON.stringify(updatedList));
      } catch (e) {}
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', {
          detail: { eventId: event.id, record: res.record }
        }));
      }
      return res;
    }

    return res;
  } catch (err) {
    // 409 Conflict -> Duplicate check-in enforced transactionally on server
    if (err?.status === 409) {
      const existingRecord = err.payload?.existingRecord || null;
      return {
        success: false,
        isDuplicate: true,
        existingRecord,
        message: err.payload?.message || `Already checked in: ${cleanRegNo}.`
      };
    }

    // 401 / 403 / 400 -> Authorization or validation errors are strict, never queued
    if (err?.status === 401 || err?.status === 403 || err?.status === 400) {
      throw err;
    }

    // Transient network / offline / 5xx -> Buffer into client-side retry queue cleanly
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    let hours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const attendanceDate = `${dd}-${mm}-${yyyy}`;
    const attendanceTime = `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
    const branchCode = cleanRegNo.substring(2, 5);
    const firstDay = event.days?.[0] || {};

    const optimisticRecord = {
      id: recordId,
      event_id: event.id,
      eventId: event.id,
      eventName: event.eventName || 'Event',
      eventDate: firstDay.date || event.date || attendanceDate,
      eventVenue: firstDay.venue || event.venue || 'Campus',
      eventTime: firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : 'Scheduled',
      session: session || 'Main Session',
      reg_no: cleanRegNo,
      regNo: cleanRegNo,
      studentName: 'VIT Student (Pending Sync)',
      studentEmail: '',
      school: resolveSchoolFromBranch(branchCode),
      branch: branchCode,
      scannedAt: now.toISOString(),
      scanned_at: now.toISOString(),
      attendanceDate,
      attendanceTime,
      status: 'Present',
      method,
      source: method,
      is_manual_entry: isManualEntry,
      verification_status: isManualEntry ? 'Pending Verification' : 'Verified Scan',
      pendingSync: true,
      recordedBy
    };

    enqueueScanForRetry({
      client_scan_id: clientScanId,
      eventId: event.id,
      regNo: cleanRegNo,
      session,
      source: method,
      method,
      isManualEntry,
      bypassRosterCheck: Boolean(bypassRosterCheck)
    });

    const updatedList = [optimisticRecord, ...currentLocal.filter(r => r.id !== recordId)];
    try {
      localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${event.id}`, JSON.stringify(updatedList));
    } catch (e) {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', {
        detail: { eventId: event.id, record: optimisticRecord }
      }));
    }

    return {
      success: true,
      queued: true,
      isDuplicate: false,
      record: optimisticRecord,
      message: `Offline/Burst Sync Queued: ${cleanRegNo}`
    };
  }
}

/**
 * Delete an attendance record via authorized backend API
 */
export async function deleteAttendanceRecord(recordId, eventId) {
  if (!recordId || !eventId) return;

  await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/attendance/${encodeURIComponent(recordId)}`, {
    method: 'DELETE'
  });

  const currentLocal = getEventAttendanceSync(eventId);
  const updatedList = currentLocal.filter(r => r.id !== recordId);
  try {
    localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`, JSON.stringify(updatedList));
  } catch (e) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', {
      detail: { eventId, deletedId: recordId }
    }));
  }
}

/**
 * Generate and download clean Excel attendance report for an event using ExcelJS
 * Format:
 * - Row 1: Event Name
 * - Row 2: Date | Venue | Time
 * - Row 3: Registration Number (header)
 * - Row 4+: Only scanned student Registration Numbers
 */
export async function generateEventAttendanceExcel(event, attendanceRecords = []) {
  if (!event) throw new Error('No event specified for report generation.');

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT-IST Smart Attendance Segregator';
  workbook.created = new Date();

  const sheetName = (event.eventName || 'Attendance').replace(/[/\\?*[\]:]/g, '_').substring(0, 31);
  const worksheet = workbook.addWorksheet(sheetName, {
    views: [{ showGridLines: true }]
  });

  const firstDay = event.days?.[0] || {};
  const dateStr = firstDay.date || event.date || 'Scheduled';
  const venueStr = firstDay.venue || event.venue || 'Campus';
  const timeStr = firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : (event.time || 'Scheduled');

  // Row 1: Event Name
  const row1 = worksheet.getRow(1);
  row1.getCell(1).value = event.eventName || 'Event';
  row1.getCell(1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF000000' } };
  row1.height = 22;

  // Row 2: Date, Venue, Time
  const row2 = worksheet.getRow(2);
  row2.getCell(1).value = `Date: ${dateStr} | Venue: ${venueStr} | Time: ${timeStr}`;
  row2.getCell(1).font = { name: 'Calibri', size: 11, color: { argb: 'FF000000' } };
  row2.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  row2.height = 20;

  // Row 3: Registration Number Header
  const row3 = worksheet.getRow(3);
  row3.getCell(1).value = 'Registration Number';
  row3.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF000000' } };
  row3.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE699' } };
  row3.height = 20;

  // Row 4+: Only Registration Numbers
  attendanceRecords.forEach((item, index) => {
    const row = worksheet.getRow(4 + index);
    const cell = row.getCell(1);
    cell.value = item.regNo || '';
    cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF000000' } };
    row.height = 19;
  });

  worksheet.getColumn(1).width = 48;

  // Generate buffer and trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const cleanName = (event.eventName || 'Event').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDate = (dateStr || 'Attendance').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${cleanName}_${safeDate}_Attendance.xlsx`;

  const downloadUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 2000);

  return { success: true, fileName, totalRecords: attendanceRecords.length };
}


/* ==========================================================================
   REGISTERED STUDENT ROSTER (EXCEL UPLOAD & FIREBASE PERSISTENCE)
   ========================================================================== */

/**
 * Parse an uploaded Excel/CSV file containing Student Registration Number, Name, and Email ID
 */
export async function parseEventRosterExcel(file) {
  if (!file) throw new Error('No file selected.');
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });

  const studentsMap = {};
  const studentsList = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows || rows.length === 0) continue;

    // Detect column indices from first 5 rows if headers exist
    let regCol = -1;
    let nameCol = -1;
    let emailCol = -1;
    let headerRowIdx = -1;

    for (let r = 0; r < Math.min(rows.length, 5); r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      let foundHeaderHit = false;
      row.forEach((cell, cIdx) => {
        const txt = String(cell || '').trim().toLowerCase();
        if (!txt) return;
        if (txt.includes('reg') || txt.includes('roll') || txt === 'id') {
          if (regCol === -1) regCol = cIdx;
          foundHeaderHit = true;
        } else if (txt.includes('name')) {
          if (nameCol === -1) nameCol = cIdx;
          foundHeaderHit = true;
        } else if (txt.includes('mail')) {
          if (emailCol === -1) emailCol = cIdx;
          foundHeaderHit = true;
        }
      });
      if (foundHeaderHit && (regCol !== -1 || nameCol !== -1)) {
        headerRowIdx = r;
        break;
      }
    }

    const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;

      let regNo = null;
      if (regCol !== -1 && row[regCol] !== undefined) {
        regNo = extractRegNoFromScannedText(row[regCol]);
      }
      if (!regNo) {
        for (let c = 0; c < row.length; c++) {
          const candidate = extractRegNoFromScannedText(row[c]);
          if (candidate) {
            regNo = candidate;
            break;
          }
        }
      }

      if (!regNo || !isValidVitRegNo(regNo)) continue;

      let email = '';
      if (emailCol !== -1 && row[emailCol] !== undefined) {
        const em = String(row[emailCol] || '').trim();
        if (em.includes('@')) email = em;
      }
      if (!email) {
        for (let c = 0; c < row.length; c++) {
          const cellVal = String(row[c] || '').trim();
          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cellVal)) {
            email = cellVal;
            break;
          }
        }
      }

      let name = '';
      if (nameCol !== -1 && row[nameCol] !== undefined) {
        const nm = String(row[nameCol] || '').trim();
        if (nm && !extractRegNoFromScannedText(nm) && !nm.includes('@')) {
          name = nm;
        }
      }
      if (!name) {
        for (let c = 0; c < row.length; c++) {
          const cellVal = String(row[c] || '').trim();
          if (
            cellVal &&
            cellVal.length >= 2 &&
            !extractRegNoFromScannedText(cellVal) &&
            !cellVal.includes('@') &&
            !/^\d+$/.test(cellVal) &&
            /[a-zA-Z]{2,}/.test(cellVal)
          ) {
            name = cellVal;
            break;
          }
        }
      }

      if (!studentsMap[regNo]) {
        const entry = {
          regNo,
          name: name || 'VIT Student',
          email: email || ''
        };
        studentsMap[regNo] = entry;
        studentsList.push(entry);
      }
    }
  }

  if (studentsList.length === 0) {
    throw new Error('No valid 9-character VIT registration numbers found in the uploaded Excel file.');
  }

  return {
    students: studentsList,
    studentsMap,
    totalParsed: studentsList.length,
    filename: file.name
  };
}

/**
 * Synchronously read cached event roster from LocalStorage
 */
export function getEventRosterSync(eventId) {
  if (!eventId) return null;
  try {
    const raw = localStorage.getItem(`${ROSTER_CACHE_PREFIX}${eventId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.studentsMap) return parsed;
    }
  } catch (e) {
    console.warn('LocalStorage roster read error:', e);
  }
  return null;
}

/**
 * Save registered student roster for an event to LocalStorage & Cloud Firestore
 */
export async function saveEventRoster(eventId, students = [], filename = 'Registered_Students.xlsx') {
  if (!eventId) throw new Error('Event ID is required to save roster.');

  const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/roster`, {
    method: 'PUT',
    body: { students, filename }
  });
  const payload = res?.roster;
  if (payload) {
    try {
      localStorage.setItem(`${ROSTER_CACHE_PREFIX}${eventId}`, JSON.stringify(payload));
    } catch (e) {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smart_att_roster_updated', {
        detail: { eventId, roster: payload }
      }));
    }
  }
  return payload;
}

/**
 * Fetch registered student roster for an event via authorized backend API
 */
export async function getEventRoster(eventId) {
  if (!eventId) return null;
  const localRoster = getEventRosterSync(eventId);

  try {
    const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/attendance`);
    if (res && 'roster' in res) {
      if (res.roster) {
        try {
          localStorage.setItem(`${ROSTER_CACHE_PREFIX}${eventId}`, JSON.stringify(res.roster));
        } catch (e) {}
      } else {
        try {
          localStorage.removeItem(`${ROSTER_CACHE_PREFIX}${eventId}`);
        } catch (e) {}
      }
      return res.roster;
    }
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) throw err;
    console.warn('API roster fetch warning:', err.message);
  }

  return localRoster;
}

/**
 * Subscription to an event's registered student roster
 */
export function subscribeToEventRoster(eventId, callback) {
  if (!eventId || typeof callback !== 'function') return () => {};

  callback(getEventRosterSync(eventId));

  getEventRoster(eventId)
    .then((r) => callback(r))
    .catch(() => {});

  const handleLocal = (e) => {
    if (!e.detail || e.detail.eventId === eventId) {
      callback(getEventRosterSync(eventId));
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('smart_att_roster_updated', handleLocal);
    window.addEventListener('storage', handleLocal);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('smart_att_roster_updated', handleLocal);
      window.removeEventListener('storage', handleLocal);
    }
  };
}

/**
 * Remove a single student from an event's uploaded participant roster
 */
export async function removeStudentFromEventRoster(eventId, regNo) {
  if (!eventId || !regNo) return null;
  const cleanTarget = extractRegNoFromScannedText(regNo) || String(regNo).trim().toUpperCase();

  let current = getEventRosterSync(eventId);
  if (!current) {
    current = await getEventRoster(eventId);
  }
  if (!current) return null;

  const currentList = Array.isArray(current.students)
    ? current.students
    : Object.values(current.studentsMap || {});

  const remaining = currentList.filter((s) => {
    const code = extractRegNoFromScannedText(s.regNo || s.registrationNumber) || String(s.regNo || '').trim().toUpperCase();
    return code !== cleanTarget;
  });

  if (remaining.length === 0) {
    await clearEventRoster(eventId);
    return null;
  }

  return saveEventRoster(eventId, remaining, current.filename || 'Registered_Students.xlsx');
}

/**
 * Toggle Onspot Mode for an event while preserving any previously stored Excel roster.
 */
export async function setEventOnspotMode(eventId, onspotMode) {
  if (!eventId) throw new Error('Event ID is required.');

  const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/onspot`, {
    method: 'PATCH',
    body: { onspotMode: Boolean(onspotMode) }
  });
  const payload = res?.roster;
  if (payload) {
    try {
      localStorage.setItem(`${ROSTER_CACHE_PREFIX}${eventId}`, JSON.stringify(payload));
    } catch (e) {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smart_att_roster_updated', {
        detail: { eventId, roster: payload }
      }));
    }
  }
  return payload;
}

/**
 * Clear an event's uploaded participant roster (preserving Onspot setting if enabled)
 */
export async function clearEventRoster(eventId) {
  if (!eventId) return;

  const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/roster`, {
    method: 'DELETE'
  });
  const rosterAfter = res?.roster || null;

  try {
    if (rosterAfter) {
      localStorage.setItem(`${ROSTER_CACHE_PREFIX}${eventId}`, JSON.stringify(rosterAfter));
    } else {
      localStorage.removeItem(`${ROSTER_CACHE_PREFIX}${eventId}`);
    }
  } catch (e) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_roster_updated', {
      detail: { eventId, roster: rosterAfter }
    }));
  }
}

/**
 * Fetch summary of all scanned attendance records & uploaded rosters across authorized events
 */
export async function getAllScannedAttendanceSummary() {
  const attendanceByEvent = {};
  const rostersByEvent = {};

  try {
    const eventsRes = await apiRequest('/api/scanner/events');
    const events = Array.isArray(eventsRes?.events) ? eventsRes.events : [];
    await Promise.all(
      events.map(async (ev) => {
        try {
          const detail = await apiRequest(`/api/scanner/events/${encodeURIComponent(ev.id)}/attendance`);
          if (Array.isArray(detail?.records) && detail.records.length > 0) {
            attendanceByEvent[ev.id] = detail.records;
            try {
              localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${ev.id}`, JSON.stringify(detail.records));
            } catch (e) {}
          } else {
            try {
              localStorage.removeItem(`${ATTENDANCE_CACHE_PREFIX}${ev.id}`);
            } catch (e) {}
          }
          if (detail?.roster) {
            rostersByEvent[ev.id] = detail.roster;
            try {
              localStorage.setItem(`${ROSTER_CACHE_PREFIX}${ev.id}`, JSON.stringify(detail.roster));
            } catch (e) {}
          } else {
            try {
              localStorage.removeItem(`${ROSTER_CACHE_PREFIX}${ev.id}`);
            } catch (e) {}
          }
        } catch (err) {
          // Skip individual event on transient error
        }
      })
    );
  } catch (err) {
    console.warn('Summary fetch warning:', err.message);
  }

  return { attendanceByEvent, rostersByEvent };
}

/**
 * Compute Registered vs Attended / Onspot / Absent breakdown for an event
 */
export function computeEventAttendanceBreakdown(roster, attendanceRecords = []) {
  const rawRosterList = Array.isArray(roster?.students)
    ? roster.students
    : Object.values(roster?.studentsMap || {});

  const registeredMap = new Map();
  rawRosterList.forEach((stu) => {
    const regNo = extractRegNoFromScannedText(stu.regNo || stu.registrationNumber)
      || String(stu.regNo || stu.registrationNumber || '').trim().toUpperCase();
    if (!regNo || registeredMap.has(regNo)) return;
    registeredMap.set(regNo, {
      regNo,
      name: String(stu.name || 'VIT Student').trim(),
      email: String(stu.email || '').trim()
    });
  });

  const attendedMap = new Map();
  (attendanceRecords || []).forEach((rec) => {
    const regNo = extractRegNoFromScannedText(rec.regNo)
      || String(rec.regNo || '').trim().toUpperCase();
    if (!regNo || attendedMap.has(regNo)) return;
    attendedMap.set(regNo, {
      ...rec,
      regNo
    });
  });

  const registeredList = [];
  const registeredAttended = [];
  const registeredAbsent = [];

  registeredMap.forEach((stu, regNo) => {
    const scanRec = attendedMap.get(regNo);
    const attended = Boolean(scanRec);
    const enriched = {
      ...stu,
      attended,
      attendanceDate: scanRec?.attendanceDate || '',
      attendanceTime: scanRec?.attendanceTime || '',
      method: scanRec?.method || ''
    };
    registeredList.push(enriched);
    if (attended) {
      registeredAttended.push(enriched);
    } else {
      registeredAbsent.push(enriched);
    }
  });

  const onspotAttended = [];
  const manualEntries = [];
  attendedMap.forEach((rec, regNo) => {
    const isManual =
      Boolean(rec.is_manual_entry) ||
      Boolean(rec.isManualOverride) ||
      String(rec.source || rec.method || '').toLowerCase().includes('manual');

    if (isManual) {
      manualEntries.push({
        regNo,
        name: rec.studentName && rec.studentName !== 'VIT Student' ? rec.studentName : (registeredMap.get(regNo)?.name || 'VIT Student'),
        email: rec.studentEmail || registeredMap.get(regNo)?.email || '',
        attendanceDate: rec.attendanceDate || '',
        attendanceTime: rec.attendanceTime || '',
        method: rec.source || rec.method || 'Manual Entry',
        recordedBy: rec.scanned_by_name || rec.recordedBy || 'Coordinator',
        verificationStatus: rec.verification_status || 'Pending Verification',
        isManualOverride: Boolean(rec.isManualOverride)
      });
    }

    if (!registeredMap.has(regNo)) {
      onspotAttended.push({
        regNo,
        name: rec.studentName && rec.studentName !== 'VIT Student' ? rec.studentName : 'VIT Student (Onspot)',
        email: '',
        attendanceDate: rec.attendanceDate || '',
        attendanceTime: rec.attendanceTime || '',
        method: rec.method || 'Mobile Barcode Scanner',
        isManualOverride: Boolean(rec.isManualOverride)
      });
    }
  });

  return {
    registeredList,
    registeredAttended,
    onspotAttended,
    registeredAbsent,
    manualEntries,
    counts: {
      totalRegistered: registeredList.length,
      registeredAttended: registeredAttended.length,
      onspotAttended: onspotAttended.length,
      registeredAbsent: registeredAbsent.length,
      manualEntries: manualEntries.length,
      totalAttended: registeredAttended.length + onspotAttended.length
    }
  };
}

/**
 * Export full multi-sheet Excel breakdown report (Summary, Registered Attended, Onspot Attended, Not Attended, All Registered)
 */
export async function generateAttendanceBreakdownExcel(event, roster, attendanceRecords = []) {
  if (!event) throw new Error('No event specified for breakdown report.');

  const breakdown = computeEventAttendanceBreakdown(roster, attendanceRecords);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT-IST Smart Attendance Segregator';
  workbook.created = new Date();

  const firstDay = event.days?.[0] || {};
  const dateStr = firstDay.date || event.date || 'Scheduled';
  const venueStr = firstDay.venue || event.venue || 'Campus';
  const timeStr = firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : (event.time || 'Scheduled');

  // Sheet 1: Summary
  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.addRow([event.eventName || 'Event']).font = { name: 'Calibri', size: 13, bold: true };
  summarySheet.addRow([`Date: ${dateStr} | Venue: ${venueStr} | Time: ${timeStr}`]);
  summarySheet.addRow([]);
  const sumHdr = summarySheet.addRow(['Category', 'Count']);
  sumHdr.font = { name: 'Calibri', size: 11, bold: true };
  summarySheet.addRow(['Total Registered Students', breakdown.counts.totalRegistered]);
  summarySheet.addRow(['Registered & Attended', breakdown.counts.registeredAttended]);
  summarySheet.addRow(['Onspot Attended (Not in Excel)', breakdown.counts.onspotAttended]);
  summarySheet.addRow(["Registered - Didn't Attend", breakdown.counts.registeredAbsent]);
  summarySheet.addRow(['Manual Entries (Pending Verification)', breakdown.counts.manualEntries]);
  summarySheet.addRow(['Total Attended (Overall)', breakdown.counts.totalAttended]);
  summarySheet.getColumn(1).width = 36;
  summarySheet.getColumn(2).width = 14;

  const appendListSheet = (title, rows, includeScanCols = true, includeStatusCol = false) => {
    const ws = workbook.addWorksheet(title);
    const headers = ['#', 'Registration Number', 'Student Name', 'Email ID'];
    if (includeStatusCol) headers.push('Status');
    if (includeScanCols) headers.push('Date', 'Time');

    const hdrRow = ws.addRow(headers);
    hdrRow.font = { name: 'Calibri', size: 11, bold: true };

    rows.forEach((stu, i) => {
      const vals = [i + 1, stu.regNo || '', stu.name || '', stu.email || ''];
      if (includeStatusCol) vals.push(stu.attended ? 'Attended' : 'Not Attended');
      if (includeScanCols) vals.push(stu.attendanceDate || '', stu.attendanceTime || '');
      ws.addRow(vals);
    });

    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 20;
    ws.getColumn(3).width = 30;
    ws.getColumn(4).width = 32;
    if (includeStatusCol || includeScanCols) {
      ws.getColumn(5).width = 16;
      ws.getColumn(6).width = 16;
      ws.getColumn(7).width = 16;
    }
  };

  appendListSheet('Registered Attended', breakdown.registeredAttended, true, false);
  appendListSheet('Onspot Attended', breakdown.onspotAttended, true, false);
  appendListSheet('Not Attended', breakdown.registeredAbsent, false, false);
  appendListSheet('All Registered', breakdown.registeredList, true, true);
  if (breakdown.manualEntries.length > 0) {
    const manualSheet = workbook.addWorksheet('Manual Entries (Verify)');
    manualSheet.addRow(['#', 'Registration Number', 'Student Name', 'Entry Method', 'Verification Status', 'Entered By', 'Date', 'Time']).font = {
      name: 'Calibri',
      size: 11,
      bold: true
    };
    breakdown.manualEntries.forEach((stu, idx) => {
      manualSheet.addRow([
        idx + 1,
        stu.regNo || '',
        stu.name || '',
        stu.method || 'Manual Entry',
        stu.verificationStatus || 'Pending Verification',
        stu.recordedBy || '',
        stu.attendanceDate || '',
        stu.attendanceTime || ''
      ]);
    });
    manualSheet.getColumn(1).width = 6;
    manualSheet.getColumn(2).width = 20;
    manualSheet.getColumn(3).width = 28;
    manualSheet.getColumn(4).width = 22;
    manualSheet.getColumn(5).width = 22;
    manualSheet.getColumn(6).width = 24;
    manualSheet.getColumn(7).width = 14;
    manualSheet.getColumn(8).width = 14;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const cleanName = (event.eventName || 'Event').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDate = (dateStr || 'Report').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${cleanName}_${safeDate}_Breakdown.xlsx`;

  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);

  return fileName;
}

// --------------------------------------------------------------------------
// RAW EXCEL ATTENDANCE UPLOAD (ADMIN PANEL) & IIC 2026-27 MEMBER STATUS MAPPING
// --------------------------------------------------------------------------

function normalizeMemberReg(val) {
  return String(val || '').trim().toUpperCase().replace(/\//g, '');
}

/**
 * Parse any raw attendance Excel / CSV sheet and extract all unique VIT registration numbers.
 * Handles messy sheets, multiple tabs, single columns, or formatted tables without branch restrictions.
 */
export async function parseRawAttendanceExcel(file) {
  if (!file) throw new Error('No file selected.');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const foundRegs = [];
  const seen = new Set();

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      for (const cell of row) {
        if (cell === null || cell === undefined) continue;
        const text = normalizeMemberReg(cell);
        const matches = text.match(/\b\d{2}[A-Z]{2,3}\d{3,4}\b/g);
        if (matches) {
          for (const reg of matches) {
            if (!seen.has(reg)) {
              seen.add(reg);
              foundRegs.push(reg);
            }
          }
        }
      }
    }
  }

  if (foundRegs.length === 0) {
    throw new Error('No valid student Registration Numbers (e.g. 24MIS0319, 25BCE0625) found in this Excel file.');
  }

  return {
    filename: file.name,
    regNumbers: foundRegs,
    totalStudents: foundRegs.length
  };
}

export function getEventRawAttendanceSync(eventId) {
  if (!eventId) return null;
  try {
    const raw = localStorage.getItem(`${RAW_ATT_CACHE_PREFIX}${eventId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function getEventRawAttendance(eventId) {
  if (!eventId) return null;
  try {
    const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/raw-attendance`);
    const payload = res?.rawAttendance || null;
    try {
      if (payload) {
        localStorage.setItem(`${RAW_ATT_CACHE_PREFIX}${eventId}`, JSON.stringify(payload));
      } else {
        localStorage.removeItem(`${RAW_ATT_CACHE_PREFIX}${eventId}`);
      }
    } catch {}
    return payload;
  } catch {
    return getEventRawAttendanceSync(eventId);
  }
}

export async function saveEventRawAttendance(eventId, regNumbers = [], filename = 'Raw_Attendance.xlsx') {
  if (!eventId) throw new Error('Event ID is required.');
  const res = await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/raw-attendance`, {
    method: 'PUT',
    body: { regNumbers, filename }
  });
  const payload = res?.rawAttendance || null;
  try {
    if (payload) {
      localStorage.setItem(`${RAW_ATT_CACHE_PREFIX}${eventId}`, JSON.stringify(payload));
    }
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_raw_attendance_updated', { detail: { eventId, rawAttendance: payload } }));
  }
  return payload;
}

export async function clearEventRawAttendance(eventId) {
  if (!eventId) return null;
  await apiRequest(`/api/scanner/events/${encodeURIComponent(eventId)}/raw-attendance`, {
    method: 'DELETE'
  });
  try {
    localStorage.removeItem(`${RAW_ATT_CACHE_PREFIX}${eventId}`);
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_raw_attendance_updated', { detail: { eventId, rawAttendance: null } }));
  }
  return null;
}

export async function getAllRawAttendanceSummary() {
  try {
    const res = await apiRequest('/api/scanner/raw-attendance-summary');
    const byEvent = res?.rawAttendanceByEvent || {};
    try {
      Object.entries(byEvent).forEach(([evId, payload]) => {
        localStorage.setItem(`${RAW_ATT_CACHE_PREFIX}${evId}`, JSON.stringify(payload));
      });
    } catch {}
    return byEvent;
  } catch {
    return {};
  }
}

/**
 * Map IIC 2026-27 Members against System Scanned Attendance + Uploaded Raw Excel Attendance
 */
export function computeIICMemberStatus(attendanceRecords = [], rawAttendance = null) {
  const scannedMap = new Map();
  (attendanceRecords || []).forEach((rec) => {
    const reg = normalizeMemberReg(rec.regNo || rec.reg_no || rec.student_id);
    if (!reg || scannedMap.has(reg)) return;
    scannedMap.set(reg, rec);
  });

  const rawSet = new Set(
    (rawAttendance?.regNumbers || []).map((r) => normalizeMemberReg(r)).filter(Boolean)
  );

  // Deduplicate unique members while preserving team membership array for filtering
  const uniqueMap = new Map();
  const teamSet = new Set();

  (iicMembersList || []).forEach((m) => {
    const cleanReg = normalizeMemberReg(m.regNo);
    if (m.department) teamSet.add(m.department);

    // Handle shared duplicate ID rows carefully (if names differ, keep unique row key; otherwise merge teams)
    const existingByReg = uniqueMap.get(cleanReg);
    if (existingByReg && existingByReg.name.toLowerCase() === String(m.name || '').trim().toLowerCase()) {
      if (!existingByReg.departments.includes(m.department)) {
        existingByReg.departments.push(m.department);
      }
      return;
    }

    const rowKey = existingByReg ? `${cleanReg}__${m.department}_${m.srNo}` : cleanReg;
    const scanRec = scannedMap.get(cleanReg);
    const inRawExcel = rawSet.has(cleanReg);
    const attended = Boolean(scanRec || inRawExcel);

    let sourceLabel = '—';
    if (scanRec && inRawExcel) {
      sourceLabel = `System Scan (${scanRec.attendanceTime || 'Recorded'}) + Raw Excel`;
    } else if (scanRec) {
      sourceLabel = `System Scan • ${scanRec.attendanceDate || ''} ${scanRec.attendanceTime || ''}`.trim();
    } else if (inRawExcel) {
      sourceLabel = `Raw Excel (${rawAttendance?.filename || 'Uploaded'})`;
    }

    uniqueMap.set(rowKey, {
      id: rowKey,
      srNo: m.srNo,
      name: m.name,
      regNo: cleanReg,
      displayRegNo: m.rawRegNo || cleanReg,
      department: m.department,
      designation: m.designation || 'Member',
      departments: [m.department],
      attended,
      inSystemScan: Boolean(scanRec),
      inRawExcel,
      sourceLabel,
      scanTime: scanRec?.attendanceTime || '',
      scanDate: scanRec?.attendanceDate || ''
    });
  });

  const allMembers = Array.from(uniqueMap.values());
  const attended = allMembers.filter((m) => m.attended);
  const notAttended = allMembers.filter((m) => !m.attended);

  return {
    teams: Array.from(teamSet),
    allMembers,
    attended,
    notAttended,
    counts: {
      totalMembers: allMembers.length,
      attended: attended.length,
      notAttended: notAttended.length,
      systemScannedTotal: scannedMap.size,
      rawExcelTotal: rawSet.size
    }
  };
}

/**
 * Download IIC 2026-27 Member Status Report (.xlsx)
 */
export async function generateIICMemberStatusExcel(event, statusData, rawAttendance = null) {
  if (!statusData) throw new Error('No IIC member status data available.');

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT-IST Smart Attendance Segregator';
  workbook.created = new Date();

  const firstDay = event?.days?.[0] || {};
  const dateStr = firstDay.date || event?.date || 'Scheduled';
  const venueStr = firstDay.venue || event?.venue || 'Campus';

  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.addRow([`${event?.eventName || 'Event'} — IIC 2026-27 Member Status`]).font = {
    name: 'Calibri',
    size: 13,
    bold: true
  };
  summarySheet.addRow([`Date: ${dateStr} | Venue: ${venueStr}`]);
  summarySheet.addRow([
    `Sources Checked: System Scans (${statusData.counts.systemScannedTotal})${
      rawAttendance?.totalStudents ? ` + Raw Excel "${rawAttendance.filename}" (${rawAttendance.totalStudents})` : ''
    }`
  ]);
  summarySheet.addRow([]);
  const hdr = summarySheet.addRow(['Metric', 'Count']);
  hdr.font = { name: 'Calibri', size: 11, bold: true };
  summarySheet.addRow(['Total IIC Members (2026-27)', statusData.counts.totalMembers]);
  summarySheet.addRow(['Attended', statusData.counts.attended]);
  summarySheet.addRow(["Didn't Attend", statusData.counts.notAttended]);
  summarySheet.getColumn(1).width = 34;
  summarySheet.getColumn(2).width = 16;

  const appendMembersSheet = (title, rows) => {
    const ws = workbook.addWorksheet(title);
    const headerRow = ws.addRow(['#', 'Name', 'Registration Number', 'Domain', 'Designation', 'Status', 'Attendance Source']);
    headerRow.font = { name: 'Calibri', size: 11, bold: true };
    rows.forEach((m, idx) => {
      ws.addRow([
        idx + 1,
        m.name || '',
        m.displayRegNo || m.regNo || '',
        (m.departments || [m.department]).join(', '),
        m.designation || 'Member',
        m.attended ? 'Attended' : "Didn't Attend",
        m.sourceLabel || '—'
      ]);
    });
    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 30;
    ws.getColumn(3).width = 20;
    ws.getColumn(4).width = 24;
    ws.getColumn(5).width = 26;
    ws.getColumn(6).width = 16;
    ws.getColumn(7).width = 34;
  };

  appendMembersSheet('Attended IIC Members', statusData.attended);
  appendMembersSheet("Didn't Attend", statusData.notAttended);
  appendMembersSheet('All IIC Members', statusData.allMembers);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const cleanName = (event?.eventName || 'Event').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${cleanName}_IIC_Member_Status.xlsx`;
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);

  return fileName;
}

/**
 * Return the full canonical IIC 2026-27 Members directory + domain summary counts
 */
export function getIICMembersDirectory() {
  const members = (iicMembersList || []).map((m, idx) => ({
    id: `${m.department}_${m.srNo}_${m.regNo}_${idx}`,
    srNo: m.srNo,
    name: m.name,
    regNo: normalizeMemberReg(m.regNo),
    displayRegNo: m.rawRegNo || normalizeMemberReg(m.regNo),
    department: m.department,
    designation: m.designation || 'Member'
  }));

  const domains = [];
  const domainCounts = {};
  members.forEach((m) => {
    if (!domainCounts[m.department]) {
      domains.push(m.department);
      domainCounts[m.department] = 0;
    }
    domainCounts[m.department]++;
  });

  return {
    members,
    domains,
    domainCounts,
    totalMembers: members.length
  };
}

/**
 * Download standalone IIC 2026-27 Members Directory (.xlsx)
 */
export async function generateIICMembersDirectoryExcel(selectedDomain = 'ALL') {
  const { members, domains } = getIICMembersDirectory();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT-IST Smart Attendance Segregator';
  workbook.created = new Date();

  const filtered = selectedDomain === 'ALL'
    ? members
    : members.filter((m) => m.department === selectedDomain);

  const ws = workbook.addWorksheet(selectedDomain === 'ALL' ? 'All IIC Members' : selectedDomain.slice(0, 31));
  const hdr = ws.addRow(['Sr. No.', 'Name', 'Register Number', 'Domain', 'Designation']);
  hdr.font = { name: 'Calibri', size: 11, bold: true };

  filtered.forEach((m, idx) => {
    ws.addRow([idx + 1, m.name, m.displayRegNo, m.department, m.designation]);
  });
  ws.getColumn(1).width = 8;
  ws.getColumn(2).width = 30;
  ws.getColumn(3).width = 18;
  ws.getColumn(4).width = 24;
  ws.getColumn(5).width = 28;

  if (selectedDomain === 'ALL') {
    domains.forEach((dom) => {
      const domSheet = workbook.addWorksheet(dom.slice(0, 31));
      const domHdr = domSheet.addRow(['Sr. No.', 'Name', 'Register Number', 'Designation']);
      domHdr.font = { name: 'Calibri', size: 11, bold: true };
      members
        .filter((m) => m.department === dom)
        .forEach((m) => domSheet.addRow([m.srNo, m.name, m.displayRegNo, m.designation]));
      domSheet.getColumn(1).width = 8;
      domSheet.getColumn(2).width = 30;
      domSheet.getColumn(3).width = 18;
      domSheet.getColumn(4).width = 28;
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const fileName = selectedDomain === 'ALL'
    ? 'IIC_2026_27_Members_Directory.xlsx'
    : `IIC_2026_27_${selectedDomain.replace(/[^a-zA-Z0-9]+/g, '_')}.xlsx`;

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
  return fileName;
}
