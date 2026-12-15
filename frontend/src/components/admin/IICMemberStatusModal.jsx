/**
 * IIC 2026-27 Member Attendance Mapping Modal
 * - Maps all IIC 2026-27 Members (Startup, Innovations, External Affairs, Events, Design & Social Media, Editorial)
 *   against System Scanned Attendance + optional Admin-uploaded Raw Excel Attendance.
 * - Shows Attended vs Didn't Attend counts & searchable/filterable lists by Team/Wing.
 * - Allows uploading/replacing/clearing a Raw Excel attendance sheet directly if not scanned by system.
 */

import React, { useState, useMemo, useRef } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  Search,
  Download,
  Upload,
  Trash2,
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import {
  computeIICMemberStatus,
  generateIICMemberStatusExcel,
  parseRawAttendanceExcel,
  saveEventRawAttendance,
  clearEventRawAttendance
} from '../../services/eventAttendanceService';

const TABS = [
  { id: 'allMembers', label: 'All IIC Members', icon: Users },
  { id: 'attended', label: 'Attended', icon: UserCheck },
  { id: 'notAttended', label: "Didn't Attend", icon: UserX }
];

export default function IICMemberStatusModal({
  event,
  attendanceRecords = [],
  rawAttendance = null,
  onRawAttendanceUpdated,
  onClose
}) {
  const [activeTab, setActiveTab] = useState('allMembers');
  const [selectedTeam, setSelectedTeam] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const fileInputRef = useRef(null);

  const statusData = useMemo(
    () => computeIICMemberStatus(attendanceRecords, rawAttendance),
    [attendanceRecords, rawAttendance]
  );

  const teamScopedList = useMemo(() => {
    const base = statusData[activeTab] || [];
    if (selectedTeam === 'ALL') return base;
    return base.filter((m) => (m.departments || [m.department]).includes(selectedTeam));
  }, [statusData, activeTab, selectedTeam]);

  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return teamScopedList;
    const q = searchQuery.toLowerCase().trim();
    return teamScopedList.filter((m) =>
      m.regNo?.toLowerCase().includes(q) ||
      m.displayRegNo?.toLowerCase().includes(q) ||
      m.name?.toLowerCase().includes(q) ||
      m.designation?.toLowerCase().includes(q) ||
      (m.departments || [m.department]).join(' ').toLowerCase().includes(q)
    );
  }, [teamScopedList, searchQuery]);

  const teamCounts = useMemo(() => {
    const allInTeam = selectedTeam === 'ALL'
      ? statusData.allMembers
      : statusData.allMembers.filter((m) => (m.departments || [m.department]).includes(selectedTeam));
    const attendedInTeam = allInTeam.filter((m) => m.attended);
    return {
      total: allInTeam.length,
      attended: attendedInTeam.length,
      notAttended: allInTeam.length - attendedInTeam.length
    };
  }, [statusData, selectedTeam]);

  const handleUploadRawExcel = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !event?.id) return;

    setIsBusy(true);
    setFeedback(null);
    try {
      const parsed = await parseRawAttendanceExcel(file);
      const saved = await saveEventRawAttendance(event.id, parsed.regNumbers, parsed.filename);
      setFeedback({
        type: 'success',
        text: `Loaded ${saved.totalStudents} student Reg. No(s) from "${saved.filename}" and updated IIC Member status.`
      });
      if (onRawAttendanceUpdated) onRawAttendanceUpdated(saved);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to read raw Excel attendance file.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearRawExcel = async () => {
    if (!event?.id) return;
    setIsBusy(true);
    setFeedback(null);
    try {
      await clearEventRawAttendance(event.id);
      setFeedback({
        type: 'info',
        text: 'Cleared uploaded raw Excel for this event.'
      });
      if (onRawAttendanceUpdated) onRawAttendanceUpdated(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to remove uploaded raw Excel.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDownloadReport = async () => {
    setIsExporting(true);
    try {
      await generateIICMemberStatusExcel(event, statusData, rawAttendance);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to download Excel report.' });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="manual-entry-modal-backdrop" onClick={onClose}>
      <div
        className="manual-entry-modal-content breakdown-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="manual-modal-header">
          <div className="modal-title-left">
            <UserCheck size={20} className="modal-icon-purple" />
            <div>
              <h4 className="modal-title-text">IIC 2026-27 Member Status</h4>
              <p className="roster-modal-event-sub">{event?.eventName || 'Event'}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn-close-modal"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Raw Excel Upload / Attendance Source Strip */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: '10px 14px',
          background: rawAttendance?.totalStudents > 0 ? '#f0fdf4' : '#f8fafc',
          border: `1px solid ${rawAttendance?.totalStudents > 0 ? '#bbf7d0' : '#e2e8f0'}`,
          borderRadius: 10,
          marginBottom: 14
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#334155', flexWrap: 'wrap' }}>
            <FileSpreadsheet size={16} color={rawAttendance?.totalStudents > 0 ? '#15803d' : '#190059'} />
            <span>
              <strong>System Scanned:</strong> {statusData.counts.systemScannedTotal}
              {' • '}
              <strong>Raw Excel:</strong>{' '}
              {rawAttendance?.totalStudents > 0
                ? `${rawAttendance.totalStudents} (${rawAttendance.filename})`
                : 'None uploaded (upload raw attendance Excel if not scanned by system)'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={handleUploadRawExcel}
            />
            <button
              type="button"
              className="btn-upload-roster-purple"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} />
              <span>{rawAttendance?.totalStudents > 0 ? 'Replace Raw Excel' : 'Upload Raw Excel'}</span>
            </button>
            {rawAttendance?.totalStudents > 0 && (
              <button
                type="button"
                className="btn-clear-roster-outline"
                disabled={isBusy}
                onClick={handleClearRawExcel}
                title="Remove uploaded raw Excel"
              >
                <Trash2 size={14} />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className={`roster-feedback-banner type-${feedback.type}`} style={{ marginBottom: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {feedback.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
              {feedback.text}
            </span>
            <button type="button" className="btn-close-banner" onClick={() => setFeedback(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {/* 3 Interactive Summary Cards */}
        <div className="breakdown-4cards-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <button
            type="button"
            className={`breakdown-stat-card ${activeTab === 'allMembers' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('allMembers')}
          >
            <span className="breakdown-card-label">Total IIC Members</span>
            <span className="breakdown-card-num">{teamCounts.total}</span>
          </button>

          <button
            type="button"
            className={`breakdown-stat-card card-green ${activeTab === 'attended' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('attended')}
          >
            <span className="breakdown-card-label">Attended</span>
            <span className="breakdown-card-num">{teamCounts.attended}</span>
          </button>

          <button
            type="button"
            className={`breakdown-stat-card card-amber ${activeTab === 'notAttended' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('notAttended')}
          >
            <span className="breakdown-card-label">Didn&apos;t Attend</span>
            <span className="breakdown-card-num">{teamCounts.notAttended}</span>
          </button>
        </div>

        {/* Filter Tabs + Team Dropdown + Search + Export */}
        <div className="breakdown-toolbar-row">
          <div className="breakdown-tabs-pills">
            {TABS.map((t) => {
              const Icon = t.icon;
              const cnt =
                t.id === 'allMembers'
                  ? teamCounts.total
                  : t.id === 'attended'
                    ? teamCounts.attended
                    : teamCounts.notAttended;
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

          <div className="breakdown-search-export" style={{ flexWrap: 'wrap' }}>
            <select
              className="exact-admin-select"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="ALL">All Teams ({statusData.counts.totalMembers})</option>
              {statusData.teams.map((team) => (
                <option key={team} value={team}>{team}</option>
              ))}
            </select>

            <div className="search-input-pill-box" style={{ flex: 1, minWidth: 180 }}>
              <Search size={14} className="search-icon-gray" />
              <input
                type="text"
                className="search-input-clean"
                style={{ width: '100%' }}
                placeholder="Search Name or Reg. No..."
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
              disabled={isExporting}
              onClick={handleDownloadReport}
              title="Download IIC Member Status Excel (.xlsx)"
            >
              <Download size={14} />
              <span>{isExporting ? 'Exporting...' : 'Download Excel'}</span>
            </button>
          </div>
        </div>

        {/* Members Table */}
        <div className="roster-modal-table-wrap">
          {filteredList.length > 0 ? (
            <table className="exact-admin-table roster-modal-table">
              <thead>
                <tr>
                  <th style={{ width: '44px' }}>#</th>
                  <th>Name</th>
                  <th>Reg. No</th>
                  <th>Team / Domain</th>
                  <th>Status</th>
                  <th>Attendance Source</th>
                </tr>
              </thead>
              <tbody>
                {filteredList.map((member, idx) => (
                  <tr key={member.id}>
                    <td>{idx + 1}</td>
                    <td style={{ fontWeight: 600, color: '#111827' }}>{member.name}</td>
                    <td>
                      <span className="reg-badge-purple">{member.displayRegNo || member.regNo}</span>
                    </td>
                    <td style={{ fontSize: 12, color: '#4b5563', fontWeight: 600 }}>
                      <div>{(member.departments || [member.department]).join(' • ')}</div>
                      {member.designation && member.designation !== 'Member' && (
                        <div style={{ fontSize: 11, color: '#190059', fontWeight: 700, marginTop: 2 }}>
                          {member.designation}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`breakdown-status-badge ${member.attended ? 'st-attended' : 'st-absent'}`}>
                        {member.attended ? 'Attended' : "Didn't Attend"}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: '#374151' }}>{member.sourceLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="roster-modal-empty">
              <Users size={34} color="#9ca3af" style={{ marginBottom: 8 }} />
              <h5>No Matching IIC Members</h5>
              <p>
                {searchQuery
                  ? `No matches found for "${searchQuery}".`
                  : 'No members in this filter.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="roster-modal-footer">
          <span style={{ fontSize: 12.5, color: '#6b7280' }}>
            Showing {filteredList.length} member(s) • Overall IIC 2026-27 Attended:{' '}
            <strong>{statusData.counts.attended}</strong> / {statusData.counts.totalMembers}
          </span>
          <button type="button" className="btn-cancel-modal" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
