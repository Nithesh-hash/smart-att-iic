import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { getStudentAuth } from '../../services/studentAuthService';
import KineticTypographyBand from './KineticTypographyBand';
import AdminInnoPassesTab from './AdminInnoPassesTab';
import IWAdvancedAnalytics from './IWAdvancedAnalytics';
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
  Download,
  FileSpreadsheet,
  RefreshCw,
  CheckSquare,
  Square,
  Search,
  CheckCircle2,
  X,
  Copy,
  Ticket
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
  ATTENDANCE: 'attendance',
  ANALYTICS: 'analytics',
  INNOPASSES: 'innopasses'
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

const ADMIN_SESSION_FLAG = 'iw2027_admin_signed_in';

export default function IWAdminDashboard() {
  const [adminSessionOk, setAdminSessionOk] = useState(() => {
    try {
      return sessionStorage.getItem(ADMIN_SESSION_FLAG) === '1';
    } catch {
      return false;
    }
  });
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [gaugeEventScope, setGaugeEventScope] = useState('ALL');
  const [analyticsDayFilter, setAnalyticsDayFilter] = useState('ALL');
  const [analyticsDemoMode, setAnalyticsDemoMode] = useState(false);
  const [hoveredSlice, setHoveredSlice] = useState({ registered: null, scanned: null });

  const [activeTab, setActiveTab] = useState(ADMIN_TABS.COORDINATORS);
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
    if (adminSessionOk) {
      loadOverview();
    }
  }, [adminSessionOk, loadOverview]);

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
      try {
        sessionStorage.setItem(ADMIN_SESSION_FLAG, '1');
      } catch {
        // ignore storage errors
      }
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
  const activeEventsForBulk = useMemo(
    () => (overview.events || [])
      .filter((e) => !e.archived)
      .sort((a, b) => {
        const aInno = /inno\s*hack/i.test(String(a.name || '')) ? 0 : 1;
        const bInno = /inno\s*hack/i.test(String(b.name || '')) ? 0 : 1;
        return aInno - bInno;
      }),
    [overview.events]
  );

  const toggleBulkEvent = (eventId) => {
    setSelectedBulkEventIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  };

  const handleBulkSegregate = async () => {
    setIsProcessingBulk(true);
    setBannerMsg(null);
    setBulkResult(null);
    try {
      const allIds = activeEventsForBulk.map((e) => e.id);
      const res = await runBulkSegregation(allIds);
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
      {/* Global Policy Bar & Sub-tabs */}
      <div className="iw-toolbar-card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.COORDINATORS ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.COORDINATORS)}
          >
            <Users size={15} />
            <span>Coordinators</span>
          </button>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.ATTENDANCE ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.ATTENDANCE)}
          >
            <BarChart3 size={15} />
            <span>Attendance & Bulk Segregation</span>
          </button>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.ANALYTICS ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.ANALYTICS)}
          >
            <BarChart3 size={15} />
            <span>Event Analytics</span>
          </button>
          <button
            type="button"
            className={`iw-nav-btn ${activeTab === ADMIN_TABS.INNOPASSES ? 'iw-nav-active' : ''}`}
            onClick={() => setActiveTab(ADMIN_TABS.INNOPASSES)}
          >
            <Ticket size={15} />
            <span>InnoPasses</span>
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

      {/* TAB: EVENT ANALYTICS */}
      {activeTab === ADMIN_TABS.ANALYTICS && (() => {
        const isInnoHack = (name) => /inno\s*hack/i.test(String(name || ''));
        const activeEvents = (overview.events || [])
          .filter((ev) => !ev.archived)
          .sort((a, b) => {
            const aInno = isInnoHack(a.name) ? 0 : 1;
            const bInno = isInnoHack(b.name) ? 0 : 1;
            if (aInno !== bInno) return aInno - bInno;
            return 0;
          });

        const DEMO_IW_DAYS = [
          { key: '2027-01-15', label: 'Day 1 · 15 Jan 2027' },
          { key: '2027-01-16', label: 'Day 2 · 16 Jan 2027' },
          { key: '2027-01-17', label: 'Day 3 · 17 Jan 2027' },
          { key: '2027-01-18', label: 'Day 4 · 18 Jan 2027' },
          { key: '2027-01-19', label: 'Day 5 · 19 Jan 2027' }
        ];

        const formatDayLabel = (iso) => {
          const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
          if (!match) return iso;
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          const m = months[Math.max(0, Number(match[2]) - 1)] || match[2];
          return `${Number(match[3])} ${m} ${match[1]}`;
        };

        const getEventDates = (ev, idx) => {
          const dates = Array.from(
            new Set(
              [
                ev.primaryDate,
                ...(ev.sessions || []).map((s) => s.dateIST || s.date)
              ].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
            )
          );
          if (dates.length > 0) return dates;
          if (analyticsDemoMode) {
            if (isInnoHack(ev.name)) return ['2027-01-15', '2027-01-16'];
            return [DEMO_IW_DAYS[idx % DEMO_IW_DAYS.length].key];
          }
          return [];
        };

        const realDaySet = new Set();
        let hasTbaEvents = false;
        activeEvents.forEach((ev, idx) => {
          const ds = getEventDates(ev, idx);
          if (ds.length === 0) hasTbaEvents = true;
          ds.forEach((d) => realDaySet.add(d));
        });
        const sortedRealDays = Array.from(realDaySet).sort();
        const availableDayOptions = (sortedRealDays.length > 0
          ? sortedRealDays.map((d, i) => {
              const demoMatch = DEMO_IW_DAYS.find((dd) => dd.key === d);
              return {
                key: d,
                label: demoMatch ? demoMatch.label : `Day ${i + 1} · ${formatDayLabel(d)}`
              };
            })
          : (analyticsDemoMode ? DEMO_IW_DAYS : []));

        const dayFilteredEvents = activeEvents.filter((ev, idx) => {
          if (analyticsDayFilter === 'ALL') return true;
          const ds = getEventDates(ev, idx);
          if (analyticsDayFilter === 'TBA') return ds.length === 0;
          return ds.includes(analyticsDayFilter);
        });

        const scopedEvents = gaugeEventScope === 'ALL'
          ? dayFilteredEvents
          : dayFilteredEvents.filter((ev) => ev.id === gaugeEventScope);

        const DEMO_SCHOOL_WEIGHTS = {
          SCOPE: 0.34,
          SCORE: 0.21,
          SENSE: 0.13,
          SELECT: 0.09,
          SBST: 0.06,
          SCE: 0.05,
          SCHEME: 0.04,
          SMEC: 0.05,
          VITBS: 0.03
        };

        const DEMO_OTHER_REGISTERED = [
          350, 300, 280, 250, 240, 220, 200, 180,
          170, 160, 150, 140, 130, 120, 110, 100,
          95, 90, 85, 80, 75, 70, 60
        ];

        const eventStatsList = scopedEvents.map((ev) => {
          const perEv = overview.stats?.byEventDistinct?.[ev.id] || {};
          if (analyticsDemoMode) {
            const globalIdx = activeEvents.findIndex((ae) => ae.id === ev.id);
            const isInno = isInnoHack(ev.name);
            const demoRegistered = isInno
              ? 1500
              : DEMO_OTHER_REGISTERED[(Math.max(0, globalIdx - 1)) % DEMO_OTHER_REGISTERED.length];
            const attendanceRate = isInno
              ? 0.89
              : 0.65 + ((globalIdx * 7) % 23) / 100;
            const demoScanned = Math.min(demoRegistered, Math.round(demoRegistered * attendanceRate));
            return {
              id: ev.id,
              name: ev.name || 'Untitled Event',
              registered: demoRegistered,
              scanned: demoScanned
            };
          }
          return {
            id: ev.id,
            name: ev.name || 'Untitled Event',
            registered: Number(perEv.registeredCount ?? ev.registeredCount ?? 0),
            scanned: Number(perEv.odScannedCount ?? ev.distinctOdScanned ?? 0)
          };
        });

        const totalRegistered = (analyticsDemoMode || analyticsDayFilter !== 'ALL')
          ? eventStatsList.reduce((s, e) => s + e.registered, 0)
          : (gaugeEventScope === 'ALL'
            ? Number(overview.stats?.registeredCount ?? eventStatsList.reduce((s, e) => s + e.registered, 0))
            : (eventStatsList[0]?.registered || 0));
        const totalScanned = (analyticsDemoMode || analyticsDayFilter !== 'ALL')
          ? eventStatsList.reduce((s, e) => s + e.scanned, 0)
          : (gaugeEventScope === 'ALL'
            ? Number(overview.stats?.odScannedCount ?? eventStatsList.reduce((s, e) => s + e.scanned, 0))
            : (eventStatsList[0]?.scanned || 0));

        const EXEC = {
          deepIndigo: '#27105E',
          indigo: '#625CE8',
          teal: '#12A6A0',
          blue: '#3997C8',
          amber: '#E5A23C',
          coral: '#D65B63',
          muted: '#64748B',
          bg: '#F8FAFC',
          card: '#FFFFFF',
          border: '#E9EDF3'
        };

        // Monochromatic sequential ramps (no rainbow palettes)
        const REGISTERED_RAMP = [
          '#27105E', '#3D2AA1', '#4E44CE', '#625CE8', '#7974EC',
          '#918DF0', '#A8A5F4', '#BFBDF7', '#D3D1FA', '#E2E1FC'
        ];
        const SCANNED_RAMP = [
          '#0A5E5A', '#0E7B76', '#10928D', '#12A6A0', '#2FB6B1',
          '#52C5C0', '#77D4D0', '#9BE1DE', '#BBECE9', '#D6F4F2'
        ];

        const renderEventDonutAndTable = ({ title, tableTitle, metricKey, badgeBg, badgeColor, barColor, emptyText }) => {
          const rows = [...eventStatsList].sort((a, b) => {
            const aInno = isInnoHack(a.name) ? 0 : 1;
            const bInno = isInnoHack(b.name) ? 0 : 1;
            if (aInno !== bInno) return aInno - bInno;
            return b[metricKey] - a[metricKey] || a.name.localeCompare(b.name);
          });
          const sum = rows.reduce((acc, r) => acc + r[metricKey], 0);
          const nonZeroRows = rows.filter((r) => r[metricKey] > 0);

          const isScannedMetric = metricKey === 'scanned';
          const metricRamp = isScannedMetric ? SCANNED_RAMP : REGISTERED_RAMP;
          const getRowPct = (row) => {
            if (isScannedMetric) {
              return row.registered > 0 ? Math.round((row.scanned / row.registered) * 100) : 0;
            }
            return sum > 0 ? Math.round((row[metricKey] / sum) * 100) : 0;
          };

          const donutR = 96;
          const donutC = 2 * Math.PI * donutR;
          let runningOffset = 0;
          const singleEventTurnoutMode = isScannedMetric && rows.length === 1 && rows[0].registered > 0;
          const donutDenom = singleEventTurnoutMode ? rows[0].registered : sum;
          const segments = nonZeroRows.map((row, idx) => {
            const len = donutDenom > 0 ? Math.min(donutC, (row[metricKey] / donutDenom) * donutC) : 0;
            const seg = {
              id: row.id,
              name: row.name,
              count: row[metricKey],
              registered: row.registered,
              pct: getRowPct(row),
              color: metricRamp[idx % metricRamp.length],
              len,
              offset: runningOffset
            };
            runningOffset += len;
            return seg;
          });

          const activeId = hoveredSlice[metricKey];
          const activeSeg = activeId ? segments.find((s) => s.id === activeId) : null;
          const activeShare = activeSeg ? activeSeg.pct : 0;
          const totalTurnoutPct = isScannedMetric && totalRegistered > 0
            ? Math.round((totalScanned / totalRegistered) * 100)
            : 0;

          const setActive = (id) => setHoveredSlice((prev) => (prev[metricKey] === id ? prev : { ...prev, [metricKey]: id }));
          const clearActive = () => setHoveredSlice((prev) => (prev[metricKey] === null ? prev : { ...prev, [metricKey]: null }));

          return (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 18 }}>
              {/* Left Card: Interactive Donut Chart */}
              <div
                className="iw-card"
                style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, background: EXEC.card, border: `1px solid ${EXEC.border}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}
                onMouseLeave={clearActive}
              >
                <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 15, color: EXEC.deepIndigo, letterSpacing: '-0.01em' }}>{title}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: badgeBg, color: badgeColor, border: `1px solid ${EXEC.border}`, fontVariantNumeric: 'tabular-nums' }}>
                    Total: {metricKey === 'registered' ? totalRegistered : totalScanned}
                  </span>
                </div>

                <div style={{ position: 'relative', width: '100%', maxWidth: 280, aspectRatio: '1 / 1', display: 'flex', alignItems: 'center', justifyContent: 'center', background: EXEC.bg, borderRadius: 12, border: `1px solid ${EXEC.border}` }}>
                  <svg width="100%" height="100%" viewBox="0 0 280 280" aria-label={title} style={{ maxWidth: 280, maxHeight: 280 }}>
                    <circle cx="140" cy="140" r={donutR} fill="none" stroke={EXEC.border} strokeWidth="40" />
                    {segments.map((seg) => {
                      const isHovered = activeId === seg.id;
                      const isDimmed = Boolean(activeId) && !isHovered;
                      return (
                        <circle
                          key={seg.id}
                          cx="140"
                          cy="140"
                          r={donutR}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={isHovered ? 48 : 40}
                          strokeDasharray={`${seg.len} ${donutC}`}
                          strokeDashoffset={-seg.offset}
                          transform="rotate(-90 140 140)"
                          onMouseEnter={() => setActive(seg.id)}
                          onMouseLeave={clearActive}
                          style={{
                            cursor: 'pointer',
                            opacity: isDimmed ? 0.3 : 1,
                            transition: 'stroke-width 0.16s ease, opacity 0.16s ease, stroke-dasharray 0.3s ease'
                          }}
                        />
                      );
                    })}
                    <text x="140" y="135" textAnchor="middle" style={{ fontSize: 30, fontWeight: 800, fill: EXEC.deepIndigo, pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' }}>
                      {activeSeg ? activeSeg.count : (isScannedMetric && rows.length === 1 ? `${totalTurnoutPct}%` : sum)}
                    </text>
                    <text x="140" y="158" textAnchor="middle" style={{ fontSize: 12.5, fontWeight: 600, fill: EXEC.muted, pointerEvents: 'none' }}>
                      {activeSeg
                        ? (isScannedMetric ? `${activeShare}% of ${activeSeg.registered}` : `${activeShare}% share`)
                        : (isScannedMetric
                          ? (rows.length === 1 ? `${totalScanned} / ${totalRegistered} scanned` : `${totalTurnoutPct}% scanned`)
                          : 'Registered')}
                    </text>
                  </svg>

                  {/* Hover Tooltip */}
                  {activeSeg && (
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 8,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        background: EXEC.deepIndigo,
                        color: '#ffffff',
                        padding: '8px 12px',
                        borderRadius: 8,
                        boxShadow: '0 8px 20px rgba(39, 16, 94, 0.24)',
                        pointerEvents: 'none',
                        zIndex: 10,
                        minWidth: 165,
                        maxWidth: 250,
                        textAlign: 'left'
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {activeSeg.name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, fontSize: 12, fontWeight: 600, color: '#e2e8f0', fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: activeSeg.color, border: '1px solid rgba(255,255,255,0.65)', display: 'inline-block', flexShrink: 0 }} />
                        <span>
                          {isScannedMetric
                            ? `${activeSeg.count} / ${activeSeg.registered} (${activeShare}%)`
                            : `${activeSeg.count} (${activeShare}%)`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {segments.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: EXEC.muted, textAlign: 'center' }}>{emptyText}</div>
                ) : (
                  <div style={{ width: '100%', display: 'flex', flexWrap: 'wrap', gap: '6px 12px', justifyContent: 'center', fontSize: 12, fontWeight: 600, color: '#334155', maxHeight: 74, overflowY: 'auto' }}>
                    {segments.map((seg) => {
                      const isHovered = activeId === seg.id;
                      return (
                        <span
                          key={seg.id}
                          onMouseEnter={() => setActive(seg.id)}
                          onMouseLeave={clearActive}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            cursor: 'pointer',
                            padding: '2px 6px',
                            borderRadius: 6,
                            background: isHovered ? EXEC.bg : 'transparent',
                            opacity: activeId && !isHovered ? 0.45 : 1,
                            transition: 'background 0.15s ease, opacity 0.15s ease'
                          }}
                        >
                          <span style={{ width: 9, height: 9, borderRadius: 2, background: seg.color, display: 'inline-block', flexShrink: 0 }} />
                          <span>{seg.name} ({seg.count})</span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Card: Breakdown Table (All 24 Events) */}
              <div className="iw-card" style={{ display: 'flex', flexDirection: 'column', background: EXEC.card, border: `1px solid ${EXEC.border}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontWeight: 700, fontSize: 15, color: EXEC.deepIndigo, marginBottom: 12, letterSpacing: '-0.01em' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <BarChart3 size={16} color={isScannedMetric ? EXEC.teal : EXEC.indigo} />
                    <span>{tableTitle}</span>
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: EXEC.muted }}>
                    {rows.length} {rows.length === 1 ? 'event' : 'events'}
                  </span>
                </div>

                <div className="iw-table-wrap" style={{ maxHeight: 330, overflowY: 'auto', border: `1px solid ${EXEC.border}`, borderRadius: 10 }}>
                  <table className="iw-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Count</th>
                        <th style={{ width: '40%' }}>{isScannedMetric ? '% Scanned' : 'Share'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 ? (
                        <tr>
                          <td colSpan="3" style={{ textAlign: 'center', padding: 24, color: EXEC.muted }}>
                            No events available.
                          </td>
                        </tr>
                      ) : (
                        rows.map((row) => {
                          const share = getRowPct(row);
                          const barWidth = Math.min(100, Math.max(0, share));
                          const isHovered = activeId === row.id;
                          return (
                            <tr
                              key={row.id}
                              onMouseEnter={() => row[metricKey] > 0 && setActive(row.id)}
                              onMouseLeave={clearActive}
                              style={{
                                background: isHovered ? EXEC.bg : 'transparent',
                                cursor: row[metricKey] > 0 ? 'pointer' : 'default',
                                transition: 'background 0.15s ease'
                              }}
                            >
                              <td>
                                <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 6, background: badgeBg, color: badgeColor, fontWeight: 600, fontSize: 12 }}>
                                  {row.name}
                                </span>
                              </td>
                              <td style={{ fontWeight: 700, fontSize: 13.5, color: EXEC.deepIndigo, fontVariantNumeric: 'tabular-nums' }}>{row[metricKey]}</td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <div style={{ flex: 1, height: 7, borderRadius: 999, background: EXEC.border, overflow: 'hidden' }}>
                                    <div style={{ width: `${barWidth}%`, height: '100%', borderRadius: 999, background: barColor, transition: 'width 0.3s ease' }} />
                                  </div>
                                  <span style={{ fontSize: 12, fontWeight: 600, color: EXEC.muted, minWidth: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                    {share}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        };

        const rawSchools = (() => {
          if (analyticsDemoMode) {
            return Object.fromEntries(
              Object.entries(DEMO_SCHOOL_WEIGHTS).map(([school, weight]) => [
                school,
                totalScanned > 0 ? Math.max(1, Math.round(totalScanned * weight)) : 0
              ])
            );
          }
          if (gaugeEventScope !== 'ALL') {
            return overview.stats?.byEventSchoolCounts?.[gaugeEventScope] || {};
          }
          if (analyticsDayFilter === 'ALL') {
            return overview.stats?.schoolCounts || {};
          }
          const combined = {};
          scopedEvents.forEach((ev) => {
            const perSchool = overview.stats?.byEventSchoolCounts?.[ev.id] || {};
            Object.entries(perSchool).forEach(([school, count]) => {
              combined[school] = (combined[school] || 0) + Number(count || 0);
            });
          });
          return combined;
        })();
        const schoolBars = Object.entries(rawSchools)
          .map(([school, count]) => ({ school, count: Number(count || 0) }))
          .filter((item) => item.count > 0)
          .sort((a, b) => b.count - a.count || a.school.localeCompare(b.school));
        const maxSchoolCount = schoolBars.length > 0 ? schoolBars[0].count : 1;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: 16, borderRadius: 16, background: EXEC.bg, border: `1px solid ${EXEC.border}` }}>
            {/* Header + Scope Filter + Demo Button */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: EXEC.deepIndigo, letterSpacing: '-0.02em' }}>Event Analytics</h2>
                  {analyticsDemoMode && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 10px', borderRadius: 999, background: 'rgba(229, 162, 60, 0.14)', color: '#9A630D', border: `1px solid rgba(229, 162, 60, 0.45)` }}>
                      Demo Data
                    </span>
                  )}
                </div>
                <p style={{ margin: '2px 0 0', fontSize: 13, color: EXEC.muted }}>
                  Executive overview of registrations, OD scanning, conversion, school participation, and coordinator activity.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={analyticsDemoMode ? 'iw-btn-primary' : 'iw-btn-secondary'}
                  onClick={() => setAnalyticsDemoMode((prev) => !prev)}
                  style={{
                    padding: '7px 14px',
                    fontSize: 13,
                    fontWeight: 600,
                    background: analyticsDemoMode ? EXEC.deepIndigo : EXEC.card,
                    borderColor: analyticsDemoMode ? EXEC.deepIndigo : EXEC.border,
                    color: analyticsDemoMode ? '#ffffff' : EXEC.deepIndigo
                  }}
                >
                  {analyticsDemoMode ? 'Exit Demo' : 'Load Demo'}
                </button>
                <select
                  className="iw-input"
                  value={analyticsDayFilter}
                  onChange={(e) => {
                    setAnalyticsDayFilter(e.target.value);
                    setGaugeEventScope('ALL');
                  }}
                  style={{ width: 'auto', minWidth: 175, padding: '7px 12px', fontSize: 13, fontWeight: 600, borderColor: EXEC.border, background: EXEC.card, color: EXEC.deepIndigo }}
                  aria-label="Filter analytics by day"
                >
                  <option value="ALL">All Days</option>
                  {availableDayOptions.map((d) => (
                    <option key={d.key} value={d.key}>{d.label}</option>
                  ))}
                  {hasTbaEvents && (
                    <option value="TBA">TBA / Unscheduled</option>
                  )}
                </select>
                <select
                  className="iw-input"
                  value={gaugeEventScope}
                  onChange={(e) => setGaugeEventScope(e.target.value)}
                  style={{ width: 'auto', minWidth: 200, padding: '7px 12px', fontSize: 13, fontWeight: 600, borderColor: EXEC.border, background: EXEC.card, color: EXEC.deepIndigo }}
                  aria-label="Filter analytics by event"
                >
                  <option value="ALL">All Events ({dayFilteredEvents.length})</option>
                  {dayFilteredEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Section 1: Registered by Event (Executive Indigo #625CE8) */}
            {renderEventDonutAndTable({
              title: 'Registered by Event',
              tableTitle: 'Registered Breakdown',
              metricKey: 'registered',
              badgeBg: 'rgba(98, 92, 232, 0.1)',
              badgeColor: '#4338CA',
              barColor: EXEC.indigo,
              emptyText: 'No registered students uploaded yet.'
            })}

            {/* Section 2: OD Scanned by Event (Executive Teal #12A6A0) */}
            {renderEventDonutAndTable({
              title: 'OD Scanned by Event',
              tableTitle: 'OD Scanned Breakdown',
              metricKey: 'scanned',
              badgeBg: 'rgba(18, 166, 160, 0.11)',
              badgeColor: '#0D7873',
              barColor: EXEC.teal,
              emptyText: 'No OD scans recorded yet.'
            })}

            {/* Bottom Full-Width Card: School-wise Attendance Distribution */}
            <div className="iw-card" style={{ background: EXEC.card, border: `1px solid ${EXEC.border}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: EXEC.deepIndigo, marginBottom: 16, letterSpacing: '-0.01em' }}>
                <BarChart3 size={16} color={EXEC.teal} />
                <span>School-wise Attendance Distribution</span>
              </div>

              {schoolBars.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 28, color: EXEC.muted, fontSize: 13 }}>
                  No scanned attendance records yet for this selection.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: EXEC.bg, borderRadius: 12, border: `1px solid ${EXEC.border}` }}>
                  {schoolBars.map((item, idx) => {
                    const widthPct = Math.max(4, Math.round((item.count / maxSchoolCount) * 100));
                    const barColor = idx === 0 ? EXEC.deepIndigo : EXEC.teal;
                    return (
                      <div key={item.school} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span style={{ width: 72, fontSize: 12.5, fontWeight: 700, color: '#334155', flexShrink: 0 }}>
                          {item.school}
                        </span>
                        <div style={{ flex: 1, height: 26, background: EXEC.border, borderRadius: 6, overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${widthPct}%`,
                              height: '100%',
                              borderRadius: 6,
                              background: barColor,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'flex-end',
                              paddingRight: 10,
                              color: '#ffffff',
                              fontSize: 12,
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              transition: 'width 0.3s ease'
                            }}
                          >
                            {item.count}
                          </div>
                        </div>
                        <span style={{ width: 34, textAlign: 'right', fontSize: 12.5, fontWeight: 700, color: EXEC.deepIndigo, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                          {item.count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Five Additional Analytics Sections (Preserving All Existing Sections Above) */}
            <IWAdvancedAnalytics
              overview={overview}
              scopedEvents={scopedEvents}
              dayFilteredEvents={dayFilteredEvents}
              eventStatsList={eventStatsList}
              totalRegistered={totalRegistered}
              totalScanned={totalScanned}
              availableDayOptions={availableDayOptions}
              getEventDates={getEventDates}
              analyticsDayFilter={analyticsDayFilter}
              gaugeEventScope={gaugeEventScope}
              analyticsDemoMode={analyticsDemoMode}
            />
          </div>
        );
      })()}

      {/* TAB B: COORDINATOR MANAGEMENT */}
      {activeTab === ADMIN_TABS.INNOPASSES && (
        <AdminInnoPassesTab />
      )}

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
                  School-Wise Excel Segregation (All Events)
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b' }}>
                  Segregates all Innovation Week events together school-wise &amp; branch-code-wise into one consolidated ZIP archive.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="iw-btn-primary"
                  disabled={activeEventsForBulk.length === 0 || isProcessingBulk}
                  onClick={handleBulkSegregate}
                >
                  <span>
                    {isProcessingBulk
                      ? 'Segregating All Events...'
                      : `Segregate All Events (${activeEventsForBulk.length})`}
                  </span>
                </button>
              </div>
            </div>

            <div className="iw-table-wrap">
              <table className="iw-table">
                <thead>
                  <tr>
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
                      <td colSpan="6" style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                        No events available yet.
                      </td>
                    </tr>
                  ) : (
                    activeEventsForBulk.map((ev) => (
                      <tr key={ev.id}>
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
                    ))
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
                  {((attData?.items || attData?.records) || []).length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                        No attendance or scan log records match your current filters.
                      </td>
                    </tr>
                  ) : (
                    (attData?.items || attData?.records || []).map((row) => (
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
          <div
            className="iw-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 20,
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.22)',
              width: '100%',
              maxWidth: 680
            }}
          >
            <div className="iw-modal-scroll" style={{ padding: '24px 26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, marginBottom: 18, borderBottom: '1px solid #e2e8f0' }}>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059' }}>
                  {editingEventId ? 'Edit Innovation Week Event' : 'Create Innovation Week Event'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEventModalOpen(false)}
                  aria-label="Close modal"
                  style={{ width: 34, height: 34, borderRadius: 999, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveEvent} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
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
        </div>
      )}

      {/* COORDINATOR ASSIGN / EDIT MODAL */}
      {coordModalOpen && (
        <div className="iw-modal-backdrop" onClick={() => setCoordModalOpen(false)}>
          <div
            className="iw-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 20,
              boxShadow: '0 24px 64px rgba(15, 23, 42, 0.22)',
              width: '100%',
              maxWidth: 620
            }}
          >
            <div className="iw-modal-scroll" style={{ padding: '24px 26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingBottom: 16, marginBottom: 18, borderBottom: '1px solid #e2e8f0' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#190059' }}>
                    {editingCoordId ? 'Update Coordinator Assignments' : 'Assign Innovation Week Coordinator'}
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                    Grant coordinator scanner access to one or more Innovation Week events.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCoordModalOpen(false)}
                  aria-label="Close modal"
                  style={{ width: 34, height: 34, borderRadius: 999, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveCoordinator} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: '#1e293b', marginBottom: 5 }}>Full Name *</label>
                  <input
                    type="text"
                    className="iw-input"
                    placeholder="e.g. Nithesh Kumar T"
                    value={coordForm.name}
                    onChange={(e) => setCoordForm((p) => ({ ...p, name: e.target.value }))}
                    required
                  />
                </div>

                {!editingCoordId && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
                      <div>
                        <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: '#1e293b', marginBottom: 5 }}>VIT Email (@vitstudent.ac.in) *</label>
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
                        <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: '#1e293b', marginBottom: 5 }}>Registration Number *</label>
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
                  </>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 12.5, fontWeight: 700, color: '#1e293b' }}>
                      Assigned Events
                    </label>
                    <span style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 9px', borderRadius: 999, background: '#eff6ff', color: '#1d4ed8' }}>
                      {coordForm.assignedEventIds.length} selected
                    </span>
                  </div>
                  <div
                    style={{
                      maxHeight: 230,
                      overflowY: 'auto',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      borderRadius: 12,
                      padding: 10,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
                      gap: 7
                    }}
                  >
                    {activeEventsForBulk.length === 0 ? (
                      <span style={{ fontSize: 12.5, color: '#64748b', padding: 6 }}>No events available to assign.</span>
                    ) : (
                      activeEventsForBulk.map((ev) => {
                        const checked = coordForm.assignedEventIds.includes(ev.id);
                        return (
                          <label
                            key={ev.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 9,
                              fontSize: 12.5,
                              fontWeight: checked ? 700 : 500,
                              color: checked ? '#190059' : '#334155',
                              cursor: 'pointer',
                              padding: '8px 10px',
                              borderRadius: 9,
                              border: `1px solid ${checked ? '#7c3aed' : '#e2e8f0'}`,
                              background: checked ? '#f5f3ff' : '#ffffff',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              style={{ accentColor: '#190059', width: 15, height: 15, flexShrink: 0 }}
                              onChange={(e) => {
                                const isChecked = e.target.checked;
                                setCoordForm((p) => ({
                                  ...p,
                                  assignedEventIds: isChecked
                                    ? [...p.assignedEventIds, ev.id]
                                    : p.assignedEventIds.filter((id) => id !== ev.id)
                                }));
                              }}
                            />
                            <span style={{ lineHeight: 1.25 }}>{ev.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 14, marginTop: 4, borderTop: '1px solid #e2e8f0' }}>
                  <button type="button" className="iw-btn-secondary" onClick={() => setCoordModalOpen(false)} style={{ padding: '9px 18px' }}>
                    Cancel
                  </button>
                  <button type="submit" className="iw-btn-primary" disabled={isSavingCoord} style={{ padding: '9px 22px' }}>
                    <span>{isSavingCoord ? 'Saving...' : 'Save Coordinator'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
