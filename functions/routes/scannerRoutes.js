/**
 * Strict Event-Scoped Scanner Routes & High-Concurrency Scan Engine
 * - Enforces event_assignments authorization (returns 403 Forbidden for unassigned events)
 * - Transactional duplicate protection on composite key `(event_id, student_id/reg_no)`
 * - Explicitly flags unknown/unlisted IDs without silently dropping them
 * - Records `scanned_by`, `scanned_at`, `session`, and `source` on every scan
 */

const express = require('express');
const { getDb } = require('../db/firebaseAdmin');
const {
  normalizeRegNo,
  isValidVitRegNo,
  extractRegNoFromText
} = require('../auth/password');
const { requireAuth, requireAdmin, requireEventAccess } = require('../auth/middleware');
const defaultSchoolsConfig = require('../config/schools.json');

const router = express.Router();

function resolveSchool(regNo) {
  const clean = normalizeRegNo(regNo);
  if (!/^\d{2}[A-Z]{3}\d{4}$/.test(clean)) return 'VIT';
  const branch = clean.substring(2, 5);
  for (const [school, branches] of Object.entries(defaultSchoolsConfig)) {
    if (Array.isArray(branches) && branches.includes(branch)) return school;
  }
  return 'VIT';
}

function formatDateTimeParts(dateObj) {
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const yyyy = dateObj.getFullYear();
  let hours = dateObj.getHours();
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  return {
    attendanceDate: `${dd}-${mm}-${yyyy}`,
    attendanceTime: `${hh}:${minutes} ${ampm}`
  };
}

/**
 * Atomically process a single student scan inside Firestore transaction
 */
