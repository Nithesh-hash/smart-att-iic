import React from 'react';
import { ArrowLeft } from 'lucide-react';

export default function InnovationWeek2027({ onBackToLogin }) {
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
          SMART ATTENDANCE SEGREGATOR
        </h1>
      </div>

      <div className="login-card-body-wrapper">
        <div className="exact-login-card innovation-week-destination-card">
          <div className="innovation-week-hero-logo-wrap">
            <img
              src="/innovation-week-2027-logo.png"
              alt="Innovation Week 2027 Logo"
              className="innovation-week-hero-logo"
            />
          </div>
          <h2 className="login-card-title" style={{ marginBottom: '8px' }}>
            Innovation Week 2027
          </h2>
          <p style={{
            fontSize: '13.5px',
            color: '#475569',
            textAlign: 'center',
            lineHeight: 1.6,
            margin: '0 0 22px'
          }}>
            This dedicated Innovation Week 2027 section is publicly accessible without sign-in and is being prepared for upcoming event modules.
          </p>

          <button
            type="button"
            className="btn-innovation-week-back"
            onClick={onBackToLogin}
          >
            <ArrowLeft size={16} />
            <span>Back to Login</span>
          </button>
        </div>
      </div>
    </div>
  );
}
