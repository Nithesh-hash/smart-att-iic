/**
 * Events Domain Excel (.xlsx) Export Route
 * - Authenticated & strictly authorized: Admin exports all/filtered events; Coordinator can export ONLY assigned events (403 otherwise)
 * - Streams rows via ExcelJS WorkbookWriter to handle 5,000+ rows cleanly without memory spikes or timeouts
 * - Sanitizes values beginning with '=', '+', '-', '@' to prevent CSV/Excel formula injection
 * - Logs all exports to `export_logs` collection
 */

const express = require('express');
const ExcelJS = require('exceljs');
const { getDb } = require('../db/firebaseAdmin');
const { requireAuth } = require('../auth/middleware');

const router = express.Router();

/**
 * Neutralize spreadsheet formula injection vectors (=, +, -, @, tab, CR)
 */
function sanitizeExcelCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.length === 0) return '';
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Filter attendance rows cleanly by eventId, session, fromDate, toDate, status
 */
function matchesExportFilters(rec, { eventId, session, fromDate, toDate, status }) {
  const recEventId = rec.event_id || rec.eventId;
  if (eventId && recEventId !== eventId) return false;

  if (session && session !== 'ALL') {
    const recSession = String(rec.session || '').toLowerCase();
    if (!recSession.includes(session.toLowerCase())) return false;
  }

  if (status && status !== 'ALL') {
    const recStatus = String(rec.status || 'Present').toLowerCase();
    if (recStatus !== status.toLowerCase()) return false;
  }

  if (fromDate || toDate) {
    const isoRaw = rec.scanned_at || rec.scannedAt || rec.eventDate || '';
    const datePart = String(isoRaw).substring(0, 10);
    if (fromDate && datePart < fromDate) return false;
    if (toDate && datePart > toDate) return false;
  }

  return true;
}

