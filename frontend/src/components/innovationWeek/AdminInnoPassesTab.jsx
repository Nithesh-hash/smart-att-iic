import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, Ticket, Eye, X, Download, Printer, FileText } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import InnoPassTicket from './InnoPassTicket';
import { fetchAllInnoPassesForAdmin } from '../../services/innoPassService';
import './innoPass.css';

export default function AdminInnoPassesTab() {
  const [passes, setPasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [queryText, setQueryText] = useState('');
  const [selectedPass, setSelectedPass] = useState(null);
  const [exportMsg, setExportMsg] = useState('');
  const ticketRef = useRef(null);

  const loadPasses = async () => {
    setLoading(true);
    try {
      const list = await fetchAllInnoPassesForAdmin();
      setPasses(Array.isArray(list) ? list : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPasses();
    const onUpdated = () => loadPasses();
    window.addEventListener('iw2027_innopass_updated', onUpdated);
    return () => window.removeEventListener('iw2027_innopass_updated', onUpdated);
  }, []);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return passes;
    return passes.filter((p) =>
      [p.passId, p.coordinatorName, p.regNo, p.email, p.domain, p.assignedEvent, p.status]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [passes, queryText]);

  const handleDownloadPng = async () => {
    if (!ticketRef.current || !selectedPass) return;
    setExportMsg('Downloading PNG...');
    try {
      const dataUrl = await toPng(ticketRef.current, { pixelRatio: 2, cacheBust: true, backgroundColor: '#ffffff' });
      const link = document.createElement('a');
      link.download = `${selectedPass.passId}-innopass.png`;
      link.href = dataUrl;
      link.click();
      setExportMsg('PNG downloaded.');
    } catch (err) {
      setExportMsg(err?.message || 'Export failed.');
    }
  };

  const handleDownloadPdf = async () => {
    if (!ticketRef.current || !selectedPass) return;
    setExportMsg('Generating PDF...');
    try {
      const dataUrl = await toPng(ticketRef.current, { pixelRatio: 2, cacheBust: true, backgroundColor: '#ffffff' });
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
      pdf.save(`${selectedPass.passId}-innopass.pdf`);
      setExportMsg('PDF downloaded.');
    } catch (err) {
      setExportMsg(err?.message || 'Export failed.');
    }
  };

  return (
    <div className="iw-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ticket size={18} color="#4f46e5" />
            <span>Alpha Unit InnoPasses ({passes.length})</span>
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
            All coordinator passes generated across Alpha Unit. Only the owner and admins can view a pass.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              className="iw-input"
              placeholder="Search name, reg no, domain, ID..."
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              style={{ paddingLeft: 32, width: 250, height: 36, fontSize: 13 }}
            />
          </div>
          <button type="button" className="iw-btn-secondary" onClick={loadPasses} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spinning-icon' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>
          Loading InnoPasses...
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13, background: '#f8fafc', borderRadius: 12, border: '1px dashed #cbd5e1' }}>
          {passes.length === 0 ? 'No InnoPasses have been generated yet.' : 'No passes match your search.'}
        </div>
      ) : (
        <div className="iw-table-wrap">
          <table className="iw-table">
            <thead>
              <tr>
                <th>Pass ID</th>
                <th>Coordinator</th>
                <th>Reg. No.</th>
                <th>Email</th>
                <th>Domain</th>
                <th>Event</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={`${p.regNo}_${p.passId}`}>
                  <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#1e1b4b' }}>{p.passId}</td>
                  <td style={{ fontWeight: 600 }}>{p.coordinatorName}</td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{p.regNo}</td>
                  <td style={{ fontSize: 12.5, color: '#475569' }}>{p.email}</td>
                  <td>{p.domain}</td>
                  <td>{p.assignedEvent || 'INNOVATION WEEK 2027'}</td>
                  <td>
                    <span className="iw-status-badge iw-status-upcoming">{p.status || 'REVIEW'}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="iw-btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 12 }}
                      onClick={() => {
                        setExportMsg('');
                        setSelectedPass(p);
                      }}
                    >
                      <Eye size={13} />
                      <span>View Pass</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedPass && (
        <div className="iw-modal-backdrop" onClick={() => setSelectedPass(null)}>
          <div className="ip-modal-card" style={{ maxWidth: 960 }} onClick={(e) => e.stopPropagation()}>
            <div className="ip-modal-head">
              <div>
                <h3>{selectedPass.coordinatorName} &middot; {selectedPass.passId}</h3>
                <p>{selectedPass.regNo} &middot; {selectedPass.email} &middot; {selectedPass.domain}</p>
              </div>
              <button type="button" className="ip-close-btn" onClick={() => setSelectedPass(null)} aria-label="Close pass preview">
                <X size={16} />
              </button>
            </div>
            <div className="ip-modal-body">
              <div className="ip-print-target">
                <InnoPassTicket ref={ticketRef} pass={selectedPass} />
              </div>
              <div className="ip-export-bar">
                <span style={{ fontSize: 12.5, fontWeight: 600, color: '#047857' }}>
                  {exportMsg || 'Admin view — full pass preview.'}
                </span>
                <div className="ip-export-group">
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
          </div>
        </div>
      )}
    </div>
  );
}
