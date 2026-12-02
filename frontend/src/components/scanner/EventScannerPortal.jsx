/**
 * Main Mobile ID Scanner Portal Component
 * Orchestrates the full event-based attendance workflow:
 * 1. Event Selection (Search & pick registered event)
 * 2. Live Barcode Scanning & Instant Attendance Recording
 * 3. Live Dashboard with Real-time Scanned Log
 * 4. Excel Attendance Report Generation & Download
 * 5. Optional Web NFC / RFID Reader Integration
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar,
  MapPin,
  Clock,
  User,
  Search,
  CheckCircle2,
  Camera,
  Download,
  ArrowLeft,
  FileSpreadsheet,
  ChevronRight,
  ShieldCheck,
  RefreshCw,
  Smartphone,
  Upload,
  Users,
  Trash2,
  X
} from 'lucide-react';
import MobileIDScanner from './MobileIDScanner';
import LiveAttendanceDashboard from './LiveAttendanceDashboard';
import RosterManagerModal from './RosterManagerModal';
import {
  getEvents,
  getEventsSync
} from '../../services/dataService';
import {
  getEventAttendance,
  subscribeToEventAttendance,
  recordStudentAttendance,
  generateEventAttendanceExcel,
  parseEventRosterExcel,
  saveEventRoster,
  getEventRoster,
  subscribeToEventRoster,
  clearEventRoster,
  getAllScannedAttendanceSummary
} from '../../services/eventAttendanceService';

const SESSION_STAGES = {
  SELECT_EVENT: 'SELECT_EVENT',
  SCANNING: 'SCANNING',
  SUMMARY: 'SUMMARY'
};

export default function EventScannerPortal({ onBackToLogin }) {
  const [stage, setStage] = useState(SESSION_STAGES.SELECT_EVENT);
  const [events, setEvents] = useState(() => {
    try {
      return getEventsSync();
    } catch {
      return [];
    }
  });
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [eventRoster, setEventRoster] = useState(null);
  const [rosterStatusMsg, setRosterStatusMsg] = useState(null);
  const [isUploadingRoster, setIsUploadingRoster] = useState(false);
  const [scannedSummaryMap, setScannedSummaryMap] = useState({});
  const [rosterSummaryMap, setRosterSummaryMap] = useState({});
  const [searchEventQuery, setSearchEventQuery] = useState('');
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [isRosterModalOpen, setIsRosterModalOpen] = useState(false);

  // Load registered events + scanned attendance & roster summary from Firebase
  const loadEventsList = async () => {
    setIsLoadingEvents(true);
    try {
      const [list, summary] = await Promise.all([
        getEvents(),
        getAllScannedAttendanceSummary().catch(() => ({ attendanceByEvent: {}, rostersByEvent: {} }))
      ]);
      setEvents(list);
      setScannedSummaryMap(summary.attendanceByEvent || {});
      setRosterSummaryMap(summary.rostersByEvent || {});
    } catch (err) {
      console.warn('Failed to load events:', err);
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    loadEventsList();

    const handleEventsChange = () => {
      setEvents(getEventsSync());
      loadEventsList();
    };

    window.addEventListener('smart_att_events_changed', handleEventsChange);
    window.addEventListener('smart_att_attendance_updated', handleEventsChange);
    window.addEventListener('smart_att_roster_updated', handleEventsChange);
    window.addEventListener('storage', handleEventsChange);

    return () => {
      window.removeEventListener('smart_att_events_changed', handleEventsChange);
      window.removeEventListener('smart_att_attendance_updated', handleEventsChange);
      window.removeEventListener('smart_att_roster_updated', handleEventsChange);
      window.removeEventListener('storage', handleEventsChange);
    };
  }, []);

  // Subscribe to live attendance & participant roster when an event is active
  useEffect(() => {
    if (!selectedEvent || stage !== SESSION_STAGES.SCANNING) return;

    const unsubAtt = subscribeToEventAttendance(selectedEvent.id, (records) => {
      setAttendanceRecords(records);
    });
    const unsubRoster = subscribeToEventRoster(selectedEvent.id, (roster) => {
      setEventRoster(roster);
    });

    return () => {
      if (unsubAtt) unsubAtt();
      if (unsubRoster) unsubRoster();
    };
  }, [selectedEvent, stage]);

  // Filter events by search query
  const filteredEvents = useMemo(() => {
    if (!searchEventQuery.trim()) return events;
    const q = searchEventQuery.toLowerCase().trim();
    return events.filter(e =>
      e.eventName?.toLowerCase().includes(q) ||
      e.coordinatorName?.toLowerCase().includes(q) ||
      e.school?.toLowerCase().includes(q) ||
      e.days?.some(d => d.venue?.toLowerCase().includes(q) || d.date?.includes(q))
    );
  }, [events, searchEventQuery]);

  // Start attendance scanning for selected event
  const handleStartAttendance = async (event) => {
    setSelectedEvent(event);
    setRosterStatusMsg(null);
    const [existingAtt, existingRoster] = await Promise.all([
      getEventAttendance(event.id),
      getEventRoster(event.id)
    ]);
    setAttendanceRecords(existingAtt);
    setEventRoster(existingRoster);
    setStage(SESSION_STAGES.SCANNING);
  };

  // Upload Registered Students Excel (Reg No, Name, Email)
  const handleRosterFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEvent) return;

    setIsUploadingRoster(true);
    setRosterStatusMsg(null);
    try {
      const parsed = await parseEventRosterExcel(file);
      const saved = await saveEventRoster(selectedEvent.id, parsed.students, file.name);
      setEventRoster(saved);
      setRosterStatusMsg({
        type: 'success',
        text: `Loaded ${saved.totalStudents} registered student(s) from "${file.name}" and saved to Firebase.`
      });
    } catch (err) {
      setRosterStatusMsg({
        type: 'error',
        text: err.message || 'Failed to read participant Excel file.'
      });
    } finally {
      setIsUploadingRoster(false);
    }
  };

  const handleClearRoster = async () => {
    if (!selectedEvent) return;
    await clearEventRoster(selectedEvent.id);
    setEventRoster(null);
    setRosterStatusMsg({ type: 'info', text: 'Participant list cleared. Scanner is now in Open Scan Mode.' });
  };

  // Student scanned callback
  const handleStudentScanned = useCallback(async (regNo, method = 'Mobile Barcode Scanner', options = {}) => {
    if (!selectedEvent) return { success: false, message: 'No event selected' };
    const res = await recordStudentAttendance({
      event: selectedEvent,
      regNo,
      method,
      bypassRosterCheck: Boolean(options?.bypassRosterCheck)
    });
    return res;
  }, [selectedEvent]);

  // Finish scanning session
  const handleFinishScanning = () => {
    setStage(SESSION_STAGES.SUMMARY);
  };

  // Resume scanning
  const handleResumeScanning = () => {
    setStage(SESSION_STAGES.SCANNING);
  };

  // Back to event selection
  const handleBackToEvents = () => {
    setSelectedEvent(null);
    setAttendanceRecords([]);
    setStage(SESSION_STAGES.SELECT_EVENT);
  };

  return (
    <div className="scanner-standalone-wrapper">
      {/* Standalone Institutional Header Bar */}
      <header className="scanner-standalone-header">
        <div className="scanner-topbar-nav">
          {onBackToLogin && (
            <button
              type="button"
              className="btn-back-to-login-pill"
              onClick={onBackToLogin}
            >
              <ArrowLeft size={15} />
              <span>Back to Portal Login</span>
            </button>
          )}
          <span className="scanner-no-auth-pill">
            <ShieldCheck size={14} />
            <span>Open Coordinator Scanner • No Login Required</span>
          </span>
        </div>

        <div className="center-institutional-branding">
          <div className="logos-row-center">
            <img src="/vit-logo.png" alt="Vellore Institute of Technology" className="official-vit-logo" />
            <img src="/iic-logo.png" alt="Institution's Innovation Council" className="official-iic-logo" />
          </div>
          <p className="inst-office-text">
            Office of Innovation, Startup and Technology Transfer (VIT-IST)
          </p>
          <h1 className="inst-main-title">
            SMART ATTENDANCE SEGREGATOR — ID SCANNER
          </h1>
        </div>
      </header>

      <div className="exact-form-outer-card scanner-portal-outer-card">
      {/* -------------------------------------------------------------------
          STAGE 1: EVENT SELECTION
          ------------------------------------------------------------------- */}
      {stage === SESSION_STAGES.SELECT_EVENT && (
        <div className="event-selection-stage">
          <div className="scanner-portal-header">
            <div className="header-badge-tag">
              <Smartphone size={14} />
              <span>Live Event ID Scanner</span>
            </div>
            <h2 className="scanner-portal-title">Select Registered Event</h2>
            <p className="scanner-portal-sub">
              All events registered in the Admin Portal appear here automatically. Pick an event to begin scanning student ID cards.
            </p>
          </div>

          {/* Search Bar */}
          <div className="event-search-bar-row">
            <div className="search-input-wrapper-lg">
              <Search size={18} className="search-icon-purple" />
              <input
                type="text"
                className="event-search-input"
                placeholder="Search event name, venue, date, or coordinator..."
                value={searchEventQuery}
                onChange={(e) => setSearchEventQuery(e.target.value)}
              />
              {searchEventQuery && (
                <button
                  type="button"
                  className="btn-clear-search-pill"
                  onClick={() => setSearchEventQuery('')}
                >
                  <X size={13} /> Clear
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn-refresh-events"
              onClick={loadEventsList}
              title="Refresh events list from database"
            >
              <RefreshCw size={15} className={isLoadingEvents ? 'spinning-icon' : ''} />
              <span>{isLoadingEvents ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>

          {/* Events Grid */}
          <div className="scanner-events-grid">
            {filteredEvents.length > 0 ? (
              filteredEvents.map((ev) => {
                const firstDay = ev.days?.[0] || {};
                const dateDisplay = firstDay.date || ev.date || 'Scheduled';
                const venueDisplay = firstDay.venue || ev.venue || 'Campus';
                const timeDisplay = firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : 'Scheduled';
                const isMulti = ev.isMultiDay || (ev.days && ev.days.length > 1);

                return (
                  <div key={ev.id} className="scanner-event-card">
                    <div className="event-card-top">
                      <span className="event-type-chip">
                        {ev.eventType || 'Event'}
                      </span>
                      {isMulti && (
                        <span className="event-multi-chip">
                          Multi-Day ({ev.days.length} Days)
                        </span>
                      )}
                    </div>

                    <h3 className="event-card-name">{ev.eventName}</h3>

                    <div className="event-card-details">
                      <div className="detail-item">
                        <Calendar size={14} className="detail-icon" />
                        <span>{dateDisplay}</span>
                      </div>
                      <div className="detail-item">
                        <Clock size={14} className="detail-icon" />
                        <span>{timeDisplay}</span>
                      </div>
                      <div className="detail-item">
                        <MapPin size={14} className="detail-icon" />
                        <span>{venueDisplay}</span>
                      </div>
                      <div className="detail-item">
                        <User size={14} className="detail-icon" />
                        <span>{ev.coordinatorName || 'Faculty'} ({ev.school || 'VIT'})</span>
                      </div>
                    </div>

                    {(rosterSummaryMap[ev.id] || (scannedSummaryMap[ev.id]?.length > 0)) && (
                      <div className="event-card-saved-badges">
                        {rosterSummaryMap[ev.id] && (
                          <span className="saved-pill pill-roster">
                            <Users size={12} /> {rosterSummaryMap[ev.id].totalStudents} Registered
                          </span>
                        )}
                        {scannedSummaryMap[ev.id]?.length > 0 && (
                          <span className="saved-pill pill-scanned">
                            <CheckCircle2 size={12} /> {scannedSummaryMap[ev.id].length} Scanned
                          </span>
                        )}
                      </div>
                    )}

                    <div className="event-card-footer">
                      <button
                        type="button"
                        className="btn-start-event-attendance"
                        onClick={() => handleStartAttendance(ev)}
                      >
                        <Camera size={16} />
                        <span>Start OD Scanning</span>
                        <ChevronRight size={16} />
                      </button>

                      {scannedSummaryMap[ev.id]?.length > 0 && (
                        <button
                          type="button"
                          className="btn-card-download-saved-excel"
                          onClick={() => generateEventAttendanceExcel(ev, scannedSummaryMap[ev.id])}
                        >
                          <Download size={14} />
                          <span>Download Scanned Excel ({scannedSummaryMap[ev.id].length})</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="no-events-placeholder">
                <Calendar size={48} className="empty-calendar-icon" />
                <h4>No Events Found</h4>
                <p>
                  {searchEventQuery
                    ? 'No registered events matched your search keywords.'
                    : 'No registered events are currently in the system. Go to "Event Registration" to register an event first.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------
          STAGE 2: ACTIVE SCANNING SESSION & LIVE DASHBOARD
          ------------------------------------------------------------------- */}
      {stage === SESSION_STAGES.SCANNING && selectedEvent && (
        <div className="active-scanning-stage">
          {/* Active Event Banner */}
          <div className="active-event-header-banner">
            <div className="header-banner-left">
              <button
                type="button"
                className="btn-back-link"
                onClick={handleBackToEvents}
                title="Back to Event Selection"
              >
                <ArrowLeft size={16} />
                <span>Switch Event</span>
              </button>
              <h3 className="active-event-title">{selectedEvent.eventName}</h3>
              <div className="active-event-meta-tags">
                <span className="meta-tag">
                  <Calendar size={13} />
                  <span>{selectedEvent.days?.[0]?.date || selectedEvent.date || 'Today'}</span>
                </span>
                <span className="meta-tag">
                  <MapPin size={13} />
                  <span>{selectedEvent.days?.[0]?.venue || selectedEvent.venue || 'Campus'}</span>
                </span>
                <span className="meta-tag">
                  <User size={13} />
                  <span>{selectedEvent.coordinatorName || 'Coordinator'}</span>
                </span>
              </div>
            </div>

            <div className="header-banner-right">
              <button
                type="button"
                className="btn-finish-scanning"
                onClick={handleFinishScanning}
              >
                <CheckCircle2 size={16} />
                <span>Finish Scanning</span>
              </button>
            </div>
          </div>

          {/* Registered Students Excel Upload / Status Bar */}
          <div className="roster-upload-bar-card">
            <div className="roster-bar-left">
              <div className="roster-icon-box">
                <Users size={18} />
              </div>
              <div>
                <h4 className="roster-bar-title">
                  {eventRoster && eventRoster.totalStudents > 0
                    ? `Registered Participants Loaded: ${eventRoster.totalStudents} Students`
                    : 'Registered Participants List (Optional Excel Upload)'}
                </h4>
                <p className="roster-bar-sub">
                  {eventRoster && eventRoster.totalStudents > 0
                    ? `Source: ${eventRoster.filename} — Unlisted students trigger a Decline / Manual OD prompt.`
                    : 'Upload an Excel (.xlsx / .xls / .csv) with Reg. No, Name & Email to verify attendees automatically.'}
                </p>
              </div>
            </div>

            <div className="roster-bar-actions">
              <input
                id="scanner-roster-upload-input"
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={handleRosterFileUpload}
              />
              <button
                type="button"
                className="btn-upload-roster-purple"
                disabled={isUploadingRoster}
                onClick={() => document.getElementById('scanner-roster-upload-input')?.click()}
              >
                <Upload size={14} />
                <span>
                  {isUploadingRoster
                    ? 'Parsing Excel...'
                    : (eventRoster?.totalStudents > 0 ? 'Replace Excel' : 'Upload Participant Excel')}
                </span>
              </button>
              {eventRoster && eventRoster.totalStudents > 0 && (
                <>
                  <button
                    type="button"
                    className="btn-view-roster-outline"
                    onClick={() => setIsRosterModalOpen(true)}
                    title="View or delete individual registered students"
                  >
                    <Users size={14} />
                    <span>View / Edit List ({eventRoster.totalStudents})</span>
                  </button>
                  <button
                    type="button"
                    className="btn-clear-roster-outline"
                    onClick={handleClearRoster}
                    title="Delete entire participant list and switch to Open Scan Mode"
                  >
                    <Trash2 size={14} />
                    <span>Delete All</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {isRosterModalOpen && selectedEvent && (
            <RosterManagerModal
              event={selectedEvent}
              roster={eventRoster}
              onRosterUpdated={(updated) => setEventRoster(updated)}
              onClose={() => setIsRosterModalOpen(false)}
            />
          )}

          {rosterStatusMsg && (
            <div className={`roster-feedback-banner type-${rosterStatusMsg.type}`}>
              <span>{rosterStatusMsg.text}</span>
              <button type="button" className="btn-close-banner" onClick={() => setRosterStatusMsg(null)}>
                <X size={14} />
              </button>
            </div>
          )}

          {/* Stacked Vertical Flow: Camera Scanner on Top, Scanned Reg.No / Date / Time Table Directly Below */}
          <div className="scanner-stacked-flow">
            <div className="scanner-primary-section">
              <MobileIDScanner
                selectedEvent={selectedEvent}
                onStudentScanned={handleStudentScanned}
              />
            </div>

            <div className="scanner-dashboard-below-section">
              <LiveAttendanceDashboard
                selectedEvent={selectedEvent}
                attendanceRecords={attendanceRecords}
                onFinishSession={handleFinishScanning}
              />
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------
          STAGE 3: SESSION FINISHED & SUMMARY REPORT
          ------------------------------------------------------------------- */}
      {stage === SESSION_STAGES.SUMMARY && selectedEvent && (
        <div className="scanning-summary-stage">
          <div className="summary-finished-card">
            <div className="finished-badge-icon">
              <CheckCircle2 size={48} className="finished-check" />
            </div>
            <h2 className="finished-title">Scanning Session Finished!</h2>
            <p className="finished-sub">
              Attendance records for <strong>{selectedEvent.eventName}</strong> have been securely recorded in the database.
            </p>

            {/* Quick Stat Tiles */}
            <div className="summary-stats-tiles">
              <div className="summary-stat-box">
                <span className="stat-label">Total Present</span>
                <h3 className="stat-number">{attendanceRecords.length}</h3>
              </div>
              <div className="summary-stat-box">
                <span className="stat-label">Event Date</span>
                <h3 className="stat-number-sm">
                  {selectedEvent.days?.[0]?.date || selectedEvent.date || 'Today'}
                </h3>
              </div>
              <div className="summary-stat-box">
                <span className="stat-label">Venue</span>
                <h3 className="stat-number-sm">
                  {selectedEvent.days?.[0]?.venue || selectedEvent.venue || 'Campus'}
                </h3>
              </div>
            </div>

            {/* Primary Action: Excel Report Download */}
            <div className="summary-actions-group">
              <button
                type="button"
                className="btn-download-final-excel"
                onClick={() => generateEventAttendanceExcel(selectedEvent, attendanceRecords)}
                disabled={attendanceRecords.length === 0}
              >
                <FileSpreadsheet size={18} />
                <span>Download Official Attendance Excel Report</span>
              </button>

              <div className="summary-aux-actions">
                <button
                  type="button"
                  className="btn-resume-session"
                  onClick={handleResumeScanning}
                >
                  <Camera size={16} />
                  <span>Resume Scanning for This Event</span>
                </button>

                <button
                  type="button"
                  className="btn-back-events-list"
                  onClick={handleBackToEvents}
                >
                  <ArrowLeft size={16} />
                  <span>Back to Event List</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
