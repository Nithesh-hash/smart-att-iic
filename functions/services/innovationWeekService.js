/**
 * Innovation Week 2027 — Core Backend Service Layer
 *
 * Strictly isolated under dedicated `iw2027_*` collections:
 * - iw2027_events
 * - iw2027_sessions
 * - iw2027_coordinators
 * - iw2027_attendance
 * - iw2027_scan_logs
 * - iw2027_processing_jobs
 * - iw2027_admin_settings
 *
 * Reuses existing Smart Attendance Segregator engine (parser.js, segregate.js,
 * excelWriter.js, summary.js) without altering regular portal collections.
 */

const ExcelJS = require('exceljs');
const archiver = require('archiver');
const {
  normalizeEmail,
  normalizeRegNo,
  isValidVitRegNo,
  extractRegNoFromText,
  hashPassword,
  verifyPassword
} = require('../auth/password');
const { buildBranchToSchoolMap } = require('../parser');
const { segregateAttendance } = require('../segregate');
const { generateSchoolWorkbook } = require('../excelWriter');
const { generateSummaryText } = require('../summary');

const COLLECTIONS = {
  EVENTS: 'iw2027_events',
  SESSIONS: 'iw2027_sessions',
  COORDINATORS: 'iw2027_coordinators',
  ATTENDANCE: 'iw2027_attendance',
  SCAN_LOGS: 'iw2027_scan_logs',
  JOBS: 'iw2027_processing_jobs',
  SETTINGS: 'iw2027_admin_settings'
};

function isValidVitStudentEmail(email) {
  return /^[a-z0-9._%+-]+@vitstudent\.ac\.in$/.test(normalizeEmail(email));
}

function sanitizeCell(val) {
  const s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function sanitizeCoordinator(docData) {
  if (!docData) return null;
  const {
    passwordHash: _ph,
    activationCodeHash: _ach,
    ...safe
  } = docData;
  return safe;
}

function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const raw = String(timeStr).trim().toUpperCase();
  const m24 = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const min = parseInt(m24[2], 10);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return h * 60 + min;
  }
  const m12 = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = m12[2] ? parseInt(m12[2], 10) : 0;
    const mod = m12[3].toUpperCase();
    if (mod === 'PM' && h < 12) h += 12;
    if (mod === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  }
  return null;
}

function sortSessionsChronologically(sessions = []) {
  return [...sessions].sort((a, b) => {
    const da = String(a.date || '9999-99-99');
    const db = String(b.date || '9999-99-99');
    if (da !== db) return da.localeCompare(db);
    const ta = parseTimeToMinutes(a.startTime) ?? 0;
    const tb = parseTimeToMinutes(b.startTime) ?? 0;
    if (ta !== tb) return ta - tb;
    return String(a.label || '').localeCompare(String(b.label || ''));
  });
}