router.get('/attendance.xlsx', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const eventId = req.query.eventId ? String(req.query.eventId).trim() : '';
    const session = req.query.session ? String(req.query.session).trim() : '';
    const fromDate = req.query.fromDate ? String(req.query.fromDate).trim() : '';
    const toDate = req.query.toDate ? String(req.query.toDate).trim() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';

    // Authorization Check
    if (req.user.role !== 'admin') {
      if (!eventId) {
        return res.status(403).json({
          error: 'Forbidden: Coordinators must specify an assigned eventId to export attendance.'
        });
      }
      const assignSnap = await db
        .collection('event_assignments')
        .doc(`${eventId}__${req.user.id}`)
        .get();
      if (!assignSnap.exists) {
        return res.status(403).json({
          error: 'Forbidden: You are not assigned to export attendance for this event.'
        });
      }
    }

    // Fetch filtered records (indexed by event_id when eventId is provided)
    const snap = eventId
      ? await db.collection('event_attendance_records').where('event_id', '==', eventId).get()
      : await db.collection('event_attendance_records').get();

    const filtered = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((r) => matchesExportFilters(r, { eventId, session, fromDate, toDate, status }))
      .sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));

    const timestampTag = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const filename = eventId
      ? `Event_${eventId.replace(/[^a-zA-Z0-9_-]/g, '_')}_Attendance_${timestampTag}.xlsx`
      : `VIT_IST_Events_Attendance_${timestampTag}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Export-Filename', filename);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Export-Filename');

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: false
    });
    const worksheet = workbook.addWorksheet('Attendance');

    worksheet.columns = [
      { header: 'Timestamp', key: 'timestamp', width: 24 },
      { header: 'Event Name', key: 'eventName', width: 34 },
      { header: 'Session', key: 'session', width: 22 },
      { header: 'Student ID / Reg No', key: 'regNo', width: 18 },
      { header: 'Name', key: 'name', width: 26 },
      { header: 'School / Department', key: 'schoolDept', width: 22 },
      { header: 'Batch', key: 'batch', width: 12 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Scanned By', key: 'scannedBy', width: 28 }
    ];

    // Style header row safely before streaming data rows
    const headerRow = worksheet.getRow(1);
    headerRow.font = { name: 'Calibri', size: 11, bold: true };
    headerRow.commit();

    const CHUNK_SIZE = 500;
    const manualRows = [];
    for (let i = 0; i < filtered.length; i += CHUNK_SIZE) {
      const chunk = filtered.slice(i, i + CHUNK_SIZE);
      for (const r of chunk) {
        const scannedBy = r.scanned_by_reg_no
          ? `${r.scanned_by_name || r.scanned_by_email} (${r.scanned_by_reg_no})`
          : r.scanned_by_name || r.scanned_by_email || r.recordedBy || '';

        const schoolDept = r.department
          ? `${r.school || 'VIT'} / ${r.department}`
          : r.school || r.branch || 'VIT';

        const isManual =
          Boolean(r.is_manual_entry) ||
          Boolean(r.isManualOverride) ||
          String(r.source || r.method || '').toLowerCase().includes('manual');

        let statusText = r.is_unknown_student ? 'Unlisted' : (r.status || 'Present');
        if (isManual) {
          statusText = r.is_unknown_student
            ? 'Manual Entry - Unlisted (Pending Verification)'
            : 'Manual Entry (Pending Verification)';
          manualRows.push({ r, scannedBy });
        }

        const row = worksheet.addRow({
          timestamp: sanitizeExcelCell(r.scanned_at || r.scannedAt || `${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim()),
          eventName: sanitizeExcelCell(r.event_name || r.eventName || ''),
          session: sanitizeExcelCell(r.session || 'Main Session'),
          regNo: sanitizeExcelCell(r.reg_no || r.regNo || r.student_id || ''),
          name: sanitizeExcelCell(r.studentName || ''),
          schoolDept: sanitizeExcelCell(schoolDept),
          batch: sanitizeExcelCell(r.batch || ''),
          status: sanitizeExcelCell(statusText),
          scannedBy: sanitizeExcelCell(scannedBy)
        });
        row.commit();
      }
    }

    if (manualRows.length > 0) {
      const manualWs = workbook.addWorksheet('Manual Entries (Verification)');
      manualWs.columns = [
        { header: 'Timestamp', key: 'timestamp', width: 24 },
        { header: 'Event Name', key: 'eventName', width: 34 },
        { header: 'Session', key: 'session', width: 22 },
        { header: 'Student ID / Reg No', key: 'regNo', width: 18 },
        { header: 'Name', key: 'name', width: 26 },
        { header: 'Entry Method', key: 'entryMethod', width: 24 },
        { header: 'Verification Status', key: 'verificationStatus', width: 24 },
        { header: 'Entered By', key: 'scannedBy', width: 28 }
      ];
      const mHeader = manualWs.getRow(1);
      mHeader.font = { name: 'Calibri', size: 11, bold: true };
      mHeader.commit();

      for (const { r, scannedBy } of manualRows) {
        const mRow = manualWs.addRow({
          timestamp: sanitizeExcelCell(r.scanned_at || r.scannedAt || `${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim()),
          eventName: sanitizeExcelCell(r.event_name || r.eventName || ''),
          session: sanitizeExcelCell(r.session || 'Main Session'),
          regNo: sanitizeExcelCell(r.reg_no || r.regNo || r.student_id || ''),
          name: sanitizeExcelCell(r.studentName || ''),
          entryMethod: sanitizeExcelCell(r.source || r.method || 'Manual Entry'),
          verificationStatus: sanitizeExcelCell(r.verification_status || 'Pending Verification'),
          scannedBy: sanitizeExcelCell(scannedBy)
        });
        mRow.commit();
      }
    }

    await workbook.commit();

    // Audit log export asynchronously (do not fail already-streamed response)
    const exportLogId = `exp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    db.collection('export_logs')
      .doc(exportLogId)
      .set({
        id: exportLogId,
        exported_by_user_id: req.user.id,
        exported_by_email: req.user.email,
        exported_by_reg_no: req.user.reg_no || '',
        role: req.user.role,
        filters: { eventId, session, fromDate, toDate, status },
        row_count: filtered.length,
        filename,
        format: 'xlsx',
        exported_at: new Date().toISOString()
      })
      .catch((err) => console.warn('Export log write warning:', err.message));
  } catch (err) {
    console.error('GET /api/exports/attendance.xlsx error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export Excel report.' });
    }
  }
});

module.exports = router;
module.exports.sanitizeExcelCell = sanitizeExcelCell;
