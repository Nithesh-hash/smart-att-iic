/**
 * Exact VIT-IST Admin Login Screen Component
 * Matches Screenshot 1 pixel-for-pixel:
 * - Centered VIT + IIC logos at top
 * - "Office of Innovation, Startup and Technology Transfer (VIT-IST)"
 * - "SMART ATTENDANCE SEGREGATOR"
 * - Centered crisp white login card (no OTP, no public registration tab)
 * - Quick link to "Innovation Week 2027" and "Try ID Scanning"
 */

import React, { useState, useEffect } from 'react';
import { Camera, Download } from 'lucide-react';
import { isRunningAsStandalonePWA, triggerPWAInstall } from '../utils/pwaInstall';
import { loginWithCredentials } from '../services/apiClient';

export default function LoginModal({
  onLoginSuccess,
  onSwitchToScanner,
  onOpenInnovationWeek
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStandalone, setIsStandalone] = useState(() => isRunningAsStandalonePWA());

  useEffect(() => {
    const onInstalled = () => setIsStandalone(true);
    window.addEventListener('pwa_installed', onInstalled);
    return () => window.removeEventListener('pwa_installed', onInstalled);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedUser = username.trim();
    const trimmedPass = password.trim();

    if (!trimmedUser || !trimmedPass) {
      setError('Please enter both username/email and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await loginWithCredentials(trimmedUser, trimmedPass);
      const user = res?.user;
      if (!user) {
        throw new Error('Invalid username or password.');
      }
      sessionStorage.setItem('smart_att_user', JSON.stringify(user));
      onLoginSuccess(user, user.role === 'admin' ? 'admin' : 'scanner');
    } catch (err) {
      setError(err?.message || 'Invalid username or password. Please check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-page-screen">
      {/* Top Institutional Header Banner */}
      <div className="login-header-banner">
        <div className="logos-row-center">
          <img src="/vit-logo.png" alt="VIT Logo" className="official-vit-logo" />
          <img src="/iic-logo.png" alt="IIC Logo" className="official-iic-logo" />
        </div>
        <p className="inst-office-text">
          Office of Innovation, Startup and Technology Transfer (VIT-IST)
        </p>
        <h1 className="inst-main-title">
          SMART ATTENDANCE SEGREGATOR
        </h1>
      </div>

      {/* Centered Login Card Body */}
      <div className="login-card-body-wrapper">
        <div className="exact-login-card">
          <h2 className="login-card-title">Login</h2>
          <p className="login-card-subtitle">
            Sign in to access your coordinator dashboard
          </p>

          {error && (
            <div className="login-error-text">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form-inner">
            <div className="login-input-group">
              <input
                type="text"
                className="exact-form-input"
                placeholder="Username or Email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoFocus
                disabled={isSubmitting}
              />
            </div>

            <div className="login-input-group">
              <input
                type="password"
                className="exact-form-input"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <button type="submit" className="exact-btn-signin" disabled={isSubmitting}>
              {isSubmitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>

          {/* Dedicated Innovation Week 2027 Entry Point */}
          <button
            type="button"
            className="btn-innovation-week-login"
            onClick={() => {
              if (onOpenInnovationWeek) {
                onOpenInnovationWeek();
              } else {
                try {
                  window.history.pushState({}, '', '/innovation-week-2027');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                } catch {
                  window.location.href = '/innovation-week-2027';
                }
              }
            }}
          >
            <img
              src="/innovation-week-2027-logo.png"
              alt="Innovation Week 2027 Logo"
              className="innovation-week-btn-logo"
            />
            <span className="iw-login-btn-lockup">
              <span className="iw-login-btn-solid">Innovation Week</span>
              <span className="iw-login-btn-year">2027</span>
            </span>
          </button>

          {/* Utility Actions: Try ID Scanning & Install as WebApp */}
          {(onSwitchToScanner || !isStandalone) && (
            <div className="login-utility-divider">
              {onSwitchToScanner && (
                <p className="login-utility-helper">
                  Looking for the Live Event ID Card Barcode Scanner?
                </p>
              )}

              <div className={`login-utility-grid ${onSwitchToScanner && !isStandalone ? 'two-cols' : 'one-col'}`}>
                {onSwitchToScanner && (
                  <button
                    type="button"
                    className="btn-login-tertiary"
                    onClick={onSwitchToScanner}
                  >
                    <Camera size={14} />
                    <span>Try ID Scanning →</span>
                  </button>
                )}

                {!isStandalone && (
                  <button
                    type="button"
                    className="btn-install-login-direct"
                    onClick={triggerPWAInstall}
                  >
                    <Download size={14} />
                    <span>Install as WebApp</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
