import React, { useState, useEffect } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import EventsListingView from './innovationWeek/EventsListingView';
import CoordinatorScannerView from './innovationWeek/CoordinatorScannerView';
import IWAdminDashboard from './innovationWeek/IWAdminDashboard';
import './innovationWeek/innovationWeek.css';

const SECTIONS = {
  EVENTS: 'events',
  SCANNER: 'scanner',
  ADMIN: 'admin'
};

export default function InnovationWeek2027({ onBackToLogin }) {
  const [activeSection, setActiveSection] = useState(SECTIONS.EVENTS);
  const [preselectedEventId, setPreselectedEventId] = useState('');
  const [isAtBottom, setIsAtBottom] = useState(false);

  useEffect(() => {
    const checkScrollBottom = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      const windowHeight = window.innerHeight || 0;
      const docHeight = document.documentElement.scrollHeight || 0;
      setIsAtBottom(scrollTop + windowHeight >= docHeight - 60);
    };

    checkScrollBottom();
    window.addEventListener('scroll', checkScrollBottom, { passive: true });
    window.addEventListener('resize', checkScrollBottom, { passive: true });
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(checkScrollBottom)
      : null;
    observer?.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.removeEventListener('scroll', checkScrollBottom);
      window.removeEventListener('resize', checkScrollBottom);
      observer?.disconnect();
    };
  }, [activeSection]);

  const handleOpenCoordinatorScanner = (eventId = '') => {
    if (eventId) setPreselectedEventId(eventId);
    setActiveSection(SECTIONS.SCANNER);
  };

  return (
    <div className="iw-shell">
      <header className="iw-topbar">
        <div className="iw-topbar-inner">
          <div className="iw-topbar-spacer" aria-hidden="true" />

          <div className="iw-brand-cluster">
            <div className="iw-brand-logos">
              <img src="/vit-logo.png" alt="VIT Logo" className="iw-mini-logo" />
              <img src="/iic-logo.png" alt="IIC Logo" className="iw-mini-logo" />
              <div className="iw-brand-divider" />
              <img src="/innovation-week-2027-logo.png" alt="Innovation Week 2027" className="iw-mini-logo" />
            </div>
          </div>

          <nav className="iw-nav-pills" aria-label="Innovation Week Navigation">
            {activeSection !== SECTIONS.EVENTS ? (
              <button
                type="button"
                className="iw-nav-btn iw-nav-btn-ghost"
                onClick={() => setActiveSection(SECTIONS.EVENTS)}
              >
                <ArrowLeft size={15} />
                <span>Back to Events</span>
              </button>
            ) : (
              <button
                type="button"
                className="iw-nav-btn iw-nav-btn-ghost"
                onClick={onBackToLogin}
              >
                <ArrowLeft size={15} />
                <span>Back to Portal</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="iw-main-container">
        {activeSection === SECTIONS.EVENTS && (
          <EventsListingView onCoordinatorLoginClick={handleOpenCoordinatorScanner} />
        )}
        {activeSection === SECTIONS.SCANNER && (
          <CoordinatorScannerView preselectedEventId={preselectedEventId} />
        )}
        {activeSection === SECTIONS.ADMIN && (
          <IWAdminDashboard />
        )}
      </main>

      <button
        type="button"
        className="iw-floating-3d-logo"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        title="Innovation Week 2027 — Back to top"
        aria-label="Innovation Week 2027 — Scroll to top"
      >
        <img src="/innovation-week-2027-logo.png" alt="Innovation Week 2027 3D Logo" />
      </button>

      {activeSection !== SECTIONS.ADMIN && (
        <button
          type="button"
          className={`iw-admin-login-fab ${isAtBottom ? 'is-visible' : ''}`}
          aria-hidden={!isAtBottom}
          tabIndex={isAtBottom ? 0 : -1}
          onClick={() => setActiveSection(SECTIONS.ADMIN)}
        >
          <ShieldCheck size={14} />
          <span>Admin Login</span>
        </button>
      )}
    </div>
  );
}
