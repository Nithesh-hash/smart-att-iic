/**
 * Institutional Login & Registration Screen Component
 * - Supports No-OTP Credential Sign In (`College Mail ID` + `Registration Number`)
 * - Supports New User Registration (`Name`, `College Mail ID`, `Registration Number` as password) saved in Firebase
 * - Supports "Try ID Scanning" flow returning directly to the Scanner after sign-in/registration
 */

import React, { useState, useEffect, useRef } from 'react';
import { GraduationCap, Camera, Download, ArrowLeft, ShieldCheck, UserPlus } from 'lucide-react';
import { isRunningAsStandalonePWA, triggerPWAInstall } from '../utils/pwaInstall';
import { loginWithCredentials, registerUserAccount, sendAccountPasswordReset } from '../services/apiClient';

export default function LoginModal({
  loginIntent = 'admin',
  onLoginSuccess,
  onSwitchToStudent,
  onCancelScannerIntent
}) {
  const [authTab, setAuthTab] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [resetMsg, setResetMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [targetMode, setTargetMode] = useState(loginIntent);
  const [isStandalone, setIsStandalone] = useState(() => isRunningAsStandalonePWA());
  const emailInputRef = useRef(null);

  useEffect(() => {
    setTargetMode(loginIntent);
  }, [loginIntent]);

  useEffect(() => {
    const onInstalled = () => setIsStandalone(true);
    window.addEventListener('pwa_installed', onInstalled);
    return () => window.removeEventListener('pwa_installed', onInstalled);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();

    if (authTab === 'register') {
      const cleanName = name.trim();
      if (!cleanName || !cleanEmail || !trimmedPassword) {
        setError('Please enter your Name, College Mail ID, and Registration Number.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await registerUserAccount({
          name: cleanName,
          email: cleanEmail,
          reg_no: trimmedPassword
        });
        const user = res?.user;
        if (!user) throw new Error('Registration did not return a user profile.');
        sessionStorage.setItem('smart_att_user', JSON.stringify(user));
        const destination = user.role !== 'admin' ? 'scanner' : targetMode;
        onLoginSuccess(user, destination);
      } catch (err) {
        setError(err?.message || 'Registration failed.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!cleanEmail || !trimmedPassword) {
      setError('Please enter both College Mail ID and Registration Number (password).');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await loginWithCredentials(cleanEmail, trimmedPassword);
      const user = res?.user;
      if (!user) {
        throw new Error('Authentication response missing user profile.');
      }

      sessionStorage.setItem('smart_att_user', JSON.stringify(user));
      const destination = user.role !== 'admin' ? 'scanner' : targetMode;
      onLoginSuccess(user, destination);
    } catch (err) {
      setError(err?.message || 'Invalid College Mail ID or Registration Number.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleActivateScannerLogin = () => {
    setError('');
    setTargetMode('scanner');
    setTimeout(() => {
      emailInputRef.current?.focus();
    }, 50);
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

      {/* Centered Login / Registration Card Body */}
      <div className="login-card-body-wrapper">
        <div className="exact-login-card">
          {targetMode === 'scanner' && (
            <div style={{
              marginBottom: '14px',
              padding: '10px 12px',
              backgroundColor: '#f5f3ff',
              border: '1px solid #ddd6fe',
              borderRadius: '8px',
              fontSize: '12.5px',
              color: '#190059',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                <ShieldCheck size={15} />
                <span>Sign in to open ID Scanner</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setTargetMode('admin');
                  if (onCancelScannerIntent) onCancelScannerIntent();
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#4b5563',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px'
                }}
              >
                <ArrowLeft size={12} /> Back
              </button>
            </div>
          )}

          {/* Switch between Login and New User Registration */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '18px', background: '#f3f4f6', padding: '4px', borderRadius: '8px' }}>
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setError('');
              }}
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                background: authTab === 'login' ? '#190059' : 'transparent',
                color: authTab === 'login' ? '#ffffff' : '#4b5563'
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setError('');
              }}
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                background: authTab === 'register' ? '#190059' : 'transparent',
                color: authTab === 'register' ? '#ffffff' : '#4b5563'
              }}
            >
              <UserPlus size={14} />
              <span>Register</span>
            </button>
          </div>

          <h2 className="login-card-title">
            {authTab === 'register'
              ? 'New User Registration'
              : targetMode === 'scanner'
                ? 'Try ID Scanning — Sign In'
                : 'Login'}
          </h2>

          {error && (
            <div className="login-error-text">
              {error}
            </div>
          )}

          {resetMsg && (
            <div className="roster-feedback-banner type-success" style={{ marginBottom: 12 }}>
              <span>{resetMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form-inner">
            {authTab === 'register' && (
              <div className="login-input-group">
                <input
                  type="text"
                  className="exact-form-input"
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                  disabled={isSubmitting}
                />
              </div>
            )}

            <div className="login-input-group">
              <input
                ref={emailInputRef}
                type="email"
                className="exact-form-input"
                placeholder="Username (College Mail ID)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus={authTab === 'login'}
                disabled={isSubmitting}
              />
            </div>

            <div className="login-input-group">
              <input
                type="password"
                className="exact-form-input"
                placeholder="Password (Registration Number)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <button type="submit" className="exact-btn-signin" disabled={isSubmitting}>
              {isSubmitting
                ? authTab === 'register'
                  ? 'Creating Account...'
                  : 'Signing In...'
                : authTab === 'register'
                  ? 'Register & Enter Portal'
                  : targetMode === 'scanner'
                    ? 'Sign In & Open ID Scanner'
                    : 'Sign In'}
            </button>

            {authTab === 'login' && (
              <div style={{ textAlign: 'right', marginTop: '-6px' }}>
                <button
                  type="button"
                  onClick={async () => {
                    setError('');
                    setResetMsg('');
                    try {
                      await sendAccountPasswordReset(email);
                      setResetMsg(`Password reset email sent to ${email.trim().toLowerCase()}.`);
                    } catch (err) {
                      setError(err?.message || 'Could not send reset email.');
                    }
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#190059',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Forgot / Reset Password?
                </button>
              </div>
            )}
          </form>

          {/* Student OD Portal Quick Access Pill */}
          <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #f1f5f9', textAlign: 'center' }}>
            <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '8px' }}>
              Are you a VIT student looking for your On Duty (OD) status?
            </p>
            <button
              type="button"
              onClick={onSwitchToStudent}
              style={{
                width: '100%',
                padding: '10px 14px',
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '6px',
                color: '#1d4ed8',
                fontWeight: '600',
                fontSize: '13px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <GraduationCap size={16} />
              <span>Go to Student OD Tracking Portal →</span>
            </button>
          </div>

          {/* Try ID Scanning Quick Access (Credential Login, No OTP) */}
          {targetMode !== 'scanner' && (
            <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #f1f5f9', textAlign: 'center' }}>
              <p style={{ fontSize: '12.5px', color: '#64748b', marginBottom: '8px' }}>
                Event Coordinator / Lead? Sign in or register to scan IDs:
              </p>
              <button
                type="button"
                onClick={handleActivateScannerLogin}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  backgroundColor: '#f5f3ff',
                  border: '1px solid #ddd6fe',
                  borderRadius: '6px',
                  color: '#190059',
                  fontWeight: '600',
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                <Camera size={16} />
                <span>Try ID Scanning →</span>
              </button>
            </div>
          )}

          {/* Direct Mobile/Desktop WebApp Install Button */}
          {!isStandalone && (
            <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #f1f5f9', textAlign: 'center' }}>
              <button
                type="button"
                className="btn-install-login-direct"
                onClick={triggerPWAInstall}
              >
                <Download size={15} />
                <span>Install as WebApp</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