async function processSingleScan(db, { eventId, eventData, reqUser, body }) {
  const rawReg = body?.regNo || body?.reg_no || body?.student_id;
  const cleanRegNo = extractRegNoFromText(rawReg) || normalizeRegNo(rawReg);

  if (!cleanRegNo || !isValidVitRegNo(cleanRegNo)) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: `Invalid registration number "${rawReg || ''}". Must be a 9-character VIT ID (e.g. 24MIS0319).`
      }
    };
  }

  const bypassRosterCheck = Boolean(body?.bypassRosterCheck);
  const source = String(body?.source || body?.method || 'Mobile Barcode Scanner').trim();
  const isManualEntry =
    Boolean(body?.isManualEntry) ||
    bypassRosterCheck ||
    source.toLowerCase().includes('manual');
  const verificationStatus = isManualEntry ? 'Pending Verification' : 'Verified Scan';
  const sessionLabel = String(
    body?.session ||
      (eventData?.days?.[0]?.startTime
        ? `${eventData.days[0].startTime} - ${eventData.days[0].endTime || ''}`.trim()
        : 'Main Session')
  ).trim();
  const clientScanId = body?.client_scan_id ? String(body.client_scan_id) : null;

  // Lookup optional event roster + master student directory
  const [rosterSnap, dirSnap] = await Promise.all([
    db.collection('event_rosters').doc(eventId).get(),
    db.collection('students_directory').doc(cleanRegNo).get()
  ]);

  const rosterData = rosterSnap.exists ? rosterSnap.data() : null;
  const isOnspotMode = Boolean(rosterData?.onspotMode);
  const rosterMap = rosterData?.studentsMap || {};
  const hasRoster = Object.keys(rosterMap).length > 0;
  const rosterMatch = hasRoster ? rosterMap[cleanRegNo] || null : null;
  const dirMatch = dirSnap.exists ? dirSnap.data() : null;

  if (hasRoster && !isOnspotMode && !rosterMatch && !bypassRosterCheck) {
    return {
      statusCode: 200,
      body: {
        success: false,
        notRegistered: true,
        regNo: cleanRegNo,
        studentName: dirMatch?.name || '',
        message: `${dirMatch?.name ? `${dirMatch.name} (${cleanRegNo})` : cleanRegNo} is not registered in this event.`
      }
    };
  }

  const isUnknownStudent = !dirMatch && !rosterMatch;
  const branchCode = cleanRegNo.substring(2, 5);
  const resolvedSchool = dirMatch?.school || resolveSchool(cleanRegNo);
  const resolvedDepartment = dirMatch?.department || branchCode;
  const resolvedBatch = dirMatch?.batch || `20${cleanRegNo.substring(0, 2)}`;
  const resolvedName = rosterMatch?.name || dirMatch?.name || (isUnknownStudent ? 'Unknown / Unlisted Student' : 'VIT Student');
  const resolvedEmail = rosterMatch?.email || dirMatch?.email || '';

  const now = new Date();
  const { attendanceDate, attendanceTime } = formatDateTimeParts(now);
  const firstDay = eventData?.days?.[0] || {};
  const recordId = `${eventId}__${cleanRegNo}`;
  const docRef = db.collection('event_attendance_records').doc(recordId);

  const recordPayload = {
    id: recordId,
    event_id: eventId,
    eventId,
    event_name: eventData?.eventName || 'Event',
    eventName: eventData?.eventName || 'Event',
    eventDate: firstDay.date || eventData?.date || attendanceDate,
    eventVenue: firstDay.venue || eventData?.venue || 'Campus',
    eventTime: firstDay.startTime
      ? `${firstDay.startTime} - ${firstDay.endTime || ''}`
      : 'Scheduled',
    session: sessionLabel,
    student_id: cleanRegNo,
    reg_no: cleanRegNo,
    regNo: cleanRegNo,
    studentName: resolvedName,
    studentEmail: resolvedEmail,
    school: resolvedSchool,
    department: resolvedDepartment,
    batch: resolvedBatch,
    status: isUnknownStudent ? 'Unlisted' : 'Present',
    is_unknown_student: isUnknownStudent,
    source,
    method: source,
    is_manual_entry: isManualEntry,
    entry_type: isManualEntry ? 'Manual Entry' : 'ID Card Barcode',
    verification_status: verificationStatus,
    isManualOverride: Boolean(bypassRosterCheck),
    scanned_by_user_id: reqUser.id,
    scanned_by_email: reqUser.email,
    scanned_by_reg_no: reqUser.reg_no || '',
    scanned_by_name: reqUser.name || reqUser.email,
    recordedBy: reqUser.name || reqUser.email,
    scanned_at: now.toISOString(),
    scannedAt: now.toISOString(),
    attendanceDate,
    attendanceTime,
    client_scan_id: clientScanId
  };

  try {
    await db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(docRef);
      if (existingSnap.exists) {
        const err = new Error('ALREADY_CHECKED_IN');
        err.code = 'ALREADY_CHECKED_IN';
        err.existingRecord = existingSnap.data();
        throw err;
      }
      if (typeof tx.create === 'function') {
        tx.create(docRef, recordPayload);
      } else {
        tx.set(docRef, recordPayload);
      }
    });
  } catch (err) {
    if (err.code === 'ALREADY_CHECKED_IN' || err.code === 6 /* ALREADY_EXISTS */) {
      let existing = err.existingRecord;
      if (!existing) {
        const snap = await docRef.get();
        existing = snap.exists ? snap.data() : null;
      }
      return {
        statusCode: 409,
        body: {
          success: false,
          isDuplicate: true,
          duplicate: true,
          existingRecord: existing,
          message: `Already checked in: ${cleanRegNo} at ${existing?.attendanceTime || 'earlier today'}`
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
      is_unknown_student: isUnknownStudent,
      record: recordPayload,
      message: isUnknownStudent
        ? `Marked Unlisted ID: ${cleanRegNo} (flagged as unknown/unlisted)`
        : `Marked Present: ${cleanRegNo} (${resolvedName})`
    }
  };
}

/**
 * GET /api/scanner/events
 * Strictly scoped to events assigned to logged-in user (all events for admin).
 */
router.get('/events', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    let events = [];

    if (req.user.role === 'admin') {
      const evSnap = await db.collection('events').get();
      events = evSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else {
      const assignSnap = await db
        .collection('event_assignments')
        .where('user_id', '==', req.user.id)
        .get();
      const eventIds = [...new Set(assignSnap.docs.map((d) => d.data().event_id).filter(Boolean))];
      if (eventIds.length > 0) {
        const docs = await Promise.all(eventIds.map((id) => db.collection('events').doc(id).get()));
        events = docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() }));
      }
    }

    events.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    // Attach lightweight roster & scanned counts for assigned events only
    const enriched = await Promise.all(
      events.map(async (ev) => {
        const [rosterSnap, attSnap] = await Promise.all([
          db.collection('event_rosters').doc(ev.id).get(),
          db.collection('event_attendance_records').where('event_id', '==', ev.id).get()
        ]);
        const roster = rosterSnap.exists ? rosterSnap.data() : null;
        return {
          ...ev,
          rosterCount: roster?.totalStudents || 0,
          onspotMode: Boolean(roster?.onspotMode),
          scannedCount: attSnap.size
        };
      })
    );

    return res.json({ events: enriched });
  } catch (err) {
    console.error('GET /api/scanner/events error:', err);
    return res.status(500).json({ error: 'Failed to load assigned scanner events.' });
  }
});

