/**
 * Floating Interactive Developer Badge Component
 * Located at bottom-left per institutional specification.
 * - Clicking rotates the button clockwise and reveals the developer speech-bubble card.
 * - Clicking again rotates anticlockwise back to 0deg and hides the card.
 * - Links to official LinkedIn profile.
 */

import React, { useState, useEffect, useRef } from 'react';

export default function DeveloperBadge() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  const toggleOpen = () => {
    setIsOpen(prev => !prev);
  };

  return (
    <div className="dev-badge-floating-root" ref={containerRef}>
      {/* Popover Card */}
      {isOpen && (
        <div className="dev-speech-bubble-card animate-dev-slide-up">
          {/* Top-Left Full Heading + Right-Aligned Developer Pill Below */}
          <div className="dev-card-header-stack">
            <span className="dev-org-title">Smart Attendance Segregator</span>
            <div className="dev-card-role-row">
              <span className="dev-role-pill">SYSTEM DEVELOPER</span>
            </div>
          </div>

          <div className="dev-card-divider" />

          {/* Bottom Section: Nithesh Kumar T + 3D LinkedIn Icon */}
          <div className="dev-card-bottom-section">
            <div className="dev-author-name-row">
              <span className="dev-author-fullname">Nithesh Kumar T</span>
              <a
                href="https://www.linkedin.com/in/nithesh-kumar-t-b4028130a/"
                target="_blank"
                rel="noopener noreferrer"
                className="dev-linkedin-icon-btn dev-linkedin-3d"
                title="Connect on LinkedIn"
              >
                <svg
                  className="linkedin-svg-icon"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="li3dSurface" x1="2" y1="1" x2="22" y2="23" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#3B9DFF" />
                      <stop offset="48%" stopColor="#0A66C2" />
                      <stop offset="100%" stopColor="#004182" />
                    </linearGradient>
                    <linearGradient id="li3dGloss" x1="12" y1="0" x2="12" y2="14" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <rect width="24" height="24" rx="6" fill="url(#li3dSurface)" />
                  <rect x="0.6" y="0.6" width="22.8" height="22.8" rx="5.5" stroke="white" strokeOpacity="0.32" strokeWidth="1.2" />
                  <path d="M2 5.5C2 3.29 3.79 1.5 6 1.5H18C20.21 1.5 22 3.29 22 5.5V10.5C17 12.2 7 12.2 2 10.5V5.5Z" fill="url(#li3dGloss)" />
                  <path
                    d="M7.6 9.3H5V17.7H7.6V9.3ZM6.3 5.5C5.5 5.5 4.8 6.2 4.8 7C4.8 7.8 5.5 8.5 6.3 8.5C7.1 8.5 7.8 7.8 7.8 7C7.8 6.2 7.1 5.5 6.3 5.5Z"
                    fill="black"
                    fillOpacity="0.22"
                    transform="translate(0, 0.7)"
                  />
                  <path
                    d="M11.8 9.3H9.3V17.7H11.8V13.3C11.8 10.9 14.9 10.7 14.9 13.3V17.7H17.5V12.3C17.5 8.2 12.9 8.4 11.8 10.4V9.3Z"
                    fill="black"
                    fillOpacity="0.22"
                    transform="translate(0, 0.7)"
                  />
                  <path
                    d="M7.6 9.3H5V17.7H7.6V9.3ZM6.3 5.5C5.5 5.5 4.8 6.2 4.8 7C4.8 7.8 5.5 8.5 6.3 8.5C7.1 8.5 7.8 7.8 7.8 7C7.8 6.2 7.1 5.5 6.3 5.5Z"
                    fill="white"
                  />
                  <path
                    d="M11.8 9.3H9.3V17.7H11.8V13.3C11.8 10.9 14.9 10.7 14.9 13.3V17.7H17.5V12.3C17.5 8.2 12.9 8.4 11.8 10.4V9.3Z"
                    fill="white"
                  />
                </svg>
              </a>
            </div>
          </div>

          {/* Speech Bubble Arrow pointing towards the button */}
          <div className="dev-bubble-pointer" />
        </div>
      )}

      {/* Floating Button with </> symbol that rotates clockwise on open, anticlockwise on close */}
      <button
        type="button"
        className={`dev-trigger-button ${isOpen ? 'dev-btn-active' : ''}`}
        onClick={toggleOpen}
        title={isOpen ? 'Close Developer Information' : 'Developer Information & Architecture'}
        aria-label="Developer Information"
      >
        <div className={`dev-code-icon-wrapper ${isOpen ? 'dev-rotate-clockwise' : 'dev-rotate-anticlockwise'}`}>
          <svg
            className="dev-bracket-svg"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="16 18 22 12 16 6" />
            <polyline points="8 6 2 12 8 18" />
          </svg>
        </div>
      </button>
    </div>
  );
}
