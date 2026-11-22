/**
 * Live Attendance Dashboard Component
 * Real-time event statistics, recent student scans table, search filter, and instant Excel export.
 * Updates with 0ms delay as cards are scanned.
 */

import React, { useState, useMemo } from 'react';
import {
  Users,
  Building2,
  Clock,
  Search,
  Download,
  Trash2,
  CheckCircle,
  Sparkles,
  RefreshCw,
  Award,
  Smartphone,
  Edit3
} from 'lucide-react';
import {
  generateEventAttendanceExcel,
  deleteAttendanceRecord
} from '../../services/eventAttendanceService';

export default function LiveAttendanceDashboard({
  selectedEvent,
  attendanceRecords = [],
  onFinishSession,
  onRefresh
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState(null);

  // Statistics
  const totalScanned = attendanceRecords.length;

  const uniqueSchools = useMemo(() => {
    const schools = new Set();
    attendanceRecords.forEach(r => {
      if (r.school) schools.add(r.school);
    });
    return Array.from(schools);
  }, [attendanceRecords]);

  const latestScan = attendanceRecords[0] || null;

  // Filtered table data
  const filteredRecords = useMemo(() => {
    if (!searchQuery.trim()) return attendanceRecords;
    const q = searchQuery.toLowerCase().trim();
    return attendanceRecords.filter(r =>
      r.regNo?.toLowerCase().includes(q) ||
      r.studentName?.toLowerCase().includes(q) ||
      r.school?.toLowerCase().includes(q)
    );
  }, [attendanceRecords, searchQuery]);

  // Handle Excel Export
  const handleExportExcel = async () => {
    if (attendanceRecords.length === 0) {
      alert('No attendance records have been scanned yet for this event.');
      return;
    }
    setIsExporting(true);
    try {
      await generateEventAttendanceExcel(selectedEvent, attendanceRecords);
    } catch (err) {
      console.error('Excel export error:', err);
      alert('Failed to generate Excel report: ' + err.message);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteCandidate) return;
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
      <div className="attendance-kpi-grid">
        <div className="att-kpi-card kpi-total">
          <div className="kpi-icon-box bg-purple-tint">
            <Users size={22} className="kpi-icon-purple" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Total Scanned Present</span>
            <h3 className="kpi-value-number">{totalScanned}</h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-schools">
          <div className="kpi-icon-box bg-blue-tint">
            <Building2 size={22} className="kpi-icon-blue" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Schools Represented</span>
            <h3 className="kpi-value-number">{uniqueSchools.length}</h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-latest">
          <div className="kpi-icon-box bg-emerald-tint">
            <Clock size={22} className="kpi-icon-emerald" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Latest Scan Time</span>
            <h3 className="kpi-value-sub">
              {latestScan ? latestScan.attendanceTime : 'Awaiting 1st Scan'}
            </h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-actions">
          <button
            type="button"
            className="btn-kpi-download-excel"
            onClick={handleExportExcel}
            disabled={isExporting || totalScanned === 0}
            title="Download official event attendance Excel report"
          >
            <Download size={16} />
            <span>{isExporting ? 'Generating...' : 'Download Excel'}</span>
          </button>
        </div>
      </div>

      {/* Table Section Card */}
      <div className="live-table-outer-card">
        <div className="live-table-top-bar">
          <div className="table-heading-side">
            <h3 className="live-table-title">Live Scanned Attendance Log</h3>
            <span className="live-table-count-badge">
              Showing {filteredRecords.length} of {totalScanned} student{totalScanned === 1 ? '' : 's'}
            </span>
          </div>

          <div className="table-search-side">
            <div className="search-input-pill-box">
              <Search size={14} className="search-icon-gray" />
              <input
                type="text"
                className="search-input-clean"
                placeholder="Search Reg No, Name, or School..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="btn-clear-search"
                  onClick={() => setSearchQuery('')}
                >
                  ✕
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

        {/* Responsive Table */}
        <div className="exact-table-responsive">
          <table className="exact-admin-table">
            <thead>
              <tr>
                <th style={{ width: '45px' }}>#</th>
                <th>Registration No</th>
                <th>Student Name</th>
                <th>School</th>
                <th>Time</th>
                <th>Method</th>
                <th>Status</th>
                <th style={{ width: '70px', textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length > 0 ? (
                filteredRecords.map((item, idx) => (
                  <tr key={item.id || item.regNo} className="live-scan-row">
                    <td className="cell-rank">{idx + 1}</td>
                    <td className="cell-regno">
                      <span className="reg-badge-purple">{item.regNo}</span>
                    </td>
                    <td className="cell-name">{item.studentName || 'VIT Student'}</td>
                    <td className="cell-school">
                      <span className="school-pill-tag">{item.school || 'VIT'}</span>
                    </td>
                    <td className="cell-time">{item.attendanceTime || 'Just now'}</td>
                    <td className="cell-method">
                      <span className="method-pill-gray">
                        {item.method === 'Manual Entry' ? (
                          <><Edit3 size={11} /> Manual</>
                        ) : (
                          <><Smartphone size={11} /> Barcode</>
                        )}
                      </span>
                    </td>
                    <td className="cell-status">
                      <span className="status-badge-present">
                        <CheckCircle size={12} /> Present
                      </span>
                    </td>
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
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-table-cell">
                    <div className="empty-scans-state">
                      <Sparkles size={32} className="empty-sparkle-icon" />
                      <p className="empty-state-title">
                        {searchQuery ? 'No matching students found' : 'No students scanned yet'}
                      </p>
                      <p className="empty-state-sub">
                        {searchQuery
                          ? 'Try searching with a different registration number or name.'
                          : 'Point your camera at a student ID card barcode above or use Manual Entry to begin.'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteCandidate && (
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
    </div>
  );
}
