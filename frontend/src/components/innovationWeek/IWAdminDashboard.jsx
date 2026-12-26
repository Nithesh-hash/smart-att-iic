import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getStudentAuth } from '../../services/studentAuthService';
import KineticTypographyBand from './KineticTypographyBand';
import {
  Calendar,
  Users,
  BarChart3,
  Plus,
  Edit3,
  Trash2,
  Archive,
  Shield,
  ShieldOff,
  KeyRound,
  Download,
  FileSpreadsheet,
  RefreshCw,
  CheckSquare,
  Square,
  Zap,
  Search,
  CheckCircle2,
  X,
  Copy
} from 'lucide-react';
import {
  formatSessionScheduleLine,
  fetchAdminOverview,
  loginAdminWithGoogle,
  createIWEvent,
  updateIWEvent,
  deleteIWEvent,
  updateIWSettings,
  createOrAssignCoordinator,
  updateCoordinator,
  revokeCoordinator,
  fetchAdminAttendance,
  exportSingleEventExcel,
  runBulkSegregation,
  base64ToBlob,
  triggerBlobDownload
} from '../../services/iw2027Service';

const ADMIN_TABS = {
  EVENTS: 'events',
  COORDINATORS: 'coordinators',
  ATTENDANCE: 'attendance'
};

function createEmptySession(idx = 1) {
  return {
    id: '',
    label: `Session ${idx}`,
    date: '',
    startTime: '09:00 AM',
    endTime: '05:00 PM',
    venue: '',
    scanningEnabled: true
  };
}

