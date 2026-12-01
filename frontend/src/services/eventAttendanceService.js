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
import { getDb } from '../firebase/firebaseConfig';
import { getSchoolMappings } from './dataService';
import defaultSchoolsConfig from '../config/schools.json';

const ATTENDANCE_CACHE_PREFIX = 'smart_att_event_attendance_';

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
 * Fetch all attendance records for a specific event from Firestore & LocalStorage
 */
export async function getEventAttendance(eventId) {
  if (!eventId) return [];
  const localList = getEventAttendanceSync(eventId);

  const db = getDb();
  if (db) {
    try {
      const q = query(
        collection(db, 'event_attendance_records'),
        where('eventId', '==', eventId)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const remoteList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        remoteList.sort((a, b) => new Date(b.scannedAt || 0) - new Date(a.scannedAt || 0));

        // Update local cache
        try {
          localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`, JSON.stringify(remoteList));
        } catch (e) {}

        return remoteList;
      }
    } catch (err) {
      console.warn('Firestore attendance fetch warning, using local cache:', err);
    }
  }

  return localList;
}

/**
 * Real-time subscriber for attendance updates of an active event
 */
export function subscribeToEventAttendance(eventId, callback) {
  if (!eventId || !callback || typeof callback !== 'function') return () => {};

  // 1. Emit current local cache immediately for 0ms delay
  const initial = getEventAttendanceSync(eventId);
  callback(initial);

  let unsubFirestore = null;
  const db = getDb();
  if (db) {
    try {
      const q = query(
        collection(db, 'event_attendance_records'),
        where('eventId', '==', eventId)
      );
      unsubFirestore = onSnapshot(q, (snap) => {
        const remoteList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        remoteList.sort((a, b) => new Date(b.scannedAt || 0) - new Date(a.scannedAt || 0));

        try {
          localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${eventId}`, JSON.stringify(remoteList));
        } catch (e) {}

        callback(remoteList);
      }, (err) => {
        console.warn('Attendance onSnapshot warning:', err);
      });
    } catch (err) {
      console.warn('Failed to attach attendance onSnapshot:', err);
    }
  }

  const handleLocalChange = (e) => {
    if (!e.detail || e.detail.eventId === eventId) {
      callback(getEventAttendanceSync(eventId));
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('smart_att_attendance_updated', handleLocalChange);
    window.addEventListener('storage', handleLocalChange);
  }

  return () => {
    if (unsubFirestore) {
      try { unsubFirestore(); } catch (e) {}
    }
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
  recordedBy = 'Event Coordinator'
}) {
  if (!event || !event.id) {
    throw new Error('No event selected. Please select an event before scanning.');
  }

  const cleanRegNo = extractRegNoFromScannedText(regNo);
  if (!cleanRegNo || !isValidVitRegNo(cleanRegNo)) {
    throw new Error(`Invalid registration number: "${regNo}". Must be a valid 9-character VIT ID (e.g. 24MIS0319).`);
  }

  const recordId = `${event.id}_${cleanRegNo}`;

  // 1. Check local cache for immediate 0ms duplicate detection
  const currentLocal = getEventAttendanceSync(event.id);
  const existingLocal = currentLocal.find(r => r.regNo === cleanRegNo || r.id === recordId);
  if (existingLocal) {
    return {
      success: false,
      isDuplicate: true,
      existingRecord: existingLocal,
      message: `Student ${cleanRegNo} is already marked present at ${existingLocal.attendanceTime || 'earlier today'}.`
    };
  }

  // 2. Build record immediately without blocking on slow network lookups
  const branchCode = cleanRegNo.substring(2, 5);
  const detectedSchool = resolveSchoolFromBranch(branchCode);
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hoursStr = String(hours).padStart(2, '0');
  const attendanceDate = `${day}-${month}-${year}`;
  const attendanceTime = `${hoursStr}:${minutes} ${ampm}`;

  const firstDay = event.days?.[0] || {};
  const eventVenue = firstDay.venue || event.venue || 'Campus';
  const eventDate = firstDay.date || event.date || attendanceDate;
  const eventTime = firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : 'Scheduled';

  const newRecord = {
    id: recordId,
    eventId: event.id,
    eventName: event.eventName || 'Event',
    eventDate,
    eventVenue,
    eventTime,
    regNo: cleanRegNo,
    studentName: 'VIT Student',
    studentEmail: '',
    school: detectedSchool,
    branch: branchCode,
    scannedAt: now.toISOString(),
    attendanceDate,
    attendanceTime,
    status: 'Present',
    method,
    recordedBy
  };

  // 3. Save to local storage immediately for 0ms UI update
  const updatedList = [newRecord, ...currentLocal.filter(r => r.id !== recordId)];
  try {
    localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${event.id}`, JSON.stringify(updatedList));
  } catch (e) {
    console.warn('LocalStorage save error:', e);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smart_att_attendance_updated', {
      detail: { eventId: event.id, record: newRecord }
    }));
  }

  // 4. Sync student info + save to Firestore in background without stalling next scan
  const db = getDb();
  if (db) {
    (async () => {
      try {
        const studentInfo = await lookupStudentByRegNo(cleanRegNo).catch(() => null);
        const docRef = doc(db, 'event_attendance_records', recordId);
        const existingDoc = await getDoc(docRef);
        if (!existingDoc.exists()) {
          const finalRecord = studentInfo
            ? { ...newRecord, studentName: studentInfo.name || 'VIT Student', studentEmail: studentInfo.email || '', school: studentInfo.school || detectedSchool }
            : newRecord;
          await setDoc(docRef, finalRecord);
        }
      } catch (err) {
        console.warn('Background Firestore attendance sync warning:', err);
      }
    })();
  }

  return {
    success: true,
    isDuplicate: false,
    record: newRecord,
    message: `Marked present: ${cleanRegNo}`
  };
}

/**
 * Delete an attendance record
 */
export async function deleteAttendanceRecord(recordId, eventId) {
  if (!recordId || !eventId) return;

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

  const db = getDb();
  if (db) {
    try {
      await deleteDoc(doc(db, 'event_attendance_records', recordId));
      console.log('✅ Attendance record deleted from Cloud Firestore:', recordId);
    } catch (err) {
      console.warn('Firestore attendance delete warning:', err);
    }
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
