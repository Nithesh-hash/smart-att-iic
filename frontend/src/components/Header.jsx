/**
 * Institutional Header Component
 * Matches Pic 3 from user screenshots:
 * - Top-right user menu with circular VIT icon and "Attendance ▾"
 * - Profile dropdown containing:
 *   - Circular VIT emblem
 *   - "Attendance" title
 *   - "VIT-IST Admin" subtitle
 *   - Full-width "Sign out" button (#190059)
 * - Centered institutional branding (VIT + IIC logos)
 * - Subtitles:
 *   - Office of Innovation, Startup and Technology Transfer (VIT-IST)
 *   - SMART ATTENDANCE SEGREGATOR
 */

import React, { useState, useRef, useEffect } from 'react';
import { Download, GraduationCap } from 'lucide-react';

export default function Header({
  currentUser,
  onLogout,
  onOpenStudentPortal
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  const handleInstallPWA = async () => {
    if (window.deferredPWAInstallPrompt) {
      try {
        window.deferredPWAInstallPrompt.prompt();
        const choice = await window.deferredPWAInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          window.deferredPWAInstallPrompt = null;
        }
      } catch (e) {
        console.warn('Install prompt error:', e);
      }
    } else {
      alert('To install as WebApp:\n• Desktop: Click the Install icon in the URL address bar or Menu → "Install Smart Attendance"\n• Mobile: Tap Menu or Share → "Add to Home Screen"');
    }
  };

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="exact-portal-header">
      {/* Top-Right User Profile & Logout Dropdown (Matching Pic 3) */}
      {currentUser && (
        <div className="top-right-user-menu" ref={dropdownRef}>
          <button
            type="button"
            className="user-profile-btn"
            onClick={() => setDropdownOpen(!dropdownOpen)}
          >
            <div className="user-circle-logo">
              <img src="/vit-emblem.webp" alt="VIT Emblem" className="vit-circle-img" />
            </div>
            <span className="user-profile-name">{currentUser?.name || currentUser?.username || 'Attendance'}</span>
            <span className="dropdown-caret">▾</span>
          </button>

          {dropdownOpen && (
            <div className="user-dropdown-menu-pic3">
              <div className="profile-center-emblem">
                <div className="user-circle-logo-large">
                  <img src="/vit-emblem.webp" alt="VIT Emblem" className="vit-circle-img" />
                </div>
                <h3 className="profile-dropdown-name">{currentUser?.name || currentUser?.username || 'Attendance'}</h3>
                <p className="profile-dropdown-sub">{currentUser?.role || 'VIT-IST Admin'}</p>
              </div>

              {/* Install as Webapp Button (Between VIT-IST admin and Signout) */}
              <div className="profile-dropdown-pwa-action">
                <button
                  type="button"
                  className="btn-install-webapp"
                  onClick={handleInstallPWA}
                >
                  <Download size={15} className="pwa-btn-icon" />
                  <span>Install as WebApp</span>
                </button>
              </div>

              {/* Quick Switch to Student OD Portal */}
              {onOpenStudentPortal && (
                <div style={{ padding: '0 16px', marginBottom: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenStudentPortal();
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      backgroundColor: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <GraduationCap size={14} />
                    <span>View Student OD Portal</span>
                  </button>
                </div>
              )}

              <div className="profile-dropdown-action">
                <button
                  type="button"
                  className="btn-signout-purple"
                  onClick={() => {
                    setDropdownOpen(false);
                    if (onLogout) onLogout();
                  }}
                >
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Centered Institutional Logos and Titles */}
      <div className="center-institutional-branding">
        <div className="logos-row-center">
          <img src="/vit-logo.png" alt="Vellore Institute of Technology" className="official-vit-logo" />
          <img src="/iic-logo.png" alt="Institution's Innovation Council" className="official-iic-logo" />
        </div>
        <p className="inst-office-text">
          Office of Innovation, Startup and Technology Transfer (VIT-IST)
        </p>
        <h1 className="inst-main-title">
          SMART ATTENDANCE SEGREGATOR
        </h1>
      </div>
    </header>
  );
}
