/**
 * Admin Sub-Module 2: Segregation History & Audit Trail
 * Matches exact UI from Screenshot (media_1793273697872_e5c99bac.png):
 * - Search bar: [ Search event name / venue ]
 * - Date Range: [ dd-mm-yyyy ] to [ dd-mm-yyyy ]
 * - Dropdown: [ Newest First ▾ ]
 * - Button: [ Clear ] (gray button)
 * - Subtitle: Showing 1–X of X records
 * - Table Columns:
 *   # | Event Date(s) | Events Segregated | Faculty Coordinator (School | Phone) | Count | Segregated On | Download | Action
 * - Bottom Pagination: Square purple button [ 1 ]
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Trash2, RefreshCw, Package } from 'lucide-react';
import { getSegregationHistory, getSegregationHistorySync, subscribeToSegregationHistory, deleteSegregationHistory } from '../../services/dataService';
import { getZipFromIndexedDB, getZipFromCloud, generateFallbackZip } from '../../services/zipStorageService';

// Format YYYY-MM-DD or comma-separated list of YYYY-MM-DD to DD-MM-YYYY
function formatDateDDMMYYYY(dateStr) {
  if (!dateStr) return '';
  return dateStr.split(',').map(tok => {
    const s = tok.trim();
    if (/^\d{2}-\d{2}-\d{4}$/.test(s)) return s;
    const parts = s.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return s;
  }).join(', ');
}

// Format ISO string to DD-MM-YYYY hh:mm A
function formatTimestamp(isoStr) {
  if (!isoStr) return '';
  if (/^\d{2}-\d{2}-\d{4}/.test(isoStr)) return isoStr;
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hoursStr = String(hours).padStart(2, '0');
  return `${day}-${month}-${year} ${hoursStr}:${minutes} ${ampm}`;
}

export default function SegregationHistory() {
  const [historyList, setHistoryList] = useState(() => {
    try {
      return getSegregationHistorySync();
    } catch {
      return [];
    }
  });
  const [isLoading, setIsLoading] = useState(false);

  // Filters matching screenshot
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState('newest'); // newest, oldest

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);

  // Deletion candidate & download loading state
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);

  const loadHistory = async () => {
    setIsLoading(true);
    try {
      const list = await getSegregationHistory();
      setHistoryList(list);
    } catch (err) {
      console.error('Failed to load history:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = () => {
    loadHistory();
  };

  useEffect(() => {
    setIsLoading(true);
    const unsubscribe = subscribeToSegregationHistory((list) => {
      setHistoryList(list);
      setIsLoading(false);
    });
    // Also run direct query on mount so history loads even if Firestore WebChannel lags
    getSegregationHistory()
      .then((list) => {
        if (Array.isArray(list)) setHistoryList(list);
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const handleClear = () => {
    setSearchQuery('');
    setFromDate('');
    setToDate('');
    setSortBy('newest');
  };

  const filteredHistory = useMemo(() => {
    let result = [...historyList];

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(item => {
        const eventsMatch = item.eventsSegregated?.toLowerCase().includes(q);
        const coordMatch = item.coordinatorFormatted?.toLowerCase().includes(q);
        const zipMatch = item.zipName?.toLowerCase().includes(q);
        const titleMatch = item.runTitle?.toLowerCase().includes(q);
        return eventsMatch || coordMatch || zipMatch || titleMatch;
      });
    }

    // Date range filter: checks eventDates, timestamp, and segregatedOn
    if (fromDate || toDate) {
      const fromD = fromDate ? new Date(fromDate) : null;
      if (fromD) fromD.setHours(0, 0, 0, 0);

      const toD = toDate ? new Date(toDate) : null;
      if (toD) toD.setHours(23, 59, 59, 999);

      result = result.filter(item => {
        const datesToCheck = [];

        // 1. Check timestamp
        if (item.timestamp) {
          const t = new Date(item.timestamp);
          if (!isNaN(t.getTime())) datesToCheck.push(t);
        }

        // 2. Check segregatedOn (DD-MM-YYYY HH:MM AM/PM)
        if (item.segregatedOn) {
          const parts = String(item.segregatedOn).trim().split(' ')[0].split('-');
          if (parts.length === 3) {
            const parsed = new Date(`${parts[2]}-${parts[1]}-${parts[0]}`);
            if (!isNaN(parsed.getTime())) datesToCheck.push(parsed);
          }
        }

        // 3. Check eventDates (e.g., "2026-07-16" or "16-07-2026, 17-07-2026")
        if (item.eventDates) {
          const rawTokens = String(item.eventDates).split(/[,|\s]+/);
          rawTokens.forEach(tok => {
            if (/^\d{2}-\d{2}-\d{4}$/.test(tok)) {
              const [d, m, y] = tok.split('-');
              const p = new Date(`${y}-${m}-${d}`);
              if (!isNaN(p.getTime())) datesToCheck.push(p);
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(tok)) {
              const p = new Date(tok);
              if (!isNaN(p.getTime())) datesToCheck.push(p);
            }
          });
        }

        if (datesToCheck.length === 0) return true;

        return datesToCheck.some(d => {
          const afterFrom = !fromD || d >= fromD;
          const beforeTo = !toD || d <= toD;
          return afterFrom && beforeTo;
        });
      });
    }

    // Sorting (numeric timestamp comparison ensures reliable newest-first order)
    result.sort((a, b) => {
      const getMs = (item) => {
        if (item.timestamp) {
          const t = new Date(item.timestamp).getTime();
          if (!isNaN(t)) return t;
        }
        if (item.segregatedOn) {
          const parts = String(item.segregatedOn).trim().split(' ')[0].split('-');
          if (parts.length === 3) {
            const t = new Date(`${parts[2]}-${parts[1]}-${parts[0]}`).getTime();
            if (!isNaN(t)) return t;
          }
        }
        return 0;
      };

      const timeA = getMs(a);
      const timeB = getMs(b);
      if (sortBy === 'newest') return timeB - timeA;
      if (sortBy === 'oldest') return timeA - timeB;
      return 0;
    });

    return result;
  }, [historyList, searchQuery, fromDate, toDate, sortBy]);

  const handleDeleteConfirm = async () => {
    if (!deleteCandidate) return;
    try {
      await deleteSegregationHistory(deleteCandidate.id);
      setHistoryList(prev => prev.filter(h => h.id !== deleteCandidate.id));
      setDeleteCandidate(null);
    } catch (err) {
      console.error('Failed to delete history record:', err);
    }
  };

  const handleDownloadZip = async (item) => {
    const filename = item.zipName || 'all_schools.zip';
    setDownloadingId(item.id);
    const triggerZipSave = (blob) => {
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(url), 2000);
    };

    try {
      // 1. Check in-memory downloadUrl
      if (item.downloadUrl) {
        try {
          const res = await fetch(item.downloadUrl);
          if (res.ok) {
            triggerZipSave(await res.blob());
            return;
          }
        } catch (e) {
          console.warn('downloadUrl expired, trying IndexedDB / Cloud Firestore:', e);
        }
      }

      // 2. Check persistent browser IndexedDB cache
      try {
        const dbBlob = await getZipFromIndexedDB(item.id);
        if (dbBlob) {
          triggerZipSave(dbBlob);
          return;
        }
      } catch (e) {
        console.warn('IndexedDB lookup warning:', e);
      }

      // 3. Check Cloud Firestore (`segregation_zips` — persists across all devices & sessions)
      try {
        const cloudBlob = await getZipFromCloud(item.id);
        if (cloudBlob) {
          triggerZipSave(cloudBlob);
          return;
        }
      } catch (e) {
        console.warn('Cloud Firestore ZIP lookup warning:', e);
      }

      // 4. Fallback: dynamically reconstruct a ZIP from saved school blocks
      const fallbackBlob = await generateFallbackZip(item);
      triggerZipSave(fallbackBlob);
    } catch (genErr) {
      console.error('Failed to download or generate ZIP:', genErr);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="exact-admin-history-tab">
      {/* Exact Filter Row from Screenshot */}
      <div className="exact-admin-filter-bar">
        {/* Search input */}
        <input
          type="text"
          className="exact-admin-input search-input"
          placeholder="Search event name / venue"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        {/* Date range pickers */}
        <div className="exact-admin-date-range">
          <input
            type="date"
            className="exact-admin-input date-input"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <span className="exact-to-sep">to</span>
          <input
            type="date"
            className="exact-admin-input date-input"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>

        {/* Sort dropdown */}
        <select
          className="exact-admin-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
        </select>

        {/* Refresh button */}
        <button
          type="button"
          className="exact-btn-clear"
          onClick={handleRefresh}
          title="Reload latest records from Cloud Firestore"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <RefreshCw size={13} className={isLoading ? 'spinning-icon' : ''} />
          <span>{isLoading ? 'Syncing...' : 'Refresh'}</span>
        </button>

        {/* Clear button */}
        <button
          type="button"
          className="exact-btn-clear"
          onClick={handleClear}
        >
          Clear
        </button>
      </div>

      {/* Subtitle counter matching Screenshot: Showing 1–1 of 1 records */}
      <div className="exact-showing-count">
        Showing {filteredHistory.length > 0 ? `1–${filteredHistory.length}` : '0'} of {filteredHistory.length} records
      </div>

      {/* History Table */}
      <div className="exact-table-responsive">
        <table className="exact-admin-table">
          <thead>
            <tr>
              <th style={{ width: '36px' }}>#</th>
              <th>Event Date(s)</th>
              <th>Events Segregated</th>
              <th>Faculty Coordinator (School | Phone)</th>
              <th style={{ width: '60px' }}>Count</th>
              <th>Segregated On</th>
              <th>Download</th>
              <th style={{ width: '90px' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredHistory.length > 0 ? (
              filteredHistory.map((item, idx) => {
                const eventDatesDisplay = formatDateDDMMYYYY(item.eventDates || item.dateRange);
                const segregatedOnDisplay = item.segregatedOn || formatTimestamp(item.timestamp);
                const zipFileName = item.zipName || 'all_schools.zip';

                // Format events segregated with bullet points if multiline
                const eventsText = item.eventsSegregated || item.runTitle || '• Attendance Segregation';
                const eventLines = eventsText.split('\n');

                return (
                  <tr key={item.id || idx}>
                    <td className="cell-row-num">{idx + 1}</td>
                    <td className="cell-event-date">{eventDatesDisplay}</td>
                    <td className="cell-events-segregated">
                      {eventLines.map((line, lIdx) => (
                        <div key={lIdx} className="events-segregated-bullet-line">
                          {line.startsWith('•') ? line : `• ${line}`}
                        </div>
                      ))}
                    </td>
                    <td className="cell-coord-school">
                      {item.coordinatorFormatted || 'Faculty Admin (VIT)'}
                    </td>
                    <td className="cell-count text-center">
                      {item.count || 1}
                    </td>
                    <td className="cell-segregated-on">
                      {segregatedOnDisplay}
                    </td>
                    <td className="cell-download-zip">
                      <button
                        type="button"
                        className="exact-zip-link-btn"
                        disabled={downloadingId === item.id}
                        onClick={() => handleDownloadZip(item)}
                        title={item.hasCloudZip ? 'Download persisted ZIP from Firebase Cloud' : 'Download ZIP Archive'}
                      >
                        <Package size={15} style={{ flexShrink: 0 }} />
                        <span className="zip-text-underline">
                          {downloadingId === item.id ? 'Downloading...' : zipFileName}
                        </span>
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="exact-btn-delete-red"
                        onClick={() => setDeleteCandidate(item)}
                        title="Delete Record"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="8" className="exact-table-empty">
                  {isLoading ? 'Loading records...' : 'No segregation records found.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination at bottom: square button [ 1 ] matching Screenshot */}
      <div className="exact-admin-pagination-row">
        <button
          type="button"
          className="exact-page-square-btn"
          onClick={() => setCurrentPage(1)}
        >
          1
        </button>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteCandidate && (
        <div className="modal-backdrop">
          <div className="modal-card modal-card-small">
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: '#b91c1c' }}>Confirm Record Deletion</h3>
              <p className="modal-desc" style={{ marginTop: '8px' }}>
                Are you sure you want to delete the audit record for <strong>{deleteCandidate.zipName || 'this run'}</strong>?
              </p>
            </div>
            <div className="modal-footer-dual" style={{ marginTop: '20px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="exact-btn-clear"
                onClick={() => setDeleteCandidate(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="exact-btn-delete-red"
                style={{ padding: '8px 18px', fontSize: '13px' }}
                onClick={handleDeleteConfirm}
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
