import React, { forwardRef, useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import './innoPass.css';

const InnoPassTicket = forwardRef(function InnoPassTicket({ pass }, ref) {
  const barcodeSvgRef = useRef(null);

  const isBlank = !pass || !pass.passId;
  const unit = pass?.unit || 'ALPHA UNIT';
  const assignedEvent = pass?.assignedEvent || 'INNOVATION WEEK 2027';
  const coordinatorName = pass?.coordinatorName || '';
  const regNo = pass?.regNo || '';
  const email = pass?.email || '';
  const domain = pass?.domain || '';
  const dates = pass?.dates || '15-19 MAR 2027';
  const passId = pass?.passId || 'INNO-27-';
  const status = pass?.status || 'REVIEW';

  useEffect(() => {
    const svg = barcodeSvgRef.current;
    if (!svg) return;
    try {
      JsBarcode(svg, isBlank ? 'INNO-27-0000' : passId, {
        format: 'CODE128',
        lineColor: '#0f172a',
        background: 'transparent',
        width: 2.1,
        height: 46,
        displayValue: false,
        margin: 0
      });
    } catch {
      // ignore invalid barcode characters
    }
  }, [passId, isBlank]);

  return (
    <div ref={ref} className="ip-ticket-root" role="region" aria-label="InnoPass Coordinator Boarding Pass">
      {/* Header Band: Deep Navy -> Royal Indigo with translucent arc waves */}
      <div className="ip-header">
        <div className="ip-header-arcs" aria-hidden="true">
          <span className="ip-arc ip-arc-1" />
          <span className="ip-arc ip-arc-2" />
        </div>

        <div className="ip-header-main">
          <div className="ip-brand-title">INNOPASS</div>
          <div className="ip-brand-sub">{unit} &bull; INNOVATION WEEK 2027</div>
        </div>

        <div className="ip-header-stub">
          <div className="ip-stub-title">COORDINATOR PASS</div>
          <span className="ip-status-pill">{status}</span>
        </div>
      </div>

      {/* Body Area */}
      <div className="ip-body">
        {/* Main Ticket Section */}
        <div className="ip-main-section">
          {/* Left Vertical CODE128 Barcode */}
          <div className="ip-barcode-strip" aria-hidden="true">
            <span className="ip-barcode-label">{passId}</span>
            <div className="ip-barcode-rotate">
              <svg ref={barcodeSvgRef} className="ip-barcode-svg" />
            </div>
          </div>

          {/* Main Info Grid */}
          <div className="ip-main-content">
            {/* Unit -> Event Row */}
            <div className="ip-route-row">
              <div className="ip-route-col">
                <span className="ip-field-label">UNIT:</span>
                <span className="ip-route-value">{unit}</span>
              </div>
              <span className="ip-route-arrow" aria-hidden="true">&rarr;</span>
              <div className="ip-route-col">
                <span className="ip-field-label">EVENT:</span>
                <span className="ip-route-value ip-route-event">{assignedEvent}</span>
              </div>
            </div>

            {/* Hydrated Details Grid */}
            <div className="ip-fields-grid">
              <div className="ip-field">
                <span className="ip-field-label">COORDINATOR:</span>
                <span className={`ip-field-value ${!coordinatorName ? 'is-blank' : ''}`}>
                  {coordinatorName || '\u00A0'}
                </span>
              </div>
              <div className="ip-field">
                <span className="ip-field-label">DATES:</span>
                <span className="ip-field-value">{dates}</span>
              </div>
              <div className="ip-field">
                <span className="ip-field-label">REG. NO.:</span>
                <span className={`ip-field-value ip-mono ${!regNo ? 'is-blank' : ''}`}>
                  {regNo || '\u00A0'}
                </span>
              </div>
              <div className="ip-field">
                <span className="ip-field-label">EMAIL:</span>
                <span className={`ip-field-value ip-email ${!email ? 'is-blank' : ''}`}>
                  {email || '\u00A0'}
                </span>
              </div>
              <div className="ip-field">
                <span className="ip-field-label">DOMAIN:</span>
                <span className={`ip-field-value ${!domain ? 'is-blank' : ''}`}>
                  {domain || '\u00A0'}
                </span>
              </div>
              <div className="ip-field">
                <span className="ip-field-label">PASS ID:</span>
                <span className="ip-field-value ip-mono">{passId}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Perforated Tear Line with Semicircular Cutouts */}
        <div className="ip-perforation" aria-hidden="true">
          <span className="ip-notch ip-notch-top" />
          <span className="ip-dashed-line" />
          <span className="ip-notch ip-notch-bottom" />
        </div>

        {/* Right Tear-Off Stub */}
        <div className="ip-stub-section">
          <div className="ip-stub-fields">
            <div className="ip-field">
              <span className="ip-field-label">COORDINATOR:</span>
              <span className={`ip-field-value ip-stub-val ${!coordinatorName ? 'is-blank' : ''}`}>
                {coordinatorName || '\u00A0'}
              </span>
            </div>
            <div className="ip-field">
              <span className="ip-field-label">REG. NO.:</span>
              <span className={`ip-field-value ip-stub-val ip-mono ${!regNo ? 'is-blank' : ''}`}>
                {regNo || '\u00A0'}
              </span>
            </div>
            <div className="ip-field">
              <span className="ip-field-label">DOMAIN:</span>
              <span className={`ip-field-value ip-stub-val ${!domain ? 'is-blank' : ''}`}>
                {domain || '\u00A0'}
              </span>
            </div>
            <div className="ip-field">
              <span className="ip-field-label">DATES:</span>
              <span className="ip-field-value ip-stub-val">{dates}</span>
            </div>
            <div className="ip-field">
              <span className="ip-field-label">PASS ID:</span>
              <span className="ip-field-value ip-stub-val ip-mono">{passId}</span>
            </div>
          </div>

          <img
            src="/alpha-unit-seal.png"
            alt="Alpha Unit Innovation Week 2027 Seal"
            className="ip-seal-img"
            crossOrigin="anonymous"
          />
        </div>
      </div>
    </div>
  );
});

export default InnoPassTicket;
