/**
 * Smart Attendance & Event Management Portal
 * Matches the official VIT-IST institutional design from screenshots:
 * - Exact Login Screen (Image 1)
 * - Exact Welcome Modal "Please read this page!" (Image 2)
 * - Exact Centered Navigation & "Register New Event" form (Images 3 & 4)
 * - Exact "Excel Segregation" Step 1 & multi-event batch workflow (Image 5)
 * - Plus Quick Segregation & Admin Analytics Panel
 * - Security: 5-minute inactivity auto-logout, DevTools / ContextMenu inspect protection
 * - Developer Badge: Bottom-left with rotation and official LinkedIn credentials
 */

import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import Navigation, { TABS } from './components/Navigation';
import LoginModal from './components/LoginModal';
import WelcomeModal from './components/WelcomeModal';
import RulesModal from './components/RulesModal';
import FirebaseSettingsModal from './components/FirebaseSettingsModal';
import DeveloperBadge from './components/DeveloperBadge';

import EventRegistration from './components/EventRegistration';
import MultiEventBatch from './components/MultiEventBatch';
import QuickSegregation from './components/QuickSegregation';
import AdminPanel from './components/admin/AdminPanel';
import StudentPortal from './components/student/StudentPortal';
import EventScannerPortal from './components/scanner/EventScannerPortal';
import ScannerAuthScreen from './components/scanner/ScannerAuthScreen';
import InnovationWeek2027 from './components/InnovationWeek2027';
import ErrorBoundary from './components/ErrorBoundary';
import { getCurrentSession, logoutSession } from './services/apiClient';

const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes (300,000 ms)

