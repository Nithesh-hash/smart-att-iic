import React from 'react';

const DEPTH_LAYERS = 14;
const LAYER_STEP_PX = 1.4;

export default function IWFloating3DLogo({ onClick }) {
  const halfDepth = ((DEPTH_LAYERS - 1) * LAYER_STEP_PX) / 2;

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
          {Array.from({ length: DEPTH_LAYERS }).map((_, idx) => {
            const z = idx * LAYER_STEP_PX - halfDepth;
            const isFront = idx === DEPTH_LAYERS - 1;
            const isBack = idx === 0;
            const t = idx / (DEPTH_LAYERS - 1);
            const brightness = isFront || isBack ? 1 : 0.45 + t * 0.25;

            return (
              <img
                key={idx}
                src="/innovation-week-2027-logo.png"
                alt=""
                className="iw-3d-layer"
                style={{
                  transform: `translateZ(${z}px)`,
                  filter: isFront || isBack
                    ? 'none'
                    : `brightness(${brightness}) saturate(1.1)`
                }}
                draggable={false}
              />
            );
          })}
        </span>
      </span>
      <span className="iw-3d-plate" aria-hidden="true">
        <span className="iw-3d-plate-ring" />
        <span className="iw-3d-plate-core" />
      </span>
    </button>
  );
}
