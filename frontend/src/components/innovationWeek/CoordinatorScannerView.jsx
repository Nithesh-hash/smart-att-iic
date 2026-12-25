import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  KeyRound,
  LogOut,
  Calendar,
  MapPin,
  Clock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ArrowLeft,
  UserCheck
} from 'lucide-react';
import MobileIDScanner from '../scanner/MobileIDScanner';
import {
  fetchCoordinatorProfile,
  loginCoordinator,
  activateCoordinatorAccount,
  logoutCoordinator,
  verifyCoordinatorEventAccess,
  submitCoordinatorScan,
  logInvalidCoordinatorScan
} from '../../services/iw2027Service';

export default function CoordinatorScannerView({ preselectedEventId = '' }) {
  const [coordinator, setCoordinator] = useState(null);
  const [assignedEvents, setAssignedEvents] = useState([]);
  const [isInitializing, setIsInitializing] = useState(true);

  // Auth form state
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'activate'
  const [email, setEmail] = useState('');
  const [regNo, setRegNo] = useState('');
  const [password, setPassword] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // Active Event & Session Scanning state
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [accessState, setAccessState] = useState({ checked: false, allowed: false, error: '', session: null, adminOverride: false });
  const [stats, setStats] = useState({ totalSuccessful: 0, totalDuplicates: 0, totalInvalid: 0 });
  const [recentRecords, setRecentRecords] = useState([]);
  const [lastScanned, setLastScanned] = useState(null);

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
      setStats(res.stats || { totalSuccessful: 0, totalDuplicates: 0, totalInvalid: 0 });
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

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setIsSubmittingAuth(true);
    try {
      const res = await loginCoordinator({
        email: email.trim().toLowerCase(),
        password
      });
      if (res.needsPasswordChange) {
        setAuthMode('activate');
        setActivationCode(password);
        setAuthError('Initial activation code verified. Please complete activation by entering your Register Number and setting a personal password.');
        setIsSubmittingAuth(false);
        return;
      }
      await loadCoordinatorSession(preselectedEventId);
    } catch (err) {
      setAuthError(err?.message || 'Coordinator authentication failed.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleActivate = async (e) => {
    e.preventDefault();
    setAuthError('');
    setIsSubmittingAuth(true);
    try {
      await activateCoordinatorAccount({
        email: email.trim().toLowerCase(),
        regNo: regNo.trim().toUpperCase(),
        activationCode: activationCode.trim(),
        newPassword
      });
      await loadCoordinatorSession(preselectedEventId);
    } catch (err) {
      setAuthError(err?.message || 'Account activation failed.');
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

  // Reused MobileIDScanner handler -> submits strictly via coordinator session & active event/session
  const handleStudentScanned = useCallback(async (scannedRegNo, method = 'Mobile Barcode Scanner', options = {}) => {
    if (!selectedEvent) return { success: false, message: 'No event selected.' };
    const isManual = Boolean(options?.bypassRosterCheck) || method.toLowerCase().includes('manual');
    const result = await submitCoordinatorScan(selectedEvent.id, {
      sessionId: selectedSessionId || accessState.session?.id || '',
      regNo: scannedRegNo,
      source: method,
      isManualEntry: isManual
    });

    if (result.success && result.record) {
      setLastScanned(result.record);
      setStats((prev) => ({ ...prev, totalSuccessful: prev.totalSuccessful + 1 }));
      setRecentRecords((prev) => [result.record, ...prev.filter((r) => r.id !== result.record.id)].slice(0, 50));
    } else if (result.isDuplicate) {
      setStats((prev) => ({ ...prev, totalDuplicates: prev.totalDuplicates + 1 }));
    } else if (result.unauthorized) {
      checkEventAccess(selectedEvent.id, selectedSessionId);
    }

    return result;
  }, [selectedEvent, selectedSessionId, accessState.session?.id, checkEventAccess]);

  const handleInvalidScan = useCallback(async (rawText, source) => {
    if (!selectedEvent || !accessState.allowed) return;
    setStats((prev) => ({ ...prev, totalInvalid: prev.totalInvalid + 1 }));
    await logInvalidCoordinatorScan(selectedEvent.id, {
      sessionId: selectedSessionId || accessState.session?.id || '',
      rawInput: rawText,
      source
    });
  }, [selectedEvent, accessState.allowed, accessState.session?.id, selectedSessionId]);

  if (isInitializing) {
    return (
      <div className="iw-card" style={{ textAlign: 'center', padding: 48, color: '#64748b' }}>
        <RefreshCw size={24} className="spinning-icon" style={{ margin: '0 auto 10px' }} />
        <div>Verifying coordinator session...</div>
      </div>
    );
  }

  // Unauthenticated -> Coordinator Login / Activation Gate
  if (!coordinator) {
    return (
      <div style={{ maxWidth: 440, margin: '20px auto' }}>
        <div className="iw-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div style={{ width: 40, height: 40, borderRadius: 9, background: '#f5f3ff', color: '#190059', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldCheck size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                Coordinator Scanner Sign-In
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Restricted to authorized @vitstudent.ac.in event coordinators
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button
              type="button"
              className={`iw-day-tab ${authMode === 'login' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => { setAuthMode('login'); setAuthError(''); }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`iw-day-tab ${authMode === 'activate' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => { setAuthMode('activate'); setAuthError(''); }}
            >
              Activate Credential
            </button>
          </div>

          {authError && (
            <div style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 7, color: '#991b1b', fontSize: 13, marginBottom: 14 }}>
              {authError}
            </div>
          )}

          {authMode === 'login' ? (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>VIT Student Email</label>
                <input
                  type="email"
                  className="iw-input"
                  placeholder="name.year@vitstudent.ac.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Coordinator Password</label>
                <input
                  type="password"
                  className="iw-input"
                  placeholder="Enter your coordinator password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="iw-btn-primary" disabled={isSubmittingAuth}>
                <KeyRound size={15} />
                <span>{isSubmittingAuth ? 'Verifying...' : 'Sign In to Scanner'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleActivate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Assigned VIT Email</label>
                <input
                  type="email"
                  className="iw-input"
                  placeholder="coordinator@vitstudent.ac.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Registration Number</label>
                <input
                  type="text"
                  className="iw-input"
                  placeholder="e.g. 24MIS0320"
                  value={regNo}
                  onChange={(e) => setRegNo(e.target.value.toUpperCase())}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Admin Activation Code</label>
                <input
                  type="text"
                  className="iw-input"
                  placeholder="e.g. IW27-XXXXXX"
                  value={activationCode}
                  onChange={(e) => setActivationCode(e.target.value.trim())}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Set Personal Password (min 8 chars, not Reg No)</label>
                <input
                  type="password"
                  className="iw-input"
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="iw-btn-primary" disabled={isSubmittingAuth}>
                <UserCheck size={15} />
                <span>{isSubmittingAuth ? 'Activating...' : 'Activate & Open Scanner'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Event selection view when coordinator has multiple assigned events (or 0 assigned)
  if (!selectedEvent) {
    return (
      <div>
        <div className="iw-card" style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#190059' }}>
              Assigned Innovation Week Events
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
                    <div className="iw-meta-line"><Calendar size={14} color="#190059" /><span>{firstSess.date || 'TBD'}</span></div>
                    <div className="iw-meta-line" style={{ marginTop: 4 }}><Clock size={14} color="#190059" /><span>{firstSess.startTime} – {firstSess.endTime}</span></div>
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
    );
  }

  // Active Event Coordinator Scanning Dashboard
  const activeSession = accessState.session || selectedEvent.sessions?.find((s) => s.id === selectedSessionId) || selectedEvent.sessions?.[0] || {};

  return (
    <div>
      {/* Header Bar */}
      <div className="iw-card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
          <div>
            <button
              type="button"
              className="iw-btn-secondary"
              style={{ marginBottom: 10, padding: '5px 10px', fontSize: 12 }}
              onClick={() => {
                setSelectedEvent(null);
                setLastScanned(null);
              }}
            >
              <ArrowLeft size={14} />
              <span>Assigned Events ({assignedEvents.length})</span>
            </button>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#190059' }}>{selectedEvent.name}</h2>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
              <span className="iw-meta-line"><Calendar size={14} color="#190059" />{activeSession.date || 'TBD'}</span>
              <span className="iw-meta-line"><Clock size={14} color="#190059" />{activeSession.label || 'Session'} ({activeSession.startTime} – {activeSession.endTime})</span>
              <span className="iw-meta-line"><MapPin size={14} color="#190059" />{activeSession.venue || 'VIT Campus'}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
            <span className="iw-status-badge iw-status-upcoming">
              Coordinator: {coordinator.name} ({coordinator.regNo})
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(selectedEvent.sessions?.length || 0) > 1 && (
                <select
                  className="iw-input"
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  style={{ width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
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
                className="iw-btn-secondary"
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

      {/* KPI Cards */}
      <div className="iw-kpi-grid">
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Total Successful Scans</div>
          <div className="iw-kpi-value" style={{ color: '#047857' }}>{stats.totalSuccessful}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Duplicate Attempts Blocked</div>
          <div className="iw-kpi-value" style={{ color: '#d97706' }}>{stats.totalDuplicates}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Invalid ID Scans</div>
          <div className="iw-kpi-value" style={{ color: '#dc2626' }}>{stats.totalInvalid}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Scanning Status</div>
          <div style={{ marginTop: 8, fontSize: 14, fontWeight: 700, color: accessState.allowed ? '#047857' : '#dc2626' }}>
            {!accessState.checked
              ? 'Verifying...'
              : accessState.allowed
                ? (accessState.adminOverride ? 'Active (Admin Override)' : 'Active Session Window')
                : 'Blocked / Outside Window'}
          </div>
        </div>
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
          {/* Reused Existing Smart Attendance Segregator Scanner Component */}
          <div>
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

          {/* Right Column: Last Scanned Participant & Live Session Feed */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="iw-card">
              <div className="iw-kpi-label" style={{ marginBottom: 8 }}>Last Scanned Participant</div>
              {lastScanned ? (
                <div style={{ padding: 12, borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 18, fontWeight: 800, color: '#065f46' }}>{lastScanned.regNo}</span>
                    <span className="iw-status-badge iw-status-active">
                      <CheckCircle2 size={12} style={{ marginRight: 4 }} />
                      Recorded
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: '#047857' }}>
                    {lastScanned.school} · {lastScanned.department} · {lastScanned.attendanceTime}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 13, color: '#64748b' }}>
                  No participant scanned in this live view yet.
                </div>
              )}
            </div>

            <div className="iw-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#190059' }}>
                  Recent Session Scans ({recentRecords.length})
                </h3>
                <button
                  type="button"
                  className="iw-btn-secondary"
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => checkEventAccess(selectedEvent.id, selectedSessionId)}
                >
                  <RefreshCw size={12} />
                  <span>Sync</span>
                </button>
              </div>

              <div className="iw-table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
                <table className="iw-table">
                  <thead>
                    <tr>
                      <th>Reg No</th>
                      <th>School</th>
                      <th>Time</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentRecords.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ textAlign: 'center', color: '#64748b', padding: 24 }}>
                          No attendance scans recorded yet for this session.
                        </td>
                      </tr>
                    ) : (
                      recentRecords.map((rec) => (
                        <tr key={rec.id}>
                          <td style={{ fontWeight: 700 }}>{rec.regNo}</td>
                          <td>{rec.school}</td>
                          <td>{rec.attendanceTime}</td>
                          <td style={{ fontSize: 12, color: '#475569' }}>{rec.source}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
