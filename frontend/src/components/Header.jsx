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
import { Download, GraduationCap, Camera } from 'lucide-react';
import { isRunningAsStandalonePWA, triggerPWAInstall } from '../utils/pwaInstall';

export default function Header({
  currentUser,
  onLogout,
  onOpenScanner,
  onOpenStudentPortal
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(() => isRunningAsStandalonePWA());
  const dropdownRef = useRef(null);

  useEffect(() => {
    const onInstalled = () => setIsStandalone(true);
    window.addEventListener('pwa_installed', onInstalled);
    return () => window.removeEventListener('pwa_installed', onInstalled);
  }, []);

  const handleInstallPWA = () => {
    triggerPWAInstall();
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
      {/* Top-Right User Profile, Install WebApp & Logout Dropdown (Matching Pic 3) */}
      <div className="top-right-user-menu" ref={dropdownRef}>
        {!isStandalone && (
          <button
            type="button"
            className="btn-install-topbar"
            onClick={handleInstallPWA}
            title="Install Smart Attendance as WebApp"
          >
            <Download size={14} />
            <span>Install WebApp</span>
          </button>
        )}
        {currentUser && (
          <>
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

              {/* Quick Switch to Authenticated ID Scanner */}
              {onOpenScanner && (
                <div style={{ padding: '0 16px', marginBottom: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenScanner();
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      backgroundColor: '#f5f3ff',
                      color: '#190059',
                      border: '1px solid #ddd6fe',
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
                    <Camera size={14} />
                    <span>Try ID Scanning</span>
                  </button>
                </div>
              )}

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
          </>
        )}
      </div>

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
