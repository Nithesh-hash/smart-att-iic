import React, { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  LogOut,
  Calendar,
  MapPin,
  Clock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ArrowLeft,
  Users,
  Download,
  Search,
  Trash2,
  X,
  Mail,
  ExternalLink
} from 'lucide-react';
import MobileIDScanner from '../scanner/MobileIDScanner';
import RosterManagerModal from '../scanner/RosterManagerModal';
import AttendanceBreakdownModal from '../scanner/AttendanceBreakdownModal';
import KineticTypographyBand from './KineticTypographyBand';
import {
  getEventRoster,
  subscribeToEventRoster,
  computeEventAttendanceBreakdown
} from '../../services/eventAttendanceService';
import {
  fetchCoordinatorProfile,
  loginCoordinator,
  logoutCoordinator,
  verifyCoordinatorEventAccess,
  submitCoordinatorScan,
  logInvalidCoordinatorScan,
  deleteCoordinatorAttendanceRecord
} from '../../services/iw2027Service';

function formatDisplayDate(item) {
  if (item?.attendanceDate) return item.attendanceDate;
  if (item?.timestamp) {
    const d = new Date(item.timestamp);
    if (!isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      return `${dd}-${mm}-${d.getFullYear()}`;
    }
  }
  return '—';
}

export default function CoordinatorScannerView({ preselectedEventId = '' }) {
  const [coordinator, setCoordinator] = useState(null);
  const [assignedEvents, setAssignedEvents] = useState([]);
  const [isInitializing, setIsInitializing] = useState(true);

  // Auth form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [showAdminInfo, setShowAdminInfo] = useState(false);

  // Active Event & Session Scanning state
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [accessState, setAccessState] = useState({ checked: false, allowed: false, error: '', session: null, adminOverride: false });
  const [recentRecords, setRecentRecords] = useState([]);
  const [lastScanned, setLastScanned] = useState(null);

  // Registered student Excel roster & modals
  const [eventRoster, setEventRoster] = useState(null);
  const [showRosterModal, setShowRosterModal] = useState(false);
  const [breakdownTab, setBreakdownTab] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState(null);

  const isAdmin = Boolean(coordinator?.isGlobalAdmin);

  const loadCoordinatorSession = useCallback(async (targetEventId = '') => {
    setIsInitializing(true);
    try {
      const res = await fetchCoordinatorProfile();
      setCoordinator(res.coordinator || null);
      const evs = Array.isArray(res.events) ? res.events : [];
      setAssignedEvents(evs);

      if (targetEventId) {
        const match = evs.find((e) => e.id === targetEventId);
        if (match) {
          setSelectedEvent(match);
          const firstSessId = match.sessions?.[0]?.id || '';
          setSelectedSessionId(firstSessId);
        }
      } else if (evs.length === 1) {
        setSelectedEvent(evs[0]);
        setSelectedSessionId(evs[0].sessions?.[0]?.id || '');
      }
    } catch {
      setCoordinator(null);
      setAssignedEvents([]);
    } finally {
      setIsInitializing(false);
    }
  }, []);

  useEffect(() => {
    loadCoordinatorSession(preselectedEventId);
  }, [loadCoordinatorSession, preselectedEventId]);

  const checkEventAccess = useCallback(async (evId, sessId) => {
    if (!evId) return;
    setAccessState((prev) => ({ ...prev, checked: false, error: '' }));
    try {
      const res = await verifyCoordinatorEventAccess(evId, sessId);
      setAccessState({
        checked: true,
        allowed: true,
        error: '',
        session: res.session,
        adminOverride: Boolean(res.adminOverride)
      });
      setRecentRecords(Array.isArray(res.recentRecords) ? res.recentRecords : []);
    } catch (err) {
      setAccessState({
        checked: true,
        allowed: false,
        error: err?.message || 'Access denied for this scanning session.',
        session: null,
        adminOverride: false
      });
    }
  }, []);

  useEffect(() => {
    if (coordinator && selectedEvent?.id) {
      checkEventAccess(selectedEvent.id, selectedSessionId);
    }
  }, [coordinator, selectedEvent?.id, selectedSessionId, checkEventAccess]);

  // Load & subscribe to uploaded Excel registered students list for this event
  useEffect(() => {
    if (!selectedEvent?.id) {
      setEventRoster(null);
      return;
    }
    let active = true;
    getEventRoster(selectedEvent.id)
      .then((r) => {
        if (active) setEventRoster(r || null);
      })
      .catch(() => {});

    const unsub = subscribeToEventRoster(selectedEvent.id, (r) => {
      if (active) setEventRoster(r || null);
    });
    return () => {
      active = false;
      if (typeof unsub === 'function') unsub();
    };
  }, [selectedEvent?.id]);

  // Fast lookup map for uploaded student names
  const rosterNameMap = useMemo(() => {
    const map = new Map();
    if (!eventRoster) return map;
    const list = Array.isArray(eventRoster.students)
      ? eventRoster.students
      : eventRoster.studentsMap
        ? Object.values(eventRoster.studentsMap)
        : [];
    list.forEach((s) => {
      const rn = String(s?.regNo || '').trim().toUpperCase();
      if (rn) map.set(rn, s);
    });
    return map;
  }, [eventRoster]);

  const resolveStudentName = useCallback((rec) => {
    if (rec?.studentName) return rec.studentName;
    const rn = String(rec?.regNo || '').trim().toUpperCase();
    return rosterNameMap.get(rn)?.name || '';
  }, [rosterNameMap]);

  const breakdown = useMemo(
    () => computeEventAttendanceBreakdown(eventRoster, recentRecords),
    [eventRoster, recentRecords]
  );

  const totalScanned = recentRecords.length;
  const latestRecord = recentRecords[0] || null;
  const hasRegisteredRoster = rosterNameMap.size > 0;
  const isOnspotMode = Boolean(eventRoster?.onspotMode);

  const filteredRecords = useMemo(() => {
    if (!searchQuery.trim()) return recentRecords;
    const q = searchQuery.toLowerCase().trim();
    return recentRecords.filter((r) => {
      const nm = resolveStudentName(r).toLowerCase();
      return (
        r.regNo?.toLowerCase().includes(q) ||
        nm.includes(q) ||
        r.attendanceDate?.toLowerCase().includes(q) ||
        r.attendanceTime?.toLowerCase().includes(q)
      );
    });
  }, [recentRecords, searchQuery, resolveStudentName]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setIsSubmittingAuth(true);
    try {
      await loginCoordinator({
        email: email.trim().toLowerCase(),
        password: password.trim()
      });
      await loadCoordinatorSession(preselectedEventId);
    } catch (err) {
      setAuthError(err?.message || 'Coordinator authentication failed.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    await logoutCoordinator().catch(() => {});
    setCoordinator(null);
    setAssignedEvents([]);
    setSelectedEvent(null);
    setAccessState({ checked: false, allowed: false, error: '', session: null, adminOverride: false });
  };

  // Reused MobileIDScanner handler -> duplicate-safe & roster-aware
  const handleStudentScanned = useCallback(async (scannedRegNo, method = 'Mobile Barcode Scanner', options = {}) => {
    if (!selectedEvent) return { success: false, message: 'No event selected.' };
    const cleanReg = String(scannedRegNo || '').trim().toUpperCase();
    const isManual = Boolean(options?.bypassRosterCheck) || method.toLowerCase().includes('manual');
    const rosterStudent = rosterNameMap.get(cleanReg) || null;

    // When Onspot is OFF and an Excel roster is uploaded, verify against it
    if (hasRegisteredRoster && !isOnspotMode && !isManual && !rosterStudent) {
      return {
        success: false,
        notRegistered: true,
        message: `${cleanReg} is not registered in this event's student list.`
      };
    }

    const result = await submitCoordinatorScan(selectedEvent.id, {
      sessionId: selectedSessionId || accessState.session?.id || '',
      regNo: cleanReg,
      studentName: rosterStudent?.name || '',
      source: method,
      isManualEntry: isManual
    });

    if (result.success && result.record) {
      const enriched = {
        ...result.record,
        studentName: result.record.studentName || rosterStudent?.name || ''
      };
      setLastScanned(enriched);
      setRecentRecords((prev) => [enriched, ...prev.filter((r) => r.id !== enriched.id)]);
      return { ...result, record: enriched };
    }

    if (result.unauthorized) {
      checkEventAccess(selectedEvent.id, selectedSessionId);
    }

    return result;
  }, [selectedEvent, selectedSessionId, accessState.session?.id, rosterNameMap, hasRegisteredRoster, isOnspotMode, checkEventAccess]);

  const handleInvalidScan = useCallback(async (rawText, source) => {
    if (!selectedEvent || !accessState.allowed) return;
    await logInvalidCoordinatorScan(selectedEvent.id, {
      sessionId: selectedSessionId || accessState.session?.id || '',
      rawInput: rawText,
      source
    });
  }, [selectedEvent, accessState.allowed, accessState.session?.id, selectedSessionId]);

  const handleDeleteConfirm = async () => {
    if (!isAdmin || !deleteCandidate || !selectedEvent?.id) return;
    try {
      await deleteCoordinatorAttendanceRecord(selectedEvent.id, deleteCandidate.id);
      setRecentRecords((prev) => prev.filter((r) => r.id !== deleteCandidate.id));
      if (lastScanned?.id === deleteCandidate.id) setLastScanned(null);
      setDeleteCandidate(null);
    } catch (err) {
      alert(err?.message || 'Failed to delete attendance record.');
    }
  };

  // Export clean Excel: Row 1 Event Name, Row 2 Date | Time | Venue, then Reg. No | Name | Date | Time
  const handleExportExcel = () => {
    if (!selectedEvent || recentRecords.length === 0) {
      alert('No attendance records scanned yet for this event.');
      return;
    }
    setIsExporting(true);
    try {
      const sess = accessState.session || selectedEvent.sessions?.[0] || {};
      const timeLabel = sess.startTime && sess.startTime !== 'Dates TBA'
        ? (sess.endTime ? `${sess.startTime} – ${sess.endTime}` : sess.startTime)
        : 'Time TBA';
      const metaLine = `Date: ${sess.date || 'TBD'}  |  Time: ${timeLabel}  |  Venue: ${sess.venue || 'VIT Vellore'}`;

      const rows = [
        [selectedEvent.name],
        [metaLine],
        [],
        ['Reg. No', 'Name', 'Date', 'Time']
      ];

      recentRecords.forEach((rec) => {
        rows.push([
          rec.regNo || '',
          resolveStudentName(rec),
          formatDisplayDate(rec),
          rec.attendanceTime || ''
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } }
      ];
      ws['!cols'] = [
        { wch: 16 },
        { wch: 30 },
        { wch: 14 },
        { wch: 14 }
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
      const safeName = String(selectedEvent.name || 'Event')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 48);
      XLSX.writeFile(wb, `${safeName}_Attendance.xlsx`);
    } catch (err) {
      alert('Failed to generate Excel: ' + (err?.message || 'Unknown error'));
    } finally {
      setIsExporting(false);
    }
  };

  if (isInitializing) {
    return (
      <div className="iw-card" style={{ textAlign: 'center', padding: 48, color: '#64748b' }}>
        <RefreshCw size={24} className="spinning-icon" style={{ margin: '0 auto 10px' }} />
        <div>Verifying coordinator session...</div>
      </div>
    );
  }

  // Unauthenticated -> Coordinator Sign-In Gate with full-bleed kinetic background
  if (!coordinator) {
    return (
      <div className="iw-coord-auth-stage">
        <KineticTypographyBand theme="light" />
        <div className="iw-coord-auth-card-wrap">
          {showAdminInfo ? (
            <div className="iw-card iw-coord-auth-card">
              <div style={{ marginBottom: 18 }}>
                <button
                  type="button"
                  className="iw-btn-secondary"
                  onClick={() => setShowAdminInfo(false)}
                  style={{ padding: '6px 14px', fontSize: 12.5, marginBottom: 14 }}
                >
                  <ArrowLeft size={14} />
                  <span>Back to Sign-In</span>
                </button>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#190059' }}>
                  System Administrator
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                  Contact the admin below to activate coordinator scanner credentials
                </p>
              </div>

              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.68)',
                  border: '1px solid rgba(203, 213, 225, 0.72)',
                  borderRadius: 14,
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  marginBottom: 18
                }}
              >
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#64748b' }}>
                    Name
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', marginTop: 2 }}>
                    Nithesh Kumar T
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#64748b' }}>
                    Role &amp; Organization
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: '#334155', marginTop: 2 }}>
                    Admin · Institution&apos;s Innovation Council (IIC), VIT Vellore
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#64748b' }}>
                    VIT Mail ID
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: '#190059', marginTop: 2, wordBreak: 'break-word' }}>
                    nitheshkumar.t2024@vitstudent.ac.in
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <a
                  href="mailto:nitheshkumar.t2024@vitstudent.ac.in?subject=Coordinator%20Access%20Request%20%E2%80%94%20Innovation%20Week%202027"
                  className="iw-btn-primary"
                  style={{ textDecoration: 'none' }}
                >
                  <Mail size={15} />
                  <span>Send Email Request</span>
                </a>
                <a
                  href="https://www.linkedin.com/in/nithesh-kumar-t-b4028130a/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="iw-btn-secondary"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={15} />
                  <span>View LinkedIn Profile</span>
                </a>
              </div>
            </div>
          ) : (
            <div className="iw-card iw-coord-auth-card">
            <div style={{ marginBottom: 18 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                Coordinator Scanner Sign-In
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Restricted to authorized @vitstudent.ac.in event coordinators
              </p>
            </div>

            {authError && (
              <div style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 7, color: '#991b1b', fontSize: 13, marginBottom: 14 }}>
                {authError}
              </div>
            )}

            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>VIT Mail ID (Username)</label>
                <input
                  type="email"
                  className="iw-input"
                  placeholder="name.year@vitstudent.ac.in"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Register Number (Password)</label>
                <input
                  type="password"
                  className="iw-input"
                  placeholder="Enter your registration number (e.g. 24MIS0319)"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="iw-btn-primary" disabled={isSubmittingAuth}>
                <span>{isSubmittingAuth ? 'Verifying...' : 'Sign In to Scanner'}</span>
              </button>
            </form>

            <p
              style={{
                margin: '16px 0 0',
                paddingTop: 12,
                borderTop: '1px solid #e2e8f0',
                fontSize: 12.5,
                lineHeight: 1.5,
                color: '#64748b',
                textAlign: 'center'
              }}
            >
              Credentials are activated by the{' '}
              <button
                type="button"
                onClick={() => setShowAdminInfo(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  margin: 0,
                  font: 'inherit',
                  fontWeight: 700,
                  color: '#190059',
                  textDecoration: 'underline',
                  textUnderlineOffset: 2,
                  cursor: 'pointer'
                }}
              >
                Admin
              </button>{' '}
              of this system — approach them for activation.
            </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Event selection view when coordinator has multiple assigned events (or 0 assigned)
  if (!selectedEvent) {
    return (
      <div className="iw-coord-bg-stage">
        <KineticTypographyBand theme="light" />
        <div className="iw-coord-bg-content">
        <div className="iw-card" style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#190059' }}>
              {isAdmin ? 'All Innovation Week Events (Admin Access)' : 'Assigned Innovation Week Events'}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
              Signed in as <strong>{coordinator.name}</strong> ({coordinator.email} · {coordinator.regNo})
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="iw-btn-secondary" onClick={() => loadCoordinatorSession()}>
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            <button type="button" className="iw-btn-secondary" onClick={handleLogout} style={{ color: '#dc2626', borderColor: '#fecaca' }}>
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {assignedEvents.length === 0 ? (
          <div className="iw-card" style={{ textAlign: 'center', padding: 48 }}>
            <AlertTriangle size={34} color="#d97706" style={{ margin: '0 auto 10px' }} />
            <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>No Events Assigned Yet</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#64748b' }}>
              Ask an Innovation Week 2027 administrator to assign you to an event before scanning participant IDs.
            </p>
          </div>
        ) : (
          <div className="iw-events-grid">
            {assignedEvents.map((ev) => {
              const firstSess = ev.sessions?.[0] || {};
              return (
                <div key={ev.id} className="iw-event-card">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span className="iw-status-badge iw-status-active">{ev.status}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#190059' }}>
                        {ev.totalScanned || 0} Scanned
                      </span>
                    </div>
                    <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800 }}>{ev.name}</h3>
                    <div className="iw-meta-line"><Calendar size={14} color="#190059" /><span>{firstSess.date || 'Dates TBA'}</span></div>
                    <div className="iw-meta-line" style={{ marginTop: 4 }}><Clock size={14} color="#190059" /><span>{firstSess.startTime || 'Time TBA'}{firstSess.endTime ? ` – ${firstSess.endTime}` : ''}</span></div>
                    <div className="iw-meta-line" style={{ marginTop: 4 }}><MapPin size={14} color="#190059" /><span>{firstSess.venue || 'VIT Campus'}</span></div>
                  </div>
                  <button
                    type="button"
                    className="iw-btn-primary"
                    onClick={() => {
                      setSelectedEvent(ev);
                      setSelectedSessionId(ev.sessions?.[0]?.id || '');
                    }}
                  >
                    Open Scanning Console
                  </button>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
    );
  }

  // Active Event Coordinator Scanning Dashboard
  const activeSession = accessState.session || selectedEvent.sessions?.find((s) => s.id === selectedSessionId) || selectedEvent.sessions?.[0] || {};
  const sessionTimeText = activeSession.startTime && activeSession.startTime !== 'Dates TBA'
    ? (activeSession.endTime ? `${activeSession.startTime} – ${activeSession.endTime}` : activeSession.startTime)
    : 'Time TBA';

  return (
    <div className="iw-coord-bg-stage">
      <KineticTypographyBand theme="light" />
      <div className="iw-coord-bg-content">
      {/* Header Bar with Student List & Sign Out */}
      <div className="iw-card" style={{ marginBottom: 18 }}>
        <div className="iw-coord-header-row">
          <div style={{ minWidth: 0 }}>
            <button
              type="button"
              className="iw-btn-secondary"
              style={{ marginBottom: 10, padding: '5px 10px', fontSize: 12 }}
              onClick={() => {
                setSelectedEvent(null);
                setLastScanned(null);
                setSearchQuery('');
              }}
            >
              <ArrowLeft size={14} />
              <span>{isAdmin ? `All Events (${assignedEvents.length})` : `Assigned Events (${assignedEvents.length})`}</span>
            </button>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#190059', wordBreak: 'break-word' }}>{selectedEvent.name}</h2>
            <div style={{ display: 'flex', gap: '8px 16px', flexWrap: 'wrap', marginTop: 8 }}>
              <span className="iw-meta-line"><Calendar size={14} color="#190059" />{activeSession.date || 'TBD'}</span>
              <span className="iw-meta-line"><Clock size={14} color="#190059" />{sessionTimeText}</span>
              <span className="iw-meta-line"><MapPin size={14} color="#190059" />{activeSession.venue || 'VIT Campus'}</span>
            </div>
          </div>

          <div className="iw-coord-header-actions">
            <button
              type="button"
              className="iw-btn-secondary iw-coord-btn-mobile-full"
              onClick={() => setShowRosterModal(true)}
              style={{ padding: '7px 14px', fontSize: 13, fontWeight: 700, borderColor: '#190059', color: '#190059' }}
            >
              <Users size={15} />
              <span>Student list</span>
            </button>
            <div className="iw-coord-sub-actions">
              {(selectedEvent.sessions?.length || 0) > 1 && (
                <select
                  className="iw-input"
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  style={{ width: 'auto', maxWidth: '100%', padding: '6px 10px', fontSize: 12.5 }}
                >
                  {selectedEvent.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} · {s.date} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="iw-btn-secondary iw-coord-btn-mobile-full"
                onClick={handleLogout}
                style={{ color: '#dc2626', borderColor: '#fecaca', padding: '6px 12px', fontSize: 12.5 }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Primary KPI Row: Total IDs Scanned, Scan Date, Latest Scan Time, Download Excel */}
      <div className="attendance-kpi-grid scanner-kpi-4col" style={{ marginBottom: 12 }}>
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
            <h3 className="kpi-value-sub">{latestRecord ? formatDisplayDate(latestRecord) : '—'}</h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-latest">
          <div className="kpi-icon-box bg-blue-tint">
            <Clock size={22} className="kpi-icon-blue" />
          </div>
          <div className="kpi-data-box">
            <span className="kpi-label-text">Latest Scan Time</span>
            <h3 className="kpi-value-sub">{latestRecord ? latestRecord.attendanceTime : 'Awaiting Scan'}</h3>
          </div>
        </div>

        <div className="att-kpi-card kpi-actions">
          <button
            type="button"
            className="btn-kpi-download-excel"
            onClick={handleExportExcel}
            disabled={isExporting || totalScanned === 0}
          >
            <Download size={16} />
            <span>{isExporting ? 'Generating...' : 'Download Excel'}</span>
          </button>
        </div>
      </div>

      {/* Registration vs On-spot Attended Breakdown Strip */}
      <div className="live-breakdown-strip" style={{ marginBottom: 18 }}>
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
      </div>

      {/* Gate Blocked Banner OR Camera Scanner Workspace */}
      {accessState.checked && !accessState.allowed ? (
        <div className="iw-card" style={{ borderColor: '#fecaca', background: '#fef2f2', padding: 28, textAlign: 'center' }}>
          <AlertTriangle size={32} color="#dc2626" style={{ margin: '0 auto 10px' }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 800, color: '#991b1b' }}>
            Scanning Not Permitted Right Now
          </h3>
          <p style={{ margin: '0 auto 16px', maxWidth: 520, fontSize: 13.5, color: '#7f1d1d' }}>
            {accessState.error}
          </p>
          <button
            type="button"
            className="iw-btn-secondary"
            onClick={() => checkEventAccess(selectedEvent.id, selectedSessionId)}
          >
            <RefreshCw size={14} />
            <span>Re-check Session Authorization</span>
          </button>
        </div>
      ) : (
        <div className="iw-scanner-grid">
          {/* Left: Existing Smart Attendance Segregator Scanner Component */}
          <div style={{ minWidth: 0 }}>
            <MobileIDScanner
              selectedEvent={{
                id: selectedEvent.id,
                eventName: `${selectedEvent.name} (${activeSession.label || 'Session'})`
              }}
              onStudentScanned={handleStudentScanned}
              onInvalidScan={handleInvalidScan}
              isPaused={!accessState.allowed}
            />
          </div>

          {/* Right: Last Scanned Participant & Scanned Attendance Log */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <div className="iw-card">
              <div className="iw-kpi-label" style={{ marginBottom: 8 }}>Last Scanned Participant</div>
              {lastScanned ? (
                <div style={{ padding: 12, borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                    <span style={{ fontSize: 18, fontWeight: 800, color: '#065f46' }}>{lastScanned.regNo}</span>
                    <span className="iw-status-badge iw-status-active">
                      <CheckCircle2 size={12} style={{ marginRight: 4 }} />
                      Recorded
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: '#047857', fontWeight: 600 }}>
                    {resolveStudentName(lastScanned) || 'On-spot Participant'} · {formatDisplayDate(lastScanned)} · {lastScanned.attendanceTime}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 13, color: '#64748b' }}>
                  No participant scanned in this live view yet.
                </div>
              )}
            </div>

            <div className="iw-card">
              <div className="iw-log-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#190059' }}>
                    Scanned Attendance Log
                  </h3>
                  <span className="live-table-count-badge">
                    {filteredRecords.length} of {totalScanned} record{totalScanned === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="iw-log-controls">
                  <div className="search-input-pill-box" style={{ flex: 1, minWidth: 0 }}>
                    <Search size={14} className="search-icon-gray" />
                    <input
                      type="text"
                      className="search-input-clean"
                      placeholder="Search Reg. No, Name, Date, or Time..."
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
                  <button
                    type="button"
                    className="btn-refresh-table"
                    onClick={() => checkEventAccess(selectedEvent.id, selectedSessionId)}
                    title="Sync latest scans"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>

              <div className="iw-table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
                <table className="iw-table">
                  <thead>
                    <tr>
                      <th style={{ width: 42 }}>#</th>
                      <th>Reg. No</th>
                      <th>Name</th>
                      <th>Date</th>
                      <th>Time</th>
                      {isAdmin && <th style={{ width: 64, textAlign: 'center' }}>Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} style={{ textAlign: 'center', color: '#64748b', padding: 24 }}>
                          No attendance scans recorded yet for this session.
                        </td>
                      </tr>
                    ) : (
                      filteredRecords.map((rec, idx) => {
                        const studentName = resolveStudentName(rec);
                        const isRegistered = rosterNameMap.has(String(rec.regNo || '').trim().toUpperCase());
                        return (
                          <tr key={rec.id}>
                            <td style={{ color: '#64748b', fontWeight: 600 }}>{idx + 1}</td>
                            <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {rec.regNo}
                              {hasRegisteredRoster && !isRegistered && (
                                <span
                                  style={{
                                    marginLeft: 6,
                                    padding: '2px 6px',
                                    borderRadius: 999,
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    background: '#fef3c7',
                                    color: '#92400e'
                                  }}
                                >
                                  Onspot
                                </span>
                              )}
                            </td>
                            <td>{studentName || '—'}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(rec)}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{rec.attendanceTime || '—'}</td>
                            {isAdmin && (
                              <td style={{ textAlign: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() => setDeleteCandidate(rec)}
                                  title="Delete scan (Admin only)"
                                  style={{
                                    background: '#fef2f2',
                                    border: '1px solid #fecaca',
                                    color: '#dc2626',
                                    borderRadius: 6,
                                    padding: '4px 7px',
                                    cursor: 'pointer'
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14, paddingTop: 12, borderTop: '1px solid #f1f5f9' }}>
                <button
                  type="button"
                  className="iw-btn-primary"
                  onClick={handleExportExcel}
                  disabled={isExporting || totalScanned === 0}
                >
                  <Download size={15} />
                  <span>{isExporting ? 'Generating Excel...' : 'Download Excel'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manage Registered Students Modal (Onspot Toggle + Upload Excel) */}
      {showRosterModal && (
        <RosterManagerModal
          event={selectedEvent}
          roster={eventRoster}
          isAdmin={isAdmin}
          onRosterUpdated={(updated) => setEventRoster(updated)}
          onClose={() => setShowRosterModal(false)}
        />
      )}

      {/* Breakdown Modal (Registered / Registered Attended / Onspot Attended / Didn't Attend) */}
      {breakdownTab && (
        <AttendanceBreakdownModal
          event={selectedEvent}
          roster={eventRoster}
          attendanceRecords={recentRecords}
          initialTab={breakdownTab}
          onClose={() => setBreakdownTab(null)}
        />
      )}

      {/* Admin Delete Confirmation Modal */}
      {isAdmin && deleteCandidate && (
        <div className="iw-modal-backdrop" onClick={() => setDeleteCandidate(null)}>
          <div className="iw-modal-card" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 800, color: '#991b1b' }}>Delete Attendance Record?</h3>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#475569' }}>
              Remove <strong>{deleteCandidate.regNo}</strong>{resolveStudentName(deleteCandidate) ? ` (${resolveStudentName(deleteCandidate)})` : ''} from this session?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="iw-btn-secondary" onClick={() => setDeleteCandidate(null)}>Cancel</button>
              <button
                type="button"
                className="iw-btn-primary"
                style={{ background: '#dc2626' }}
                onClick={handleDeleteConfirm}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
