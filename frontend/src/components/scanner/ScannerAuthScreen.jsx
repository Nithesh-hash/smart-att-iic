/**
 * Try ID Scanning Authentication & Registration Screen
 * Dedicated ONLY to the "Try ID Scanning" portal flow:
 * - Sign In with College Mail ID + Registration Number (password)
 * - Register new Coordinator (Full Name, College Mail ID, Registration Number as password) stored in Firebase
 * - No OTP step
 */

import React, { useState } from 'react';
import { ArrowLeft, Camera, UserPlus, LogIn } from 'lucide-react';
import { loginWithCredentials, registerUserAccount } from '../../services/apiClient';

export default function ScannerAuthScreen({ onLoginSuccess, onBackToMainLogin }) {
  const [authTab, setAuthTab] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [regNo, setRegNo] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = regNo.trim();

    if (authTab === 'register') {
      const cleanName = name.trim();
      if (!cleanName || !cleanEmail || !cleanPassword) {
        setError('Please enter your Name, College Mail ID, and Registration Number.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await registerUserAccount({
          name: cleanName,
          email: cleanEmail,
          reg_no: cleanPassword
        });
        const user = res?.user;
        if (!user) throw new Error('Registration did not return a user profile.');
        sessionStorage.setItem('smart_att_user', JSON.stringify(user));
        onLoginSuccess(user, 'scanner');
      } catch (err) {
        setError(err?.message || 'Registration failed.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!cleanEmail || !cleanPassword) {
      setError('Please enter both your College Mail ID and Registration Number.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await loginWithCredentials(cleanEmail, cleanPassword);
      const user = res?.user;
      if (!user) throw new Error('Authentication did not return a user profile.');
      sessionStorage.setItem('smart_att_user', JSON.stringify(user));
      onLoginSuccess(user, 'scanner');
    } catch (err) {
      setError(err?.message || 'Invalid College Mail ID or Registration Number.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-page-screen">
      <div className="login-header-banner">
        <div className="logos-row-center">
          <img src="/vit-logo.png" alt="VIT Logo" className="official-vit-logo" />
          <img src="/iic-logo.png" alt="IIC Logo" className="official-iic-logo" />
        </div>
        <p className="inst-office-text">
          Office of Innovation, Startup and Technology Transfer (VIT-IST)
        </p>
        <h1 className="inst-main-title">
          SMART ATTENDANCE SEGREGATOR — ID SCANNER
        </h1>
      </div>

      <div className="login-card-body-wrapper">
        <div className="exact-login-card">
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '16px'
          }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12.5px',
              fontWeight: 700,
              color: '#190059',
              backgroundColor: '#f5f3ff',
              border: '1px solid #ddd6fe',
              borderRadius: '999px',
              padding: '4px 10px'
            }}>
              <Camera size={14} />
              <span>ID Scanner Portal</span>
            </span>

            <button
              type="button"
              onClick={onBackToMainLogin}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#4b5563',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <ArrowLeft size={14} />
              <span>Back to Main Login</span>
            </button>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px',
            marginBottom: '18px',
            background: '#f3f4f6',
            padding: '4px',
            borderRadius: '8px'
          }}>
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
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                background: authTab === 'login' ? '#190059' : 'transparent',
                color: authTab === 'login' ? '#ffffff' : '#4b5563'
              }}
            >
              <LogIn size={14} />
              <span>Sign In</span>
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
            {authTab === 'register' ? 'Coordinator Registration' : 'Sign In to ID Scanner'}
          </h2>

          {error && (
            <div className="login-error-text">
              {error}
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
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <button type="submit" className="exact-btn-signin" disabled={isSubmitting}>
              {isSubmitting
                ? authTab === 'register'
                  ? 'Registering...'
                  : 'Signing In...'
                : authTab === 'register'
                  ? 'Register & Open ID Scanner'
                  : 'Sign In & Open ID Scanner'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
