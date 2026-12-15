/**
 * Admin Panel Container
 * Matches Screenshots (Image 9 & 10):
 * - Heading: "Admin Panel"
 * - Subtabs: [ 📄 Events ]  [ 🕒 Segregation History ]  [ 📊 Analytics ]
 * - Underline divider
 * - Dynamic view for Events, Segregation History, and Analytics
 */

import React, { useState, useEffect } from 'react';
import { FileText, History, BarChart3, GraduationCap, Users, Award } from 'lucide-react';
import EventsManagement from './EventsManagement';
import SegregationHistory from './SegregationHistory';
import AnalyticsDashboard from './AnalyticsDashboard';
import StudentManagement from './StudentManagement';
import LiveStudentPortal from './LiveStudentPortal';
import IICMembersTab from './IICMembersTab';

const ADMIN_SUBTABS = {
  EVENTS: 'events',
  IIC_MEMBERS: 'iic_members',
  LIVE_PORTAL: 'live_portal',
  HISTORY: 'history',
  ANALYTICS: 'analytics',
  STUDENTS: 'students'
};

export default function AdminPanel() {
  const [activeSubTab, setActiveSubTab] = useState(() => {
    try {
      const pending = sessionStorage.getItem('smart_att_admin_subtab');
      if (pending && Object.values(ADMIN_SUBTABS).includes(pending)) {
        sessionStorage.removeItem('smart_att_admin_subtab');
        return pending;
      }
    } catch (e) {}
    return ADMIN_SUBTABS.EVENTS;
  });

  useEffect(() => {
    const handleSubTab = (e) => {
      if (e.detail && Object.values(ADMIN_SUBTABS).includes(e.detail)) {
        setActiveSubTab(e.detail);
      }
    };
    window.addEventListener('smart_att_admin_subtab', handleSubTab);
    return () => window.removeEventListener('smart_att_admin_subtab', handleSubTab);
  }, []);

  return (
    <div className="exact-form-outer-card exact-admin-outer-card">
      <h2 className="exact-card-heading">Admin Panel</h2>

      {/* Admin Subtabs Bar (Images 9 & 10) */}
      <div className="exact-admin-subtabs-container">
        <div className="exact-admin-subtabs-row">
          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.EVENTS ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.EVENTS)}
          >
            <FileText size={15} />
            <span>Events</span>
          </button>

          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.IIC_MEMBERS ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.IIC_MEMBERS)}
          >
            <Award size={15} />
            <span>IIC Members</span>
          </button>

          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.LIVE_PORTAL ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.LIVE_PORTAL)}
          >
            <Users size={15} />
            <span>Live Student Portal</span>
          </button>

          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.HISTORY ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.HISTORY)}
          >
            <History size={15} />
            <span>Segregation History</span>
          </button>

          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.ANALYTICS ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.ANALYTICS)}
          >
            <BarChart3 size={15} />
            <span>Analytics</span>
          </button>

          <button
            type="button"
            className={`exact-admin-subtab-btn ${activeSubTab === ADMIN_SUBTABS.STUDENTS ? 'subtab-active' : ''}`}
            onClick={() => setActiveSubTab(ADMIN_SUBTABS.STUDENTS)}
          >
            <GraduationCap size={15} />
            <span>Student Management</span>
          </button>
        </div>
        <div className="exact-admin-tabs-line" />
      </div>

      {/* Tab Content */}
      <div className="exact-admin-body-content mt-4">
        {activeSubTab === ADMIN_SUBTABS.EVENTS && <EventsManagement />}
        {activeSubTab === ADMIN_SUBTABS.IIC_MEMBERS && <IICMembersTab />}
        {activeSubTab === ADMIN_SUBTABS.LIVE_PORTAL && <LiveStudentPortal />}
        {activeSubTab === ADMIN_SUBTABS.HISTORY && <SegregationHistory />}
        {activeSubTab === ADMIN_SUBTABS.ANALYTICS && <AnalyticsDashboard />}
        {activeSubTab === ADMIN_SUBTABS.STUDENTS && <StudentManagement />}
      </div>
    </div>
  );
}
