import React from 'react';

const DEPTH_LAYERS = 16;
const LAYER_STEP_PX = 1.25;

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
            const isEdge = !isFront && !isBack;

            // Smooth metallic gradient along Z-axis thickness
            const t = idx / (DEPTH_LAYERS - 1);
            const brightness = isFront || isBack ? 1 : 0.42 + t * 0.28;

            return (
              <img
                key={idx}
                src="/innovation-week-2027-logo.png"
                alt=""
                className={`iw-3d-layer ${isFront ? 'iw-3d-front' : ''} ${isBack ? 'iw-3d-back' : ''} ${isEdge ? 'iw-3d-edge' : ''}`}
                style={{
                  transform: `translateZ(${z}px)`,
                  filter: isEdge
                    ? `brightness(${brightness}) saturate(1.15)`
                    : 'none'
                }}
                draggable={false}
              />
            );
          })}
        </span>
      </span>
    </button>
  );
}
