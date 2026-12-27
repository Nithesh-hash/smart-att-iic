import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'firebase/auth';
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
  Lock,
  Upload,
  Eye,
  Ticket
} from 'lucide-react';
import MobileIDScanner from '../scanner/MobileIDScanner';
import RosterManagerModal from '../scanner/RosterManagerModal';
import AttendanceBreakdownModal from '../scanner/AttendanceBreakdownModal';
import AlphaUnitProfileModal from './AlphaUnitProfileModal';
import KineticTypographyBand from './KineticTypographyBand';
import { fetchInnoPassForUser } from '../../services/innoPassService';
import { OFFICIAL_IW2027_EVENTS } from '../../data/officialIW2027Events';
import { getStudentAuth } from '../../services/studentAuthService';
import {
  getEventRoster,
  subscribeToEventRoster,
  computeEventAttendanceBreakdown
} from '../../services/eventAttendanceService';
import {
  subscribeToIWPolicy,
  subscribeToEventAttendance,
  fetchPublicEvents,
  fetchCoordinatorProfile,
  loginCoordinatorWithGoogle,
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

function parseTimeTo24h(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const clean = timeStr.trim();
  if (!clean || /tba|tbd/i.test(clean)) return null;

  const ampm = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = parseInt(ampm[2], 10);
    const period = ampm[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return { h, m };
  }

  const h24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (h24) {
    const h = parseInt(h24[1], 10);
    const m = parseInt(h24[2], 10);
    if (h >= 0 && h < 24 && m >= 0 && m < 60) return { h, m };
  }
  return null;
}

/**
 * Evaluates whether a coordinator is inside the scheduled Asia/Kolkata event time window.
 * Admin (nitheshkumar.t2024@vitstudent.ac.in) bypasses this gate and can scan/upload anytime.
 */
function getEventTimeWindow(session) {
  const dateStr = String(session?.date || '').trim();
  const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
  const startParts = parseTimeTo24h(session?.startTime);
  const endParts = parseTimeTo24h(session?.endTime);

  if (!isIsoDate || !startParts || !endParts) {
    return {
      status: 'tba',
      canScan: false,
      canUploadRaw: false,
      message: 'Event date and time are not finalized yet. OD scanning is enabled only during the scheduled event time.'
    };
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const startMs = new Date(`${dateStr}T${pad2(startParts.h)}:${pad2(startParts.m)}:00+05:30`).getTime();
  const endMs = new Date(`${dateStr}T${pad2(endParts.h)}:${pad2(endParts.m)}:59+05:30`).getTime();
  const nowMs = Date.now();

  if (nowMs < startMs) {
    return {
      status: 'before',
      canScan: false,
      canUploadRaw: false,
      message: `Scanning opens on ${dateStr} at ${session.startTime} IST. Coordinators can only scan during the event time.`
    };
  }
  if (nowMs > endMs) {
    return {
      status: 'after',
      canScan: false,
      canUploadRaw: true,
      message: `This event ended on ${dateStr} at ${session.endTime} IST. Live scanning is closed — use Upload Raw Excel to submit external barcode scans.`
    };
  }
  return {
    status: 'during',
    canScan: true,
    canUploadRaw: false,
    message: `Live scanning is active until ${session.endTime} IST.`
  };
}

export default function CoordinatorScannerView({ preselectedEventId = '' }) {
  const [coordinator, setCoordinator] = useState(null);
  const [assignedEvents, setAssignedEvents] = useState([]);
  const [allEvents, setAllEvents] = useState([]);
  const [isInitializing, setIsInitializing] = useState(false); // Always prompt fresh VIT Google Sign-In on entry
  const [viewAsCoordinator, setViewAsCoordinator] = useState(false);
  const [unassignedNotice, setUnassignedNotice] = useState(null);
  const [livePolicy, setLivePolicy] = useState(null);

  // Subscribe to real-time Admin policy updates (Kill-Switch, Time-Window Override, per-event flags)
  useEffect(() => {
    const unsub = subscribeToIWPolicy((policy) => {
      setLivePolicy(policy);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  // Raw Excel upload state (for missed scans uploaded after event ends)
  const rawFileInputRef = useRef(null);
  const [rawUploadState, setRawUploadState] = useState({
    uploading: false,
    summary: null,
    error: ''
  });

  // Auth state
  const [authError, setAuthError] = useState('');
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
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
  const [myInnoPass, setMyInnoPass] = useState(null);
  const [showMyInnoPass, setShowMyInnoPass] = useState(false);

  // Load ONLY the signed-in coordinator's own InnoPass (never other users' passes)
  useEffect(() => {
    let active = true;
    if (!coordinator?.email && !coordinator?.regNo) {
      setMyInnoPass(null);
      return () => { active = false; };
    }
    const syncMine = () => {
      fetchInnoPassForUser({ email: coordinator.email, regNo: coordinator.regNo })
        .then((found) => {
          if (active) setMyInnoPass(found || null);
        })
        .catch(() => {});
    };
    syncMine();
    window.addEventListener('iw2027_innopass_updated', syncMine);
    return () => {
      active = false;
      window.removeEventListener('iw2027_innopass_updated', syncMine);
    };
  }, [coordinator?.email, coordinator?.regNo]);

  const isRealAdmin = Boolean(coordinator?.isGlobalAdmin);
  const isAdmin = isRealAdmin && !viewAsCoordinator;

  const loadCoordinatorSession = useCallback(async (targetEventId = '') => {
    setIsInitializing(true);
    try {
      const [res, publicRes] = await Promise.all([
        fetchCoordinatorProfile(),
        fetchPublicEvents().catch(() => ({ events: [] }))
      ]);
      const coord = res.coordinator || null;
      setCoordinator(coord);

      const assignedList = Array.isArray(res.events) ? res.events : [];
      setAssignedEvents(assignedList);

      // Merge assigned events + public events + bundled official fallback so ALL events are shown
      const mergedMap = new Map();
      const addAll = (list) => {
        if (!Array.isArray(list)) return;
        list.forEach((ev) => {
          if (ev?.id && !mergedMap.has(ev.id)) {
            mergedMap.set(ev.id, ev);
          } else if (ev?.id && mergedMap.has(ev.id)) {
            mergedMap.set(ev.id, { ...mergedMap.get(ev.id), ...ev });
          }
        });
      };
      addAll(OFFICIAL_IW2027_EVENTS);
      addAll(publicRes?.events);
      addAll(assignedList);
      const mergedAll = Array.from(mergedMap.values()).sort(
        (a, b) => (a.order || 999) - (b.order || 999)
      );
      setAllEvents(mergedAll);

      const realAdmin = Boolean(coord?.isGlobalAdmin);
      // Always show the full events overview (assigned on top, unassigned below) after sign-in
      if (targetEventId) {
        const match = assignedList.find((e) => e.id === targetEventId)
          || (realAdmin ? mergedAll.find((e) => e.id === targetEventId) : null);
        if (match) {
          setSelectedEvent(match);
          setSelectedSessionId(match.sessions?.[0]?.id || '');
        }
      }
    } catch (err) {
      console.error('[IW2027] loadCoordinatorSession failed:', err);
      setCoordinator(null);
      setAssignedEvents([]);
      setAllEvents([]);
      if (err?.message && err?.status !== 401) {
        setAuthError(err.message);
      }
    } finally {
      setIsInitializing(false);
    }
  }, []);

  // Effective assigned vs unassigned event lists (supports Admin "View as Coordinator" demo mode)
  const { myAssignedEvents, otherEvents, assignedIdSet } = useMemo(() => {
    const sourceEvents = allEvents.length > 0 ? allEvents : assignedEvents;
    if (isAdmin) {
      return {
        myAssignedEvents: sourceEvents,
        otherEvents: [],
        assignedIdSet: new Set(sourceEvents.map((e) => e.id))
      };
    }

    // In "View as Coordinator" mode for Admin, mirror their real assignedEventIds from the registry;
    // only fall back to 1 sample event if they have zero assigned events yet.
    let idSet;
    if (isRealAdmin && viewAsCoordinator) {
      const realAssignedIds = Array.isArray(coordinator?.assignedEventIds)
        ? coordinator.assignedEventIds.filter((id) => sourceEvents.some((e) => e.id === id))
        : [];
      if (realAssignedIds.length > 0) {
        idSet = new Set(realAssignedIds);
      } else {
        const demoId = (preselectedEventId && sourceEvents.some((e) => e.id === preselectedEventId))
          ? preselectedEventId
          : sourceEvents[0]?.id;
        idSet = new Set(demoId ? [demoId] : []);
      }
    } else {
      idSet = new Set(assignedEvents.map((e) => e.id));
    }

    const mine = [];
    const rest = [];
    sourceEvents.forEach((ev) => {
      if (idSet.has(ev.id)) mine.push(ev);
      else rest.push(ev);
    });
    return {
      myAssignedEvents: mine,
      otherEvents: rest,
      assignedIdSet: idSet
    };
  }, [allEvents, assignedEvents, coordinator?.assignedEventIds, isAdmin, isRealAdmin, viewAsCoordinator, preselectedEventId]);

  // Note: intentionally do NOT auto-restore an existing coordinator session on mount
  // so every click into Start Scanning prompts fresh VIT Google authentication.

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

  // Real-time live scan sync across mobile & laptop via Firestore onSnapshot
  useEffect(() => {
    if (!coordinator || !selectedEvent?.id) return () => {};
    const unsub = subscribeToEventAttendance(selectedEvent.id, (records) => {
      setRecentRecords(Array.isArray(records) ? records : []);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [coordinator, selectedEvent?.id]);

  // Auto-restore coordinator session on browser refresh & complete redirect sign-in if returning from Google
  useEffect(() => {
    let mounted = true;
    const initAuth = async () => {
      try {
        const auth = getStudentAuth();
        const redirectRes = await getRedirectResult(auth).catch(() => null);
        if (redirectRes?.user && mounted) {
          const email = String(redirectRes.user.email || '').trim().toLowerCase();
          if (!email.endsWith('@vitstudent.ac.in')) {
            await signOut(auth).catch(() => {});
            setAuthError('Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.');
            return;
          }
          const idToken = await redirectRes.user.getIdToken();
          await loginCoordinatorWithGoogle(idToken);
          await loadCoordinatorSession(preselectedEventId);
          return;
        }
      } catch (err) {
        if (mounted) setAuthError(err?.message || 'Google redirect sign-in failed.');
      }

      try {
        const hasSaved = Boolean(localStorage.getItem('iw2027_active_coord_session'));
        if (hasSaved && mounted) {
          await loadCoordinatorSession(preselectedEventId);
        }
      } catch {
        // ignore storage access errors
      }
    };
    initAuth();
    return () => { mounted = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleGoogleLogin = async (useRedirect = false) => {
    setAuthError('');
    setIsGoogleSigningIn(true);
    try {
      const auth = getStudentAuth();
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        hd: 'vitstudent.ac.in',
        prompt: 'select_account'
      });

      if (useRedirect) {
        await signInWithRedirect(auth, provider);
        return;
      }

      const result = await signInWithPopup(auth, provider);
      const googleEmail = String(result?.user?.email || '').trim().toLowerCase();

      if (!googleEmail.endsWith('@vitstudent.ac.in')) {
        await signOut(auth).catch(() => {});
        setAuthError('Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.');
        return;
      }

      const idToken = await result.user.getIdToken();
      await loginCoordinatorWithGoogle(idToken);
      await loadCoordinatorSession('');
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        setAuthError('Sign-in popup was blocked by your browser. Redirecting to Google Sign-In...');
        try {
          const auth = getStudentAuth();
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ hd: 'vitstudent.ac.in', prompt: 'select_account' });
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr) {
          setAuthError(redirectErr?.message || 'Unable to start Google Sign-In.');
          return;
        }
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google Sign-In popup was closed before finishing. Click "Sign in with VIT Google" or try "Continue in same tab".');
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        setAuthError('Google Sign-In is not enabled yet in Firebase Console (Authentication → Sign-in method → Google).');
        return;
      }
      setAuthError(err?.message ? `${err.message}${code ? ` (${code})` : ''}` : 'VIT Google sign-in failed.');
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutCoordinator().catch(() => {});
    setCoordinator(null);
    setAssignedEvents([]);
    setAllEvents([]);
    setViewAsCoordinator(false);
    setUnassignedNotice(null);
    setSelectedEvent(null);
    setAccessState({ checked: false, allowed: false, error: '', session: null, adminOverride: false });
  };

  const handleToggleDemoMode = () => {
    const nextDemo = !viewAsCoordinator;
    setViewAsCoordinator(nextDemo);
    setUnassignedNotice(null);
    setRawUploadState({ uploading: false, summary: null, error: '' });
    if (nextDemo && selectedEvent) {
      const sourceEvents = allEvents.length > 0 ? allEvents : assignedEvents;
      const realAssignedIds = Array.isArray(coordinator?.assignedEventIds)
        ? coordinator.assignedEventIds.filter((id) => sourceEvents.some((e) => e.id === id))
        : [];
      const allowedIds = realAssignedIds.length > 0
        ? new Set(realAssignedIds)
        : new Set([
            (preselectedEventId && sourceEvents.some((e) => e.id === preselectedEventId))
              ? preselectedEventId
              : sourceEvents[0]?.id
          ].filter(Boolean));
      if (!allowedIds.has(selectedEvent.id)) {
        setSelectedEvent(null);
      }
    }
  };

  const handleRawExcelUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEvent) return;

    const activeSess =
      accessState.session ||
      selectedEvent.sessions?.find((s) => s.id === selectedSessionId) ||
      selectedEvent.sessions?.[0] ||
      {};

    setRawUploadState({ uploading: true, summary: null, error: '' });
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const regSet = new Set();
      const regPattern = /\b\d{2}[A-Z]{3}\d{4}\b/gi;

      wb.SheetNames.forEach((sheetName) => {
        const ws = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false });
        rows.forEach((row) => {
          (row || []).forEach((cell) => {
            const matches = String(cell || '').match(regPattern);
            if (matches) {
              matches.forEach((m) => regSet.add(m.toUpperCase()));
            }
          });
        });
      });

      const uniqueRegs = Array.from(regSet);
      if (uniqueRegs.length === 0) {
        setRawUploadState({
          uploading: false,
          summary: null,
          error: 'No valid VIT registration numbers (e.g. 24MIS0319) were found in this Excel file.'
        });
        return;
      }

      let added = 0;
      let duplicates = 0;
      let failed = 0;

      for (const regNo of uniqueRegs) {
        const rosterStudent = rosterNameMap.get(regNo) || null;
        try {
          const res = await submitCoordinatorScan(selectedEvent.id, {
            sessionId: activeSess.id || selectedSessionId,
            regNo,
            studentName: rosterStudent?.name || '',
            source: 'Raw Excel Upload',
            isManualEntry: true
          });
          if (res?.duplicate) {
            duplicates += 1;
          } else if (res?.record) {
            added += 1;
            setRecentRecords((prev) =>
              prev.some((r) => r.regNo === res.record.regNo) ? prev : [res.record, ...prev]
            );
          } else {
            added += 1;
          }
        } catch (err) {
          if (String(err?.message || '').toLowerCase().includes('already')) {
            duplicates += 1;
          } else {
            failed += 1;
          }
        }
      }

      setRawUploadState({
        uploading: false,
        summary: { totalFound: uniqueRegs.length, added, duplicates, failed },
        error: ''
      });
    } catch (err) {
      setRawUploadState({
        uploading: false,
        summary: null,
        error: err?.message || 'Failed to read the uploaded Excel file.'
      });
    }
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
                    Software Innovations Domain · Institution&apos;s Innovation Council (IIC), VIT Vellore
                  </div>
                </div>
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
              <div style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 7, color: '#991b1b', fontSize: 13, marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={() => handleGoogleLogin(true)}
                  disabled={isGoogleSigningIn}
                  style={{
                    alignSelf: 'flex-start',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#4f46e5',
                    fontSize: 12.5,
                    fontWeight: 600,
                    textDecoration: 'underline',
                    cursor: 'pointer'
                  }}
                >
                  Continue sign-in in same tab →
                </button>
              </div>
            )}

            <button
              type="button"
              className="iw-btn-primary"
              onClick={() => handleGoogleLogin(false)}
              disabled={isGoogleSigningIn}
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
              <span>{isGoogleSigningIn ? 'Signing in with Google...' : 'Sign in with VIT Google'}</span>
            </button>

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

  // Event selection view showing ALL events: assigned at top (with photos), remaining dull & locked below
  if (!selectedEvent) {
    return (
      <div className="iw-coord-bg-stage">
        <div className="iw-coord-bg-content">
        {/* Demo Mode Banner for Admin Previewing Coordinator View */}
        {isRealAdmin && viewAsCoordinator && (
          <div
            style={{
              marginBottom: 14,
              padding: '10px 16px',
              borderRadius: 12,
              background: '#eef2ff',
              border: '1px solid #c7d2fe',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              fontSize: 13,
              color: '#1e1b4b'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <Eye size={15} color="#356BEB" />
              <span>Demo Preview — Viewing as Coordinator (1 event assigned, {otherEvents.length} locked)</span>
            </div>
            <button
              type="button"
              className="iw-btn-primary"
              onClick={handleToggleDemoMode}
              style={{ padding: '6px 16px', fontSize: 12.5 }}
            >
              <span>View as Admin</span>
            </button>
          </div>
        )}

        <div className="iw-card" style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#190059' }}>
              {isAdmin ? 'All Innovation Week Events (Admin Access)' : 'Innovation Week Events'}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
              Signed in as <strong>{coordinator.name}</strong> ({coordinator.email} · {coordinator.regNo})
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="iw-btn-secondary"
              onClick={() => {
                setShowMyInnoPass(true);
                fetchInnoPassForUser({ email: coordinator.email, regNo: coordinator.regNo })
                  .then((found) => setMyInnoPass(found || null))
                  .catch(() => {});
              }}
              style={{ borderColor: '#4f46e5', color: '#4f46e5', fontWeight: 600 }}
            >
              <Ticket size={14} />
              <span>View InnoPass</span>
            </button>
            {isRealAdmin && !viewAsCoordinator && (
              <button
                type="button"
                className="iw-btn-primary"
                onClick={handleToggleDemoMode}
                style={{ padding: '8px 16px', fontSize: 12.5 }}
              >
                <Eye size={14} />
                <span>View as Coordinator</span>
              </button>
            )}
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

        {/* Assigned Events Section (Top — Active & Full Brightness) */}
        <div style={{ marginBottom: otherEvents.length > 0 ? 28 : 0 }}>
          {!isAdmin && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#190059' }}>
                Assigned to You
              </h3>
              <span className="iw-status-badge iw-status-active">{myAssignedEvents.length}</span>
            </div>
          )}

          {myAssignedEvents.length === 0 ? (
            <div className="iw-card" style={{ textAlign: 'center', padding: 36 }}>
              <AlertTriangle size={30} color="#d97706" style={{ margin: '0 auto 10px' }} />
              <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>No Events Assigned Yet</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: '#64748b' }}>
                Ask an Innovation Week 2027 administrator to assign you to an event before scanning participant IDs.
              </p>
            </div>
          ) : (
            <div className="iw-events-grid">
              {myAssignedEvents.map((ev, idx) => {
                const firstSess = ev.sessions?.[0] || {};
                const imgSrc = ev.posterUrl || (ev.order ? `/iw2027-events/${String(ev.order).padStart(2, '0')}.webp` : '');
                const timeText = firstSess.startTime && firstSess.startTime !== 'Dates TBA'
                  ? (firstSess.endTime ? `${firstSess.startTime} – ${firstSess.endTime}` : firstSess.startTime)
                  : 'Time TBA';
                return (
                  <article key={ev.id} className="iw-event-card">
                    {imgSrc && (
                      <div className="iw-event-thumb-wrap">
                        <img src={imgSrc} alt={ev.name} className="iw-event-thumb" loading="lazy" />
                        <span className="iw-event-num-badge">
                          #{String(ev.order || idx + 1).padStart(2, '0')}
                        </span>
                      </div>
                    )}
                    <div className="iw-event-body">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="iw-status-badge iw-status-active">
                          {isAdmin ? ev.status : 'Assigned'}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#190059' }}>
                          {ev.totalScanned || 0} Scanned
                        </span>
                      </div>
                      <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#0f172a' }}>{ev.name}</h3>
                      {ev.description && (
                        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#475569' }}>
                          {ev.description}
                        </p>
                      )}
                      <div className="iw-event-footer">
                        <div className="iw-event-meta-row">
                          <span className="iw-meta-line"><Calendar size={14} color="#190059" /><span>{firstSess.date || 'Dates TBA'}</span></span>
                          <span className="iw-meta-line"><Clock size={14} color="#190059" /><span>{timeText}</span></span>
                          <span className="iw-meta-line"><MapPin size={14} color="#190059" /><span>{firstSess.venue || 'VIT Vellore'}</span></span>
                        </div>
                        <div className="iw-event-action">
                          <button
                            type="button"
                            className="iw-btn-primary"
                            onClick={() => {
                              setSelectedEvent(ev);
                              setSelectedSessionId(ev.sessions?.[0]?.id || '');
                              setRawUploadState({ uploading: false, summary: null, error: '' });
                            }}
                          >
                            Start Scanning
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Remaining Events (Not Assigned — Dull, Locked & Cannot Scan/View) */}
        {otherEvents.length > 0 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Lock size={14} color="#64748b" />
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#475569' }}>
                Remaining Events (Not Assigned to You)
              </h3>
              <span className="iw-status-badge iw-status-completed">{otherEvents.length}</span>
            </div>

            <div className="iw-events-grid">
              {otherEvents.map((ev, idx) => {
                const firstSess = ev.sessions?.[0] || {};
                const imgSrc = ev.posterUrl || (ev.order ? `/iw2027-events/${String(ev.order).padStart(2, '0')}.webp` : '');
                const timeText = firstSess.startTime && firstSess.startTime !== 'Dates TBA'
                  ? (firstSess.endTime ? `${firstSess.startTime} – ${firstSess.endTime}` : firstSess.startTime)
                  : 'Time TBA';
                return (
                  <article
                    key={ev.id}
                    className="iw-event-card"
                    onClick={() => setUnassignedNotice(ev.name)}
                    style={{
                      cursor: 'not-allowed',
                      background: '#f8fafc',
                      borderColor: '#cbd5e1'
                    }}
                  >
                    {imgSrc && (
                      <div className="iw-event-thumb-wrap">
                        <img src={imgSrc} alt={ev.name} className="iw-event-thumb" loading="lazy" />
                        <span className="iw-event-num-badge">
                          #{String(ev.order || idx + 1).padStart(2, '0')}
                        </span>
                      </div>
                    )}
                    <div className="iw-event-body">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span className="iw-status-badge iw-status-completed" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Lock size={11} />
                          Not Assigned
                        </span>
                      </div>
                      <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#475569' }}>{ev.name}</h3>
                      {ev.description && (
                        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#64748b' }}>
                          {ev.description}
                        </p>
                      )}
                      <div className="iw-event-footer">
                        <div className="iw-event-meta-row">
                          <span className="iw-meta-line"><Calendar size={14} color="#64748b" /><span>{firstSess.date || 'Dates TBA'}</span></span>
                          <span className="iw-meta-line"><Clock size={14} color="#64748b" /><span>{timeText}</span></span>
                          <span className="iw-meta-line"><MapPin size={14} color="#64748b" /><span>{firstSess.venue || 'VIT Vellore'}</span></span>
                        </div>
                        <div className="iw-event-action">
                          <button
                            type="button"
                            className="iw-btn-secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUnassignedNotice(ev.name);
                            }}
                            style={{ color: '#64748b', borderColor: '#cbd5e1', background: '#e2e8f0' }}
                          >
                            <Lock size={13} />
                            <span>Not Assigned</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Disclaimer Modal for Unassigned Events */}
        {unassignedNotice && (
          <div className="iw-modal-backdrop" onClick={() => setUnassignedNotice(null)}>
            <div className="iw-modal-card" style={{ maxWidth: 420, padding: 24 }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <Lock size={20} color="#dc2626" />
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a' }}>
                  Event Not Assigned
                </h3>
              </div>
              <p style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.55, color: '#475569' }}>
                <strong>{unassignedNotice}</strong> is not assigned to you. Coordinators can only view attendance and scan IDs for their assigned event(s).
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" className="iw-btn-primary" onClick={() => setUnassignedNotice(null)}>
                  Got It
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Coordinator's Own InnoPass Modal (strictly scoped to signed-in user) */}
        {showMyInnoPass && (
          <AlphaUnitProfileModal
            passes={myInnoPass ? [myInnoPass] : []}
            onClose={() => setShowMyInnoPass(false)}
          />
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

  const timeWindow = getEventTimeWindow(activeSession);
  const evPolicy = livePolicy?.eventsById?.[selectedEvent.id] || {};
  const globalKillActive = Boolean(livePolicy?.globalKillSwitch);
  const globalTimeOverride = Boolean(livePolicy?.globalTimeWindowOverride);
  const eventScanningEnabled = evPolicy.scanningEnabled !== false && selectedEvent.scanningEnabled !== false;
  const eventTimeOverride = Boolean(
    evPolicy.allowOutsideTimeWindow ?? selectedEvent.allowOutsideTimeWindow ?? selectedEvent.adminScanningOverride
  );
  const effectiveTimeAllowed = timeWindow.canScan || globalTimeOverride || eventTimeOverride;
  const canScanNow =
    isAdmin ||
    (assignedIdSet.has(selectedEvent.id) &&
      !globalKillActive &&
      eventScanningEnabled &&
      effectiveTimeAllowed);
  const canUploadRawNow = isAdmin || (assignedIdSet.has(selectedEvent.id) && !globalKillActive && (timeWindow.canUploadRaw || globalTimeOverride || eventTimeOverride));

  const blockReasonTitle = !assignedIdSet.has(selectedEvent.id)
    ? 'This Event Is Not Assigned to You'
    : globalKillActive
      ? 'Scanning Paused Globally by Admin'
      : !eventScanningEnabled
        ? 'Scanning Disabled for This Event'
        : 'Scanning Available Only During Event Time';

  const blockReasonMessage = !assignedIdSet.has(selectedEvent.id)
    ? 'This event is not assigned to you. Please return to the event list and open your assigned event.'
    : globalKillActive
      ? 'The Global Scanning Kill-Switch is active. Live OD scanning is temporarily paused across all events.'
      : !eventScanningEnabled
        ? 'An Administrator has disabled scanning for this event.'
        : !effectiveTimeAllowed
          ? timeWindow.message
          : accessState.error;

  return (
    <div className="iw-coord-bg-stage">
      <KineticTypographyBand theme="light" />
      <div className="iw-coord-bg-content">
      {/* Hidden input for Raw Excel upload (external barcode scanner imports) */}
      <input
        ref={rawFileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleRawExcelUpload}
        style={{ display: 'none' }}
      />

      {/* Demo Mode Banner for Admin Previewing Coordinator View */}
      {isRealAdmin && viewAsCoordinator && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 16px',
            borderRadius: 12,
            background: '#eef2ff',
            border: '1px solid #c7d2fe',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 13,
            color: '#1e1b4b'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Eye size={15} color="#356BEB" />
            <span>Demo Preview — Viewing as Coordinator (time restrictions &amp; Raw Excel lock active)</span>
          </div>
          <button
            type="button"
            className="iw-btn-primary"
            onClick={handleToggleDemoMode}
            style={{ padding: '6px 16px', fontSize: 12.5 }}
          >
            <span>View as Admin</span>
          </button>
        </div>
      )}

      {/* Header Bar with Student List, Upload Raw Excel, View Toggle & Sign Out */}
      <div className="iw-card" style={{ marginBottom: 18 }}>
        <div className="iw-coord-header-row">
          <div style={{ minWidth: 0 }}>
            <button
              type="button"
              className="iw-btn-secondary"
              style={{ marginBottom: 10, padding: '5px 14px', fontSize: 12 }}
              onClick={() => {
                setSelectedEvent(null);
                setLastScanned(null);
                setSearchQuery('');
                setRawUploadState({ uploading: false, summary: null, error: '' });
              }}
            >
              <ArrowLeft size={14} />
              <span>{`All Events (${myAssignedEvents.length + otherEvents.length})`}</span>
            </button>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#190059', wordBreak: 'break-word' }}>{selectedEvent.name}</h2>
            <div style={{ display: 'flex', gap: '8px 16px', flexWrap: 'wrap', marginTop: 8 }}>
              <span className="iw-meta-line"><Calendar size={14} color="#190059" />{activeSession.date || 'TBD'}</span>
              <span className="iw-meta-line"><Clock size={14} color="#190059" />{sessionTimeText}</span>
              <span className="iw-meta-line"><MapPin size={14} color="#190059" />{activeSession.venue || 'VIT Campus'}</span>
            </div>
          </div>

          <div className="iw-coord-header-actions">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="iw-btn-secondary iw-coord-btn-mobile-full"
                onClick={() => {
                  setShowMyInnoPass(true);
                  fetchInnoPassForUser({ email: coordinator.email, regNo: coordinator.regNo })
                    .then((found) => setMyInnoPass(found || null))
                    .catch(() => {});
                }}
                style={{ padding: '7px 14px', fontSize: 12.5, fontWeight: 600, borderColor: '#4f46e5', color: '#4f46e5' }}
              >
                <Ticket size={14} />
                <span>View InnoPass</span>
              </button>
              {isRealAdmin && !viewAsCoordinator && (
                <button
                  type="button"
                  className="iw-btn-primary iw-coord-btn-mobile-full"
                  onClick={handleToggleDemoMode}
                  style={{ padding: '7px 15px', fontSize: 12.5 }}
                >
                  <Eye size={14} />
                  <span>View as Coordinator</span>
                </button>
              )}
              <button
                type="button"
                className="iw-btn-secondary iw-coord-btn-mobile-full"
                onClick={() => rawFileInputRef.current?.click()}
                disabled={!canUploadRawNow || rawUploadState.uploading}
                title={
                  canUploadRawNow
                    ? 'Upload raw Excel scanned using an external barcode scanner'
                    : 'Available once the event ends'
                }
                style={{
                  padding: '7px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  opacity: canUploadRawNow ? 1 : 0.55,
                  cursor: canUploadRawNow ? 'pointer' : 'not-allowed'
                }}
              >
                <Upload size={14} />
                <span>{rawUploadState.uploading ? 'Uploading...' : 'Upload Raw Excel'}</span>
              </button>
              <button
                type="button"
                className="iw-btn-secondary iw-coord-btn-mobile-full"
                onClick={() => setShowRosterModal(true)}
                style={{ padding: '7px 14px', fontSize: 13, fontWeight: 700, borderColor: '#190059', color: '#190059' }}
              >
                <Users size={15} />
                <span>Student list</span>
              </button>
            </div>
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

        {/* Raw Excel Upload Feedback */}
        {rawUploadState.error && (
          <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 13 }}>
            {rawUploadState.error}
          </div>
        )}
        {rawUploadState.summary && (
          <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 13, fontWeight: 600 }}>
            Raw Excel imported: {rawUploadState.summary.added} added · {rawUploadState.summary.duplicates} duplicates skipped
            {rawUploadState.summary.failed > 0 ? ` · ${rawUploadState.summary.failed} failed` : ''} (found {rawUploadState.summary.totalFound} unique IDs).
          </div>
        )}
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

      {/* Gate Blocked Banner (Unassigned / Outside Event Time Window) OR Camera Scanner Workspace */}
      {!canScanNow || (accessState.checked && !accessState.allowed) ? (
        <div className="iw-card" style={{ borderColor: '#fecaca', background: '#fef2f2', padding: 28, textAlign: 'center' }}>
          <AlertTriangle size={32} color="#dc2626" style={{ margin: '0 auto 10px' }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 800, color: '#991b1b' }}>
            {blockReasonTitle}
          </h3>
          <p style={{ margin: '0 auto 16px', maxWidth: 520, fontSize: 13.5, color: '#7f1d1d' }}>
            {blockReasonMessage}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {canUploadRawNow && (
              <button
                type="button"
                className="iw-btn-primary"
                onClick={() => rawFileInputRef.current?.click()}
                disabled={rawUploadState.uploading}
              >
                <Upload size={14} />
                <span>{rawUploadState.uploading ? 'Uploading...' : 'Upload Raw Excel'}</span>
              </button>
            )}
            <button
              type="button"
              className="iw-btn-secondary"
              onClick={() => checkEventAccess(selectedEvent.id, selectedSessionId)}
            >
              <RefreshCw size={14} />
              <span>Re-check Session Authorization</span>
            </button>
          </div>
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
      {/* Coordinator's Own InnoPass Modal (strictly scoped to signed-in user) */}
      {showMyInnoPass && (
        <AlphaUnitProfileModal
          passes={myInnoPass ? [myInnoPass] : []}
          onClose={() => setShowMyInnoPass(false)}
        />
      )}
      </div>
    </div>
  );
}
