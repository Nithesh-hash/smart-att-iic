import React from 'react';

export default function IWFloating3DLogo({ onClick }) {
  return (
    <button
      type="button"
      className="iw-floating-3d-logo"
      onClick={onClick}
      title="Innovation Week 2027 — Back to top"
      aria-label="Innovation Week 2027 — Scroll to top"
    >
      <span className="iw-3d-scene" aria-hidden="true">
        <span className="iw-3d-rotor">
          <img
            src="/innovation-week-2027-logo.png"
            alt=""
            className="iw-3d-face"
            draggable={false}
          />
        </span>
      </span>
      <span className="iw-3d-shadow" aria-hidden="true" />
    </button>
  );
}
