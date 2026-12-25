import React from 'react';

const KINETIC_REPEAT = [0, 1, 2, 3];

const ROW_PRESETS = {
  backdrop: [
    { id: 'r1', styleType: 'solid', tone: 'light', duration: '44s', tilt: '-1.6deg', size: 'lg' },
    { id: 'r2', styleType: 'outline', tone: 'blue', duration: '62s', tilt: '1.3deg', size: 'xl' },
    { id: 'r3', styleType: 'solid', tone: 'muted', duration: '36s', tilt: '-0.9deg', size: 'md' },
    { id: 'r4', styleType: 'outline', tone: 'violet', duration: '54s', tilt: '1.8deg', size: 'lg' },
    { id: 'r5', styleType: 'solid', tone: 'teal', duration: '70s', tilt: '-1.2deg', size: 'xl' }
  ],
  interlude: [
    { id: 'i1', styleType: 'outline', tone: 'light', duration: '48s', tilt: '-1.4deg', size: 'lg' },
    { id: 'i2', styleType: 'solid', tone: 'blue', duration: '38s', tilt: '1.1deg', size: 'md' }
  ]
};

/**
 * Pure CSS GPU-composited kinetic typography layer displaying oversized
 * "INNOVATION WEEK 2027" rows moving left-to-right at varying speeds & gentle diagonal tilts.
 * Always aria-hidden and pointer-events: none; strictly fills empty architectural space.
 */
export default function KineticTypographyBand({ variant = 'backdrop', className = '' }) {
  const rows = ROW_PRESETS[variant] || ROW_PRESETS.backdrop;

  return (
    <div
      className={`iw-kinetic-layer iw-kinetic-${variant} ${className}`.trim()}
      aria-hidden="true"
    >
      {/* Subtle atmospheric glow orbs (blue, violet, teal) */}
      <span className="iw-kinetic-glow iw-kinetic-glow-blue" />
      <span className="iw-kinetic-glow iw-kinetic-glow-violet" />
      <span className="iw-kinetic-glow iw-kinetic-glow-teal" />

      {/* Minimal abstract geometric wireframe shapes */}
      {variant === 'backdrop' && (
        <>
          <span className="iw-kinetic-shape iw-kinetic-shape-ring" />
          <span className="iw-kinetic-shape iw-kinetic-shape-diamond" />
          <span className="iw-kinetic-shape iw-kinetic-shape-prism" />
        </>
      )}

      {/* Oversized continuously moving left-to-right typographic rows */}
      <div className="iw-kinetic-rows">
        {rows.map((row) => (
          <div
            key={row.id}
            className="iw-kinetic-row-tilt"
            style={{ '--row-tilt': row.tilt }}
          >
            <div
              className="iw-kinetic-row-track"
              style={{ '--row-duration': row.duration }}
            >
              <div className="iw-kinetic-seq">
                {KINETIC_REPEAT.map((idx) => (
                  <span
                    key={`a-${row.id}-${idx}`}
                    className={`iw-kinetic-phrase iw-kinetic-${row.styleType} iw-kinetic-tone-${row.tone} iw-kinetic-size-${row.size}`}
                  >
                    INNOVATION WEEK 2027
                  </span>
                ))}
              </div>
              <div className="iw-kinetic-seq">
                {KINETIC_REPEAT.map((idx) => (
                  <span
                    key={`b-${row.id}-${idx}`}
                    className={`iw-kinetic-phrase iw-kinetic-${row.styleType} iw-kinetic-tone-${row.tone} iw-kinetic-size-${row.size}`}
                  >
                    INNOVATION WEEK 2027
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
