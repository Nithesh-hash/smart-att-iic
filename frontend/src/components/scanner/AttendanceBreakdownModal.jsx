/**
 * Event Attendance vs Registration Breakdown Modal
 * Shows 4 key metrics + clickable viewable & searchable student lists:
 * 1. Total Registered
 * 2. Registered & Attended
 * 3. Onspot Attended (scanned but not in uploaded Excel)
 * 4. Registered - Didn't Attend (Absent)
 */

import React, { useState, useMemo } from 'react';
import {
  Users,
  UserCheck,
  UserPlus,
  UserX,
  Edit3,
  Search,
  Download,
  X
} from 'lucide-react';
import {
  computeEventAttendanceBreakdown,
  generateAttendanceBreakdownExcel
} from '../../services/eventAttendanceService';

const TABS = [
  { id: 'registeredAttended', label: 'Registered Attended', icon: UserCheck },
  { id: 'onspotAttended', label: 'Onspot Attended', icon: UserPlus },
  { id: 'registeredAbsent', label: "Didn't Attend", icon: UserX },
  { id: 'registeredList', label: 'All Registered', icon: Users },
  { id: 'manualEntries', label: 'Manual Entries (Verify)', icon: Edit3 }
];

export default function AttendanceBreakdownModal({
  event,
  roster,
  attendanceRecords = [],
  initialTab = 'registeredAttended',
  onClose
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  const breakdown = useMemo(
    () => computeEventAttendanceBreakdown(roster, attendanceRecords),
    [roster, attendanceRecords]
  );

  const currentList = useMemo(() => {
    const base = breakdown[activeTab] || [];
    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase().trim();
    return base.filter((s) =>
      s.regNo?.toLowerCase().includes(q) ||
      s.name?.toLowerCase().includes(q) ||
      s.email?.toLowerCase().includes(q)
    );
  }, [breakdown, activeTab, searchQuery]);

  const handleDownloadReport = async () => {
    if (!event) return;
    setIsExporting(true);
    try {
      await generateAttendanceBreakdownExcel(event, roster, attendanceRecords);
    } catch (err) {
      alert('Failed to export breakdown Excel: ' + (err.message || err));
    } finally {
      setIsExporting(false);
    }
  };

  const showScanCols = activeTab === 'registeredAttended' || activeTab === 'onspotAttended' || activeTab === 'manualEntries';
  const showStatusCol = activeTab === 'registeredList';
  const showManualCols = activeTab === 'manualEntries';

  return (
    <div className="manual-entry-modal-backdrop" onClick={onClose}>
      <div
        className="manual-entry-modal-content breakdown-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="manual-modal-header">
          <div className="modal-title-left">
            <Users size={20} className="modal-icon-purple" />
            <div>
              <h4 className="modal-title-text">Attendance & Registration Breakdown</h4>
              <p className="roster-modal-event-sub">{event?.eventName || 'Event'}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn-close-modal"
            onClick={onClose}
            aria-label="Close breakdown modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* 4 Interactive Stat Cards */}
        <div className="breakdown-4cards-grid">
          <button
            type="button"
            className={`breakdown-stat-card ${activeTab === 'registeredList' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('registeredList')}
          >
            <span className="breakdown-card-label">Registered</span>
            <span className="breakdown-card-num">{breakdown.counts.totalRegistered}</span>
          </button>

          <button
            type="button"
            className={`breakdown-stat-card card-green ${activeTab === 'registeredAttended' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('registeredAttended')}
          >
            <span className="breakdown-card-label">Registered Attended</span>
            <span className="breakdown-card-num">{breakdown.counts.registeredAttended}</span>
          </button>

          <button
            type="button"
            className={`breakdown-stat-card card-blue ${activeTab === 'onspotAttended' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('onspotAttended')}
          >
            <span className="breakdown-card-label">Onspot Attended</span>
            <span className="breakdown-card-num">{breakdown.counts.onspotAttended}</span>
          </button>

          <button
            type="button"
            className={`breakdown-stat-card card-amber ${activeTab === 'registeredAbsent' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('registeredAbsent')}
          >
            <span className="breakdown-card-label">Registered - Didn&apos;t Attend</span>
            <span className="breakdown-card-num">{breakdown.counts.registeredAbsent}</span>
          </button>
        </div>

        {/* Filter Tabs + Search + Excel Export */}
        <div className="breakdown-toolbar-row">
          <div className="breakdown-tabs-pills">
            {TABS.map((t) => {
              const Icon = t.icon;
              const cnt =
                t.id === 'registeredList'
                  ? breakdown.counts.totalRegistered
                  : breakdown.counts[t.id] ?? 0;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`breakdown-tab-pill ${activeTab === t.id ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(t.id)}
                >
                  <Icon size={13} />
                  <span>{t.label} ({cnt})</span>
                </button>
              );
            })}
          </div>

          <div className="breakdown-search-export">
            <div className="search-input-pill-box" style={{ flex: 1, minWidth: 180 }}>
              <Search size={14} className="search-icon-gray" />
              <input
                type="text"
                className="search-input-clean"
                style={{ width: '100%' }}
                placeholder="Search Reg. No, Name, Email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="btn-clear-search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn-upload-roster-purple"
              disabled={isExporting || (breakdown.counts.totalRegistered === 0 && breakdown.counts.totalAttended === 0)}
              onClick={handleDownloadReport}
              title="Download full breakdown workbook (all 4 lists + summary)"
            >
              <Download size={14} />
              <span>{isExporting ? 'Exporting...' : 'Download Excel Report'}</span>
            </button>
          </div>
        </div>

        {/* List Table */}
        <div className="roster-modal-table-wrap">
          {showManualCols && (
            <div style={{
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              borderRadius: 8,
              padding: '8px 12px',
              marginBottom: 10,
              fontSize: 12.5,
              color: '#92400e'
            }}>
              Manual entries are noted separately below for future Admin verification.
            </div>
          )}
          {currentList.length > 0 ? (
            <table className="exact-admin-table roster-modal-table">
              <thead>
                <tr>
                  <th style={{ width: '44px' }}>#</th>
                  <th>Reg. No</th>
                  <th>Student Name</th>
                  {!showManualCols && <th>Email ID</th>}
                  {showManualCols && <th>Entry / Verification</th>}
                  {showManualCols && <th>Entered By</th>}
                  {showStatusCol && <th>Status</th>}
                  {showScanCols && <th>Scan Time</th>}
                </tr>
              </thead>
              <tbody>
                {currentList.map((stu, idx) => (
                  <tr key={stu.regNo}>
                    <td>{idx + 1}</td>
                    <td>
                      <span className="reg-badge-purple">{stu.regNo}</span>
                    </td>
                    <td style={{ fontWeight: 600, color: '#111827' }}>{stu.name || 'VIT Student'}</td>
                    {!showManualCols && <td style={{ color: '#4b5563', fontSize: 12.5 }}>{stu.email || '—'}</td>}
                    {showManualCols && (
                      <td style={{ fontSize: 12 }}>
                        <span className="breakdown-status-badge" style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}>
                          {stu.verificationStatus || 'Pending Verification'}
                        </span>
                        <div style={{ color: '#6b7280', marginTop: 2 }}>{stu.method || 'Manual Entry'}</div>
                      </td>
                    )}
                    {showManualCols && (
                      <td style={{ fontSize: 12.5, color: '#374151', fontWeight: 600 }}>{stu.recordedBy || 'Coordinator'}</td>
                    )}
                    {showStatusCol && (
                      <td>
                        <span className={`breakdown-status-badge ${stu.attended ? 'st-attended' : 'st-absent'}`}>
                          {stu.attended ? 'Attended' : "Didn't Attend"}
                        </span>
                      </td>
                    )}
                    {showScanCols && (
                      <td style={{ fontSize: 12.5, color: '#374151', fontWeight: 600 }}>
                        {stu.attendanceDate ? `${stu.attendanceDate} • ${stu.attendanceTime || ''}` : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="roster-modal-empty">
              <Users size={34} color="#9ca3af" style={{ marginBottom: 8 }} />
              <h5>No Students in This Category</h5>
              <p>
                {searchQuery
                  ? `No matches found for "${searchQuery}".`
                  : activeTab === 'registeredList' || activeTab === 'registeredAbsent'
                    ? 'No registered student Excel has been uploaded for this event yet.'
                    : 'No students have been recorded in this category yet.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="roster-modal-footer">
          <span style={{ fontSize: 12.5, color: '#6b7280' }}>
            Total Attended Overall: <strong>{breakdown.counts.totalAttended}</strong> ({breakdown.counts.registeredAttended} Registered + {breakdown.counts.onspotAttended} Onspot)
          </span>
          <button type="button" className="btn-cancel-modal" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