function attachDayNumbersAndGroupEvents(events = [], sessions = []) {
  const sessionsByEvent = new Map();
  for (const s of sessions) {
    if (!sessionsByEvent.has(s.eventId)) sessionsByEvent.set(s.eventId, []);
    sessionsByEvent.get(s.eventId).push(s);
  }

  const allDates = Array.from(new Set(sessions.map((s) => s.date).filter(Boolean))).sort();
  const dateToDayNum = new Map(allDates.map((d, i) => [d, i + 1]));

  const enriched = events.map((ev) => {
    const evSessions = sortSessionsChronologically(sessionsByEvent.get(ev.id) || []).map((s) => ({
      ...s,
      dayNumber: s.date ? dateToDayNum.get(s.date) || 1 : 1
    }));
    const firstSession = evSessions[0] || {};
    return {
      ...ev,
      sessions: evSessions,
      primaryDate: firstSession.date || ev.primaryDate || '',
      primaryStartTime: firstSession.startTime || '',
      primaryEndTime: firstSession.endTime || '',
      primaryVenue: firstSession.venue || ev.venue || ''
    };
  });

  enriched.sort((a, b) => {
    const da = a.primaryDate || '9999-99-99';
    const db = b.primaryDate || '9999-99-99';
    if (da !== db) return da.localeCompare(db);
    const oa = Number(a.order);
    const ob = Number(b.order);
    if (!a.primaryDate && !b.primaryDate && Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) {
      return oa - ob;
    }
    const ta = parseTimeToMinutes(a.primaryStartTime) ?? 0;
    const tb = parseTimeToMinutes(b.primaryStartTime) ?? 0;
    if (ta !== tb) return ta - tb;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  return { events: enriched, dates: allDates };
}

/**
 * Checks whether scanning is allowed right now for a given event & session.
 * Server-side 5-point gate (used both before opening scanner UI and on every POST /scan).
 */
async function evaluateCoordinatorScanAuthorization(db, { coordinator, eventId, sessionId, nowDate = new Date() }) {
  if (!coordinator || coordinator.isActive !== true) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'COORDINATOR_REVOKED',
      message: 'Your coordinator access has been revoked or deactivated.'
    };
  }

  const isGlobalAdmin = Boolean(coordinator.isGlobalAdmin);
  const assignedIds = Array.isArray(coordinator.assignedEventIds) ? coordinator.assignedEventIds : [];
  if (!isGlobalAdmin && !assignedIds.includes(eventId)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'EVENT_NOT_ASSIGNED',
      message: 'Access denied: you are not assigned to this Innovation Week event.'
    };
  }

  const [evSnap, settingsSnap, sessSnap] = await Promise.all([
    db.collection(COLLECTIONS.EVENTS).doc(eventId).get(),
    db.collection(COLLECTIONS.SETTINGS).doc('global').get(),
    db.collection(COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get()
  ]);

  if (!evSnap.exists) {
    return {
      allowed: false,
      statusCode: 404,
      code: 'EVENT_NOT_FOUND',
      message: 'Innovation Week event not found.'
    };
  }

  const eventData = { id: evSnap.id, ...evSnap.data() };
  if (eventData.archived) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'EVENT_ARCHIVED',
      message: 'This event has been archived by the administrator.'
    };
  }

  const globalSettings = settingsSnap.exists ? settingsSnap.data() : {};
  const adminOverride = isGlobalAdmin || Boolean(eventData.adminScanningOverride) || Boolean(globalSettings.allowGlobalOverride);

  if (eventData.scanningEnabled === false && !adminOverride) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'SCANNING_DISABLED',
      message: 'Attendance scanning is currently disabled for this event by the administrator.'
    };
  }

  if (eventData.status === 'Completed' && !adminOverride) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'EVENT_COMPLETED',
      message: 'This event is marked as Completed. Scanning is closed unless an admin enables scanning override.'
    };
  }

  const eventSessions = sortSessionsChronologically(sessSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
  if (eventSessions.length === 0) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'NO_SESSIONS',
      message: 'No scheduled sessions exist for this event.'
    };
  }

  const targetSession = sessionId
    ? eventSessions.find((s) => s.id === sessionId)
    : eventSessions[0];

  if (!targetSession) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'INVALID_SESSION',
      message: 'Invalid session selected for this event.'
    };
  }

  if (targetSession.scanningEnabled === false && !adminOverride) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'SESSION_SCANNING_DISABLED',
      message: `Scanning is disabled for ${targetSession.label || 'this session'}.`
    };
  }

  // Validate session date & time window unless admin override is enabled
  if (!adminOverride && targetSession.date) {
    const bufferMins = Number(globalSettings.windowBufferMinutes ?? 15);
    const localDate = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    if (targetSession.date !== localDate) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'OUTSIDE_SESSION_DATE',
        message: `Scanning for "${targetSession.label || 'Session'}" is only permitted on ${targetSession.date} (unless an admin enables scanning override).`,
        event: eventData,
        session: targetSession
      };
    }

    const startMins = parseTimeToMinutes(targetSession.startTime);
    const endMins = parseTimeToMinutes(targetSession.endTime);
    if (startMins !== null && endMins !== null) {
      const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
      if (nowMins < startMins - bufferMins || nowMins > endMins + bufferMins) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'OUTSIDE_SESSION_WINDOW',
          message: `Scanning window (${targetSession.startTime} – ${targetSession.endTime}) is not currently active. Ask an admin to adjust session time or enable scanning override.`,
          event: eventData,
          session: targetSession
        };
      }
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    event: eventData,
    session: targetSession,
    adminOverride
  };
}

/**
 * Generates an initial random activation secret cleanly without using regNo.
 */
function generateActivationCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'IW27-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Records a single scan (valid, duplicate, or invalid) atomically against an authorized session.
 */
