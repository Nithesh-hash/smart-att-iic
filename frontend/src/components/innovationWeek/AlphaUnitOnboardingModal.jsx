import React, { useRef, useState } from 'react';
import { X, Download, FileText, Printer, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import InnoPassTicket from './InnoPassTicket';
import {
  ALPHA_UNIT_DOMAINS,
  generateAndSaveInnoPass
} from '../../services/innoPassService';
import './innoPass.css';

export default function AlphaUnitOnboardingModal({ events = [], onClose }) {
  const ticketRef = useRef(null);
  const [step, setStep] = useState('form'); // 'form' | 'pass'
  const [form, setForm] = useState({
    name: '',
    email: '',
    regNo: '',
    domain: ALPHA_UNIT_DOMAINS[0],
    assignedEvent: ''
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [generatedPass, setGeneratedPass] = useState(null);
  const [exportStatus, setExportStatus] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFieldErrors({});
    setSubmitError('');
    setIsSubmitting(true);
    try {
      const record = await generateAndSaveInnoPass(form);
      setGeneratedPass(record);
      setStep('pass');
    } catch (err) {
      if (err?.fieldErrors) setFieldErrors(err.fieldErrors);
      setSubmitError(err?.message || 'Failed to generate InnoPass.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const captureTicketPng = async () => {
    if (!ticketRef.current) throw new Error('Pass preview is not ready.');
    return toPng(ticketRef.current, {
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor: '#ffffff'
    });
  };

  const handleSavePng = async () => {
    if (!generatedPass) return;
    setExportStatus('Saving PNG...');
    try {
      const dataUrl = await captureTicketPng();
      const link = document.createElement('a');
      link.download = `${generatedPass.passId}-innopass.png`;
      link.href = dataUrl;
      link.click();
      setExportStatus('PNG saved to device.');
    } catch (err) {
      setExportStatus(err?.message || 'Could not export PNG.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!generatedPass) return;
    setExportStatus('Generating PDF...');
    try {
      const dataUrl = await captureTicketPng();
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'a4'
      });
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
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      pdf.addImage(dataUrl, 'PNG', x, y, drawW, drawH);
      pdf.save(`${generatedPass.passId}-innopass.pdf`);
      setExportStatus('PDF downloaded.');
    } catch (err) {
      setExportStatus(err?.message || 'Could not export PDF.');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="iw-modal-backdrop" onClick={onClose}>
      <div className="ip-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="ip-modal-head">
          <div>
            <h3>
              {step === 'form' ? 'Join Alpha Unit · Coordinator Onboarding' : 'Your Official InnoPass'}
            </h3>
            <p>
              {step === 'form'
                ? 'Fill in your VIT student details to generate your unique Innovation Week 2027 coordinator pass.'
                : `Pass ID ${generatedPass?.passId} saved locally for offline venue access.`}
            </p>
          </div>
          <button type="button" className="ip-close-btn" onClick={onClose} aria-label="Close onboarding modal">
            <X size={16} />
          </button>
        </div>

        <div className="ip-modal-body">
          {step === 'form' ? (
            <form onSubmit={handleSubmit}>
              {submitError && (
                <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 13 }}>
                  {submitError}
                </div>
              )}

              <div className="ip-form-grid">
                <div className="ip-form-field">
                  <label htmlFor="au-name">Full Name *</label>
                  <input
                    id="au-name"
                    type="text"
                    className="ip-form-input"
                    placeholder="e.g. NITHESH KUMAR T"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    required
                  />
                  {fieldErrors.name && <span className="ip-field-error">{fieldErrors.name}</span>}
                </div>

                <div className="ip-form-field">
                  <label htmlFor="au-reg">Register Number *</label>
                  <input
                    id="au-reg"
                    type="text"
                    className="ip-form-input"
                    placeholder="24MIS0319"
                    value={form.regNo}
                    onChange={(e) => setForm((p) => ({ ...p, regNo: e.target.value.toUpperCase() }))}
                    required
                  />
                  {fieldErrors.regNo && <span className="ip-field-error">{fieldErrors.regNo}</span>}
                </div>

                <div className="ip-form-field">
                  <label htmlFor="au-email">VIT Student Email *</label>
                  <input
                    id="au-email"
                    type="email"
                    className="ip-form-input"
                    placeholder="name@vitstudent.ac.in"
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    required
                  />
                  {fieldErrors.email && <span className="ip-field-error">{fieldErrors.email}</span>}
                </div>

                <div className="ip-form-field">
                  <label htmlFor="au-domain">Domain / Department *</label>
                  <select
                    id="au-domain"
                    className="ip-form-input"
                    value={form.domain}
                    onChange={(e) => setForm((p) => ({ ...p, domain: e.target.value }))}
                    required
                  >
                    {ALPHA_UNIT_DOMAINS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                  {fieldErrors.domain && <span className="ip-field-error">{fieldErrors.domain}</span>}
                </div>

                <div className="ip-form-field full-span">
                  <label htmlFor="au-event">Assigned Role / Event (Optional)</label>
                  <select
                    id="au-event"
                    className="ip-form-input"
                    value={form.assignedEvent}
                    onChange={(e) => setForm((p) => ({ ...p, assignedEvent: e.target.value }))}
                  >
                    <option value="">Default — INNOVATION WEEK 27</option>
                    {(events || []).map((ev) => (
                      <option key={ev.id} value={ev.name}>{ev.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="iw-btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="iw-btn-primary" disabled={isSubmitting}>
                  <span>{isSubmitting ? 'Generating Pass...' : 'Generate Unique InnoPass →'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div>
              <div className="ip-print-target">
                <InnoPassTicket ref={ticketRef} pass={generatedPass} />
              </div>

              <div className="ip-export-bar">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#047857' }}>
                  <CheckCircle2 size={15} />
                  <span>{exportStatus || 'Pass ready — save or print for venue check-in.'}</span>
                </div>

                <div className="ip-export-group">
                  <button
                    type="button"
                    className="iw-btn-secondary"
                    onClick={() => {
                      setExportStatus('');
                      setStep('form');
                    }}
                  >
                    <ArrowLeft size={14} />
                    <span>Edit Details</span>
                  </button>
                  <button type="button" className="iw-btn-secondary" onClick={handlePrint}>
                    <Printer size={14} />
                    <span>Print Pass</span>
                  </button>
                  <button type="button" className="iw-btn-secondary" onClick={handleDownloadPdf}>
                    <FileText size={14} />
                    <span>Download PDF Pass</span>
                  </button>
                  <button type="button" className="iw-btn-primary" onClick={handleSavePng}>
                    <Download size={14} />
                    <span>Save to Device (PNG)</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