/**
 * GET /api/scanner/events/:eventId/attendance
 */
router.get('/events/:eventId/attendance', requireAuth, requireEventAccess(), async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();

    const [eventSnap, attSnap, rosterSnap] = await Promise.all([
      db.collection('events').doc(eventId).get(),
      db.collection('event_attendance_records').where('event_id', '==', eventId).get(),
      db.collection('event_rosters').doc(eventId).get()
    ]);

    if (!eventSnap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const records = attSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));

    return res.json({
      event: { id: eventSnap.id, ...eventSnap.data() },
      roster: rosterSnap.exists ? rosterSnap.data() : null,
      records
    });
  } catch (err) {
    console.error('GET event attendance error:', err);
    return res.status(500).json({ error: 'Failed to load event attendance.' });
  }
});

/**
 * POST /api/scanner/events/:eventId/scan
 */
router.post('/events/:eventId/scan', requireAuth, requireEventAccess(), async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    const eventSnap = await db.collection('events').doc(eventId).get();
    if (!eventSnap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const result = await processSingleScan(db, {
      eventId,
      eventData: { id: eventSnap.id, ...eventSnap.data() },
      reqUser: req.user,
      body: req.body || {}
    });

    return res.status(result.statusCode).json(result.body);
  } catch (err) {
    console.error('POST scan error:', err);
    return res.status(500).json({ error: 'Failed to record student scan.' });
  }
});

/**
 * POST /api/scanner/events/:eventId/scan-batch
 * Supports offline retry buffer & burst check-ins
 */
router.post('/events/:eventId/scan-batch', requireAuth, requireEventAccess(), async (req, res) => {
  try {
    const { eventId } = req.params;
    const scans = Array.isArray(req.body?.scans) ? req.body.scans : [];
    if (scans.length === 0) {
      return res.status(400).json({ error: 'scans array is required.' });
    }
    if (scans.length > 100) {
      return res.status(400).json({ error: 'Maximum 100 scans per batch request.' });
    }

    const db = getDb();
    const eventSnap = await db.collection('events').doc(eventId).get();
    if (!eventSnap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const eventData = { id: eventSnap.id, ...eventSnap.data() };
    const results = [];
    for (const item of scans) {
      const outcome = await processSingleScan(db, {
        eventId,
        eventData,
        reqUser: req.user,
        body: item
      });
      results.push({
        client_scan_id: item.client_scan_id || null,
        regNo: item.regNo || item.reg_no,
        statusCode: outcome.statusCode,
        ...outcome.body
      });
    }

    return res.json({ success: true, results });
  } catch (err) {
    console.error('POST scan-batch error:', err);
    return res.status(500).json({ error: 'Failed to process batch scans.' });
  }
});

/**
 * DELETE /api/scanner/events/:eventId/attendance/:recordId
 */
router.delete('/events/:eventId/attendance/:recordId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId, recordId } = req.params;
    const db = getDb();
    const ref = db.collection('event_attendance_records').doc(recordId);
    const snap = await ref.get();
    if (snap.exists && (snap.data().event_id || snap.data().eventId) !== eventId) {
      return res.status(403).json({ error: 'Forbidden: Record does not belong to this event.' });
    }
    await ref.delete();
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE attendance record error:', err);
    return res.status(500).json({ error: 'Failed to delete attendance record.' });
  }
});

/**
 * Roster & Onspot controls (event-scoped)
 */
router.put('/events/:eventId/roster', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const students = Array.isArray(req.body?.students) ? req.body.students : [];
    const filename = String(req.body?.filename || 'Registered_Students.xlsx');

    const studentsMap = {};
    const cleanStudents = [];
    for (const s of students) {
      const cleanReg = extractRegNoFromText(s.regNo || s.reg_no || s.registrationNumber);
      if (!cleanReg || studentsMap[cleanReg]) continue;
      const entry = {
        regNo: cleanReg,
        name: String(s.name || 'VIT Student').trim(),
        email: String(s.email || '').trim()
      };
      studentsMap[cleanReg] = entry;
      cleanStudents.push(entry);
    }

    const db = getDb();
    const existingSnap = await db.collection('event_rosters').doc(eventId).get();
    const existing = existingSnap.exists ? existingSnap.data() : null;

    const payload = {
      eventId,
      filename,
      totalStudents: cleanStudents.length,
      students: cleanStudents,
      studentsMap,
      onspotMode: Boolean(existing?.onspotMode),
      updatedAt: new Date().toISOString()
    };

    await db.collection('event_rosters').doc(eventId).set(payload);
    return res.json({ roster: payload });
  } catch (err) {
    console.error('PUT roster error:', err);
    return res.status(500).json({ error: 'Failed to save event roster.' });
  }
});

