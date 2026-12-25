import React, { useState } from 'react';
import { Calendar, QrCode, Shield, ArrowLeft } from 'lucide-react';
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

  const handleOpenCoordinatorScanner = (eventId = '') => {
    if (eventId) setPreselectedEventId(eventId);
    setActiveSection(SECTIONS.SCANNER);
  };

  return (
    <div className="iw-shell">
      <header className="iw-topbar">
        <div className="iw-topbar-inner">
          <div className="iw-brand-cluster">
            <div className="iw-brand-logos">
              <img src="/vit-logo.png" alt="VIT Logo" className="iw-mini-logo" />
              <img src="/iic-logo.png" alt="IIC Logo" className="iw-mini-logo" />
              <div className="iw-brand-divider" />
              <img src="/innovation-week-2027-logo.png" alt="Innovation Week 2027" className="iw-mini-logo" />
            </div>
            <div>
              <h1 className="iw-brand-title">INNOVATION WEEK 2027</h1>
              <p className="iw-brand-sub">VIT-IST · Dedicated Event Attendance Management</p>
            </div>
          </div>

          <nav className="iw-nav-pills" aria-label="Innovation Week Navigation">
            <button
              type="button"
              className={`iw-nav-btn ${activeSection === SECTIONS.EVENTS ? 'iw-nav-active' : ''}`}
              onClick={() => setActiveSection(SECTIONS.EVENTS)}
            >
              <Calendar size={15} />
              <span>Events Listing</span>
            </button>
            <button
              type="button"
              className={`iw-nav-btn ${activeSection === SECTIONS.SCANNER ? 'iw-nav-active' : ''}`}
              onClick={() => setActiveSection(SECTIONS.SCANNER)}
            >
              <QrCode size={15} />
              <span>Coordinator Scanner</span>
            </button>
            <button
              type="button"
              className={`iw-nav-btn ${activeSection === SECTIONS.ADMIN ? 'iw-nav-active' : ''}`}
              onClick={() => setActiveSection(SECTIONS.ADMIN)}
            >
              <Shield size={15} />
              <span>Admin Dashboard</span>
            </button>
            <button
              type="button"
              className="iw-nav-btn iw-nav-btn-ghost"
              onClick={onBackToLogin}
            >
              <ArrowLeft size={15} />
              <span>Back to Portal</span>
            </button>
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
    </div>
  );
}
