/**
 * Live 5,000+ Student Portal (Admin / Authorized Leads)
 * - Fast paginated + filtered directory supporting 5,000+ VIT students
 * - Bulk Excel/CSV import in chunked API batches
 * - View per-student profile + involvement timeline (registered events, scans, timestamps, scanned_by coordinator)
 * - Direct authenticated .xlsx export with filters
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Users,
  Search,
  Download,
  Upload,
  Eye,
  X,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Calendar,
  RefreshCw
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedExcelExport } from '../../services/apiClient';
import { getEvents } from '../../services/dataService';

export default function LiveStudentPortal() {
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({
    totalDirectoryStudents: 0,
    totalCheckedInStudents: 0,
    totalCheckIns: 0,
    unlistedScansCount: 0,
    activeEventsCount: 0
  });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 50,
    total: 0,
    totalPages: 1
  });

  const [eventsList, setEventsList] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [banner, setBanner] = useState(null);

  // Student Involvement Modal state
  const [detailData, setDetailData] = useState(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const importFileRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    getEvents()
      .then((list) => setEventsList(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  const loadDirectory = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '50',
        status: statusFilter,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(selectedEventId ? { eventId: selectedEventId } : {})
      });
      const res = await apiRequest(`/api/students/live?${qs.toString()}`);
      setRows(Array.isArray(res?.rows) ? res.rows : []);
      if (res?.pagination) setPagination(res.pagination);
      if (res?.summary) setSummary(res.summary);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load Live Student Portal.' });
    } finally {
      setIsLoading(false);
    }
  }, [page, statusFilter, debouncedSearch, selectedEventId]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const handleBulkImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setBanner(null);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      const mapped = [];
      for (const r of rawRows) {
        const regNo = String(
          r['Reg No'] || r['Reg. No'] || r['Registration Number'] || r.reg_no || r.regNo || r['REG NO'] || ''
        ).trim().toUpperCase();
        if (!regNo || regNo.length < 4) continue;
        mapped.push({
          reg_no: regNo,
          name: String(r.Name || r['Student Name'] || r.name || 'VIT Student').trim(),
          email: String(r.Email || r['Email ID'] || r['VIT Email'] || r.email || '').trim().toLowerCase(),
          school: String(r.School || r.school || '').trim(),
          department: String(r.Department || r.Branch || r.department || '').trim(),
          batch: String(r.Batch || r.batch || '').trim()
        });
      }

      if (mapped.length === 0) {
        throw new Error('No valid student rows found. Ensure column headers include Reg No / Registration Number and Name.');
      }

      // Send in chunks of 1,000 students cleanly
      let totalImported = 0;
      for (let i = 0; i < mapped.length; i += 1000) {
        const chunk = mapped.slice(i, i + 1000);
        const res = await apiRequest('/api/students/import', {
          method: 'POST',
          body: { students: chunk }
        });
        totalImported += res?.importedCount || chunk.length;
      }

      setBanner({
        type: 'success',
        text: `Imported ${totalImported} student(s) into the live student directory.`
      });
      await loadDirectory();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Import failed.' });
    } finally {
      setIsImporting(false);
    }
  };

  const handleOpenInvolvement = async (regNo) => {
    setIsLoadingDetail(true);
    setDetailData({ profile: { reg_no: regNo }, registeredEvents: [], checkIns: [] });
    try {
      const res = await apiRequest(`/api/students/${encodeURIComponent(regNo)}/involvement`);
      setDetailData(res);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load involvement details.' });
      setDetailData(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      await downloadAuthenticatedExcelExport({
        ...(selectedEventId ? { eventId: selectedEventId } : {})
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Excel export failed.' });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="live-student-portal-wrap">
      {banner && (
        <div className={`roster-feedback-banner type-${banner.type}`} style={{ marginBottom: 14 }}>
          <span>{banner.text}</span>
          <button type="button" className="btn-close-banner" onClick={() => setBanner(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Live Metrics Strip */}
      <div className="breakdown-4cards-grid" style={{ marginBottom: 16 }}>
        <div className="breakdown-stat-card" style={{ cursor: 'default' }}>
          <span className="breakdown-card-label">Directory Students</span>
          <span className="breakdown-card-num">{summary.totalDirectoryStudents.toLocaleString()}</span>
        </div>
        <div className="breakdown-stat-card card-green" style={{ cursor: 'default' }}>
          <span className="breakdown-card-label">Checked-In Students</span>
          <span className="breakdown-card-num">{summary.totalCheckedInStudents.toLocaleString()}</span>
        </div>
        <div className="breakdown-stat-card card-blue" style={{ cursor: 'default' }}>
          <span className="breakdown-card-label">Total Event Check-Ins</span>
          <span className="breakdown-card-num">{summary.totalCheckIns.toLocaleString()}</span>
        </div>
        <div className="breakdown-stat-card card-amber" style={{ cursor: 'default' }}>
          <span className="breakdown-card-label">Unlisted / Onspot Scans</span>
          <span className="breakdown-card-num">{summary.unlistedScansCount.toLocaleString()}</span>
        </div>
      </div>

      {/* Controls & Bulk Import / Export Row */}
      <div className="exact-admin-filter-bar" style={{ gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="search-input-pill-box" style={{ flex: '1 1 250px' }}>
          <Search size={14} className="search-icon-gray" />
          <input
            type="text"
            className="search-input-clean"
            style={{ width: '100%' }}
            placeholder="Search reg_no, name, email, school, dept, batch..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {searchInput && (
            <button type="button" className="btn-clear-search" onClick={() => setSearchInput('')}>
              <X size={14} />
            </button>
          )}
        </div>

        <select
          className="exact-admin-select"
          value={selectedEventId}
          onChange={(e) => {
            setSelectedEventId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Events</option>
          {eventsList.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.eventName}</option>
          ))}
        </select>

        <select
          className="exact-admin-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All Statuses</option>
          <option value="checked_in">Checked In</option>
          <option value="registered_only">Registered — Not Checked In</option>
          <option value="unlisted">Unlisted / Unknown Scans</option>
        </select>

        <input
          ref={importFileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          style={{ display: 'none' }}
          onChange={handleBulkImportFile}
        />
        <button
          type="button"
          className="btn-admin-roster-mini"
          disabled={isImporting}
          onClick={() => importFileRef.current?.click()}
        >
          <Upload size={13} />
          <span>{isImporting ? 'Importing...' : 'Import 5,000+ Students'}</span>
        </button>

        <button
          type="button"
          className="btn-upload-roster-purple"
          disabled={isExporting}
          onClick={handleExportExcel}
        >
          <Download size={13} />
          <span>{isExporting ? 'Exporting...' : 'Export Attendance .xlsx'}</span>
        </button>

        <button
          type="button"
          className="btn-refresh-table"
          onClick={loadDirectory}
          title="Refresh live student portal"
        >
          <RefreshCw size={14} className={isLoading ? 'spinning-icon' : ''} />
        </button>
      </div>

      {/* Results Info */}
      <div className="exact-showing-count">
        Showing page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString()} matching student records)
      </div>

      {/* Paginated 5,000+ Table */}
      <div className="exact-table-responsive">
        <table className="exact-admin-table">
          <thead>
            <tr>
              <th>Reg. No</th>
              <th>Name & Email</th>
              <th>School / Dept</th>
              <th>Batch</th>
              <th>Events Attended</th>
              <th>Last Check-In & Coordinator</th>
              <th style={{ textAlign: 'center' }}>Involvement</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="exact-table-empty">Loading live student directory...</td>
              </tr>
            ) : rows.length > 0 ? (
              rows.map((stu) => (
                <tr key={stu.reg_no}>
                  <td>
                    <span className="reg-badge-purple">{stu.reg_no}</span>
                    {stu.is_unlisted_only && (
                      <div style={{ marginTop: 4 }}>
                        <span className="breakdown-status-badge st-absent">Unlisted ID</span>
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, color: '#111827' }}>{stu.name}</div>
                    <div style={{ fontSize: 12, color: '#6b7280' }}>{stu.email || '—'}</div>
                  </td>
                  <td>
                    <span style={{ fontWeight: 600, color: '#190059' }}>{stu.school}</span>
                    {stu.department ? ` / ${stu.department}` : ''}
                  </td>
                  <td>{stu.batch || '—'}</td>
                  <td>
                    <span className={`breakdown-status-badge ${stu.attendedEventsCount > 0 ? 'st-attended' : 'st-absent'}`}>
                      {stu.attendedEventsCount} Attended
                    </span>
                    {stu.registeredEventsCount > 0 && (
                      <div style={{ fontSize: 11.5, color: '#6b7280', marginTop: 3 }}>
                        {stu.registeredEventsCount} Registered
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    {stu.latestCheckInAt ? (
                      <>
                        <div style={{ fontWeight: 600, color: '#111827' }}>{stu.latestEventName}</div>
                        <div style={{ color: '#6b7280' }}>
                          By: {stu.latestScannedBy || 'Coordinator'}
                        </div>
                      </>
                    ) : (
                      <span style={{ color: '#9ca3af' }}>No scans yet</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="btn-admin-breakdown"
                      onClick={() => handleOpenInvolvement(stu.reg_no)}
                    >
                      <Eye size={13} />
                      <span>Details</span>
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7} className="exact-table-empty">
                  No students match current filters. Use "Import 5,000+ Students" to upload your master sheet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {pagination.totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 12.5, color: '#6b7280' }}>
            Page {pagination.page} of {pagination.totalPages} • Total {pagination.total.toLocaleString()}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn-cancel-modal"
              disabled={pagination.page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={14} style={{ verticalAlign: 'middle' }} /> Prev
            </button>
            <button
              type="button"
              className="btn-cancel-modal"
              disabled={pagination.page >= pagination.totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            >
              Next <ChevronRight size={14} style={{ verticalAlign: 'middle' }} />
            </button>
          </div>
        </div>
      )}

      {/* Student Involvement Modal */}
      {detailData && (
        <div className="manual-entry-modal-backdrop" onClick={() => setDetailData(null)}>
          <div
            className="manual-entry-modal-content breakdown-modal-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="manual-modal-header">
              <div className="modal-title-left">
                <Users size={20} className="modal-icon-purple" />
                <div>
                  <h4 className="modal-title-text">
                    {detailData.profile?.name || detailData.profile?.reg_no}
                  </h4>
                  <p className="roster-modal-event-sub">
                    {detailData.profile?.reg_no} • {detailData.profile?.email || 'No email'} • {detailData.profile?.school || 'VIT'} {detailData.profile?.department ? `/ ${detailData.profile.department}` : ''} {detailData.profile?.batch ? `• Batch ${detailData.profile.batch}` : ''}
                  </p>
                </div>
              </div>
              <button type="button" className="btn-close-modal" onClick={() => setDetailData(null)}>
                <X size={18} />
              </button>
            </div>

            {isLoadingDetail ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#6b7280' }}>Loading involvement timeline...</div>
            ) : (
              <div className="roster-modal-table-wrap" style={{ padding: 14 }}>
                <h5 style={{ fontSize: 13.5, fontWeight: 700, color: '#190059', marginBottom: 8 }}>
                  Checked-In Events ({detailData.checkIns?.length || 0})
                </h5>
                {detailData.checkIns?.length > 0 ? (
                  <table className="exact-admin-table roster-modal-table" style={{ marginBottom: 18 }}>
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Session</th>
                        <th>Timestamp</th>
                        <th>Status</th>
                        <th>Scanned By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailData.checkIns.map((ci) => (
                        <tr key={ci.id}>
                          <td style={{ fontWeight: 600 }}>{ci.event_name}</td>
                          <td>{ci.session}</td>
                          <td style={{ fontSize: 12 }}>
                            <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                            {ci.scanned_at ? new Date(ci.scanned_at).toLocaleString() : `${ci.attendanceDate} ${ci.attendanceTime}`}
                          </td>
                          <td>
                            <span className={`breakdown-status-badge ${ci.is_unknown_student ? 'st-absent' : 'st-attended'}`}>
                              {ci.status}
                            </span>
                          </td>
                          <td style={{ fontSize: 12 }}>
                            <strong>{ci.scanned_by?.name || 'Coordinator'}</strong>
                            <div style={{ color: '#6b7280' }}>
                              {ci.scanned_by?.reg_no || ci.scanned_by?.email}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p style={{ fontSize: 13, color: '#6b7280', marginBottom: 16 }}>
                    No check-in scans recorded yet for this student.
                  </p>
                )}

                <h5 style={{ fontSize: 13.5, fontWeight: 700, color: '#190059', marginBottom: 8 }}>
                  Registered Event Rosters ({detailData.registeredEvents?.length || 0})
                </h5>
                {detailData.registeredEvents?.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {detailData.registeredEvents.map((re) => (
                      <span key={re.event_id} className="saved-pill pill-roster">
                        <Calendar size={12} /> {re.event_name} ({re.date || 'Scheduled'})
                      </span>
                    ))}
                  </div>
                ) : (
                  <p style={{ fontSize: 13, color: '#6b7280' }}>
                    Not listed in any event-specific pre-registration Excel sheet.
                  </p>
                )}
              </div>
            )}

            <div className="roster-modal-footer">
              <span style={{ fontSize: 12, color: '#6b7280', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={14} color="#16a34a" /> Real-time Involvement View
              </span>
              <button type="button" className="btn-cancel-modal" onClick={() => setDetailData(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