export default function App() {
  // Portal Mode: 'admin' | 'student' | 'scanner' | 'innovation-week-2027'
  const [portalMode, setPortalMode] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const path = window.location.pathname.toLowerCase();
        if (path.includes('/innovation-week-2027')) return 'innovation-week-2027';
        if (path.includes('/student')) return 'student';
        if (path.includes('/scanner')) return 'scanner';
        const savedMode = sessionStorage.getItem('smart_att_portal_mode');
        if (savedMode === 'student' || savedMode === 'scanner') return savedMode;
      }
    } catch (e) {}
    return 'admin';
  });

  useEffect(() => {
    const handlePopState = () => {
      try {
        const path = window.location.pathname.toLowerCase();
        if (path.includes('/innovation-week-2027')) {
          setPortalMode('innovation-week-2027');
        } else if (path.includes('/student')) {
          setPortalMode('student');
        } else if (path.includes('/scanner')) {
          setPortalMode('scanner');
        } else {
          setPortalMode('admin');
        }
      } catch (e) {}
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Authentication State (hydrated & validated from server HttpOnly session cookie)
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem('smart_att_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getCurrentSession()
      .then((res) => {
        if (cancelled) return;
        if (res?.user) {
          setCurrentUser(res.user);
          sessionStorage.setItem('smart_att_user', JSON.stringify(res.user));
          if (res.user.role !== 'admin' && portalMode === 'admin') {
            setPortalMode('scanner');
            sessionStorage.setItem('smart_att_portal_mode', 'scanner');
          }
        } else {
          setCurrentUser(null);
          sessionStorage.removeItem('smart_att_user');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setCurrentUser(null);
        sessionStorage.removeItem('smart_att_user');
      })
      .finally(() => {
        if (!cancelled) setIsCheckingAuth(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Welcome Modal (Shows on initial session if not previously acknowledged)
  const [showWelcome, setShowWelcome] = useState(() => {
    return !sessionStorage.getItem('smart_att_seen_welcome');
  });

  // Active Navigation Tab
  const [activeTab, setActiveTab] = useState(TABS.REGISTRATION);

  // Global Navigation Event Listener
  useEffect(() => {
    const handleNav = (e) => {
      if (e.detail && Object.values(TABS).includes(e.detail)) {
        setActiveTab(e.detail);
      }
    };
    window.addEventListener('smart_att_navigate', handleNav);
    return () => window.removeEventListener('smart_att_navigate', handleNav);
  }, []);

  // Aux Modals
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [isCloudSettingsOpen, setIsCloudSettingsOpen] = useState(false);

  // Inactivity Timer Ref
  const inactivityTimerRef = useRef(null);

  // 1. Institutional Security: Turn off Inspect & DevTools Shortcuts
  useEffect(() => {
    const disableContextMenu = (e) => {
      e.preventDefault();
      return false;
    };

    const disableDevShortcuts = (e) => {
      // F12
      if (e.key === 'F12' || e.keyCode === 123) {
        e.preventDefault();
        return false;
      }
      // Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C (or Cmd on Mac)
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c')
      ) {
        e.preventDefault();
        return false;
      }
      // Ctrl+U (View Source)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'U' || e.key === 'u')) {
        e.preventDefault();
        return false;
      }
      // Ctrl+S (Save Page)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'S' || e.key === 's')) {
        e.preventDefault();
        return false;
      }
    };

    window.addEventListener('contextmenu', disableContextMenu);
    window.addEventListener('keydown', disableDevShortcuts);

    return () => {
      window.removeEventListener('contextmenu', disableContextMenu);
      window.removeEventListener('keydown', disableDevShortcuts);
    };
  }, []);

  // 2. Institutional Security: 5-minute Inactivity Auto-Logout
  useEffect(() => {
    if (!currentUser) return;

    const resetTimer = () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
      inactivityTimerRef.current = setTimeout(() => {
        handleInactivityLogout();
      }, INACTIVITY_TIMEOUT_MS);
    };

    const handleInactivityLogout = () => {
      sessionStorage.clear();
      // Clear cookies
      try {
        document.cookie.split(';').forEach((c) => {
          document.cookie = c
            .replace(/^ +/, '')
            .replace(/=.*/, '=;expires=' + new Date().toUTCString() + ';path=/');
        });
      } catch (err) {
        console.warn('Cookie cleanup:', err);
      }
      setCurrentUser(null);
      alert('Institutional Security: You have been logged out due to 5 minutes of inactivity.');
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    activityEvents.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    // Start initial timer
    resetTimer();

    return () => {
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
      }
      activityEvents.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser]);

  const handleLoginSuccess = (user, destination = 'admin') => {
    setCurrentUser(user);
    if (user?.role !== 'admin' || destination === 'scanner') {
      setPortalMode('scanner');
      sessionStorage.setItem('smart_att_portal_mode', 'scanner');
      try {
        window.history.pushState({}, '', '/scanner');
      } catch (e) {}
    } else {
      setPortalMode('admin');
      sessionStorage.setItem('smart_att_portal_mode', 'admin');
      setActiveTab(TABS.REGISTRATION);
      setShowWelcome(true);
    }
  };

  const handleAcknowledgeWelcome = () => {
    sessionStorage.setItem('smart_att_seen_welcome', 'true');
    setShowWelcome(false);
    setActiveTab(TABS.REGISTRATION);
  };

  const handleLogout = async () => {
    try {
      await logoutSession();
    } catch (e) {}
    sessionStorage.removeItem('smart_att_user');
    sessionStorage.removeItem('smart_att_seen_welcome');
    try {
      document.cookie.split(';').forEach((c) => {
        document.cookie = c
          .replace(/^ +/, '')
          .replace(/=.*/, '=;expires=' + new Date().toUTCString() + ';path=/');
      });
    } catch {
      // ignore
    }
    setCurrentUser(null);
    if (portalMode === 'scanner') {
      sessionStorage.setItem('smart_att_portal_mode', 'admin');
      setPortalMode('admin');
      try {
        window.history.pushState({}, '', '/');
      } catch (e) {}
    }
  };

  return (
    <div className="exact-portal-wrapper">
      {isCheckingAuth && portalMode !== 'student' && portalMode !== 'innovation-week-2027' ? (
        <div className="login-page-screen" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '70vh' }}>
          <div style={{ textAlign: 'center', color: '#190059', fontWeight: 600 }}>
            Verifying session...
          </div>
        </div>
      ) : portalMode === 'innovation-week-2027' ? (
        /* Dedicated Innovation Week 2027 Route (No Login Required) */
        <InnovationWeek2027
          onBackToLogin={() => {
            setPortalMode('admin');
            sessionStorage.setItem('smart_att_portal_mode', 'admin');
            try {
              window.history.pushState({}, '', '/');
            } catch (e) {}
          }}
        />
      ) : portalMode === 'student' ? (
        /* 1. Student OD Tracking Portal (Separate, Independent Module) */
        <StudentPortal
          onSwitchToAdmin={() => {
            setPortalMode('admin');
            sessionStorage.setItem('smart_att_portal_mode', 'admin');
            try {
              window.history.pushState({}, '', '/');
            } catch (e) {}
          }}
        />
      ) : portalMode === 'scanner' && currentUser ? (
        /* 0. Authenticated Event-Scoped ID Scanner Portal */
        <ErrorBoundary key="standalone-scanner" title="Failed to load ID Scanner">
          <EventScannerPortal
            currentUser={currentUser}
            onLogout={handleLogout}
          />
        </ErrorBoundary>
      ) : (
        <>
          {/* 2. Scanner Auth vs Clean Admin Login Screen */}
          {!currentUser && portalMode === 'scanner' && (
            <ScannerAuthScreen
              onLoginSuccess={handleLoginSuccess}
              onBackToMainLogin={() => {
                setPortalMode('admin');
                sessionStorage.setItem('smart_att_portal_mode', 'admin');
                try {
                  window.history.pushState({}, '', '/');
                } catch (e) {}
              }}
            />
          )}

          {!currentUser && portalMode !== 'scanner' && (
            <LoginModal
              onLoginSuccess={handleLoginSuccess}
              onOpenInnovationWeek={() => {
                setPortalMode('innovation-week-2027');
                try {
                  window.history.pushState({}, '', '/innovation-week-2027');
                } catch (e) {}
              }}
              onSwitchToScanner={() => {
                setPortalMode('scanner');
                sessionStorage.setItem('smart_att_portal_mode', 'scanner');
                try {
                  window.history.pushState({}, '', '/scanner');
                } catch (e) {}
              }}
            />
          )}

          {/* 3. Authenticated Admin Portal View (Admin role only) */}
          {currentUser && currentUser.role === 'admin' && (
            <div className="portal-page-container">
              {/* Official Institutional Header */}
              <Header
                currentUser={currentUser}
                onOpenRules={() => setIsRulesOpen(true)}
                onOpenCloudSettings={() => setIsCloudSettingsOpen(true)}
                onSelectTab={(tab) => setActiveTab(tab)}
                onLogout={handleLogout}
                onOpenScanner={() => {
                  setPortalMode('scanner');
                  sessionStorage.setItem('smart_att_portal_mode', 'scanner');
                  try {
                    window.history.pushState({}, '', '/scanner');
                  } catch (e) {}
                }}
                onOpenStudentPortal={() => {
                  setPortalMode('student');
                  sessionStorage.setItem('smart_att_portal_mode', 'student');
                }}
              />

          {/* Centered Deep Purple Navigation Bar */}
          <Navigation
            activeTab={activeTab}
            onTabChange={(tab) => setActiveTab(tab)}
          />

          {/* Main Card View matching active tab */}
          <main className="portal-content-body">
            <ErrorBoundary key={activeTab} title="Failed to load this portal section">
              {activeTab === TABS.REGISTRATION && (
                <EventRegistration />
              )}

              {activeTab === TABS.BATCH && (
                <MultiEventBatch />
              )}

              {activeTab === TABS.QUICK && (
                <QuickSegregation />
              )}

              {activeTab === TABS.ADMIN && (
                <AdminPanel />
              )}
            </ErrorBoundary>
          </main>

          {/* Welcome Modal (Image 2) */}
          {showWelcome && (
            <WelcomeModal onConfirm={handleAcknowledgeWelcome} />
          )}

          {/* Rules & Guide Modal */}
          {isRulesOpen && (
            <RulesModal onClose={() => setIsRulesOpen(false)} />
          )}

          {/* Firebase Settings Modal */}
          {isCloudSettingsOpen && (
            <FirebaseSettingsModal
              onClose={() => setIsCloudSettingsOpen(false)}
            />
          )}
        </div>
      )}
    </>
  )}

  {/* Floating Developer Badge at Bottom-Left */}
  <DeveloperBadge />
</div>
);
}