async function recordInnovationWeekScan(db, { coordinator, eventData, session, rawRegNo, studentName = '', source = 'Mobile Barcode Scanner', isManualEntry = false }) {
  const cleanRegNo = extractRegNoFromText(rawRegNo) || normalizeRegNo(rawRegNo);
  const now = new Date();
  const nowIso = now.toISOString();

  if (!cleanRegNo || !isValidVitRegNo(cleanRegNo)) {
    const logId = `iwlog_inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const invalidPayload = {
      id: logId,
      scanType: 'INVALID_ID',
      eventId: eventData.id,
      eventName: eventData.name,
      sessionId: session.id,
      sessionLabel: session.label || 'Main Session',
      sessionDate: session.date || '',
      rawInput: String(rawRegNo || '').slice(0, 64),
      reason: 'Not a valid 9-character VIT Registration Number.',
      coordinatorId: coordinator.id,
      coordinatorEmail: coordinator.email,
      coordinatorRegNo: coordinator.regNo,
      coordinatorName: coordinator.name || coordinator.email,
      timestamp: nowIso,
      serverTimestampMs: now.getTime()
    };
    await db.collection(COLLECTIONS.SCAN_LOGS).doc(logId).set(invalidPayload);
    return {
      statusCode: 400,
      body: {
        success: false,
        invalidId: true,
        log: invalidPayload,
        message: `Invalid VIT registration number "${rawRegNo || ''}".`
      }
    };
  }

  const { branchMap } = buildBranchToSchoolMap(null);
  const branchCode = cleanRegNo.substring(2, 5);
  const school = branchMap.get(branchCode) || 'UNKNOWN_SCHOOL';
  const batch = `20${cleanRegNo.substring(0, 2)}`;

  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  let hr = now.getHours();
  const min = String(now.getMinutes()).padStart(2, '0');
  const ampm = hr >= 12 ? 'PM' : 'AM';
  hr = hr % 12 || 12;
  const attendanceDate = `${dd}-${mm}-${yyyy}`;
  const attendanceTime = `${String(hr).padStart(2, '0')}:${min} ${ampm}`;

  // Atomic composite key: Event ID + Session ID + Registration Number
  const recordId = `${eventData.id}__${session.id}__${cleanRegNo}`;
  const docRef = db.collection(COLLECTIONS.ATTENDANCE).doc(recordId);

  const manualFlag = Boolean(isManualEntry) || String(source).toLowerCase().includes('manual');
  const payload = {
    id: recordId,
    eventId: eventData.id,
    eventName: eventData.name,
    sessionId: session.id,
    sessionLabel: session.label || 'Main Session',
    sessionDate: session.date || attendanceDate,
    startTime: session.startTime || '',
    endTime: session.endTime || '',
    venue: session.venue || eventData.venue || 'VIT Campus',
    regNo: cleanRegNo,
    studentName: String(studentName || '').trim(),
    school,
    department: branchCode,
    batch,
    status: 'Present',
    isManualEntry: manualFlag,
    source: String(source || 'Mobile Barcode Scanner'),
    coordinatorId: coordinator.id,
    coordinatorEmail: coordinator.email,
    coordinatorRegNo: coordinator.regNo,
    coordinatorName: coordinator.name || coordinator.email,
    attendanceDate,
    attendanceTime,
    timestamp: nowIso,
    serverTimestampMs: now.getTime()
  };

  try {
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(docRef);
      if (existing.exists) {
        const err = new Error('ALREADY_MARKED_PRESENT');
        err.code = 'ALREADY_MARKED_PRESENT';
        err.existingRecord = existing.data();
        throw err;
      }
      if (typeof tx.create === 'function') {
        tx.create(docRef, payload);
      } else {
        tx.set(docRef, payload);
      }
    });
  } catch (err) {
    if (err.code === 'ALREADY_MARKED_PRESENT' || err.code === 6) {
      let existing = err.existingRecord;
      if (!existing) {
        const snap = await docRef.get();
        existing = snap.exists ? snap.data() : null;
      }
      const dupLogId = `iwlog_dup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await db.collection(COLLECTIONS.SCAN_LOGS).doc(dupLogId).set({
        id: dupLogId,
        scanType: 'DUPLICATE',
        eventId: eventData.id,
        eventName: eventData.name,
        sessionId: session.id,
        sessionLabel: session.label || 'Main Session',
        sessionDate: session.date || '',
        regNo: cleanRegNo,
        reason: 'Already marked present for this event.',
        coordinatorId: coordinator.id,
        coordinatorEmail: coordinator.email,
        coordinatorRegNo: coordinator.regNo,
        coordinatorName: coordinator.name || coordinator.email,
        timestamp: nowIso,
        serverTimestampMs: now.getTime()
      });

      return {
        statusCode: 409,
        body: {
          success: false,
          isDuplicate: true,
          existingRecord: existing,
          message: 'Already marked present for this event.'
        }
      };
    }
    throw err;
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      isDuplicate: false,
      record: payload,
      message: `Marked Present: ${cleanRegNo}`
    }
  };
}

/**
 * Generates an Excel workbook buffer for a single Innovation Week event.
 */
