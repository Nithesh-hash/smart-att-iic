/**
 * Admin Sub-Module 1: Events Management Table
 * Matches exact UI from Screenshot (media_1793273808909_e4365f8f.png):
 * - Search bar: [ Search event name / venue ]
 * - Date Range: [ dd-mm-yyyy ] to [ dd-mm-yyyy ]
 * - Dropdown: [ All Event Types ▾ ]
 * - Dropdown: [ Newest First ▾ ]
 * - Button: [ Clear ] (gray button)
 * - Subtitle: Showing 1–X of X events
 * - Table Columns:
 *   # | Event Name | Faculty Coordinator | School | Phone Number | Event Type (pill) | Day Type | Date, Venue & Time (with 📍 pin) | Action ([ 🗑️ Delete ])
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Trash2, MapPin, Download, Upload, FileSpreadsheet, Users, Pencil, BarChart3, ShieldCheck, UserCheck } from 'lucide-react';
import { getEvents, getEventsSync, deleteEvent, subscribeToEvents, EVENT_TYPES } from '../../services/dataService';
import {
  getAllScannedAttendanceSummary,
  getAllRawAttendanceSummary,
  parseEventRosterExcel,
  saveEventRoster,
  parseRawAttendanceExcel,
  saveEventRawAttendance
} from '../../services/eventAttendanceService';
import { downloadAuthenticatedExcelExport } from '../../services/apiClient';
import RosterManagerModal from '../scanner/RosterManagerModal';
import AttendanceBreakdownModal from '../scanner/AttendanceBreakdownModal';
import IICMemberStatusModal from './IICMemberStatusModal';
import AssignCoordinatorsModal from './AssignCoordinatorsModal';
import EditEventModal from './EditEventModal';

// Format YYYY-MM-DD to DD-MM-YYYY
function formatDateDDMMYYYY(dateStr) {
  if (!dateStr) return '';
  if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) return dateStr;
  const parts = dateStr.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

export default function EventsManagement() {
  const [events, setEvents] = useState(() => {
    try {
      return getEventsSync();
    } catch {
      return [];
    }
  });
  const [isLoading, setIsLoading] = useState(false);

  // Filters matching screenshot
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedType, setSelectedType] = useState('ALL');
  const [sortBy, setSortBy] = useState('newest'); // newest, oldest, name

  // Delete modal candidate
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [scannedMap, setScannedMap] = useState({});
  const [rosterMap, setRosterMap] = useState({});
  const [rawAttendanceMap, setRawAttendanceMap] = useState({});
  const [rosterBanner, setRosterBanner] = useState(null);
  const [managingRosterEvent, setManagingRosterEvent] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [breakdownEvent, setBreakdownEvent] = useState(null);
  const [iicStatusEvent, setIicStatusEvent] = useState(null);
  const [assigningEvent, setAssigningEvent] = useState(null);

  const loadEvents = async () => {
    try {
      const [list, summary, rawSummary] = await Promise.all([
        getEvents(),
        getAllScannedAttendanceSummary().catch(() => ({ attendanceByEvent: {}, rostersByEvent: {} })),
        getAllRawAttendanceSummary().catch(() => ({}))
      ]);
      setEvents(list);
      setScannedMap(summary.attendanceByEvent || {});
      setRosterMap(summary.rostersByEvent || {});
      setRawAttendanceMap(rawSummary || {});
    } catch (err) {
      console.error('Failed to load events:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
    const unsubEvents = subscribeToEvents((list) => {
      setEvents(list);
    });
    const handleSummaryChanged = () => {
      Promise.all([
        getAllScannedAttendanceSummary().catch(() => ({ attendanceByEvent: {}, rostersByEvent: {} })),
        getAllRawAttendanceSummary().catch(() => ({}))
      ]).then(([summary, rawSummary]) => {
        setScannedMap(summary.attendanceByEvent || {});
        setRosterMap(summary.rostersByEvent || {});
        setRawAttendanceMap(rawSummary || {});
      }).catch(() => {});
    };
    window.addEventListener('smart_att_attendance_updated', handleSummaryChanged);
    window.addEventListener('smart_att_roster_updated', handleSummaryChanged);
    window.addEventListener('smart_att_raw_attendance_updated', handleSummaryChanged);
    window.addEventListener('storage', handleSummaryChanged);
    return () => {
      if (unsubEvents) unsubEvents();
      window.removeEventListener('smart_att_attendance_updated', handleSummaryChanged);
      window.removeEventListener('smart_att_roster_updated', handleSummaryChanged);
      window.removeEventListener('smart_att_raw_attendance_updated', handleSummaryChanged);
      window.removeEventListener('storage', handleSummaryChanged);
    };
  }, []);

  const handleUploadEventRoster = async (ev, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !ev?.id) return;
    try {
      const parsed = await parseEventRosterExcel(file);
      const saved = await saveEventRoster(ev.id, parsed.students, file.name);
      setRosterMap(prev => ({ ...prev, [ev.id]: saved }));
      setRosterBanner({ type: 'success', text: `Uploaded ${saved.totalStudents} registered student(s) for "${ev.eventName}" and saved to Firebase.` });
      setTimeout(() => setRosterBanner(null), 4000);
    } catch (err) {
      setRosterBanner({ type: 'error', text: err.message || 'Failed to parse Excel roster.' });
    }
  };

  const handleUploadRawAttendance = async (ev, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !ev?.id) return;
    try {
      const parsed = await parseRawAttendanceExcel(file);
      const saved = await saveEventRawAttendance(ev.id, parsed.regNumbers, parsed.filename);
      setRawAttendanceMap(prev => ({ ...prev, [ev.id]: saved }));
      setRosterBanner({
        type: 'success',
        text: `Uploaded Raw Excel (${saved.totalStudents} students from "${saved.filename}") for "${ev.eventName}". Open "IIC Member Status" to view mapping.`
      });
      setTimeout(() => setRosterBanner(null), 5000);
    } catch (err) {
      setRosterBanner({ type: 'error', text: err.message || 'Failed to parse raw Excel file.' });
    }
  };

  const handleClear = () => {
    setSearchQuery('');
    setFromDate('');
    setToDate('');
    setSelectedType('ALL');
    setSortBy('newest');
  };

  const filteredEvents = useMemo(() => {
    let result = [...events];

    // Search query: event name or venue
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(ev => {
        const nameMatch = ev.eventName?.toLowerCase().includes(q);
        const coordMatch = ev.coordinatorName?.toLowerCase().includes(q);
        const venueMatch = ev.days?.some(d => d.venue?.toLowerCase().includes(q));
        const schoolMatch = ev.school?.toLowerCase().includes(q);
        return nameMatch || coordMatch || venueMatch || schoolMatch;
      });
    }

    // Date range filter
    if (fromDate) {
      result = result.filter(ev => {
        return ev.days?.some(d => d.date && d.date >= fromDate);
      });
    }
    if (toDate) {
      result = result.filter(ev => {
        return ev.days?.some(d => d.date && d.date <= toDate);
      });
    }

    // Event type filter
    if (selectedType !== 'ALL') {
      result = result.filter(ev => ev.eventType === selectedType);
    }

    // Sorting
    result.sort((a, b) => {
      const dateA = a.days?.[0]?.date || a.createdAt || '';
      const dateB = b.days?.[0]?.date || b.createdAt || '';

      if (sortBy === 'newest') return dateB.localeCompare(dateA);
      if (sortBy === 'oldest') return dateA.localeCompare(dateB);
      if (sortBy === 'name') return (a.eventName || '').localeCompare(b.eventName || '');
      return 0;
    });

    return result;
  }, [events, searchQuery, fromDate, toDate, selectedType, sortBy]);

  const handleDeleteConfirm = async () => {
    if (!deleteCandidate) return;
    try {
      await deleteEvent(deleteCandidate.id);
      setEvents(prev => prev.filter(e => e.id !== deleteCandidate.id));
      setDeleteCandidate(null);
    } catch (err) {
      console.error('Delete event failed:', err);
    }
  };

  return (
    <div className="exact-admin-events-tab">
      {/* Exact Filter Row from Screenshot */}
      <div className="exact-admin-filter-bar">
        {/* Search input */}
        <input
          type="text"
          className="exact-admin-input search-input"
          placeholder="Search event name / venue"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        {/* Date range pickers */}
        <div className="exact-admin-date-range">
          <input
            type="date"
            className="exact-admin-input date-input"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <span className="exact-to-sep">to</span>
          <input
            type="date"
            className="exact-admin-input date-input"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>

        {/* Event Types dropdown */}
        <select
          className="exact-admin-select"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value)}
        >
          <option value="ALL">All Event Types</option>
          {EVENT_TYPES.map(t => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        {/* Sort dropdown */}
        <select
          className="exact-admin-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="name">Event Name (A-Z)</option>
        </select>

        {/* Clear button */}
        <button
          type="button"
          className="exact-btn-clear"
          onClick={handleClear}
        >
          Clear
        </button>
      </div>

      {/* Subtitle counter matching Screenshot: Showing 1–4 of 4 events */}
      <div className="exact-showing-count">
        Showing {filteredEvents.length > 0 ? `1–${filteredEvents.length}` : '0'} of {filteredEvents.length} events
      </div>

      {rosterBanner && (
        <div className={`exact-alert-box ${rosterBanner.type === 'error' ? 'exact-alert-error' : 'exact-alert-success'}`} style={{ marginBottom: 12 }}>
          {rosterBanner.text}
        </div>
      )}

      {/* Events Table */}
      <div className="exact-table-responsive">
        <table className="exact-admin-table">
          <thead>
            <tr>
              <th style={{ width: '36px' }}>#</th>
              <th>Event Name</th>
              <th>Faculty Coordinator</th>
              <th>School</th>
              <th>Phone Number</th>
              <th>Event Type</th>
              <th>Day Type</th>
              <th>Date, Venue & Time</th>
              <th>Scanner Roster & Attendance</th>
              <th style={{ width: '90px' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredEvents.length > 0 ? (
              filteredEvents.map((ev, idx) => {
                const firstDay = ev.days?.[0] || {};
                const isMulti = Boolean(ev.isMultiDay || (ev.days && ev.days.length > 1));

                return (
                  <tr key={ev.id || idx}>
                    <td className="cell-row-num">{idx + 1}</td>
                    <td className="cell-event-name">{ev.eventName}</td>
                    <td className="cell-coord-name">{ev.coordinatorName}</td>
                    <td className="cell-school">{ev.school}</td>
                    <td className="cell-phone">{ev.coordinatorContact || ev.phoneNumber || '–'}</td>
                    <td>
                      <span className="exact-event-type-badge">{ev.eventType}</span>
                    </td>
                    <td className="cell-day-type">
                      {isMulti ? (
                        <div className="exact-day-type-multi">
                          <span>Multi-</span>
                          <span>day</span>
                        </div>
                      ) : (
                        <span className="exact-day-type-single">Single Day</span>
                      )}
                    </td>
                    <td>
                      {isMulti && ev.days && ev.days.length > 0 ? (
                        <div className="exact-dvt-multiday">
                          {ev.days.map((d, dIdx) => (
                            <div key={dIdx} className="dvt-day-entry">
                              <div className="dvt-day-title">Day {d.dayIndex || dIdx + 1} {formatDateDDMMYYYY(d.date)}</div>
                              <div className="dvt-venue-line">
                                <MapPin size={12} style={{ color: '#dc2626', flexShrink: 0 }} /> {d.venue || 'Campus'}
                              </div>
                              {d.startTime && (
                                <div className="dvt-time-line">
                                  {d.startTime} - {d.endTime || ''}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="exact-dvt-singleday">
                          <div className="dvt-date-title">{formatDateDDMMYYYY(firstDay.date)}</div>
                          <div className="dvt-venue-line">
                            <MapPin size={12} style={{ color: '#dc2626', flexShrink: 0 }} /> {firstDay.venue || 'Campus'}
                          </div>
                          {firstDay.startTime && (
                            <div className="dvt-time-line">
                              {firstDay.startTime} - {firstDay.endTime || ''}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="admin-scanner-actions-cell">
                        <input
                          id={`admin-roster-input-${ev.id}`}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadEventRoster(ev, e)}
                        />
                        <button
                          type="button"
                          className="btn-admin-roster-mini"
                          onClick={() => {
                            if (rosterMap[ev.id]?.totalStudents > 0) {
                              setManagingRosterEvent(ev);
                            } else {
                              document.getElementById(`admin-roster-input-${ev.id}`)?.click();
                            }
                          }}
                          title={
                            rosterMap[ev.id]?.totalStudents > 0
                              ? 'View, delete individual students, delete all, or upload new roster Excel'
                              : 'Upload Registered Students Excel (Reg No, Name, Email)'
                          }
                        >
                          {rosterMap[ev.id]?.totalStudents > 0 ? <Users size={12} /> : <Upload size={12} />}
                          <span>
                            {rosterMap[ev.id]?.totalStudents > 0
                              ? `Manage Roster (${rosterMap[ev.id].totalStudents})`
                              : 'Upload Roster'}
                          </span>
                        </button>

                        {scannedMap[ev.id]?.length > 0 ? (
                          <button
                            type="button"
                            className="btn-admin-scanned-dl"
                            onClick={() => downloadAuthenticatedExcelExport({ eventId: ev.id })}
                            title="Download Scanned Registration Numbers Excel for Segregation"
                          >
                            <Download size={12} />
                            <span>Scanned Excel ({scannedMap[ev.id].length})</span>
                          </button>
                        ) : (
                          <span className="no-scanned-hint">
                            <FileSpreadsheet size={12} /> 0 scanned
                          </span>
                        )}

                        <button
                          type="button"
                          className="btn-admin-breakdown"
                          onClick={() => setBreakdownEvent(ev)}
                          title="View Registered, Attended, Onspot & Absent breakdown lists"
                        >
                          <BarChart3 size={12} />
                          <span>Breakdown</span>
                        </button>

                        <input
                          id={`admin-raw-excel-input-${ev.id}`}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadRawAttendance(ev, e)}
                        />
                        <button
                          type="button"
                          className="btn-admin-roster-mini"
                          onClick={() => document.getElementById(`admin-raw-excel-input-${ev.id}`)?.click()}
                          title={
                            rawAttendanceMap[ev.id]?.totalStudents > 0
                              ? `Raw Excel loaded: ${rawAttendanceMap[ev.id].filename} (${rawAttendanceMap[ev.id].totalStudents} students) — click to replace`
                              : 'Upload raw attendance Excel if not scanned by system'
                          }
                        >
                          <Upload size={12} />
                          <span>
                            {rawAttendanceMap[ev.id]?.totalStudents > 0
                              ? `Raw Excel (${rawAttendanceMap[ev.id].totalStudents})`
                              : 'Upload Raw Excel'}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="btn-admin-breakdown"
                          onClick={() => setIicStatusEvent(ev)}
                          title="Check which IIC 2026-27 Members attended vs didn't attend"
                          style={{ background: '#f5f3ff', color: '#190059', borderColor: '#c4b5fd', fontWeight: 700 }}
                        >
                          <UserCheck size={12} />
                          <span>IIC Member Status</span>
                        </button>

                        <button
                          type="button"
                          className="btn-admin-breakdown"
                          onClick={() => setAssigningEvent(ev)}
                          title="Assign or unassign coordinators by Registration Number"
                        >
                          <ShieldCheck size={12} />
                          <span>Coordinators</span>
                        </button>
                      </div>
                    </td>
                    <td>
                      <div className="admin-row-actions-group">
                        <button
                          type="button"
                          className="btn-admin-edit-blue"
                          onClick={() => setEditingEvent(ev)}
                          title="Edit Event Timing & Details"
                        >
                          <Pencil size={13} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="exact-btn-delete-red"
                          onClick={() => setDeleteCandidate(ev)}
                          title="Delete Event"
                        >
                          <Trash2 size={13} />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="10" className="exact-table-empty">
                  {isLoading ? 'Loading events...' : 'No registered events match the filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Manage Registered Participants Modal */}
      {managingRosterEvent && (
        <RosterManagerModal
          event={managingRosterEvent}
          roster={rosterMap[managingRosterEvent.id] || null}
          isAdmin={true}
          onRosterUpdated={(updated) => {
            setRosterMap(prev => {
              const next = { ...prev };
              if (updated) next[managingRosterEvent.id] = updated;
              else delete next[managingRosterEvent.id];
              return next;
            });
          }}
          onClose={() => setManagingRosterEvent(null)}
        />
      )}

      {/* Attendance & Registration Breakdown Modal */}
      {breakdownEvent && (
        <AttendanceBreakdownModal
          event={breakdownEvent}
          roster={rosterMap[breakdownEvent.id] || null}
          attendanceRecords={scannedMap[breakdownEvent.id] || []}
          onClose={() => setBreakdownEvent(null)}
        />
      )}

      {/* IIC 2026-27 Member Status Modal */}
      {iicStatusEvent && (
        <IICMemberStatusModal
          event={iicStatusEvent}
          attendanceRecords={scannedMap[iicStatusEvent.id] || []}
          rawAttendance={rawAttendanceMap[iicStatusEvent.id] || null}
          onRawAttendanceUpdated={(updated) => {
            setRawAttendanceMap(prev => {
              const next = { ...prev };
              if (updated) next[iicStatusEvent.id] = updated;
              else delete next[iicStatusEvent.id];
              return next;
            });
          }}
          onClose={() => setIicStatusEvent(null)}
        />
      )}

      {/* Edit Event Modal */}
      {editingEvent && (
        <EditEventModal
          event={editingEvent}
          onSaved={(updatedEv) => {
            setEvents(prev => prev.map(e => (e.id === updatedEv.id ? updatedEv : e)));
            setRosterBanner({
              type: 'success',
              text: `Updated "${updatedEv.eventName}" successfully.`
            });
          }}
          onClose={() => setEditingEvent(null)}
        />
      )}

      {/* Assign Coordinators Modal */}
      {assigningEvent && (
        <AssignCoordinatorsModal
          event={assigningEvent}
          onClose={() => setAssigningEvent(null)}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteCandidate && (
        <div className="modal-backdrop">
          <div className="modal-card modal-card-small">
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: '#b91c1c' }}>Confirm Event Deletion</h3>
              <p className="modal-desc" style={{ marginTop: '8px' }}>
                Are you sure you want to permanently delete <strong>{deleteCandidate.eventName}</strong>?
              </p>
            </div>
            <div className="modal-footer-dual" style={{ marginTop: '20px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="exact-btn-clear"
                onClick={() => setDeleteCandidate(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="exact-btn-delete-red"
                style={{ padding: '8px 18px', fontSize: '13px' }}
                onClick={handleDeleteConfirm}
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
