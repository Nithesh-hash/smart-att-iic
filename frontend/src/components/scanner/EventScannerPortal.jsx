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
  Users,
  X,
  LogOut,
  AlertCircle
} from 'lucide-react';
import MobileIDScanner from './MobileIDScanner';
import LiveAttendanceDashboard from './LiveAttendanceDashboard';
import RosterManagerModal from './RosterManagerModal';
import {
  getEventAttendance,
  subscribeToEventAttendance,
  recordStudentAttendance,
  getEventRoster,
  subscribeToEventRoster,
  getAllScannedAttendanceSummary,
  computeEventAttendanceBreakdown
} from '../../services/eventAttendanceService';
import { apiRequest, downloadAuthenticatedExcelExport } from '../../services/apiClient';
import { getPendingScansCount, flushPendingScanQueue } from '../../services/scanQueueService';
import AttendanceBreakdownModal from './AttendanceBreakdownModal';
import { isRunningAsStandalonePWA, triggerPWAInstall } from '../../utils/pwaInstall';

const SESSION_STAGES = {
  SELECT_EVENT: 'SELECT_EVENT',
  SCANNING: 'SCANNING',
  SUMMARY: 'SUMMARY'
};

export default function EventScannerPortal({ currentUser, onLogout }) {
  const isAdmin = currentUser?.role === 'admin';
  const [stage, setStage] = useState(SESSION_STAGES.SELECT_EVENT);
  const [events, setEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [sessionLabel, setSessionLabel] = useState('');
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [eventRoster, setEventRoster] = useState(null);
  const [scannedSummaryMap, setScannedSummaryMap] = useState({});
  const [rosterSummaryMap, setRosterSummaryMap] = useState({});
  const [searchEventQuery, setSearchEventQuery] = useState('');
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isRosterModalOpen, setIsRosterModalOpen] = useState(false);
  const [summaryBreakdownTab, setSummaryBreakdownTab] = useState(null);
  const [pendingQueueCount, setPendingQueueCount] = useState(() => getPendingScansCount());
  const [isStandalone, setIsStandalone] = useState(() => isRunningAsStandalonePWA());

  useEffect(() => {
    const onInstalled = () => setIsStandalone(true);
    const onQueueUpdate = (e) => {
      setPendingQueueCount(e?.detail?.count ?? getPendingScansCount());
    };
    window.addEventListener('pwa_installed', onInstalled);
    window.addEventListener('smart_att_scan_queue_updated', onQueueUpdate);
    flushPendingScanQueue().catch(() => {});
    return () => {
      window.removeEventListener('pwa_installed', onInstalled);
      window.removeEventListener('smart_att_scan_queue_updated', onQueueUpdate);
    };
  }, []);

  const summaryBreakdown = useMemo(
    () => computeEventAttendanceBreakdown(eventRoster, attendanceRecords),
    [eventRoster, attendanceRecords]
  );

  // Start attendance scanning for selected event
  const handleStartAttendance = useCallback(async (event) => {
    setSelectedEvent(event);
    const firstDay = event?.days?.[0] || {};
    const defaultSession = firstDay.startTime
      ? `${firstDay.startTime} - ${firstDay.endTime || ''}`.trim()
      : 'Main Session';
    setSessionLabel(defaultSession);

    const [existingAtt, existingRoster] = await Promise.all([
      getEventAttendance(event.id),
      getEventRoster(event.id)
    ]);
    setAttendanceRecords(existingAtt);
    setEventRoster(existingRoster);
    setStage(SESSION_STAGES.SCANNING);
  }, []);

  // Load ONLY events assigned to the authenticated user (or all for admin)
  const loadEventsList = useCallback(async ({ allowAutoSelect = false } = {}) => {
    setIsLoadingEvents(true);
    try {
      const [res, summary] = await Promise.all([
        apiRequest('/api/scanner/events'),
        getAllScannedAttendanceSummary().catch(() => ({ attendanceByEvent: {}, rostersByEvent: {} }))
      ]);
      const list = Array.isArray(res?.events) ? res.events : [];
      setEvents(list);
      setScannedSummaryMap(summary.attendanceByEvent || {});
      setRosterSummaryMap(summary.rostersByEvent || {});
      setHasLoadedOnce(true);

      // Auto-select if exactly 1 event is assigned and currently on event selection
      if (allowAutoSelect && list.length === 1) {
        await handleStartAttendance(list[0]);
      }
    } catch (err) {
      console.warn('Failed to load assigned scanner events:', err);
      setHasLoadedOnce(true);
    } finally {
      setIsLoadingEvents(false);
    }
  }, [handleStartAttendance]);

  useEffect(() => {
    loadEventsList({ allowAutoSelect: true });

    const handleSummaryChange = () => {
      getAllScannedAttendanceSummary()
        .then((summary) => {
          setScannedSummaryMap(summary.attendanceByEvent || {});
          setRosterSummaryMap(summary.rostersByEvent || {});
        })
        .catch(() => {});
    };

    window.addEventListener('smart_att_attendance_updated', handleSummaryChange);
    window.addEventListener('smart_att_roster_updated', handleSummaryChange);
    window.addEventListener('smart_att_events_changed', () => loadEventsList());

    return () => {
      window.removeEventListener('smart_att_attendance_updated', handleSummaryChange);
      window.removeEventListener('smart_att_roster_updated', handleSummaryChange);
      window.removeEventListener('smart_att_events_changed', () => loadEventsList());
    };
  }, [loadEventsList]);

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

  // Student scanned callback
  const handleStudentScanned = useCallback(async (regNo, method = 'Mobile Barcode Scanner', options = {}) => {
    if (!selectedEvent) return { success: false, message: 'No event selected' };
    const res = await recordStudentAttendance({
      event: selectedEvent,
      regNo,
      method,
      session: sessionLabel,
      recordedBy: currentUser?.name || currentUser?.email || 'Coordinator',
      bypassRosterCheck: Boolean(options?.bypassRosterCheck)
    });
    return res;
  }, [selectedEvent, sessionLabel, currentUser]);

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="scanner-no-auth-pill">
              <ShieldCheck size={14} />
              <span>
                {currentUser?.name || currentUser?.email} • {isAdmin ? 'Admin' : 'Coordinator'}
              </span>
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {pendingQueueCount > 0 && (
              <span className="saved-pill pill-scanned" title="Queued burst scans syncing to server">
                Pending Sync ({pendingQueueCount})
              </span>
            )}
            {!isStandalone && (
              <button
                type="button"
                className="btn-install-topbar"
                onClick={triggerPWAInstall}
                title="Install Smart Attendance as WebApp"
              >
                <Download size={14} />
                <span>Install WebApp</span>
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                className="btn-back-to-login-pill"
                onClick={onLogout}
                title="Sign out"
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
          </div>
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

                    {(rosterSummaryMap[ev.id]?.totalStudents > 0 || rosterSummaryMap[ev.id]?.onspotMode || (scannedSummaryMap[ev.id]?.length > 0)) && (
                      <div className="event-card-saved-badges">
                        {rosterSummaryMap[ev.id]?.onspotMode && (
                          <span className="saved-pill pill-onspot">
                            Onspot Mode
                          </span>
                        )}
                        {rosterSummaryMap[ev.id]?.totalStudents > 0 && (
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
                          onClick={() => downloadAuthenticatedExcelExport({ eventId: ev.id })}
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
                {hasLoadedOnce && events.length === 0 ? (
                  <>
                    <AlertCircle size={48} className="empty-calendar-icon" style={{ color: '#dc2626' }} />
                    <h4>No Events Assigned to Your Account</h4>
                    <p>
                      You are signed in as <strong>{currentUser?.email}</strong>, but no events are assigned to you yet. Scanning is blocked until an administrator assigns an event to your registration number ({currentUser?.reg_no}).
                    </p>
                  </>
                ) : (
                  <>
                    <Calendar size={48} className="empty-calendar-icon" />
                    <h4>{isLoadingEvents ? 'Loading Assigned Events...' : 'No Events Found'}</h4>
                    <p>
                      {searchEventQuery
                        ? 'No assigned events matched your search keywords.'
                        : 'Checking assigned events for your coordinator account...'}
                    </p>
                  </>
                )}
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
              {events.length > 1 && (
                <button
                  type="button"
                  className="btn-back-link"
                  onClick={handleBackToEvents}
                  title="Back to Event Selection"
                >
                  <ArrowLeft size={16} />
                  <span>Switch Event</span>
                </button>
              )}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#374151', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={13} />
                  <span>Timing / Session:</span>
                </span>
                {isAdmin ? (
                  <input
                    id="scanner-session-input"
                    type="text"
                    className="exact-form-input"
                    style={{ height: 32, width: 220, fontSize: 12.5, padding: '4px 10px' }}
                    value={sessionLabel}
                    onChange={(e) => setSessionLabel(e.target.value)}
                    placeholder="e.g. Morning Session / 9:00 AM - 12:00 PM"
                  />
                ) : (
                  <span
                    className="meta-tag"
                    style={{ background: '#f5f3ff', color: '#190059', border: '1px solid #ddd6fe', fontWeight: 600 }}
                    title="Event timing can only be edited by an Admin"
                  >
                    {sessionLabel || 'Main Session'}
                  </span>
                )}
              </div>
            </div>

            <div className="header-banner-right header-banner-right-stack">
              <button
                type="button"
                className="btn-student-list-above"
                onClick={() => setIsRosterModalOpen(true)}
                title={isAdmin ? 'Upload, view, or delete registered students' : 'View registered students and Onspot status (Admin controls edits)'}
              >
                <Users size={16} />
                <span>
                  Student list
                  {eventRoster?.onspotMode
                    ? ' (Onspot)'
                    : eventRoster?.totalStudents > 0
                      ? ` (${eventRoster.totalStudents})`
                      : ''}
                </span>
              </button>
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

          {isRosterModalOpen && selectedEvent && (
            <RosterManagerModal
              event={selectedEvent}
              roster={eventRoster}
              isAdmin={isAdmin}
              onRosterUpdated={(updated) => setEventRoster(updated)}
              onClose={() => setIsRosterModalOpen(false)}
            />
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
                eventRoster={eventRoster}
                isAdmin={isAdmin}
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

            {/* 4-Category Registration vs Attendance Breakdown (Clickable Lists) */}
            <div className="live-breakdown-strip summary-breakdown-strip">
              <button
                type="button"
                className="live-breakdown-pill"
                onClick={() => setSummaryBreakdownTab('registeredList')}
              >
                <span className="lb-label">Registered</span>
                <span className="lb-val">{summaryBreakdown.counts.totalRegistered}</span>
              </button>
              <button
                type="button"
                className="live-breakdown-pill pill-green"
                onClick={() => setSummaryBreakdownTab('registeredAttended')}
              >
                <span className="lb-label">Registered Attended</span>
                <span className="lb-val">{summaryBreakdown.counts.registeredAttended}</span>
              </button>
              <button
                type="button"
                className="live-breakdown-pill pill-blue"
                onClick={() => setSummaryBreakdownTab('onspotAttended')}
              >
                <span className="lb-label">Onspot Attended</span>
                <span className="lb-val">{summaryBreakdown.counts.onspotAttended}</span>
              </button>
              <button
                type="button"
                className="live-breakdown-pill pill-amber"
                onClick={() => setSummaryBreakdownTab('registeredAbsent')}
              >
                <span className="lb-label">Registered - Didn&apos;t Attend</span>
                <span className="lb-val">{summaryBreakdown.counts.registeredAbsent}</span>
              </button>
              {summaryBreakdown.counts.manualEntries > 0 && (
                <button
                  type="button"
                  className="live-breakdown-pill pill-amber"
                  onClick={() => setSummaryBreakdownTab('manualEntries')}
                >
                  <span className="lb-label">Manual Entries (Verify)</span>
                  <span className="lb-val">{summaryBreakdown.counts.manualEntries}</span>
                </button>
              )}
            </div>

            {summaryBreakdownTab && (
              <AttendanceBreakdownModal
                event={selectedEvent}
                roster={eventRoster}
                attendanceRecords={attendanceRecords}
                initialTab={summaryBreakdownTab}
                onClose={() => setSummaryBreakdownTab(null)}
              />
            )}

            {/* Primary Action: Excel Report Download */}
            <div className="summary-actions-group">
              <button
                type="button"
                className="btn-download-final-excel"
                onClick={() => downloadAuthenticatedExcelExport({ eventId: selectedEvent.id })}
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
