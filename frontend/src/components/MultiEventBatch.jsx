/**
 * Exact Excel Segregation Component
 * Matches Screenshots (Images 5, 6, 7, 8) and Image 4 Results View:
 * - Step 1 — Select Date Range: [ dd-mm-yyyy ] to [ dd-mm-yyyy ] [ 🔍 Find Events ]
 * - Step 2 — Number of Events to Segregate: Dropdown (-- Select --, 1, 2, 3...)
 * - Green check banner: "☑ X event(s) found in range."
 * - Event 1, Event 2... cards:
 *   - "Select Event" dropdown: 🗓️ EventName (Date | Time | Venue)
 *   - "📄 Upload Attendance Excel" sub-card with clean single file input (no "+ Add File" button)
 * - Full-width "⚡ Segregate All Events" button (#190059)
 * - Output matching Screenshot Image 4 (media_1793275267159_924e18a2.jpg):
 *   - ✅ Segregation Completed Successfully
 *   - Segregation Summary Report with [ ⬇ Download Summary ] button
 *   - 📦 Download All Schools (ZIP): ⬇ all_schools_YYYY-MM-DD_HHMMSS.zip
 *   - 📁 Individual School Files (X): ⬇ SchoolName_YYYY-MM-DD.xlsx
 */

import React, { useState, useEffect, useMemo } from 'react';
import jsPDF from 'jspdf';
import {
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  FileText,
  Download,
  Package,
  FolderOpen,
  Zap,
  Search
} from 'lucide-react';
import { getEvents, getEventsSync, getSegregationHistory, addSegregationHistory, getSchoolMappings } from '../services/dataService';
import { computePendingRegisteredEvents } from '../services/attendanceProcessor';
import { processMultiEventBatch } from '../services/batchProcessor';
import { autoExtractAndStoreODRecords } from '../services/odExtractionEngine';
import { saveZipToIndexedDB, saveZipToCloud } from '../services/zipStorageService';