async function buildSingleEventAttendanceWorkbook(db, eventId) {
  const [evSnap, sessSnap, attSnap] = await Promise.all([
    db.collection(COLLECTIONS.EVENTS).doc(eventId).get(),
    db.collection(COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get(),
    db.collection(COLLECTIONS.ATTENDANCE).where('eventId', '==', eventId).get()
  ]);

  if (!evSnap.exists) return null;
  const event = { id: evSnap.id, ...evSnap.data() };
  const sessions = sortSessionsChronologically(sessSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const records = attSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.serverTimestampMs || 0) - (b.serverTimestampMs || 0));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Innovation Week 2027 — VIT Smart Attendance Segregator';
  const ws = wb.addWorksheet('Attendance');

  ws.addRow([sanitizeCell(event.name)]);
  ws.getRow(1).font = { name: 'Calibri', size: 13, bold: true };
  ws.addRow([
    `Innovation Week 2027 | Sessions: ${sessions.length} | Total Scanned: ${records.length}`
  ]);

  const headerRow = ws.addRow([
    '#',
    'Registration Number',
    'Session',
    'Date',
    'Time Window',
    'Venue',
    'School',
    'Department',
    'Batch',
    'Source',
    'Coordinator Email',
    'Scanned At'
  ]);
  headerRow.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF190059' } };
  });

  records.forEach((r, idx) => {
    const sess = sessionMap.get(r.sessionId) || {};
    ws.addRow([
      idx + 1,
      sanitizeCell(r.regNo),
      sanitizeCell(r.sessionLabel || sess.label || 'Main Session'),
      sanitizeCell(r.sessionDate || sess.date || ''),
      sanitizeCell(r.startTime ? `${r.startTime} - ${r.endTime}` : (sess.startTime ? `${sess.startTime} - ${sess.endTime}` : '')),
      sanitizeCell(r.venue || sess.venue || ''),
      sanitizeCell(r.school),
      sanitizeCell(r.department),
      sanitizeCell(r.batch),
      sanitizeCell(r.source),
      sanitizeCell(r.coordinatorEmail),
      sanitizeCell(`${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim())
    ]);
  });

  ws.columns.forEach((col, idx) => {
    col.width = idx === 0 ? 6 : idx === 1 ? 22 : idx === 10 ? 28 : 18;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const safeName = String(event.name || eventId).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  return { buffer, filename: `IW2027_${safeName}.xlsx`, count: records.length, event };
}

/**
 * Reuses existing Smart Attendance Segregator engine (parser.js, segregate.js,
 * excelWriter.js, summary.js) across multiple selected Innovation Week 2027 events.
 * Does NOT deduplicate across unrelated events so participants appear legitimately in each event attended.
 */
async function executeBulkSegregationForEvents(db, { eventIds = [], processedBy = 'Admin' }) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) {
    throw new Error('Select at least one Innovation Week event to process.');
  }

  const { branchMap } = buildBranchToSchoolMap(null);
  const parsedEvents = [];
  let totalRawAttendanceRecords = 0;
  let totalValidRecords = 0;
  let totalInvalidRecords = 0;

  for (const eventId of eventIds) {
    const [evSnap, sessSnap, attSnap, logSnap] = await Promise.all([
      db.collection(COLLECTIONS.EVENTS).doc(eventId).get(),
      db.collection(COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get(),
      db.collection(COLLECTIONS.ATTENDANCE).where('eventId', '==', eventId).get(),
      db.collection(COLLECTIONS.SCAN_LOGS).where('eventId', '==', eventId).get()
    ]);

    if (!evSnap.exists) continue;
    const ev = { id: evSnap.id, ...evSnap.data() };
    const sessions = sortSessionsChronologically(sessSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
    const allAtt = attSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const invalidCountForEvent = logSnap.docs.filter((d) => d.data().scanType === 'INVALID_ID').length;
    totalInvalidRecords += invalidCountForEvent;

    const targetSessions = sessions.length > 0 ? sessions : [{
      id: 'default',
      label: 'Main Session',
      date: ev.primaryDate || '',
      startTime: '9:00 AM',
      endTime: '5:00 PM',
      venue: 'Campus'
    }];

    for (const sess of targetSessions) {
      const sessAtt = sessions.length > 0
        ? allAtt.filter((a) => a.sessionId === sess.id)
        : allAtt;
      totalRawAttendanceRecords += sessAtt.length;

      const uniqueRegs = new Set();
      const students = [];
      for (const rec of sessAtt) {
        const reg = normalizeRegNo(rec.regNo);
        if (!isValidVitRegNo(reg)) {
          totalInvalidRecords++;
          continue;
        }
        if (uniqueRegs.has(reg)) continue;
        uniqueRegs.add(reg);
        const branchCode = reg.substring(2, 5);
        const mappedSchool = branchMap.get(branchCode) || 'UNKNOWN_SCHOOL';
        students.push({ regNo: reg, branchCode, mappedSchool });
      }

      if (students.length === 0) continue;
      totalValidRecords += students.length;

      const displayEventName = sessions.length > 1
        ? `${ev.name} - ${sess.label || 'Session'}`
        : ev.name;
      const dateIso = sess.date || '';
      const formattedDate = dateIso
        ? require('../parser').normalizeDate(dateIso).formatted || dateIso
        : 'Unknown Date';
      const timeRaw = sess.startTime && sess.endTime
        ? `${sess.startTime} to ${sess.endTime}`
        : (sess.startTime || 'Not Specified');
      const timeNorm = require('../parser').normalizeTime(timeRaw);
      const sortedRegs = students.map((s) => s.regNo).sort();

      parsedEvents.push({
        id: `${ev.id}__${sess.id}`,
        filename: `IW2027_${ev.id}_${sess.id}.xlsx`,
        sheetName: 'Attendance',
        eventName: displayEventName,
        eventDate: formattedDate,
        dateIso,
        eventTime: timeNorm.formatted || timeRaw,
        startMinutes: timeNorm.startMinutes || 0,
        students,
        totalRowsFound: sessAtt.length,
        validRowsCount: students.length,
        duplicatesRemoved: 0,
        rowsSkipped: 0,
        unknownBranches: students.filter((s) => s.mappedSchool === 'UNKNOWN_SCHOOL').map((s) => s.branchCode),
        discrepancies: [],
        // Include event & session ID inside signature so different events are NEVER merged/dropped
        signature: `${ev.id}__${sess.id}__${displayEventName.toLowerCase()}__${sortedRegs.join(',')}`
      });
    }
  }

  if (parsedEvents.length === 0) {
    throw new Error('No valid attendance records exist for the selected Innovation Week events.');
  }

  // Run the existing Smart Attendance Segregator engine
  const segResult = segregateAttendance(parsedEvents, null);

  const zipFiles = [];
  for (const [schoolName, schoolData] of segResult.schoolsMap.entries()) {
    if (!schoolData.events || schoolData.events.length === 0 || schoolData.totalStudents === 0) continue;
    const buffer = await generateSchoolWorkbook(schoolName, schoolData.events);
    zipFiles.push({ name: `${schoolName.toUpperCase()}.xlsx`, buffer });
  }

  const summaryText = generateSummaryText(segResult);
  const zipFilename = segResult.zipFilename
    ? `iw2027_${segResult.zipFilename}`
    : `iw2027_all_schools_${new Date().toISOString().split('T')[0]}.zip`;

  const jobRecord = {
    id: `iwjob_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    selectedEventIds: eventIds,
    totalEventsSelected: eventIds.length,
    totalSessionsProcessed: parsedEvents.length,
    totalAttendanceRecords: totalRawAttendanceRecords,
    totalValidRecords,
    totalInvalidRecords,
    totalSchoolsIdentified: zipFiles.length,
    totalExcelFilesGenerated: zipFiles.length,
    schoolBreakdown: Object.fromEntries(segResult.schoolSummaryList.map((s) => [s.schoolName, s.totalStudents])),
    zipFilename,
    processedBy,
    processedAt: new Date().toISOString()
  };

  await db.collection(COLLECTIONS.JOBS).doc(jobRecord.id).set(jobRecord);

  const zipBuffer = await new Promise((resolve, reject) => {
    const chunks = [];
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('data', (c) => chunks.push(c));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);

    for (const f of zipFiles) {
      archive.append(f.buffer, { name: f.name });
    }
    archive.append(summaryText, { name: 'SEGREGATION_SUMMARY.txt' });
    archive.finalize();
  });

  return {
    zipBuffer,
    zipFilename,
    summary: jobRecord
  };
}

module.exports = {
  COLLECTIONS,
  isValidVitStudentEmail,
  sanitizeCoordinator,
  parseTimeToMinutes,
  sortSessionsChronologically,
  attachDayNumbersAndGroupEvents,
  evaluateCoordinatorScanAuthorization,
  generateActivationCode,
  recordInnovationWeekScan,
  buildSingleEventAttendanceWorkbook,
  executeBulkSegregationForEvents,
  hashPassword,
  verifyPassword,
  normalizeEmail,
  normalizeRegNo,
  isValidVitRegNo
};
