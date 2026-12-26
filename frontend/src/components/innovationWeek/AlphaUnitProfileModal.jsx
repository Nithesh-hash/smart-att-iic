import React, { useRef, useState } from 'react';
import { X, Download, FileText, Printer, Ticket, Plus, CheckCircle2 } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import InnoPassTicket from './InnoPassTicket';
import './innoPass.css';

function SavedPassCard({ pass }) {
  const ticketRef = useRef(null);
  const [status, setStatus] = useState('');

  const capturePng = async () => {
    if (!ticketRef.current) throw new Error('Pass not ready.');
    return toPng(ticketRef.current, {
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor: '#ffffff'
    });
  };

  const handleDownloadPng = async () => {
    setStatus('Saving PNG...');
    try {
      const dataUrl = await capturePng();
      const link = document.createElement('a');
      link.download = `${pass.passId}-innopass.png`;
      link.href = dataUrl;
      link.click();
      setStatus('PNG downloaded.');
    } catch (err) {
      setStatus(err?.message || 'Could not export PNG.');
    }
  };

  const handleDownloadPdf = async () => {
    setStatus('Generating PDF...');
    try {
      const dataUrl = await capturePng();
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 36;
      const imgProps = pdf.getImageProperties(dataUrl);
      const ratio = imgProps.width / imgProps.height;

      let drawW = pageW - margin * 2;
      let drawH = drawW / ratio;
      if (drawH > pageH - margin * 2) {
        drawH = pageH - margin * 2;
        drawW = drawH * ratio;
      }
      pdf.addImage(dataUrl, 'PNG', (pageW - drawW) / 2, (pageH - drawH) / 2, drawW, drawH);
      pdf.save(`${pass.passId}-innopass.pdf`);
      setStatus('PDF downloaded.');
    } catch (err) {
      setStatus(err?.message || 'Could not export PDF.');
    }
  };

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 16,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 14
      }}
    >
      <div className="ip-print-target">
        <InnoPassTicket ref={ticketRef} pass={pass} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#047857' }}>
          <CheckCircle2 size={14} />
          <span>{status || `${pass.passId} · ${pass.status || 'REVIEW'}`}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="iw-btn-secondary" onClick={() => window.print()}>
            <Printer size={14} />
            <span>Print</span>
          </button>
          <button type="button" className="iw-btn-secondary" onClick={handleDownloadPdf}>
            <FileText size={14} />
            <span>PDF</span>
          </button>
          <button type="button" className="iw-btn-primary" onClick={handleDownloadPng}>
            <Download size={14} />
            <span>Download Pass</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AlphaUnitProfileModal({ passes = [], onClose, onAddNew }) {
  return (
    <div className="iw-modal-backdrop" onClick={onClose}>
      <div className="ip-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 980 }}>
        <div className="ip-modal-head">
          <div>
            <h3>Profile &middot; Pass</h3>
            <p>
              {passes.length === 0
                ? 'Your Alpha Unit InnoPasses will appear here after you join.'
                : `${passes.length} saved InnoPass${passes.length === 1 ? '' : 'es'} stored in your profile for offline venue check-in.`}
            </p>
          </div>
          <button type="button" className="ip-close-btn" onClick={onClose} aria-label="Close profile modal">
            <X size={16} />
          </button>
        </div>

        <div className="ip-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {passes.length === 0 ? (
            <div
              style={{
                background: '#ffffff',
                border: '1px dashed #cbd5e1',
                borderRadius: 16,
                padding: '44px 24px',
                textAlign: 'center',
                color: '#64748b'
              }}
            >
              <Ticket size={32} style={{ margin: '0 auto 10px', opacity: 0.55 }} />
              <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>No Passes Yet</div>
              <div style={{ fontSize: 13, marginBottom: 16 }}>
                Register as an Alpha Unit coordinator to generate and store your InnoPass here.
              </div>
              {onAddNew && (
                <button type="button" className="iw-btn-primary" onClick={onAddNew}>
                  <Plus size={14} />
                  <span>Join Alpha Unit</span>
                </button>
              )}
            </div>
          ) : (
            passes.map((p) => <SavedPassCard key={`${p.regNo}_${p.passId}`} pass={p} />)
          )}

          {passes.length > 0 && onAddNew && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="iw-btn-secondary" onClick={onAddNew}>
                <Plus size={14} />
                <span>Add / Update Pass</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
