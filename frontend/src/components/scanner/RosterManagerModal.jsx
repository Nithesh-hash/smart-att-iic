/**
 * Manage Registered Participants Modal
 * View, search, delete individual students, delete the entire roster, or upload a new Excel file.
 * Synced directly with Cloud Firestore (`event_rosters`) and localStorage.
 */

import React, { useState, useMemo, useRef } from 'react';
import {
  Users,
  Search,
  Upload,
  Trash2,
  X,
  FileSpreadsheet,
  AlertCircle,
  UserCheck,
  Lock
} from 'lucide-react';
import {
  parseEventRosterExcel,
  saveEventRoster,
  removeStudentFromEventRoster,
  clearEventRoster,
  setEventOnspotMode
} from '../../services/eventAttendanceService';

export default function RosterManagerModal({
  event,
  roster,
  isAdmin = false,
  onRosterUpdated,
  onClose
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const fileInputRef = useRef(null);

  const isOnspot = Boolean(roster?.onspotMode);

  const studentsList = useMemo(() => {
    if (!roster) return [];
    if (Array.isArray(roster.students)) return roster.students;
    if (roster.studentsMap) return Object.values(roster.studentsMap);
    return [];
  }, [roster]);

  const filteredStudents = useMemo(() => {
    if (!searchQuery.trim()) return studentsList;
    const q = searchQuery.toLowerCase().trim();
    return studentsList.filter((s) =>
      s.regNo?.toLowerCase().includes(q) ||
      s.name?.toLowerCase().includes(q) ||
      s.email?.toLowerCase().includes(q)
    );
  }, [studentsList, searchQuery]);

  const handleUploadNew = async (e) => {
    if (!isAdmin) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !event?.id) return;

    setIsBusy(true);
    setStatusMsg(null);
    setConfirmClearAll(false);
    try {
      const parsed = await parseEventRosterExcel(file);
      const saved = await saveEventRoster(event.id, parsed.students, file.name);
      setStatusMsg({
        type: 'success',
        text: `Uploaded ${saved.totalStudents} registered student(s) from "${file.name}" and saved to Firebase.`
      });
      if (onRosterUpdated) onRosterUpdated(saved);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to read Excel file.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteOne = async (student) => {
    if (!isAdmin || !event?.id || !student?.regNo) return;
    setIsBusy(true);
    setStatusMsg(null);
    try {
      const updated = await removeStudentFromEventRoster(event.id, student.regNo);
      setStatusMsg({
        type: 'info',
        text: `Removed ${student.regNo} (${student.name || 'Student'}) from registered list.`
      });
      if (onRosterUpdated) onRosterUpdated(updated);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to remove student.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleOnspot = async () => {
    if (!isAdmin || !event?.id || isBusy) return;
    setIsBusy(true);
    setStatusMsg(null);
    setConfirmClearAll(false);
    try {
      const nextMode = !isOnspot;
      const updated = await setEventOnspotMode(event.id, nextMode);
      if (onRosterUpdated) onRosterUpdated(updated);
      setStatusMsg({
        type: 'info',
        text: nextMode
          ? 'Onspot enabled — Any valid student ID card can now be scanned directly without Excel verification.'
          : 'Onspot disabled — Scans will now verify against your stored registered student Excel list.'
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to update Onspot setting.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteAll = async () => {
    if (!isAdmin || !event?.id) return;
    setIsBusy(true);
    setStatusMsg(null);
    try {
      await clearEventRoster(event.id);
      setConfirmClearAll(false);
      setStatusMsg({
        type: 'info',
        text: 'Deleted entire registered student list from Firebase.'
      });
      if (onRosterUpdated) onRosterUpdated(null);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Failed to delete roster.'
      });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="manual-entry-modal-backdrop" onClick={onClose}>
      <div
        className="manual-entry-modal-content roster-manager-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="manual-modal-header">
          <div className="modal-title-left">
            <Users size={20} className="modal-icon-purple" />
            <div>
              <h4 className="modal-title-text">
                {isAdmin ? 'Manage Registered Students' : 'Registered Student List (View Only)'}
              </h4>
              <p className="roster-modal-event-sub">
                {event?.eventName || 'Event'}
                {roster?.filename ? ` • ${roster.filename}` : ''}
              </p>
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

        {/* Onspot Mode Toggle Bar (Admin Only) */}
        <div className={`onspot-toggle-card ${isOnspot ? 'is-active' : ''}`}>
          <div className="onspot-toggle-info">
            <div className="onspot-toggle-title-row">
              <span className="onspot-toggle-label">Onspot</span>
              <span className={`onspot-state-pill ${isOnspot ? 'pill-on' : 'pill-off'}`}>
                {isOnspot ? 'ON' : 'OFF'}
              </span>
              {!isAdmin && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#6b7280',
                  background: '#f3f4f6',
                  padding: '2px 8px',
                  borderRadius: 999
                }}>
                  <Lock size={11} /> Admin Only
                </span>
              )}
            </div>
            <p className="onspot-toggle-desc">
              {isOnspot
                ? 'Active — Scan any student ID card directly without verifying or uploading an Excel list.'
                : 'Off — Scans are verified against the uploaded Excel student list below.'}
              {!isAdmin && ' (Only Admins can switch Onspot mode or delete students.)'}
            </p>
          </div>
          {isAdmin ? (
            <button
              type="button"
              role="switch"
              aria-checked={isOnspot}
              aria-label="Toggle Onspot mode"
              className={`onspot-toggle-switch ${isOnspot ? 'is-on' : ''}`}
              disabled={isBusy}
              onClick={handleToggleOnspot}
            >
              <span className="onspot-toggle-thumb" />
            </button>
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={isOnspot}
              aria-label="Onspot mode managed by Admin"
              className={`onspot-toggle-switch ${isOnspot ? 'is-on' : ''}`}
              disabled={true}
              style={{ opacity: 0.55, cursor: 'not-allowed' }}
              title="Only Admins can switch Onspot ON or OFF"
            >
              <span className="onspot-toggle-thumb" />
            </button>
          )}
        </div>

        {/* Status Message */}
        {statusMsg && (
          <div className={`roster-feedback-banner type-${statusMsg.type}`} style={{ marginBottom: 12 }}>
            <span>{statusMsg.text}</span>
            <button type="button" className="btn-close-banner" onClick={() => setStatusMsg(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {isOnspot ? (
          <div className="onspot-active-panel">
            <UserCheck size={38} color="#190059" style={{ marginBottom: 10 }} />
            <h5>Onspot Mode Active</h5>
            <p>
              No Excel upload or roster verification is required. Any valid VIT student ID card can be scanned directly.
            </p>
            {studentsList.length > 0 && (
              <div className="onspot-preserved-note">
                <Users size={16} style={{ flexShrink: 0, marginTop: 1, color: '#190059' }} />
                <span>
                  Your stored Excel list (<strong>{studentsList.length} student{studentsList.length === 1 ? '' : 's'}</strong>
                  {roster?.filename ? ` from "${roster.filename}"` : ''}) is safely preserved. Toggle <strong>Onspot</strong> OFF anytime to view and verify against it.
                </span>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Controls Bar: Search + Upload New + Delete All */}
            <div className="roster-modal-controls">
              <div className="search-input-pill-box roster-modal-search">
                <Search size={14} className="search-icon-gray" />
                <input
                  type="text"
                  className="search-input-clean"
                  style={{ width: '100%' }}
                  placeholder="Search Reg. No, Name, or Email..."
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

              {isAdmin && (
                <div className="roster-modal-btns">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    style={{ display: 'none' }}
                    onChange={handleUploadNew}
                  />
                  <button
                    type="button"
                    className="btn-upload-roster-purple"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>{studentsList.length > 0 ? 'Upload New Excel' : 'Upload Excel'}</span>
                  </button>

                  {studentsList.length > 0 && !confirmClearAll && (
                    <button
                      type="button"
                      className="btn-clear-roster-outline"
                      disabled={isBusy}
                      onClick={() => setConfirmClearAll(true)}
                    >
                      <Trash2 size={14} />
                      <span>Delete All</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Delete All Confirmation Bar */}
            {confirmClearAll && (
              <div className="roster-confirm-clear-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#991b1b', fontSize: 13, fontWeight: 600 }}>
                  <AlertCircle size={16} />
                  <span>Delete all {studentsList.length} registered students from this event?</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-cancel-modal"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-confirm-delete-all-red"
                    disabled={isBusy}
                    onClick={handleDeleteAll}
                  >
                    Yes, Delete All
                  </button>
                </div>
              </div>
            )}

            {/* Students Table */}
            <div className="roster-modal-table-wrap">
              {studentsList.length > 0 ? (
                <table className="exact-admin-table roster-modal-table">
                  <thead>
                    <tr>
                      <th style={{ width: '44px' }}>#</th>
                      <th>Reg. No</th>
                      <th>Student Name</th>
                      <th>Email ID</th>
                      {isAdmin && <th style={{ width: '70px', textAlign: 'center' }}>Delete</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.length > 0 ? (
                      filteredStudents.map((stu, idx) => (
                        <tr key={stu.regNo}>
                          <td>{idx + 1}</td>
                          <td>
                            <span className="reg-badge-purple">{stu.regNo}</span>
                          </td>
                          <td style={{ fontWeight: 600, color: '#111827' }}>{stu.name || 'VIT Student'}</td>
                          <td style={{ color: '#4b5563', fontSize: 12.5 }}>{stu.email || '—'}</td>
                          {isAdmin && (
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn-delete-row-att"
                                disabled={isBusy}
                                onClick={() => handleDeleteOne(stu)}
                                title={`Remove ${stu.regNo}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={isAdmin ? 5 : 4} style={{ textAlign: 'center', padding: 28, color: '#6b7280' }}>
                          No matching students found for "{searchQuery}".
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <div className="roster-modal-empty">
                  <FileSpreadsheet size={38} color="#9ca3af" style={{ marginBottom: 10 }} />
                  <h5>No Registered Student Excel Uploaded</h5>
                  <p>
                    {isAdmin
                      ? <>Click <strong>Upload Excel</strong> above to add a sheet containing Registration Number, Name, and Email ID, or toggle <strong>Onspot</strong> ON to scan any ID card.</>
                      : 'Ask an Admin to upload the registered participant Excel list or switch Onspot mode ON.'}
                  </p>
                </div>
              )}
            </div>
          </>
        )}

        {/* Footer Count */}
        <div className="roster-modal-footer">
          <span style={{ fontSize: 12.5, color: '#6b7280' }}>
            {isOnspot
              ? `Onspot active • Open scanning (${studentsList.length} stored in Excel)`
              : `Showing ${filteredStudents.length} of ${studentsList.length} registered student(s)`}
          </span>
          <button type="button" className="btn-cancel-modal" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