export default function IWAdminDashboard() {
  const [adminSessionOk, setAdminSessionOk] = useState(false); // Always prompt VIT Google sign-in on entry
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [gaugeEventScope, setGaugeEventScope] = useState('ALL');

  const [activeTab, setActiveTab] = useState(ADMIN_TABS.EVENTS);
  const [overview, setOverview] = useState({
    events: [],
    dates: [],
    coordinators: [],
    jobs: [],
    settings: { allowGlobalOverride: false, windowBufferMinutes: 15 },
    stats: {
      totalEvents: 0,
      totalSessions: 0,
      totalCoordinators: 0,
      totalSuccessfulScans: 0,
      totalDuplicateScans: 0,
      totalInvalidScans: 0
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [bannerMsg, setBannerMsg] = useState(null);

  // Event Form Modal
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState('');
  const [evForm, setEvForm] = useState({
    name: '',
    description: '',
    posterUrl: '',
    category: 'Innovation Week 2027',
    status: 'Upcoming',
    capacity: '',
    scanningEnabled: true,
    adminScanningOverride: false,
    sessions: [createEmptySession(1)]
  });
  const [isSavingEvent, setIsSavingEvent] = useState(false);

  // Coordinator Modal
  const [coordModalOpen, setCoordModalOpen] = useState(false);
  const [editingCoordId, setEditingCoordId] = useState('');
  const [coordForm, setCoordForm] = useState({
    name: '',
    email: '',
    regNo: '',
    password: '',
    assignedEventIds: []
  });
  const [issuedCodeInfo, setIssuedCodeInfo] = useState(null);
  const [isSavingCoord, setIsSavingCoord] = useState(false);

  // Attendance Monitoring & Pagination State
  const [attFilterEvent, setAttFilterEvent] = useState('');
  const [attFilterDate, setAttFilterDate] = useState('');
  const [attFilterType, setAttFilterType] = useState('VALID');
  const [attSearch, setAttSearch] = useState('');
  const [attPage, setAttPage] = useState(1);
  const [attData, setAttData] = useState({
    items: [],
    total: 0,
    totalPages: 1,
    stats: { totalSuccessful: 0, totalDuplicates: 0, totalInvalid: 0 }
  });
  const [isLoadingAtt, setIsLoadingAtt] = useState(false);

  // Bulk Segregation State
  const [selectedBulkEventIds, setSelectedBulkEventIds] = useState([]);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
      setAdminSessionOk(true);
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        setAdminSessionOk(false);
      } else {
        setBannerMsg({ type: 'error', text: err?.message || 'Failed to load admin overview.' });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadAttendancePage = useCallback(async (pageNum = attPage) => {
    if (!adminSessionOk) return;
    setIsLoadingAtt(true);
    try {
      const res = await fetchAdminAttendance({
        eventId: attFilterEvent,
        date: attFilterDate,
        scanType: attFilterType,
        search: attSearch,
        page: pageNum,
        pageSize: 50
      });
      setAttData(res);
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to query attendance records.' });
    } finally {
      setIsLoadingAtt(false);
    }
  }, [adminSessionOk, attFilterEvent, attFilterDate, attFilterType, attSearch, attPage]);

  useEffect(() => {
    if (adminSessionOk && activeTab === ADMIN_TABS.ATTENDANCE) {
      loadAttendancePage(attPage);
    }
  }, [adminSessionOk, activeTab, attPage, loadAttendancePage]);

  const handleAdminGoogleSignIn = async () => {
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const auth = getStudentAuth();
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        hd: 'vitstudent.ac.in',
        prompt: 'select_account'
      });

      const result = await signInWithPopup(auth, provider);
      const googleEmail = String(result?.user?.email || '').trim().toLowerCase();

      if (!googleEmail.endsWith('@vitstudent.ac.in')) {
        await signOut(auth).catch(() => {});
        setLoginError('Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.');
        return;
      }

      const idToken = await result.user.getIdToken();
      await loginAdminWithGoogle(idToken);
      await loadOverview();
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        setLoginError('Google Sign-In is not enabled in Firebase Console (Authentication → Sign-in method → Google).');
        return;
      }
      setLoginError(err?.message || 'Admin Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Group events chronologically for Event Management list
  const eventsByDay = useMemo(() => {
    const activeList = (overview.events || []).filter((e) => !e.archived);
    const archivedList = (overview.events || []).filter((e) => e.archived);
    const dateSet = Array.from(new Set(activeList.map((e) => e.primaryDate).filter(Boolean))).sort();
    const groups = dateSet.map((d, idx) => ({
      date: d,
      dayNumber: idx + 1,
      events: activeList.filter((e) => e.primaryDate === d)
    }));
    const unscheduled = activeList.filter((e) => !e.primaryDate);
    if (unscheduled.length > 0) {
      groups.push({ date: '', dayNumber: groups.length + 1, events: unscheduled });
    }
    return { groups, archivedList };
  }, [overview.events]);

  // Event Modal Handlers
  const openCreateEventModal = () => {
    setEditingEventId('');
    setEvForm({
      name: '',
      description: '',
      posterUrl: '',
      category: 'Innovation Week 2027',
      status: 'Upcoming',
      capacity: '',
      scanningEnabled: true,
      adminScanningOverride: false,
      sessions: [createEmptySession(1)]
    });
    setEventModalOpen(true);
  };

  const openEditEventModal = (ev) => {
    setEditingEventId(ev.id);
    setEvForm({
      name: ev.name || '',
      description: ev.description || '',
      posterUrl: ev.posterUrl || '',
      category: ev.category || 'Innovation Week 2027',
      status: ev.status || 'Upcoming',
      capacity: ev.capacity || '',
      scanningEnabled: ev.scanningEnabled !== false,
      adminScanningOverride: Boolean(ev.adminScanningOverride),
      sessions: (ev.sessions && ev.sessions.length > 0) ? ev.sessions.map((s) => ({ ...s })) : [createEmptySession(1)]
    });
    setEventModalOpen(true);
  };

  const handlePosterUpload = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setEvForm((prev) => ({ ...prev, posterUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    setIsSavingEvent(true);
    setBannerMsg(null);
    try {
      if (editingEventId) {
        await updateIWEvent(editingEventId, evForm);
        setBannerMsg({ type: 'success', text: `Updated event "${evForm.name}".` });
      } else {
        await createIWEvent(evForm);
        setBannerMsg({ type: 'success', text: `Created event "${evForm.name}".` });
      }
      setEventModalOpen(false);
      window.dispatchEvent(new CustomEvent('iw2027_events_updated'));
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to save event.' });
    } finally {
      setIsSavingEvent(false);
    }
  };

  const handleToggleEventFlag = async (ev, field) => {
    try {
      await updateIWEvent(ev.id, { [field]: !ev[field] });
      window.dispatchEvent(new CustomEvent('iw2027_events_updated'));
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to update event setting.' });
    }
  };

  const handleChangeDedupeScope = async (ev, nextScope) => {
    try {
      await updateIWEvent(ev.id, { dedupeScope: nextScope });
      window.dispatchEvent(new CustomEvent('iw2027_events_updated'));
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to update deduplication scope.' });
    }
  };

  // Distinct Registered vs. OD Scanned circular gauge metrics (never raw scan counts)
  const gaugeStats = useMemo(() => {
    if (gaugeEventScope === 'ALL') {
      const reg = Number(overview.stats?.registeredCount || 0);
      const od = Number(overview.stats?.odScannedCount || 0);
      const pct = reg > 0 ? Math.min(100, Math.round((od / reg) * 100)) : 0;
      return { registered: reg, odScanned: od, pct, label: 'All Events' };
    }
    const perEv = overview.stats?.byEventDistinct?.[gaugeEventScope] || {};
    const evObj = (overview.events || []).find((e) => e.id === gaugeEventScope);
    const reg = Number(perEv.registeredCount ?? evObj?.registeredCount ?? 0);
    const od = Number(perEv.odScannedCount ?? evObj?.distinctOdScanned ?? 0);
    const pct = reg > 0 ? Math.min(100, Math.round((od / reg) * 100)) : 0;
    return { registered: reg, odScanned: od, pct, label: evObj?.name || 'Selected Event' };
  }, [gaugeEventScope, overview.stats, overview.events]);

  const handleDeleteOrArchiveEvent = async (ev, archiveOnly) => {
    const label = archiveOnly ? `archive "${ev.name}"` : `permanently delete "${ev.name}"`;
    if (!window.confirm(`Are you sure you want to ${label}?`)) return;
    try {
      await deleteIWEvent(ev.id, archiveOnly);
      setBannerMsg({ type: 'success', text: archiveOnly ? `Archived "${ev.name}".` : `Deleted "${ev.name}".` });
      window.dispatchEvent(new CustomEvent('iw2027_events_updated'));
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to update event.' });
    }
  };

  // Coordinator Handlers
  const openCreateCoordinatorModal = () => {
    setEditingCoordId('');
    setCoordForm({ name: '', email: '', regNo: '', password: '', assignedEventIds: [] });
    setCoordModalOpen(true);
  };

  const openEditCoordinatorModal = (c) => {
    setEditingCoordId(c.id);
    setCoordForm({
      name: c.name || '',
      email: c.email || '',
      regNo: c.regNo || '',
      password: '',
      assignedEventIds: Array.isArray(c.assignedEventIds) ? [...c.assignedEventIds] : []
    });
    setCoordModalOpen(true);
  };

  const handleSaveCoordinator = async (e) => {
    e.preventDefault();
    setIsSavingCoord(true);
    setBannerMsg(null);
    try {
      if (editingCoordId) {
        await updateCoordinator(editingCoordId, {
          name: coordForm.name,
          assignedEventIds: coordForm.assignedEventIds
        });
        setBannerMsg({ type: 'success', text: `Updated assignments for ${coordForm.email}.` });
      } else {
        const res = await createOrAssignCoordinator(coordForm);
        if (res.issuedActivationCode) {
          setIssuedCodeInfo({
            name: res.coordinator.name,
            email: res.coordinator.email,
            regNo: res.coordinator.regNo,
            code: res.issuedActivationCode
          });
        }
        setBannerMsg({ type: 'success', text: `Assigned coordinator ${res.coordinator.email}.` });
      }
      setCoordModalOpen(false);
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to save coordinator.' });
    } finally {
      setIsSavingCoord(false);
    }
  };

  const handleResetActivationCode = async (c) => {
    try {
      const res = await updateCoordinator(c.id, { regenerateActivationCode: true });
      if (res.issuedActivationCode) {
        setIssuedCodeInfo({
          name: res.coordinator.name,
          email: res.coordinator.email,
          regNo: res.coordinator.regNo,
          code: res.issuedActivationCode
        });
      }
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to regenerate activation code.' });
    }
  };

  const handleToggleCoordStatus = async (c) => {
    try {
      if (c.isActive) {
        await revokeCoordinator(c.id);
        setBannerMsg({ type: 'success', text: `Revoked coordinator access for ${c.email}.` });
      } else {
        await updateCoordinator(c.id, { isActive: true });
        setBannerMsg({ type: 'success', text: `Reactivated coordinator ${c.email}.` });
      }
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Failed to update coordinator status.' });
    }
  };

  // Bulk Processing Handlers
  const activeEventsForBulk = useMemo(() => (overview.events || []).filter((e) => !e.archived), [overview.events]);

  const toggleBulkEvent = (eventId) => {
    setSelectedBulkEventIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  };

  const handleBulkSegregate = async () => {
    if (selectedBulkEventIds.length === 0) return;
    setIsProcessingBulk(true);
    setBannerMsg(null);
    setBulkResult(null);
    try {
      const res = await runBulkSegregation(selectedBulkEventIds);
      setBulkResult(res);
      setBannerMsg({
        type: 'success',
        text: `Processed ${res.summary.totalEventsSelected} event(s): generated ${res.summary.totalExcelFilesGenerated} school workbook(s).`
      });
      await loadOverview();
    } catch (err) {
      setBannerMsg({ type: 'error', text: err?.message || 'Bulk segregation failed.' });
    } finally {
      setIsProcessingBulk(false);
    }
  };

  if (!adminSessionOk) {
    return (
      <div className="iw-coord-auth-stage">
        <KineticTypographyBand theme="light" />
        <div className="iw-coord-auth-card-wrap">
          <div className="iw-card iw-coord-auth-card">
            <div style={{ marginBottom: 18 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                Innovation Week Admin Sign-In
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Restricted to authorized @vitstudent.ac.in administrators
              </p>
            </div>

            {loginError && (
              <div style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, color: '#991b1b', fontSize: 13, marginBottom: 14 }}>
                {loginError}
              </div>
            )}

            <button
              type="button"
              className="iw-btn-primary"
              onClick={handleAdminGoogleSignIn}
              disabled={isLoggingIn}
              style={{
                width: '100%',
                padding: '12px 20px',
                background: '#ffffff',
                border: '1px solid rgba(203, 213, 225, 0.95)',
                color: '#0f172a',
                fontWeight: 700,
                boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)'
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z" />
                <path fill="#FBBC05" d="M5.29 14.3A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.3V6.59H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.41l4.01-3.11z" />
                <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4.01 3.11c.94-2.84 3.59-4.95 6.71-4.95z" />
              </svg>
              <span>{isLoggingIn ? 'Signing in with Google...' : 'Sign in with VIT Google'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const gaugeRadius = 30;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCirc * (1 - gaugeStats.pct / 100);
  const scheduledEventsCount = Number(overview.stats?.scheduledEvents || 0);
  const tbaEventsCount = Number(overview.stats?.tbaEvents || 0);
  const globalKillActive = Boolean(overview.settings?.globalKillSwitch);

  return (
    <div>
      {/* Admin KPI Strip + Distinct Registered vs. OD Scanned Circular Gauge */}
      <div className="iw-kpi-grid" style={{ alignItems: 'stretch' }}>
        <div
          className="iw-kpi-card"
          onClick={() => {
            setAttFilterEvent(gaugeEventScope === 'ALL' ? '' : gaugeEventScope);
            setActiveTab(ADMIN_TABS.ATTENDANCE);
          }}
          style={{
            gridColumn: 'span 2',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            cursor: 'pointer',
            borderColor: '#c7d2fe',
            background: '#fafbff'
          }}
          title="Click to filter & drill down in Attendance tab"
        >
          <svg width="76" height="76" viewBox="0 0 76 76" style={{ flexShrink: 0 }}>
            <circle
              cx="38"
              cy="38"
              r={gaugeRadius}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="8"
            />
            <circle
              cx="38"
              cy="38"
              r={gaugeRadius}
              fill="none"
              stroke="#4F46E5"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={gaugeCirc}
              strokeDashoffset={gaugeOffset}
              transform="rotate(-90 38 38)"
              style={{ transition: 'stroke-dashoffset 0.35s ease' }}
            />
            <text
              x="38"
              y="42"
              textAnchor="middle"
              style={{
                fontFamily: 'Inter, system-ui, sans-serif',
                fontSize: '15px',
                fontWeight: 800,
                fill: '#1e1b4b'
              }}
            >
              {gaugeStats.pct}%
            </text>
          </svg>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="iw-kpi-label" style={{ color: '#4338ca' }}>Registered vs. OD Scanned</span>
              <select
                className="iw-input"
                value={gaugeEventScope}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setGaugeEventScope(e.target.value)}
                style={{ width: 'auto', maxWidth: 160, padding: '2px 6px', fontSize: 11.5 }}
                aria-label="Gauge event scope"
              >
                <option value="ALL">All Events</option>
                {(overview.events || []).filter((ev) => !ev.archived).map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#4F46E5', lineHeight: 1.1 }}>
                  {gaugeStats.odScanned}
                </div>
                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>OD Scanned (distinct)</div>
              </div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', lineHeight: 1.1 }}>
                  {gaugeStats.registered}
                </div>
                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>Registered (distinct)</div>
              </div>
            </div>
          </div>
        </div>

        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Active Events</div>
          <div className="iw-kpi-value">{overview.stats.totalEvents}</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
            {scheduledEventsCount} Scheduled · {tbaEventsCount} TBA
          </div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Scheduled Sessions</div>
          <div className="iw-kpi-value">{overview.stats.totalSessions}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Active Coordinators</div>
          <div className="iw-kpi-value">{overview.stats.totalCoordinators}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Successful Scans</div>
          <div className="iw-kpi-value" style={{ color: '#047857' }}>{overview.stats.totalSuccessfulScans}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Duplicate Blocks</div>
          <div className="iw-kpi-value" style={{ color: '#d97706' }}>{overview.stats.totalDuplicateScans}</div>
        </div>
        <div className="iw-kpi-card">
          <div className="iw-kpi-label">Invalid ID Scans</div>
          <div className="iw-kpi-value" style={{ color: '#dc2626' }}>{overview.stats.totalInvalidScans}</div>
        </div>
      </div>

      {/* Global Policy Bar & Sub-tabs */}
      <div className="iw-toolbar-card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.EVENTS ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.EVENTS)}
          >
            <Calendar size={15} />
            <span>A. Events & Schedule</span>
          </button>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.COORDINATORS ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.COORDINATORS)}
          >
            <Users size={15} />
            <span>B. Coordinators</span>
          </button>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.ATTENDANCE ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.ATTENDANCE)}
          >
            <BarChart3 size={15} />
            <span>C. Attendance & Bulk Segregation</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            className="iw-status-badge iw-status-upcoming"
            title="Incremented on every global or per-event policy change"
          >
            Policy v{overview.settings?.policyVersion || 1}
          </span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#334155' }}>
            <span>Opening (IST):</span>
            <input
              type="time"
              className="iw-input"
              style={{ width: 'auto', padding: '4px 7px', fontSize: 12 }}
              value={overview.settings?.openingIST || overview.settings?.openingTime || '09:00'}
              onChange={(e) => updateIWSettings({ openingDate: '2027-03-15', openingTime: e.target.value, openingIST: e.target.value }).then(loadOverview)}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#334155' }}>
            <span>Closing / Cutoff (IST):</span>
            <input
              type="time"
              className="iw-input"
              style={{ width: 'auto', padding: '4px 7px', fontSize: 12 }}
              value={overview.settings?.closingIST || overview.settings?.closingTime || '18:00'}
              onChange={(e) => updateIWSettings({ closingTime: e.target.value, closingIST: e.target.value }).then(loadOverview)}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(overview.settings?.globalTimeWindowOverride ?? overview.settings?.allowGlobalOverride)}
              onChange={(e) => updateIWSettings({ allowGlobalOverride: e.target.checked, globalTimeWindowOverride: e.target.checked }).then(loadOverview)}
            />
            <span>Global Time-Window Override</span>
          </label>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              padding: '4px 10px',
              borderRadius: 9999,
              border: `1px solid ${globalKillActive ? '#dc2626' : '#cbd5e1'}`,
              background: globalKillActive ? '#fef2f2' : '#ffffff',
              color: globalKillActive ? '#b91c1c' : '#334155'
            }}
          >
            <input
              type="checkbox"
              checked={globalKillActive}
              onChange={(e) => updateIWSettings({ globalKillSwitch: e.target.checked }).then(loadOverview)}
            />
            <span>Global Scanning Kill-Switch</span>
          </label>
          <button type="button" className="iw-btn-secondary" onClick={loadOverview} disabled={isLoading}>
            <RefreshCw size={14} className={isLoading ? 'spinning-icon' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div
          className="iw-card"
          style={{
            marginBottom: 18,
            padding: '12px 16px',
            borderColor: bannerMsg.type === 'error' ? '#fecaca' : '#a7f3d0',
            background: bannerMsg.type === 'error' ? '#fef2f2' : '#ecfdf5',
            color: bannerMsg.type === 'error' ? '#991b1b' : '#065f46',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{bannerMsg.text}</span>
          <button type="button" onClick={() => setBannerMsg(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={16} />
          </button>
        </div>
      )}

      {/* Issued Activation Code One-Time Banner */}
      {issuedCodeInfo && (
        <div className="iw-card" style={{ marginBottom: 18, borderColor: '#bfdbfe', background: '#eff6ff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div>
              <h4 style={{ margin: '0 0 4px', fontSize: 14.5, fontWeight: 800, color: '#1e3a8a' }}>
                One-Time Coordinator Activation Code Issued
              </h4>
              <p style={{ margin: 0, fontSize: 13, color: '#1e40af' }}>
                Share this activation code securely with <strong>{issuedCodeInfo.name}</strong> ({issuedCodeInfo.email} · {issuedCodeInfo.regNo}). It is stored hashed and will not be shown again:
              </p>
              <div style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 14px', background: '#ffffff', border: '1px solid #93c5fd', borderRadius: 7 }}>
                <code style={{ fontSize: 16, fontWeight: 800, color: '#190059', letterSpacing: '0.06em' }}>
                  {issuedCodeInfo.code}
                </code>
                <button
                  type="button"
                  className="iw-btn-secondary"
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => navigator.clipboard?.writeText(issuedCodeInfo.code)}
                >
                  <Copy size={13} />
                  <span>Copy</span>
                </button>
              </div>
            </div>
            <button type="button" className="iw-btn-secondary" onClick={() => setIssuedCodeInfo(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* TAB A: EVENTS & SCHEDULE */}
      {activeTab === ADMIN_TABS.EVENTS && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>Chronological Event Schedule</h2>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>
                {scheduledEventsCount} Scheduled · {tbaEventsCount} TBA · Create multi-session events and manage live scanning policies.
              </p>
            </div>
            <button type="button" className="iw-btn-primary" onClick={openCreateEventModal}>
              <Plus size={16} />
              <span>Create Innovation Week Event</span>
            </button>
          </div>

          {eventsByDay.groups.length === 0 ? (
            <div className="iw-card" style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>
              No Innovation Week events created yet. Click &ldquo;Create Innovation Week Event&rdquo; to build Day 1.
            </div>
          ) : (
            eventsByDay.groups.map((grp) => (
              <div key={grp.date || grp.dayNumber} className="iw-day-section">
                <div className="iw-day-header">
                  <h3 className="iw-day-heading">
                    {grp.date ? `DAY ${grp.dayNumber} – ${grp.date}` : 'Schedule TBA (Unscheduled Official Events)'}
                  </h3>
                  <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>{grp.events.length} event(s)</span>
                </div>

                <div className="iw-table-wrap">
                  <table className="iw-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Sessions & Venues</th>
                        <th>Status</th>
                        <th>Scans</th>
                        <th>Scanning Controls</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grp.events.map((ev) => (
                        <tr key={ev.id}>
                          <td>
                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{ev.name}</div>
                            {ev.description && (
                              <div style={{ fontSize: 12, color: '#64748b', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {ev.description}
                              </div>
                            )}
                          </td>
                          <td>
                            {(ev.sessions || []).map((s) => {
                              const fmt = formatSessionScheduleLine(s);
                              return (
                                <div key={s.id} style={{ fontSize: 12.5, marginBottom: 4 }}>
                                  <strong>{s.label}:</strong> {fmt.summary}
                                </div>
                              );
                            })}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <span className={`iw-status-badge ${
                                ev.status === 'Active' ? 'iw-status-active' : ev.status === 'Completed' ? 'iw-status-completed' : 'iw-status-upcoming'
                              }`}>
                                {ev.status}
                              </span>
                              <span style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>
                                Policy v{ev.policyVersion || 1}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div style={{ fontWeight: 700, color: '#047857' }}>{ev.successfulScans || 0} valid</div>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>
                              {ev.duplicateScans || 0} dup · {ev.invalidScans || 0} inv
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={ev.scanningEnabled !== false}
                                  onChange={() => handleToggleEventFlag(ev, 'scanningEnabled')}
                                />
                                <span>Scanning Enabled</span>
                              </label>
                              <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(ev.allowOutsideTimeWindow ?? ev.adminScanningOverride)}
                                  onChange={() => handleToggleEventFlag(ev, 'allowOutsideTimeWindow')}
                                />
                                <span>Allow Outside Time Window</span>
                              </label>
                              <label style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 6, color: '#475569' }}>
                                <span>Dedupe:</span>
                                <select
                                  className="iw-input"
                                  value={ev.dedupeScope === 'per_session' ? 'per_session' : 'per_event'}
                                  onChange={(e) => handleChangeDedupeScope(ev, e.target.value)}
                                  style={{ width: 'auto', padding: '2px 6px', fontSize: 11.5 }}
                                >
                                  <option value="per_event">Per Event</option>
                                  <option value="per_session">Per Session</option>
                                </select>
                              </label>
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" className="iw-btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => openEditEventModal(ev)}>
                                <Edit3 size={13} />
                                <span>Edit</span>
                              </button>
                              <button type="button" className="iw-btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => handleDeleteOrArchiveEvent(ev, true)}>
                                <Archive size={13} />
                                <span>Archive</span>
                              </button>
                              <button
                                type="button"
                                className="iw-btn-secondary"
                                disabled={(ev.successfulScans || 0) > 0}
                                title={
                                  (ev.successfulScans || 0) > 0
                                    ? 'Hard delete is disabled when scans exist — use Archive instead.'
                                    : 'Permanently delete event (zero scans)'
                                }
                                style={{
                                  padding: '5px 9px',
                                  fontSize: 12,
                                  color: (ev.successfulScans || 0) > 0 ? '#94a3b8' : '#dc2626',
                                  borderColor: (ev.successfulScans || 0) > 0 ? '#e2e8f0' : '#fecaca',
                                  cursor: (ev.successfulScans || 0) > 0 ? 'not-allowed' : 'pointer'
                                }}
                                onClick={() => handleDeleteOrArchiveEvent(ev, false)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB B: COORDINATOR MANAGEMENT */}
      {activeTab === ADMIN_TABS.COORDINATORS && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>Event Coordinators Registry</h2>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>
                Assign @vitstudent.ac.in coordinators per event with hashed credentials or activation codes.
              </p>
            </div>
            <button type="button" className="iw-btn-primary" onClick={openCreateCoordinatorModal}>
              <Plus size={16} />
              <span>Assign Coordinator</span>
            </button>
          </div>

          <div className="iw-table-wrap">
            <table className="iw-table">
              <thead>
                <tr>
                  <th>Coordinator Name</th>
                  <th>VIT Email</th>
                  <th>Reg No</th>
                  <th>Assigned Events</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(overview.coordinators || []).length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>
                      No Innovation Week coordinators registered yet.
                    </td>
                  </tr>
                ) : (
                  overview.coordinators.map((c) => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 700 }}>{c.name}</td>
                      <td>{c.email}</td>
                      <td style={{ fontWeight: 600 }}>{c.regNo}</td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {(c.assignedEventIds || []).length === 0 ? (
                            <span style={{ color: '#94a3b8', fontSize: 12 }}>None assigned</span>
                          ) : (
                            c.assignedEventIds.map((evId) => {
                              const evObj = overview.events.find((e) => e.id === evId);
                              return (
                                <span key={evId} className="iw-status-badge iw-status-upcoming">
                                  {evObj?.name || evId}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`iw-status-badge ${c.isActive ? 'iw-status-active' : 'iw-status-completed'}`}>
                          {c.isActive ? (c.mustActivate ? 'Pending Activation' : 'Active') : 'Revoked'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="iw-btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => openEditCoordinatorModal(c)}>
                            <Edit3 size={13} />
                            <span>Events</span>
                          </button>
                          <button type="button" className="iw-btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => handleResetActivationCode(c)}>
                            <KeyRound size={13} />
                            <span>Reset Code</span>
                          </button>
                          <button
                            type="button"
                            className="iw-btn-secondary"
                            style={{ padding: '5px 9px', fontSize: 12, color: c.isActive ? '#dc2626' : '#047857' }}
                            onClick={() => handleToggleCoordStatus(c)}
                          >
                            {c.isActive ? <ShieldOff size={13} /> : <Shield size={13} />}
                            <span>{c.isActive ? 'Revoke' : 'Restore'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB C: ATTENDANCE MONITORING & BULK SEGREGATION */}
      {activeTab === ADMIN_TABS.ATTENDANCE && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Bulk Excel Processing Card */}
          <div className="iw-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                  Bulk School-Wise Excel Segregation (Reused Engine)
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b' }}>
                  Select individual, multiple, or all Innovation Week events to segregate across VIT school codes and download a consolidated ZIP archive.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="iw-btn-secondary"
                  onClick={() =>
                    setSelectedBulkEventIds(
                      selectedBulkEventIds.length === activeEventsForBulk.length
                        ? []
                        : activeEventsForBulk.map((e) => e.id)
                    )
                  }
                >
                  {selectedBulkEventIds.length === activeEventsForBulk.length && activeEventsForBulk.length > 0
                    ? <CheckSquare size={15} color="#190059" />
                    : <Square size={15} />}
                  <span>
                    {selectedBulkEventIds.length === activeEventsForBulk.length && activeEventsForBulk.length > 0
                      ? 'Deselect All'
                      : `Select All (${activeEventsForBulk.length})`}
                  </span>
                </button>

                <button
                  type="button"
                  className="iw-btn-primary"
                  disabled={selectedBulkEventIds.length === 0 || isProcessingBulk}
                  onClick={handleBulkSegregate}
                >
                  <Zap size={15} />
                  <span>
                    {isProcessingBulk
                      ? 'Processing Selected Events...'
                      : `Process Selected Events (${selectedBulkEventIds.length})`}
                  </span>
                </button>
              </div>
            </div>

            <div className="iw-table-wrap">
              <table className="iw-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>Select</th>
                    <th>Event Name</th>
                    <th>Primary Date</th>
                    <th>Valid Scans</th>
                    <th>Duplicates</th>
                    <th>Invalid</th>
                    <th>Individual Excel</th>
                  </tr>
                </thead>
                <tbody>
                  {activeEventsForBulk.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                        No events available yet.
                      </td>
                    </tr>
                  ) : (
                    activeEventsForBulk.map((ev) => {
                      const checked = selectedBulkEventIds.includes(ev.id);
                      return (
                        <tr key={ev.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleBulkEvent(ev.id)}
                            />
                          </td>
                          <td style={{ fontWeight: 700 }}>{ev.name}</td>
                          <td>{ev.primaryDate || 'TBD'}</td>
                          <td style={{ fontWeight: 700, color: '#047857' }}>{ev.successfulScans || 0}</td>
                          <td style={{ color: '#d97706' }}>{ev.duplicateScans || 0}</td>
                          <td style={{ color: '#dc2626' }}>{ev.invalidScans || 0}</td>
                          <td>
                            <button
                              type="button"
                              className="iw-btn-secondary"
                              style={{ padding: '4px 10px', fontSize: 12 }}
                              onClick={() => exportSingleEventExcel(ev.id, `IW2027_${ev.name}.xlsx`)}
                            >
                              <FileSpreadsheet size={13} />
                              <span>Export .xlsx</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {bulkResult && (
              <div style={{ marginTop: 16, padding: 16, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#190059' }}>
                    <CheckCircle2 size={18} color="#047857" />
                    <span>Bulk Segregation Processing Summary</span>
                  </div>
                  <button
                    type="button"
                    className="iw-btn-primary"
                    onClick={() =>
                      triggerBlobDownload(
                        base64ToBlob(bulkResult.zipBase64, 'application/zip'),
                        bulkResult.zipFilename
                      )
                    }
                  >
                    <Download size={15} />
                    <span>Download ZIP ({bulkResult.zipFilename})</span>
                  </button>
                </div>

                <div className="iw-kpi-grid" style={{ marginBottom: 0 }}>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Events Selected</div>
                    <div className="iw-kpi-value">{bulkResult.summary.totalEventsSelected}</div>
                  </div>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Total Attendance Records</div>
                    <div className="iw-kpi-value">{bulkResult.summary.totalAttendanceRecords}</div>
                  </div>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Valid Records</div>
                    <div className="iw-kpi-value" style={{ color: '#047857' }}>{bulkResult.summary.totalValidRecords}</div>
                  </div>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Invalid Records</div>
                    <div className="iw-kpi-value" style={{ color: '#dc2626' }}>{bulkResult.summary.totalInvalidRecords}</div>
                  </div>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Schools Identified</div>
                    <div className="iw-kpi-value">{bulkResult.summary.totalSchoolsIdentified}</div>
                  </div>
                  <div className="iw-kpi-card">
                    <div className="iw-kpi-label">Excel Files Generated</div>
                    <div className="iw-kpi-value">{bulkResult.summary.totalExcelFilesGenerated}</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Paginated Attendance & Scan Log Viewer (5,000+ Ready) */}
          <div className="iw-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#190059' }}>
                Attendance & Scan Audit Log ({attData.total} matching)
              </h3>
              <button type="button" className="iw-btn-secondary" onClick={() => loadAttendancePage(1)} disabled={isLoadingAtt}>
                <RefreshCw size={13} className={isLoadingAtt ? 'spinning-icon' : ''} />
                <span>Refresh Log</span>
              </button>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
              <div className="iw-search-box" style={{ flex: '1 1 200px' }}>
                <input
                  type="text"
                  className="iw-input"
                  placeholder="Search reg no, event, school, or coordinator..."
                  value={attSearch}
                  onChange={(e) => { setAttSearch(e.target.value); setAttPage(1); }}
                  style={{ paddingLeft: 32 }}
                />
                <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
              </div>

              <select
                className="iw-input"
                style={{ width: 'auto', minWidth: 160 }}
                value={attFilterEvent}
                onChange={(e) => { setAttFilterEvent(e.target.value); setAttPage(1); }}
              >
                <option value="">All Events</option>
                {overview.events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.name}</option>
                ))}
              </select>

              <input
                type="date"
                className="iw-input"
                style={{ width: 'auto' }}
                value={attFilterDate}
                onChange={(e) => { setAttFilterDate(e.target.value); setAttPage(1); }}
              />

              <select
                className="iw-input"
                style={{ width: 'auto', minWidth: 140 }}
                value={attFilterType}
                onChange={(e) => { setAttFilterType(e.target.value); setAttPage(1); }}
              >
                <option value="VALID">Successful Scans</option>
                <option value="DUPLICATE">Duplicate Attempts</option>
                <option value="INVALID_ID">Invalid ID Scans</option>
                <option value="ALL">All Scan Events</option>
              </select>
            </div>

            <div className="iw-table-wrap">
              <table className="iw-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Reg No / Input</th>
                    <th>Event & Session</th>
                    <th>Date</th>
                    <th>School</th>
                    <th>Coordinator</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {attData.items.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                        No attendance or scan log records match your current filters.
                      </td>
                    </tr>
                  ) : (
                    attData.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <span className={`iw-status-badge ${
                            row.scanType === 'VALID'
                              ? 'iw-status-active'
                              : row.scanType === 'DUPLICATE'
                                ? 'iw-status-upcoming'
                                : 'iw-status-completed'
                          }`}>
                            {row.scanType === 'VALID' ? 'Valid' : row.scanType === 'DUPLICATE' ? 'Duplicate' : 'Invalid ID'}
                          </span>
                        </td>
                        <td style={{ fontWeight: 700 }}>{row.regNo || row.rawInput}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{row.eventName}</div>
                          <div style={{ fontSize: 11.5, color: '#64748b' }}>{row.sessionLabel}</div>
                        </td>
                        <td>{row.sessionDate || row.attendanceDate}</td>
                        <td>{row.school || '—'}</td>
                        <td style={{ fontSize: 12 }}>
                          <div>{row.coordinatorName}</div>
                          <div style={{ color: '#64748b' }}>{row.coordinatorEmail}</div>
                        </td>
                        <td style={{ fontSize: 12, color: '#475569' }}>
                          {row.timestamp ? new Date(row.timestamp).toLocaleString() : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {attData.totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                <span style={{ fontSize: 12.5, color: '#64748b' }}>
                  Page {attData.page} of {attData.totalPages} ({attData.total} records)
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="iw-btn-secondary"
                    disabled={attPage <= 1}
                    onClick={() => setAttPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="iw-btn-secondary"
                    disabled={attPage >= attData.totalPages}
                    onClick={() => setAttPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* EVENT CREATE / EDIT MODAL */}
      {eventModalOpen && (
        <div className="iw-modal-backdrop" onClick={() => setEventModalOpen(false)}>
          <div className="iw-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                {editingEventId ? 'Edit Innovation Week Event' : 'Create Innovation Week Event'}
              </h3>
              <button type="button" className="iw-btn-secondary" onClick={() => setEventModalOpen(false)} style={{ padding: 6 }}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Event Name *</label>
                <input
                  type="text"
                  className="iw-input"
                  placeholder="e.g. AI Innovation Workshop"
                  value={evForm.name}
                  onChange={(e) => setEvForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Description</label>
                <textarea
                  className="iw-input"
                  rows="3"
                  placeholder="Key objectives, speakers, or guidelines..."
                  value={evForm.description}
                  onChange={(e) => setEvForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Category</label>
                  <select
                    className="iw-input"
                    value={evForm.category}
                    onChange={(e) => setEvForm((p) => ({ ...p, category: e.target.value }))}
                  >
                    <option value="Competitions">Competitions</option>
                    <option value="Workshops">Workshops</option>
                    <option value="Startups & ideas">Startups &amp; ideas</option>
                    <option value="Talks & showcases">Talks &amp; showcases</option>
                    <option value="Innovation Week 2027">Innovation Week 2027</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Status</label>
                  <select
                    className="iw-input"
                    value={evForm.status}
                    onChange={(e) => setEvForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value="Upcoming">Upcoming</option>
                    <option value="Active">Active</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Capacity (Optional)</label>
                  <input
                    type="number"
                    className="iw-input"
                    placeholder="e.g. 250"
                    value={evForm.capacity}
                    onChange={(e) => setEvForm((p) => ({ ...p, capacity: e.target.value }))}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Event Poster / Logo (Optional)</label>
                <input
                  type="file"
                  accept="image/*"
                  className="iw-input"
                  onChange={(e) => handlePosterUpload(e.target.files?.[0])}
                />
              </div>

              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <label style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={evForm.scanningEnabled}
                    onChange={(e) => setEvForm((p) => ({ ...p, scanningEnabled: e.target.checked }))}
                  />
                  <span>Scanning Enabled</span>
                </label>
                <label style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={evForm.adminScanningOverride}
                    onChange={(e) => setEvForm((p) => ({ ...p, adminScanningOverride: e.target.checked }))}
                  />
                  <span>Override Session Time Window</span>
                </label>
              </div>

              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13, color: '#190059' }}>Scheduled Dates & Sessions</strong>
                  <button
                    type="button"
                    className="iw-btn-secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setEvForm((p) => ({ ...p, sessions: [...p.sessions, createEmptySession(p.sessions.length + 1)] }))}
                  >
                    <Plus size={13} />
                    <span>Add Session</span>
                  </button>
                </div>

                {evForm.sessions.map((s, idx) => (
                  <div key={idx} style={{ padding: 10, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 8 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                      <input
                        type="text"
                        className="iw-input"
                        placeholder="Session Label"
                        value={s.label}
                        onChange={(e) => setEvForm((p) => ({
                          ...p,
                          sessions: p.sessions.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                        }))}
                        required
                      />
                      <input
                        type="date"
                        className="iw-input"
                        value={s.date}
                        onChange={(e) => setEvForm((p) => ({
                          ...p,
                          sessions: p.sessions.map((item, i) => (i === idx ? { ...item, date: e.target.value } : item))
                        }))}
                        required={!editingEventId}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr auto', gap: 8, alignItems: 'center' }}>
                      <input
                        type="text"
                        className="iw-input"
                        placeholder="Start (e.g. 09:00 AM)"
                        value={s.startTime}
                        onChange={(e) => setEvForm((p) => ({
                          ...p,
                          sessions: p.sessions.map((item, i) => (i === idx ? { ...item, startTime: e.target.value } : item))
                        }))}
                        required
                      />
                      <input
                        type="text"
                        className="iw-input"
                        placeholder="End (e.g. 01:00 PM)"
                        value={s.endTime}
                        onChange={(e) => setEvForm((p) => ({
                          ...p,
                          sessions: p.sessions.map((item, i) => (i === idx ? { ...item, endTime: e.target.value } : item))
                        }))}
                        required={!editingEventId}
                      />
                      <input
                        type="text"
                        className="iw-input"
                        placeholder="Venue (e.g. Anna Auditorium)"
                        value={s.venue}
                        onChange={(e) => setEvForm((p) => ({
                          ...p,
                          sessions: p.sessions.map((item, i) => (i === idx ? { ...item, venue: e.target.value } : item))
                        }))}
                        required
                      />
                      {evForm.sessions.length > 1 && (
                        <button
                          type="button"
                          className="iw-btn-secondary"
                          style={{ padding: 8, color: '#dc2626' }}
                          onClick={() => setEvForm((p) => ({ ...p, sessions: p.sessions.filter((_, i) => i !== idx) }))}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 10 }}>
                <button type="button" className="iw-btn-secondary" onClick={() => setEventModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="iw-btn-primary" disabled={isSavingEvent}>
                  <span>{isSavingEvent ? 'Saving...' : (editingEventId ? 'Save Event Changes' : 'Create Event')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COORDINATOR ASSIGN / EDIT MODAL */}
      {coordModalOpen && (
        <div className="iw-modal-backdrop" onClick={() => setCoordModalOpen(false)}>
          <div className="iw-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                {editingCoordId ? 'Update Coordinator Assignments' : 'Assign Innovation Week Coordinator'}
              </h3>
              <button type="button" className="iw-btn-secondary" onClick={() => setCoordModalOpen(false)} style={{ padding: 6 }}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveCoordinator} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Full Name *</label>
                <input
                  type="text"
                  className="iw-input"
                  value={coordForm.name}
                  onChange={(e) => setCoordForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>

              {!editingCoordId && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>VIT Email (@vitstudent.ac.in) *</label>
                      <input
                        type="email"
                        className="iw-input"
                        placeholder="coordinator@vitstudent.ac.in"
                        value={coordForm.email}
                        onChange={(e) => setCoordForm((p) => ({ ...p, email: e.target.value }))}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Registration Number *</label>
                      <input
                        type="text"
                        className="iw-input"
                        placeholder="24MIS0319"
                        value={coordForm.regNo}
                        onChange={(e) => setCoordForm((p) => ({ ...p, regNo: e.target.value.toUpperCase() }))}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                      Optional Custom Password (leave blank to use Registration Number as password)
                    </label>
                    <input
                      type="password"
                      className="iw-input"
                      placeholder="Leave blank to use Registration Number (uppercase)"
                      value={coordForm.password}
                      onChange={(e) => setCoordForm((p) => ({ ...p, password: e.target.value }))}
                    />
                  </div>
                </>
              )}

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Assigned Events</label>
                <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activeEventsForBulk.length === 0 ? (
                    <span style={{ fontSize: 12.5, color: '#64748b' }}>Create an event first to assign coordinators.</span>
                  ) : (
                    activeEventsForBulk.map((ev) => (
                      <label key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={coordForm.assignedEventIds.includes(ev.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setCoordForm((p) => ({
                              ...p,
                              assignedEventIds: checked
                                ? [...p.assignedEventIds, ev.id]
                                : p.assignedEventIds.filter((id) => id !== ev.id)
                            }));
                          }}
                        />
                        <span>{ev.name} ({ev.primaryDate || 'TBD'})</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 10 }}>
                <button type="button" className="iw-btn-secondary" onClick={() => setCoordModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="iw-btn-primary" disabled={isSavingCoord}>
                  <span>{isSavingCoord ? 'Saving...' : 'Save Coordinator'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
