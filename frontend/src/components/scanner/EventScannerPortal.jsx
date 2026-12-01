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
  Radio,
  FileSpreadsheet,
  AlertTriangle,
  Sparkles,
  ChevronRight,
  ShieldCheck,
  RefreshCw,
  Award,
  Smartphone
} from 'lucide-react';
import MobileIDScanner from './MobileIDScanner';
import LiveAttendanceDashboard from './LiveAttendanceDashboard';
import {
  getEvents,
  getEventsSync
} from '../../services/dataService';
import {
  getEventAttendance,
  subscribeToEventAttendance,
  recordStudentAttendance,
  generateEventAttendanceExcel,
  extractRegNoFromScannedText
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
  const [searchEventQuery, setSearchEventQuery] = useState('');
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);

  // Web NFC State
  const [isNfcSupported, setIsNfcSupported] = useState(false);
  const [isNfcScanning, setIsNfcScanning] = useState(false);
  const [nfcFeedback, setNfcFeedback] = useState(null);

  // Load registered events
  const loadEventsList = async () => {
    setIsLoadingEvents(true);
    try {
      const list = await getEvents();
      setEvents(list);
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
    window.addEventListener('storage', handleEventsChange);

    // Detect Web NFC API support (Android Chrome on HTTPS)
    if (typeof window !== 'undefined' && 'NDEFReader' in window) {
      setIsNfcSupported(true);
    }

    return () => {
      window.removeEventListener('smart_att_events_changed', handleEventsChange);
      window.removeEventListener('storage', handleEventsChange);
    };
  }, []);

  // Subscribe to live attendance when an event is selected
  useEffect(() => {
    if (!selectedEvent || stage !== SESSION_STAGES.SCANNING) return;

    const unsubscribe = subscribeToEventAttendance(selectedEvent.id, (records) => {
      setAttendanceRecords(records);
    });

    return () => {
      if (unsubscribe) unsubscribe();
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
    const existing = await getEventAttendance(event.id);
    setAttendanceRecords(existing);
    setStage(SESSION_STAGES.SCANNING);
  };

  // Student scanned callback
  const handleStudentScanned = useCallback(async (regNo, method = 'Mobile Barcode Scanner') => {
    if (!selectedEvent) return { success: false, message: 'No event selected' };
    const res = await recordStudentAttendance({
      event: selectedEvent,
      regNo,
      method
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

  // Optional Web NFC Reader Integration
  const handleStartNfcScan = async () => {
    if (!isNfcSupported) {
      alert('Web NFC API is not supported by your current browser. Web NFC requires Google Chrome on an NFC-enabled Android phone with HTTPS.');
      return;
    }

    try {
      const ndef = new window.NDEFReader();
      await ndef.scan();
      setIsNfcScanning(true);
      setNfcFeedback('📡 NFC Reader active: Tap the student ID card to the back of your phone...');

      ndef.addEventListener('reading', async (event) => {
        const serialNumber = event.serialNumber || '';
        let extractedReg = null;

        // Try reading NDEF records if student ID written to tag
        for (const record of event.message.records) {
          if (record.recordType === 'text') {
            const textDecoder = new TextDecoder(record.encoding);
            const text = textDecoder.decode(record.data);
            extractedReg = extractRegNoFromScannedText(text);
            if (extractedReg) break;
          }
        }

        if (!extractedReg && serialNumber) {
          // If tag has only raw UID, check if UID mapped or prompt
          extractedReg = extractRegNoFromScannedText(serialNumber);
        }

        if (extractedReg) {
          const res = await handleStudentScanned(extractedReg, 'Web NFC');
          if (res?.success) {
            setNfcFeedback(`✅ NFC Tap Success: Marked present for ${extractedReg}`);
          } else if (res?.isDuplicate) {
            setNfcFeedback(`⚠️ Duplicate: ${extractedReg} already present`);
          }
        } else {
          setNfcFeedback(`ℹ️ NFC Card detected (Serial: ${serialNumber || 'Tag'}). No standard registration number found on tag text.`);
        }

        setTimeout(() => setNfcFeedback(null), 4000);
      });

      ndef.addEventListener('readingerror', () => {
        setNfcFeedback('⚠️ NFC read failed. Please hold the card still near your phone.');
        setTimeout(() => setNfcFeedback(null), 4000);
      });
    } catch (err) {
      console.warn('Web NFC error:', err);
      setIsNfcScanning(false);
      setNfcFeedback(`Could not start NFC: ${err.message || 'Permission denied'}`);
      setTimeout(() => setNfcFeedback(null), 4000);
    }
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
                  ✕ Clear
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

                    <div className="event-card-footer">
                      <button
                        type="button"
                        className="btn-start-event-attendance"
                        onClick={() => handleStartAttendance(ev)}
                      >
                        <Camera size={16} />
                        <span>Start Attendance</span>
                        <ChevronRight size={16} />
                      </button>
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

            {/* Optional Web NFC / RFID Information Card */}
            <div className="nfc-rfid-info-card">
              <div className="nfc-header-row">
                <div className="nfc-title-group">
                  <Radio size={16} className="nfc-icon-purple" />
                  <h5 className="nfc-card-title">Optional NFC / RFID Card Reader</h5>
                </div>
                {isNfcSupported ? (
                  <span className="nfc-status-badge badge-supported">
                    Web NFC Available
                  </span>
                ) : (
                  <span className="nfc-status-badge badge-unsupported">
                    Camera Barcode Preferred
                  </span>
                )}
              </div>

              <p className="nfc-explanation-text">
                <strong>Hardware Note:</strong> VIT Student ID cards feature a <strong>Code 128 printed barcode</strong> on the back and an embedded <strong>13.56 MHz / 125 kHz RFID chip</strong>. The camera scanner above reads the printed barcode instantly on all devices.
              </p>

              {isNfcSupported ? (
                <div className="nfc-action-box">
                  <button
                    type="button"
                    className={`btn-tap-nfc ${isNfcScanning ? 'nfc-scanning-active' : ''}`}
                    onClick={handleStartNfcScan}
                  >
                    <Radio size={16} />
                    <span>{isNfcScanning ? 'NFC Active: Tap Card to Phone' : 'Tap NFC ID Card'}</span>
                  </button>
                  {nfcFeedback && <p className="nfc-live-feedback">{nfcFeedback}</p>}
                </div>
              ) : (
                <p className="nfc-sub-note">
                  Web NFC is supported on Android Chrome. On iOS Safari and Desktop browsers, use the camera barcode scanner above or Manual Entry.
                </p>
              )}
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