router.patch('/events/:eventId/onspot', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const onspotMode = Boolean(req.body?.onspotMode);
    const db = getDb();
    const ref = db.collection('event_rosters').doc(eventId);
    const snap = await ref.get();
    const existing = snap.exists ? snap.data() : {};

    const payload = {
      eventId,
      filename: existing?.filename || '',
      totalStudents: existing?.totalStudents || 0,
      students: existing?.students || [],
      studentsMap: existing?.studentsMap || {},
      onspotMode,
      updatedAt: new Date().toISOString()
    };

    await ref.set(payload, { merge: true });
    return res.json({ roster: payload });
  } catch (err) {
    console.error('PATCH onspot error:', err);
    return res.status(500).json({ error: 'Failed to toggle Onspot mode.' });
  }
});

router.delete('/events/:eventId/roster', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    const ref = db.collection('event_rosters').doc(eventId);
    const snap = await ref.get();
    if (snap.exists && snap.data()?.onspotMode) {
      const payload = {
        eventId,
        filename: '',
        totalStudents: 0,
        students: [],
        studentsMap: {},
        onspotMode: true,
        updatedAt: new Date().toISOString()
      };
      await ref.set(payload);
      return res.json({ roster: payload });
    }
    await ref.delete();
    return res.json({ roster: null });
  } catch (err) {
    console.error('DELETE roster error:', err);
    return res.status(500).json({ error: 'Failed to delete event roster.' });
  }
});

router.get('/raw-attendance-summary', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const snap = await db.collection('event_raw_attendance').get();
    const byEvent = {};
    snap.docs.forEach((d) => {
      byEvent[d.id] = { id: d.id, ...d.data() };
    });
    return res.json({ rawAttendanceByEvent: byEvent });
  } catch (err) {
    console.error('GET raw-attendance-summary error:', err);
    return res.status(500).json({ error: 'Failed to load raw attendance summary.' });
  }
});

router.get('/events/:eventId/raw-attendance', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    const snap = await db.collection('event_raw_attendance').doc(eventId).get();
    return res.json({ rawAttendance: snap.exists ? { id: snap.id, ...snap.data() } : null });
  } catch (err) {
    console.error('GET raw-attendance error:', err);
    return res.status(500).json({ error: 'Failed to load raw attendance.' });
  }
});

router.put('/events/:eventId/raw-attendance', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const regNumbers = Array.isArray(req.body?.regNumbers) ? req.body.regNumbers : [];
    const filename = String(req.body?.filename || 'Raw_Attendance.xlsx');
    const cleanRegs = [];
    const seen = new Set();
    for (const raw of regNumbers) {
      const cleaned = String(raw || '').trim().toUpperCase().replace(/\//g, '');
      const reg = extractRegNoFromText(cleaned) || (/^\d{2}[A-Z]{2,3}\d{3,4}$/.test(cleaned) ? cleaned : null);
      if (!reg || seen.has(reg)) continue;
      seen.add(reg);
      cleanRegs.push(reg);
    }

    const db = getDb();
    const payload = {
      eventId,
      filename,
      regNumbers: cleanRegs,
      totalStudents: cleanRegs.length,
      uploadedBy: req.user.email,
      updatedAt: new Date().toISOString()
    };
    await db.collection('event_raw_attendance').doc(eventId).set(payload);
    return res.json({ rawAttendance: payload });
  } catch (err) {
    console.error('PUT raw-attendance error:', err);
    return res.status(500).json({ error: 'Failed to save raw attendance.' });
  }
});

router.delete('/events/:eventId/raw-attendance', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    await db.collection('event_raw_attendance').doc(eventId).delete();
    return res.json({ rawAttendance: null });
  } catch (err) {
    console.error('DELETE raw-attendance error:', err);
    return res.status(500).json({ error: 'Failed to delete raw attendance.' });
  }
});

module.exports = router;
module.exports.processSingleScan = processSingleScan;
