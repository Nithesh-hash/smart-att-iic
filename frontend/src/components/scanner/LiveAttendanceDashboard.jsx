/**
 * Live Attendance Dashboard Component
 * Real-time event statistics, recent student scans table, search filter, and instant Excel export.
 * Updates with 0ms delay as cards are scanned.
 */

import React, { useState, useMemo } from 'react';
import {
  Users,
  User,
  Calendar,
  Clock,
  Search,
  Download,
  Trash2,
  RefreshCw,
  X
} from 'lucide-react';
import {
  deleteAttendanceRecord,
  computeEventAttendanceBreakdown
} from '../../services/eventAttendanceService';
import { downloadAuthenticatedExcelExport } from '../../services/apiClient';
import AttendanceBreakdownModal from './AttendanceBreakdownModal';

function formatRecordDate(item) {
  if (item?.attendanceDate) return item.attendanceDate;
  if (item?.scannedAt) {
    const d = new Date(item.scannedAt);
    if (!isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${dd}-${mm}-${yyyy}`;
    }
  }
  return '—';
}

export default function LiveAttendanceDashboard({
  selectedEvent,
  attendanceRecords = [],
  eventRoster = null,
  isAdmin = false,
  onFinishSession,
  onRefresh
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [breakdownTab, setBreakdownTab] = useState(null);

  // Statistics
  const totalScanned = attendanceRecords.length;
  const latestScan = attendanceRecords[0] || null;
  const breakdown = useMemo(
    () => computeEventAttendanceBreakdown(eventRoster, attendanceRecords),
    [eventRoster, attendanceRecords]
  );

  // Filtered table data (searches Reg No, Name, Date, or Time)
  const filteredRecords = useMemo(() => {
    if (!searchQuery.trim()) return attendanceRecords;
    const q = searchQuery.toLowerCase().trim();
    return attendanceRecords.filter(r =>
      r.regNo?.toLowerCase().includes(q) ||
      r.studentName?.toLowerCase().includes(q) ||
      r.attendanceDate?.toLowerCase().includes(q) ||
      r.attendanceTime?.toLowerCase().includes(q)
    );
  }, [attendanceRecords, searchQuery]);

  // Handle Authenticated Excel Export (.xlsx via Express server)
  const handleExportExcel = async () => {
    if (attendanceRecords.length === 0) {
      alert('No attendance records have been scanned yet for this event.');
      return;
    }
    setIsExporting(true);
    try {
      await downloadAuthenticatedExcelExport({ eventId: selectedEvent.id });
    } catch (err) {
      console.error('Excel export error:', err);
      alert('Failed to generate Excel report: ' + err.message);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!isAdmin || !deleteCandidate) return;
    try {
      await deleteAttendanceRecord(deleteCandidate.id, selectedEvent.id);
      setDeleteCandidate(null);
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  const firstDay = selectedEvent?.days?.[0] || {};

  return (
    <div className="live-attendance-dashboard-container">
      {/* KPI Metric Cards Row */}
      <div className="attendance-kpi-grid scanner-kpi-4col">
        <div className="att-kpi-card kpi-total">
          <div className="kpi-icon-box bg-purple-tint">
            <Users size={22} className="kpi-icon-purple" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Total Scanned</span>
            <h3 className="kpi-value-number">{totalScanned}</h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-schools">
          <div className="kpi-icon-box bg-blue-tint">
            <Calendar size={22} className="kpi-icon-blue" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Scan Date</span>
            <h3 className="kpi-value-sub">
              {latestScan ? formatRecordDate(latestScan) : '—'}
            </h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-latest">
          <div className="kpi-icon-box bg-blue-tint">
            <Clock size={22} className="kpi-icon-blue" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Latest Scan Time</span>
            <h3 className="kpi-value-sub">
              {latestScan ? latestScan.attendanceTime : 'Awaiting Scan'}
            </h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-actions">
          <button
            type="button"
            className="btn-kpi-download-excel"
            onClick={handleExportExcel}
            disabled={isExporting || totalScanned === 0}
            title="Download Excel attendance sheet (Event Name, Date/Venue/Time, Registration Numbers)"
          >
            <Download size={16} />
            <span>{isExporting ? 'Generating...' : 'Download Excel'}</span>
          </button>
        </div>
      </div>

      {/* Live Attendance vs Registration Breakdown Strip (Click any tile to view list) */}
      <div className="live-breakdown-strip">
        <button
          type="button"
          className="live-breakdown-pill"
          onClick={() => setBreakdownTab('registeredList')}
        >
          <span className="lb-label">Registered</span>
          <span className="lb-val">{breakdown.counts.totalRegistered}</span>
        </button>
        <button
          type="button"
          className="live-breakdown-pill pill-green"
          onClick={() => setBreakdownTab('registeredAttended')}
        >
          <span className="lb-label">Registered Attended</span>
          <span className="lb-val">{breakdown.counts.registeredAttended}</span>
        </button>
        <button
          type="button"
          className="live-breakdown-pill pill-blue"
          onClick={() => setBreakdownTab('onspotAttended')}
        >
          <span className="lb-label">Onspot Attended</span>
          <span className="lb-val">{breakdown.counts.onspotAttended}</span>
        </button>
        <button
          type="button"
          className="live-breakdown-pill pill-amber"
          onClick={() => setBreakdownTab('registeredAbsent')}
        >
          <span className="lb-label">Registered - Didn&apos;t Attend</span>
          <span className="lb-val">{breakdown.counts.registeredAbsent}</span>
        </button>
        {breakdown.counts.manualEntries > 0 && (
          <button
            type="button"
            className="live-breakdown-pill pill-amber"
            onClick={() => setBreakdownTab('manualEntries')}
          >
            <span className="lb-label">Manual Entries (Verify)</span>
            <span className="lb-val">{breakdown.counts.manualEntries}</span>
          </button>
        )}
      </div>

      {/* Table Section Card */}
      <div className="live-table-outer-card">
        <div className="live-table-top-bar">
          <div className="table-heading-side">
            <h3 className="live-table-title">Scanned Attendance Log</h3>
            <span className="live-table-count-badge">
              {filteredRecords.length} of {totalScanned} record{totalScanned === 1 ? '' : 's'}
            </span>
          </div>

          <div className="table-search-side">
            <div className="search-input-pill-box">
              <Search size={14} className="search-icon-gray" />
              <input
                type="text"
                className="search-input-clean"
                placeholder="Search Reg. No, Date, or Time..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="btn-clear-search"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {onRefresh && (
              <button
                type="button"
                className="btn-refresh-table"
                onClick={onRefresh}
                title="Sync latest attendance from Cloud Firestore"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Responsive Table showing Reg.No, Date, and Time */}
        <div className="exact-table-responsive">
          <table className="exact-admin-table scanner-log-table">
            <thead>
              <tr>
                <th style={{ width: '44px' }}>#</th>
                <th>Reg. No</th>
                <th>Date</th>
                <th>Time</th>
                {isAdmin && <th style={{ width: '58px', textAlign: 'center' }}>Action</th>}
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length > 0 ? (
                filteredRecords.map((item, idx) => {
                  const isManual =
                    Boolean(item.is_manual_entry) ||
                    Boolean(item.isManualOverride) ||
                    String(item.source || item.method || '').toLowerCase().includes('manual');
                  return (
                  <tr key={item.id || item.regNo} className="live-scan-row">
                    <td className="cell-rank">{idx + 1}</td>
                    <td className="cell-regno">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="reg-badge-purple">{item.regNo || item.reg_no}</span>
                        {item.is_unknown_student && (
                          <span className="breakdown-status-badge st-absent">Unlisted</span>
                        )}
                        {isManual && (
                          <span
                            className="breakdown-status-badge"
                            style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}
                            title="Manual entry noted separately for future verification"
                          >
                            Manual Entry • Verify
                          </span>
                        )}
                        {item.pendingSync && (
                          <span className="breakdown-status-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>Queued</span>
                        )}
                      </div>
                      {item.studentName && item.studentName !== 'VIT Student' && (
                        <div className="cell-student-subname">{item.studentName}</div>
                      )}
                    </td>
                    <td className="cell-date">{formatRecordDate(item)}</td>
                    <td className="cell-time">{item.attendanceTime || 'Just now'}</td>
                    {isAdmin && (
                      <td className="cell-action" style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="btn-delete-row-att"
                          onClick={() => setDeleteCandidate(item)}
                          title="Remove attendance record"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={isAdmin ? 5 : 4} className="empty-table-cell">
                    <div className="empty-scans-state">
                      <User size={32} className="empty-sparkle-icon" />
                      <p className="empty-state-title">
                        {searchQuery ? 'No matching registration numbers found' : 'No IDs scanned yet'}
                      </p>
                      <p className="empty-state-sub">
                        {searchQuery
                          ? 'Try searching with a different registration number, date, or time.'
                          : 'Point your camera at a student ID card barcode above or use Manual Entry to start recording.'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal (Admin Only) */}
      {isAdmin && deleteCandidate && (
        <div className="manual-entry-modal-backdrop">
          <div className="manual-entry-modal-content" style={{ maxWidth: '420px' }}>
            <h4 style={{ color: '#991b1b', marginBottom: '8px', fontSize: '16px', fontWeight: 'bold' }}>
              Remove Attendance Record?
            </h4>
            <p style={{ fontSize: '13px', color: '#4b5563', marginBottom: '18px' }}>
              Are you sure you want to remove attendance for <strong>{deleteCandidate.regNo}</strong> ({deleteCandidate.studentName}) from this event?
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn-cancel-modal"
                onClick={() => setDeleteCandidate(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                style={{
                  padding: '8px 16px',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: '600',
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
                onClick={handleDeleteConfirm}
              >
                Yes, Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attendance & Registration Breakdown Lists Modal */}
      {breakdownTab && (
        <AttendanceBreakdownModal
          event={selectedEvent}
          roster={eventRoster}
          attendanceRecords={attendanceRecords}
          initialTab={breakdownTab}
          onClose={() => setBreakdownTab(null)}
        />
      )}
    </div>
  );
}
