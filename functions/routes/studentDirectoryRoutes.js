/**
 * Live 5,000+ Student Directory & Involvement Portal Routes (Admin Only)
 * - Bulk import 5,000+ students in chunked WriteBatch operations (450/batch)
 * - Fast paginated + filtered search (reg_no, name, email, school, department, batch, event, status)
 * - Full involvement history per student (registered events, scans, timestamps, scanned_by coordinator)
 */

const express = require('express');
const { getDb } = require('../db/firebaseAdmin');
const { normalizeEmail, normalizeRegNo } = require('../auth/password');
const { requireAuth, requireAdmin } = require('../auth/middleware');
const defaultSchoolsConfig = require('../config/schools.json');

const router = express.Router();

// Short-lived directory + summary index cache to keep 5,000+ searches <50ms
let directoryCache = { expiresAt: 0, students: [] };
const DIR_CACHE_TTL_MS = 15 * 1000;

function invalidateDirectoryCache() {
  directoryCache = { expiresAt: 0, students: [] };
}

function inferSchoolFromRegNo(regNo) {
  const clean = normalizeRegNo(regNo);
  if (!/^\d{2}[A-Z]{3}\d{4}$/.test(clean)) return 'VIT';
  const branch = clean.substring(2, 5);
  for (const [sch, branches] of Object.entries(defaultSchoolsConfig)) {
    if (Array.isArray(branches) && branches.includes(branch)) return sch;
  }
  return 'VIT';
}

function inferBatchFromRegNo(regNo) {
  const clean = normalizeRegNo(regNo);
  return /^\d{2}/.test(clean) ? `20${clean.substring(0, 2)}` : '';
}

async function loadDirectoryCached(db) {
  const now = Date.now();
  if (directoryCache.expiresAt > now && directoryCache.students.length > 0) {
    return directoryCache.students;
  }
  const snap = await db.collection('students_directory').get();
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  list.sort((a, b) => (a.reg_no || '').localeCompare(b.reg_no || ''));
  directoryCache = { expiresAt: now + DIR_CACHE_TTL_MS, students: list };
  return list;
}

/**
 * POST /api/students/import (Admin only)
 * Bulk imports up to 10,000+ student records in chunked batches of 450.
 */
router.post('/import', requireAuth, requireAdmin, async (req, res) => {
  try {
    const rawStudents = Array.isArray(req.body?.students) ? req.body.students : [];
    if (rawStudents.length === 0) {
      return res.status(400).json({ error: 'students array is required for import.' });
    }

    const db = getDb();
    const now = new Date().toISOString();
    const deduped = new Map();

    for (const s of rawStudents) {
      const regNo = normalizeRegNo(s.reg_no || s.regNo || s.registrationNumber);
      if (!regNo || regNo.length < 4) continue;
      if (deduped.has(regNo)) continue;

      const dept = String(s.department || s.branch || (/^\d{2}[A-Z]{3}/.test(regNo) ? regNo.substring(2, 5) : '')).trim().toUpperCase();
      const school = String(s.school || inferSchoolFromRegNo(regNo)).trim();
      const batch = String(s.batch || inferBatchFromRegNo(regNo)).trim();

      deduped.set(regNo, {
        reg_no: regNo,
        student_id: regNo,
        name: String(s.name || 'VIT Student').trim(),
        email: normalizeEmail(s.email),
        school,
        department: dept,
        batch,
        created_at: s.created_at || now,
        updated_at: now
      });
    }

    const records = Array.from(deduped.values());
    const BATCH_LIMIT = 450;

    for (let i = 0; i < records.length; i += BATCH_LIMIT) {
      const slice = records.slice(i, i + BATCH_LIMIT);
      const batch = db.batch();
      for (const item of slice) {
        const ref = db.collection('students_directory').doc(item.reg_no);
        batch.set(ref, item, { merge: true });
      }
      await batch.commit();
    }

    invalidateDirectoryCache();

    return res.status(201).json({
      success: true,
      importedCount: records.length
    });
  } catch (err) {
    console.error('POST /api/students/import error:', err);
    return res.status(500).json({ error: 'Failed to import students.' });
  }
});

/**
 * GET /api/students/live (Admin only)
 * Paginated live directory of 5,000+ students with involvement metrics and search/event/status filters.
 */