export default function MultiEventBatch() {
  // Step 1: Date Range Filter (Starts empty so browser shows placeholder dd-mm-yyyy)
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [allRegisteredEvents, setAllRegisteredEvents] = useState(() => {
    try {
      return getEventsSync();
    } catch {
      return [];
    }
  });
  const [matchingEvents, setMatchingEvents] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Step 2: Number of Events to Segregate
  const [numberOfEvents, setNumberOfEvents] = useState('');

  // Event slots data: { [slotIndex]: { eventId: string, files: [File] } }
  const [slotData, setSlotData] = useState({});

  // Processing state & Results (Image 4)
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [segregationResult, setSegregationResult] = useState(null);
  const [historyStatus, setHistoryStatus] = useState(null);
  const [segregationHistory, setSegregationHistory] = useState([]);

  const loadAllEvents = async () => {
    try {
      const [events, hist] = await Promise.all([
        getEvents(),
        getSegregationHistory().catch(() => [])
      ]);
      setAllRegisteredEvents(events);
      setSegregationHistory(hist);
    } catch (err) {
      console.warn('Failed to load events:', err);
    }
  };

  useEffect(() => {
    loadAllEvents();
    const handleEventsChanged = () => {
      setAllRegisteredEvents(getEventsSync());
      loadAllEvents();
    };
    const handleHistoryChanged = () => {
      getSegregationHistory().then(setSegregationHistory).catch(() => {});
    };
    window.addEventListener('smart_att_events_changed', handleEventsChanged);
    window.addEventListener('smart_att_history_changed', handleHistoryChanged);
    window.addEventListener('storage', handleEventsChanged);
    return () => {
      window.removeEventListener('smart_att_events_changed', handleEventsChanged);
      window.removeEventListener('smart_att_history_changed', handleHistoryChanged);
      window.removeEventListener('storage', handleEventsChanged);
    };
  }, []);

  const pendingInRange = useMemo(() => {
    if (!hasSearched || matchingEvents.length === 0) return [];
    const selectedIds = new Set(
      Object.values(slotData || {}).map((s) => s?.eventId).filter(Boolean)
    );
    const unsegregated = computePendingRegisteredEvents(matchingEvents, segregationHistory);
    return unsegregated.filter((ev) => !selectedIds.has(ev.id));
  }, [hasSearched, matchingEvents, slotData, segregationHistory]);

  const handleFindEvents = () => {
    setErrorMessage(null);
    setSegregationResult(null);
    setHasSearched(true);

    if (!allRegisteredEvents || allRegisteredEvents.length === 0) {
      setMatchingEvents([]);
      return;
    }

    // If both dates are empty, display all events
    if (!fromDate && !toDate) {
      setMatchingEvents(allRegisteredEvents);
      return;
    }

    const filtered = allRegisteredEvents.filter(ev => {
      if (!ev.days || ev.days.length === 0) return true;
      return ev.days.some(d => {
        if (!d.date) return true;
        if (fromDate && toDate) return d.date >= fromDate && d.date <= toDate;
        if (fromDate) return d.date >= fromDate;
        if (toDate) return d.date <= toDate;
        return true;
      });
    });

    setMatchingEvents(filtered);
    if (numberOfEvents && parseInt(numberOfEvents, 10) > filtered.length) {
      setNumberOfEvents('');
      setSlotData({});
    }
  };

  const handleSelectNumberOfEvents = (val) => {
    setNumberOfEvents(val);
    setSegregationResult(null);
    const count = parseInt(val, 10) || 0;

    const initialSlots = {};
    for (let i = 1; i <= count; i++) {
      initialSlots[i] = {
        eventId: slotData[i]?.eventId || '',
        files: slotData[i]?.files || []
      };
    }
    setSlotData(initialSlots);
  };

  const handleSelectEventForSlot = (slotIdx, eventId) => {
    setSlotData(prev => ({
      ...prev,
      [slotIdx]: {
        ...prev[slotIdx],
        eventId
      }
    }));
  };

  // Clean single file input handler (no "+ Add File" button)
  const handleFileInputChange = (slotIdx, fileList) => {
    if (!fileList || fileList.length === 0) return;
    const filesArray = Array.from(fileList);

    setSlotData(prev => ({
      ...prev,
      [slotIdx]: {
        ...(prev[slotIdx] || { eventId: '' }),
        files: filesArray
      }
    }));
  };

  const handleSegregateAll = async () => {
    setErrorMessage(null);
    setSegregationResult(null);

    const count = parseInt(numberOfEvents, 10) || 0;
    if (count === 0) {
      setErrorMessage('Please select the number of events to segregate.');
      return;
    }

    const compiledSlots = [];
    for (let i = 1; i <= count; i++) {
      const slot = slotData[i];
      if (!slot || !slot.eventId) {
        setErrorMessage(`Please select an event for Event ${i}.`);
        return;
      }

      const ev = allRegisteredEvents.find(e => e.id === slot.eventId) || matchingEvents.find(e => e.id === slot.eventId);
      if (!ev) {
        setErrorMessage(`Please select an event for Event ${i}.`);
        return;
      }

      const files = slot.files || [];
      if (files.length === 0) {
        setErrorMessage(`Please choose an attendance Excel file for Event ${i} (${ev.eventName}).`);
        return;
      }

      const dayUploads = {};
      if (ev.isMultiDay && ev.days && ev.days.length > 1) {
        ev.days.forEach((d, dIdx) => {
          dayUploads[d.dayIndex] = files[dIdx] ? [files[dIdx]] : [files[0]];
        });
      } else {
        dayUploads[1] = files;
      }

      compiledSlots.push({
        event: ev,
        dayUploads
      });
    }

    if (compiledSlots.length === 0) {
      setErrorMessage('Please select an event and upload an attendance Excel file.');
      return;
    }

    setIsProcessing(true);
    setHistoryStatus(null);

    try {
      const currentMappings = getSchoolMappings();
      const result = await processMultiEventBatch(compiledSlots, currentMappings);

      // 1. Record in Segregation History & Persist ZIP + Student OD records to Firebase
      let syncInfo = { cloudSynced: false, zipCloudSynced: false, odRecordsCreated: 0, error: null };
      try {
        const eventsNamesList = compiledSlots.map(s => {
          const firstDay = s.event?.days?.[0] || {};
          return `• ${s.event?.eventName || 'Event'} | ${firstDay.venue || 'Campus'} | ${firstDay.date || result.dateTag} (${firstDay.startTime || '9:00 AM'} - ${firstDay.endTime || '5:00 PM'})`;
        }).join('\n');

        const firstCoord = compiledSlots[0]?.event;
        const coordFormatted = firstCoord
          ? `${firstCoord.coordinatorName || 'Faculty'} (${firstCoord.school || 'SCOPE'}${firstCoord.phoneNumber ? ` | ${firstCoord.phoneNumber}` : ''})`
          : 'Faculty Admin (VIT-IST)';

        const zipBlobUrl = result?.blob ? window.URL.createObjectURL(result.blob) : null;

        const segregationRecord = await addSegregationHistory({
          eventDates: compiledSlots.map(s => s.event?.days?.[0]?.date).filter(Boolean).join(', ') || result.dateTag || new Date().toISOString().split('T')[0],
          eventsSegregated: eventsNamesList || '• Attendance Segregation',
          segregatedEventIds: compiledSlots.map(s => s.event?.id).filter(Boolean),
          coordinatorFormatted,
          count: compiledSlots.length || 1,
          zipName: result.zipName || `all_schools_${Date.now()}.zip`,
          downloadUrl: zipBlobUrl,
          hasCloudZip: true,
          totalStudents: Number(result.totalStudents) || 0,
          schoolsRepresented: Number(result.schoolsCount) || 0,
          schoolBreakdown: result.schoolBreakdown || {},
          studentsBySchool: result.studentsBySchool || {},
          allStudents: result.allStudents || [],
          filesCount: Number(result.totalFiles) || 1,
          timestamp: new Date().toISOString()
        });
        syncInfo.cloudSynced = Boolean(segregationRecord?.cloudSynced);
        if (segregationRecord?.cloudError) syncInfo.error = segregationRecord.cloudError;

        // Persist ZIP in both local IndexedDB AND Cloud Firestore (`segregation_zips`)
        if (segregationRecord?.id && result?.blob) {
          const [, cloudOk] = await Promise.all([
            saveZipToIndexedDB(segregationRecord.id, result.zipName, result.blob).catch(() => false),
            saveZipToCloud(segregationRecord.id, result.zipName, result.blob).catch(() => false)
          ]);
          syncInfo.zipCloudSynced = Boolean(cloudOk);
        }

        // ⚡ Automatic OD Extraction Engine for Student Portal
        try {
          const res = await autoExtractAndStoreODRecords({
            zipBlob: result?.blob,
            compiledSlots,
            segregationId: segregationRecord?.id || `seg_${Date.now()}`,
            zipName: result.zipName
          });
          if (res?.success) {
            syncInfo.odRecordsCreated = res.totalODRecordsCreated || 0;
          }
        } catch (err) {
          console.warn('OD extraction warning (non-blocking):', err);
        }
      } catch (histErr) {
        console.error('Failed to record segregation history:', histErr);
        syncInfo.error = histErr?.message || 'Failed to save record to Segregation History.';
      }

      setHistoryStatus(syncInfo);
      // 2. Set result to display Results View
      setSegregationResult(result);
    } catch (err) {
      console.error('Segregation error:', err);
      setErrorMessage(err.message || 'Segregation failed. Please verify spreadsheet columns.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Download ZIP
  const handleDownloadZip = () => {
    if (!segregationResult?.blob) return;
    const url = window.URL.createObjectURL(segregationResult.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = segregationResult.zipName;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  };

  // Download Individual School File
  const handleDownloadSchoolFile = (schoolFile) => {
    if (!schoolFile?.blob) return;
    const url = window.URL.createObjectURL(schoolFile.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = schoolFile.fileName;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  };

  // Download Summary PDF
  const handleDownloadSummary = () => {
    if (!segregationResult) return;

    try {
      const doc = new jsPDF();
      doc.setFont('helvetica');

      // Header Banner
      doc.setFillColor(25, 0, 89);
      doc.rect(0, 0, 210, 28, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text('SMART ATTENDANCE & EVENT MANAGEMENT PORTAL', 105, 12, { align: 'center' });

      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text('Institutional Segregation Summary Report', 105, 20, { align: 'center' });

      // Meta info
      doc.setTextColor(17, 24, 39);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text(`Generated on: ${new Date().toLocaleString()}`, 15, 38);
      doc.text(`Total Students Processed: ${segregationResult.totalStudents}`, 15, 45);
      doc.text(`Total Schools Segregated: ${segregationResult.schoolsCount}`, 15, 52);
      doc.text(`Total Spreadsheets Parsed: ${segregationResult.totalFiles}`, 15, 59);

      // School Breakdown Table
      doc.setDrawColor(216, 180, 254);
      doc.setFillColor(248, 246, 254);
      doc.rect(15, 68, 180, 8, 'FD');

      doc.setTextColor(25, 0, 89);
      doc.setFont('helvetica', 'bold');
      doc.text('#', 20, 73);
      doc.text('School / Department', 35, 73);
      doc.text('Generated File Name', 105, 73);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(31, 41, 55);
      let currentY = 82;

      segregationResult.schoolFiles?.forEach((sf, idx) => {
        doc.text(`${idx + 1}`, 20, currentY);
        doc.text(sf.schoolName, 35, currentY);
        doc.text(sf.fileName, 105, currentY);
        doc.line(15, currentY + 3, 195, currentY + 3);
        currentY += 8;

        if (currentY > 275) {
          doc.addPage();
          currentY = 20;
        }
      });

      doc.save(`Segregation_Summary_${segregationResult.dateTag}.pdf`);
    } catch (e) {
      // Fallback to text file download
      console.warn('PDF export fallback:', e);
      const blob = new Blob([segregationResult.summaryText], { type: 'text/plain;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Segregation_Summary_${segregationResult.dateTag}.txt`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    }
  };

  const countNum = parseInt(numberOfEvents, 10) || 0;

  return (
    <div className="exact-form-outer-card">
      <h2 className="exact-card-heading">Excel Segregation</h2>

      {errorMessage && (
        <div className="exact-alert-box exact-alert-error">
          {errorMessage}
        </div>
      )}

      {/* RESULTS VIEW (Matching Screenshot Image 4) */}
      {segregationResult && (
        <div className="exact-results-card">
          <div className="exact-results-header">
            <CheckCircle2 size={20} color="#16a34a" />
            <h3 className="results-heading-green">Segregation Completed Successfully</h3>
          </div>

          {/* Direct Link to Segregation History */}
          <div style={{
            backgroundColor: historyStatus?.cloudSynced === false && historyStatus?.error ? '#fffbeb' : '#f0fdf4',
            border: `1px solid ${historyStatus?.cloudSynced === false && historyStatus?.error ? '#fcd34d' : '#bbf7d0'}`,
            color: historyStatus?.cloudSynced === false && historyStatus?.error ? '#92400e' : '#166534',
            padding: '12px 16px',
            borderRadius: '8px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px'
          }}>
            <span style={{ fontSize: '13px', fontWeight: '500', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} color={historyStatus?.cloudSynced === false && historyStatus?.error ? '#d97706' : '#16a34a'} />
              <span>
                {historyStatus?.cloudSynced === false && historyStatus?.error
                  ? <>Saved locally only (Cloud sync warning: {historyStatus.error}).</>
                  : <>Audit record &amp; ZIP saved to <strong>Segregation History</strong> ({historyStatus?.odRecordsCreated || 0} Student OD records synced).</>}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.setItem('smart_att_admin_subtab', 'history');
                } catch (e) {}
                window.dispatchEvent(new CustomEvent('smart_att_navigate', { detail: 'admin' }));
                window.dispatchEvent(new CustomEvent('smart_att_admin_subtab', { detail: 'history' }));
                window.dispatchEvent(new CustomEvent('smart_att_history_changed'));
              }}
              style={{ background: '#190059', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <ArrowRight size={14} />
              <span>View in Segregation History</span>
            </button>
          </div>

          {/* Segregation Summary Report Banner */}
          <div className="exact-summary-report-box">
            <div className="summary-box-left">
              <FileText size={20} color="#190059" />
              <div className="summary-text-group">
                <h4 className="summary-box-title">Segregation Summary Report</h4>
                <p className="summary-box-sub">PDF summary of this segregation run</p>
              </div>
            </div>
            <button
              type="button"
              className="btn-download-summary-purple"
              onClick={handleDownloadSummary}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Download size={14} />
              <span>Download Summary</span>
            </button>
          </div>

          {/* Download All Schools (ZIP) */}
          <div className="exact-results-section mt-4">
            <div className="results-section-label">
              <Package size={16} color="#190059" />
              <strong>Download All Schools (ZIP):</strong>
            </div>
            <div className="results-link-row">
              <button
                type="button"
                className="exact-download-link-btn"
                onClick={handleDownloadZip}
              >
                <Download size={14} /> <span className="link-underlined">{segregationResult.zipName}</span>
              </button>
            </div>
          </div>

          {/* Individual School Files */}
          <div className="exact-results-section mt-4">
            <div className="results-section-label">
              <FolderOpen size={16} color="#190059" />
              <strong>Individual School Files ({segregationResult.schoolFiles?.length || 0})</strong>
            </div>
            <div className="individual-files-tree-list">
              {segregationResult.schoolFiles?.map((file, fIdx) => (
                <div key={fIdx} className="tree-file-item">
                  <button
                    type="button"
                    className="exact-download-link-btn"
                    onClick={() => handleDownloadSchoolFile(file)}
                  >
                    <Download size={14} /> <span className="link-underlined">{file.fileName}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Reset / Segregate More Button */}
          <div className="results-footer-action mt-6">
            <button
              type="button"
              className="exact-btn-reset-segregate"
              onClick={() => {
                setSegregationResult(null);
                setNumberOfEvents('');
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Zap size={15} />
              <span>Segregate Another Batch</span>
            </button>
          </div>
        </div>
      )}

      {/* FORM VIEW (Matching Images 5, 6, 7 & 8) */}
      {!segregationResult && (
        <>
          {/* Step 1 — Select Date Range */}
          <div className="exact-step-section">
            <h3 className="exact-step-title">Step 1 — Select Date Range</h3>
            <div className="exact-date-range-row">
              <input
                type="date"
                className="exact-date-picker"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
              <span className="exact-to-sep">to</span>
              <input
                type="date"
                className="exact-date-picker"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
              <button
                type="button"
                className="exact-btn-find-events"
                onClick={handleFindEvents}
              >
                <Search size={14} />
                <span>Find Events</span>
              </button>
            </div>
          </div>

          {/* Step 2 — Number of Events to Segregate */}
          {hasSearched && (
            <div className="exact-step-section mt-4">
              <h3 className="exact-step-title">Step 2 — Number of Events to Segregate</h3>
              <div className="exact-select-wrapper">
                <select
                  className="exact-select-dropdown"
                  value={numberOfEvents}
                  onChange={(e) => handleSelectNumberOfEvents(e.target.value)}
                >
                  <option value="">-- Select --</option>
                  {matchingEvents.length === 0 ? (
                    <option value="" disabled>0 events found in range</option>
                  ) : (
                    Array.from({ length: matchingEvents.length }, (_, i) => i + 1).map(num => (
                      <option key={num} value={String(num)}>
                        {num}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {countNum === 0 && (
                <div className="exact-events-found-banner">
                  <CheckCircle2 size={15} color="#16a34a" />
                  <span className="green-found-text">{matchingEvents.length} event(s) found in range.</span>
                </div>
              )}

              {pendingInRange.length > 0 && (
                <div
                  style={{
                    marginTop: '10px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#991b1b',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px'
                  }}
                >
                  <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <strong>Pending in selected range ({pendingInRange.length}):</strong>{' '}
                    {pendingInRange.map((ev) => `${ev.eventName} (${ev.days?.[0]?.date || 'TBD'})`).join(', ')}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Dynamic Event Slots (Clean UI - No "+ Add File" button) */}
          {hasSearched && countNum > 0 && (
            <div className="exact-slots-container mt-4">
              {Array.from({ length: countNum }).map((_, idx) => {
                const slotIdx = idx + 1;
                const currentSlot = slotData[slotIdx] || { eventId: '', files: [] };
                const chosenFiles = currentSlot.files || [];

                return (
                  <div key={slotIdx} className="exact-event-slot-card">
                    <h4 className="exact-event-slot-title">Event {slotIdx}</h4>

                    <div className="exact-slot-field-group">
                      <label className="exact-slot-field-label">Select Event</label>
                      <select
                        className="exact-slot-event-select"
                        value={currentSlot.eventId}
                        onChange={(e) => handleSelectEventForSlot(slotIdx, e.target.value)}
                      >
                        <option value="">-- Select Event --</option>
                        {matchingEvents.map(ev => {
                          const firstDay = ev.days?.[0] || {};
                          const optionLabel = ev.isMultiDay && ev.days?.length > 1
                            ? `${ev.eventName} (Multi-day: ${ev.days[0]?.date} – ${ev.days[ev.days.length - 1]?.date})`
                            : `${ev.eventName} (${firstDay.date || 'TBD'} | ${firstDay.startTime || '9:00 AM'} - ${firstDay.endTime || '1:00 PM'} | ${firstDay.venue || 'Campus'})`;

                          return (
                            <option key={ev.id} value={ev.id}>
                              {optionLabel}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {/* Upload Attendance Excel (Matching Image 3) */}
                    {currentSlot.eventId && (
                      <div className="exact-upload-subcard">
                        <div className="exact-upload-subcard-header">
                          <div className="upload-header-left">
                            <FileText size={15} color="#190059" />
                            <span className="upload-header-title">Upload Attendance Excel</span>
                          </div>
                          <button
                            type="button"
                            className="btn-add-file-slot"
                            onClick={() => document.getElementById(`slot-file-input-${slotIdx}`)?.click()}
                          >
                            + Add File
                          </button>
                        </div>

                        <div className="exact-file-input-box">
                          <input
                            id={`slot-file-input-${slotIdx}`}
                            type="file"
                            accept=".xlsx, .xls, .csv"
                            className="exact-native-file-input-hidden"
                            onChange={(e) => handleFileInputChange(slotIdx, e.target.files)}
                          />
                          <button
                            type="button"
                            className="btn-choose-file-native"
                            onClick={() => document.getElementById(`slot-file-input-${slotIdx}`)?.click()}
                          >
                            Choose file
                          </button>
                          <span className="chosen-file-display-name">
                            {chosenFiles.length > 0 ? chosenFiles[0].name : 'No file chosen'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Bottom Segregate All Events Button */}
              {errorMessage && (
                <div className="exact-alert-box exact-alert-error" style={{ marginBottom: '14px' }}>
                  {errorMessage}
                </div>
              )}

              <div className="exact-segregate-btn-wrapper">
                <button
                  type="button"
                  className="exact-btn-segregate-all"
                  onClick={handleSegregateAll}
                  disabled={isProcessing}
                >
                  <Zap size={16} />
                  <span>{isProcessing ? 'Segregating & Saving to Firebase...' : 'Segregate All Events'}</span>
                </button>
              </div>

              <div className="exact-events-found-banner-bottom">
                <CheckCircle2 size={15} color="#16a34a" />
                <span className="green-found-text">{matchingEvents.length} event(s) found in range.</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
