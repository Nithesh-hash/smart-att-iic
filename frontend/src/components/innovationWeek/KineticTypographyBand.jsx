import React from 'react';

const PHRASE_REPEATS = [0, 1, 2, 3];

const CROSSING_ROWS = [
  { id: 'r1', direction: 'rtl', styleType: 'solid', tone: 'white', duration: '42s' },
  { id: 'r2', direction: 'ltr', styleType: 'outline', tone: 'grey', duration: '46s' },
  { id: 'r3', direction: 'rtl', styleType: 'solid', tone: 'grey', duration: '42s' },
  { id: 'r4', direction: 'ltr', styleType: 'outline', tone: 'white', duration: '46s' },
  { id: 'r5', direction: 'rtl', styleType: 'solid', tone: 'white', duration: '42s' },
  { id: 'r6', direction: 'ltr', styleType: 'outline', tone: 'grey', duration: '46s' },
  { id: 'r7', direction: 'rtl', styleType: 'solid', tone: 'grey', duration: '42s' },
  { id: 'r8', direction: 'ltr', styleType: 'outline', tone: 'white', duration: '46s' },
  { id: 'r9', direction: 'rtl', styleType: 'solid', tone: 'white', duration: '42s' },
  { id: 'r10', direction: 'ltr', styleType: 'outline', tone: 'grey', duration: '46s' }
];

/**
 * Parallel bottom-left to top-right slanted kinetic typography rows ("INNOVATION WEEK 2027 · ...")
 * Alternating right-to-left and left-to-right across a single uniform display font.
 */
export default function KineticTypographyBand({ className = '', theme = 'dark' }) {
  const themeClass =
    theme === 'light'
      ? 'iw-kinetic-theme-light'
      : theme === 'unified'
        ? 'iw-kinetic-theme-unified'
        : '';
  return (
    <div
      className={`iw-kinetic-layer ${themeClass} ${className}`.trim()}
      aria-hidden="true"
    >
      <div className="iw-kinetic-rows">
        {CROSSING_ROWS.map((row) => (
          <div key={row.id} className="iw-kinetic-row-band">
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