router.get('/live', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const search = String(req.query.search || '').trim().toLowerCase();
    const eventFilter = String(req.query.eventId || '').trim();
    const statusFilter = String(req.query.status || 'all').trim(); // all | checked_in | registered_only | unlisted
    const schoolFilter = String(req.query.school || '').trim().toUpperCase();
    const batchFilter = String(req.query.batch || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(200, Math.max(10, parseInt(req.query.pageSize, 10) || 50));

    const [dirList, attSnap, rostersSnap, eventsSnap] = await Promise.all([
      loadDirectoryCached(db),
      eventFilter
        ? db.collection('event_attendance_records').where('event_id', '==', eventFilter).get()
        : db.collection('event_attendance_records').get(),
      eventFilter
        ? db.collection('event_rosters').doc(eventFilter).get().then((s) => (s.exists ? [s] : []))
        : db.collection('event_rosters').get().then((s) => s.docs),
      db.collection('events').get()
    ]);

    // Build involvement lookup maps keyed by normalized reg_no
    const scansByReg = new Map();
    const unlistedRegs = new Map();

    attSnap.docs.forEach((d) => {
      const r = d.data();
      const regNo = normalizeRegNo(r.reg_no || r.regNo);
      if (!regNo) return;
      if (!scansByReg.has(regNo)) scansByReg.set(regNo, []);
      scansByReg.get(regNo).push({
        event_id: r.event_id || r.eventId,
        event_name: r.event_name || r.eventName || 'Event',
        session: r.session || 'Main Session',
        status: r.status || 'Present',
        is_unknown_student: Boolean(r.is_unknown_student),
        scanned_at: r.scanned_at || r.scannedAt || '',
        scanned_by_name: r.scanned_by_name || r.recordedBy || '',
        scanned_by_email: r.scanned_by_email || '',
        scanned_by_reg_no: r.scanned_by_reg_no || '',
        source: r.source || r.method || ''
      });
      if (r.is_unknown_student) {
        unlistedRegs.set(regNo, r);
      }
    });

    const registeredEventsByReg = new Map();
    rostersSnap.forEach((docSnap) => {
      const roster = docSnap.data();
      const evId = roster?.eventId || docSnap.id;
      const list = Array.isArray(roster?.students)
        ? roster.students
        : Object.values(roster?.studentsMap || {});
      list.forEach((stu) => {
        const regNo = normalizeRegNo(stu.regNo || stu.reg_no);
        if (!regNo) return;
        if (!registeredEventsByReg.has(regNo)) registeredEventsByReg.set(regNo, []);
        registeredEventsByReg.get(regNo).push(evId);
      });
    });

    // Combine directory + any unlisted scanned students so unknown IDs are also visible in Live Portal
    const dirMap = new Map();
    dirList.forEach((s) => dirMap.set(s.reg_no, s));

    const combined = [...dirList];
    scansByReg.forEach((scans, regNo) => {
      if (!dirMap.has(regNo)) {
        const latest = scans[0];
        combined.push({
          reg_no: regNo,
          student_id: regNo,
          name: 'Unlisted / Onspot Student',
          email: '',
          school: inferSchoolFromRegNo(regNo),
          department: /^\d{2}[A-Z]{3}/.test(regNo) ? regNo.substring(2, 5) : '',
          batch: inferBatchFromRegNo(regNo),
          is_unlisted_only: true,
          last_scanned_at: latest?.scanned_at || ''
        });
      }
    });

    // Enrich + Filter
    const enriched = [];
    for (const s of combined) {
      const scans = scansByReg.get(s.reg_no) || [];
      const regEvents = registeredEventsByReg.get(s.reg_no) || [];

      if (schoolFilter && schoolFilter !== 'ALL' && (s.school || '').toUpperCase() !== schoolFilter) {
        continue;
      }
      if (batchFilter && batchFilter !== 'ALL' && String(s.batch || '') !== batchFilter) {
        continue;
      }
      if (eventFilter) {
        const inScans = scans.some((sc) => sc.event_id === eventFilter);
        const inReg = regEvents.includes(eventFilter);
        if (!inScans && !inReg) continue;
      }

      if (statusFilter === 'checked_in' && scans.length === 0) continue;
      if (statusFilter === 'registered_only' && (regEvents.length === 0 || scans.length > 0)) continue;
      if (statusFilter === 'unlisted' && !s.is_unlisted_only && !scans.some((sc) => sc.is_unknown_student)) continue;

      if (search) {
        const hay = `${s.reg_no || ''} ${s.name || ''} ${s.email || ''} ${s.school || ''} ${s.department || ''} ${s.batch || ''}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }

      scans.sort((a, b) => new Date(b.scanned_at || 0) - new Date(a.scanned_at || 0));
      const latestScan = scans[0] || null;

      enriched.push({
        reg_no: s.reg_no,
        name: s.name || 'VIT Student',
        email: s.email || '',
        school: s.school || 'VIT',
        department: s.department || '',
        batch: s.batch || '',
        is_unlisted_only: Boolean(s.is_unlisted_only),
        registeredEventsCount: regEvents.length,
        attendedEventsCount: scans.length,
        latestCheckInAt: latestScan?.scanned_at || null,
        latestScannedBy: latestScan?.scanned_by_name || latestScan?.scanned_by_email || null,
        latestEventName: latestScan?.event_name || null
      });
    }

    const totalFiltered = enriched.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const rows = enriched.slice(startIdx, startIdx + pageSize);

    return res.json({
      rows,
      pagination: {
        page: safePage,
        pageSize,
        total: totalFiltered,
        totalPages
      },
      summary: {
        totalDirectoryStudents: dirList.length,
        totalCheckedInStudents: scansByReg.size,
        totalCheckIns: attSnap.size,
        unlistedScansCount: unlistedRegs.size,
        activeEventsCount: eventsSnap.size
      }
    });
  } catch (err) {
    console.error('GET /api/students/live error:', err);
    return res.status(500).json({ error: 'Failed to load live student portal data.' });
  }
});

/**
 * GET /api/students/:regNo/involvement (Admin only)
 * Returns complete profile + registered events + scan check-ins + coordinator attribution
 */
router.get('/:regNo/involvement', requireAuth, requireAdmin, async (req, res) => {
  try {
    const cleanRegNo = normalizeRegNo(req.params.regNo);
    const db = getDb();

    const [dirSnap, attSnap, rostersSnap, eventsSnap] = await Promise.all([
      db.collection('students_directory').doc(cleanRegNo).get(),
      db.collection('event_attendance_records').where('reg_no', '==', cleanRegNo).get(),
      db.collection('event_rosters').get(),
      db.collection('events').get()
    ]);

    const eventLookup = new Map();
    eventsSnap.docs.forEach((d) => eventLookup.set(d.id, { id: d.id, ...d.data() }));

    const registeredEvents = [];
    rostersSnap.docs.forEach((d) => {
      const roster = d.data();
      const map = roster?.studentsMap || {};
      if (map[cleanRegNo]) {
        const ev = eventLookup.get(roster.eventId || d.id);
        registeredEvents.push({
          event_id: roster.eventId || d.id,
          event_name: ev?.eventName || 'Event',
          date: ev?.days?.[0]?.date || ev?.date || '',
          venue: ev?.days?.[0]?.venue || ev?.venue || ''
        });
      }
    });

    const checkIns = attSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          event_id: r.event_id || r.eventId,
          event_name: r.event_name || r.eventName || 'Event',
          session: r.session || 'Main Session',
          status: r.status || 'Present',
          is_unknown_student: Boolean(r.is_unknown_student),
          source: r.source || r.method || '',
          scanned_at: r.scanned_at || r.scannedAt || '',
          attendanceDate: r.attendanceDate || '',
          attendanceTime: r.attendanceTime || '',
          scanned_by: {
            user_id: r.scanned_by_user_id || '',
            name: r.scanned_by_name || r.recordedBy || '',
            email: r.scanned_by_email || '',
            reg_no: r.scanned_by_reg_no || ''
          }
        };
      })
      .sort((a, b) => new Date(b.scanned_at || 0) - new Date(a.scanned_at || 0));

    const profile = dirSnap.exists
      ? dirSnap.data()
      : {
          reg_no: cleanRegNo,
          name: checkIns[0]?.studentName || 'Unlisted Student',
          email: checkIns[0]?.studentEmail || '',
          school: inferSchoolFromRegNo(cleanRegNo),
          department: /^\d{2}[A-Z]{3}/.test(cleanRegNo) ? cleanRegNo.substring(2, 5) : '',
          batch: inferBatchFromRegNo(cleanRegNo)
        };

    return res.json({
      profile,
      registeredEvents,
      checkIns
    });
  } catch (err) {
    console.error('GET /api/students/:regNo/involvement error:', err);
    return res.status(500).json({ error: 'Failed to load student involvement details.' });
  }
});

module.exports = router;
module.exports.invalidateDirectoryCache = invalidateDirectoryCache;
