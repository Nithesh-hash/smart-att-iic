import React from 'react';

const PHRASE_REPEATS = [0, 1, 2, 3];

const CROSSING_ROWS = [
  { id: 'r1', direction: 'ltr', styleType: 'solid', tone: 'white', duration: '34s', tilt: '-1.1deg' },
  { id: 'r2', direction: 'rtl', styleType: 'outline', tone: 'grey', duration: '46s', tilt: '0.8deg' },
  { id: 'r3', direction: 'ltr', styleType: 'outline', tone: 'white', duration: '56s', tilt: '0deg' },
  { id: 'r4', direction: 'rtl', styleType: 'solid', tone: 'grey', duration: '40s', tilt: '-0.8deg' },
  { id: 'r5', direction: 'ltr', styleType: 'solid', tone: 'white', duration: '64s', tilt: '1deg' },
  { id: 'r6', direction: 'rtl', styleType: 'outline', tone: 'grey', duration: '50s', tilt: '0deg' }
];

/**
 * 6 alternating horizontal crossing kinetic typography rows ("INNOVATION WEEK 2027 · ...")
 * Rendered in condensed Bebas Neue (solid white/grey & outlined) behind the 5-day schedule.
 */
export default function KineticTypographyBand({ className = '', theme = 'dark' }) {
  const themeClass = theme === 'light' ? 'iw-kinetic-theme-light' : '';
  return (
    <div
      className={`iw-kinetic-layer ${themeClass} ${className}`.trim()}
      aria-hidden="true"
    >
      <div className="iw-kinetic-rows">
        {CROSSING_ROWS.map((row) => (
          <div
            key={row.id}
            className="iw-kinetic-row-tilt"
            style={{ '--row-tilt': row.tilt }}
          >
            <div
              className={`iw-kinetic-row-track iw-kinetic-dir-${row.direction}`}
              style={{ '--row-duration': row.duration }}
            >
              <div className="iw-kinetic-seq">
                {PHRASE_REPEATS.map((idx) => (
                  <span
                    key={`a-${row.id}-${idx}`}
                    className={`iw-kinetic-phrase iw-kinetic-${row.styleType} iw-kinetic-tone-${row.tone}`}
                  >
                    <span>INNOVATION WEEK 2027</span>
                    <span className="iw-kinetic-sep">·</span>
                  </span>
                ))}
              </div>
              <div className="iw-kinetic-seq">
                {PHRASE_REPEATS.map((idx) => (
                  <span
                    key={`b-${row.id}-${idx}`}
                    className={`iw-kinetic-phrase iw-kinetic-${row.styleType} iw-kinetic-tone-${row.tone}`}
                  >
                    <span>INNOVATION WEEK 2027</span>
                    <span className="iw-kinetic-sep">·</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Subtle vignette scrim so foreground 5-day timeline remains crisp and readable */}
      <div className="iw-kinetic-scrim" />
    </div>
  );
}
