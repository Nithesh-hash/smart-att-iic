/**
 * Admin Sub-Module: Standalone IIC 2026-27 Members Showcase
 * Showcases all 189 IIC Members alone (IIC Board Secretaries & Domain Heads + all 6 Domains)
 * with domain filter cards, instant search by Name / Register Number / Designation, and Excel export.
 */

import React, { useState, useMemo } from 'react';
import { Award, Users, Search, Download, X } from 'lucide-react';
import {
  getIICMembersDirectory,
  generateIICMembersDirectoryExcel
} from '../../services/eventAttendanceService';

export default function IICMembersTab() {
  const [selectedDomain, setSelectedDomain] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  const directory = useMemo(() => getIICMembersDirectory(), []);

  const filteredMembers = useMemo(() => {
    let list = directory.members;
    if (selectedDomain !== 'ALL') {
      list = list.filter((m) => m.department === selectedDomain);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((m) =>
        m.name.toLowerCase().includes(q) ||
        m.regNo.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.designation.toLowerCase().includes(q)
      );
    }
    return list;
  }, [directory, selectedDomain, searchQuery]);

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      await generateIICMembersDirectoryExcel(selectedDomain);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="exact-admin-events-tab">
      {/* Header Row */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 16
      }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#190059', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Award size={20} />
            <span>IIC 2026-27 Members Directory</span>
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            Complete roster of {directory.totalMembers} current IIC Board &amp; Domain Members across {directory.domains.length} wings.
          </p>
        </div>

        <button
          type="button"
          className="btn-upload-roster-purple"
          onClick={handleDownload}
          disabled={isExporting}
          title="Download IIC 2026-27 Members Excel (.xlsx)"
        >
          <Download size={14} />
          <span>{isExporting ? 'Exporting...' : 'Download IIC Members Excel'}</span>
        </button>
      </div>

      {/* Domain Filter Pills */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 16
      }}>
        <button
          type="button"
          className={`breakdown-tab-pill ${selectedDomain === 'ALL' ? 'is-active' : ''}`}
          onClick={() => setSelectedDomain('ALL')}
        >
          <Users size={13} />
          <span>All Members ({directory.totalMembers})</span>
        </button>

        {directory.domains.map((dom) => (
          <button
            key={dom}
            type="button"
            className={`breakdown-tab-pill ${selectedDomain === dom ? 'is-active' : ''}`}
            onClick={() => setSelectedDomain(dom)}
          >
            <span>{dom} ({directory.domainCounts[dom] || 0})</span>
          </button>
        ))}
      </div>

      {/* Search & Count */}
      <div className="exact-admin-filter-bar" style={{ marginBottom: 12 }}>
        <div className="search-input-pill-box" style={{ flex: 1, minWidth: 240, maxWidth: 420 }}>
          <Search size={14} className="search-icon-gray" />
          <input
            type="text"
            className="search-input-clean"
            style={{ width: '100%' }}
            placeholder="Search name, register number, designation, or domain..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="btn-clear-search"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="exact-showing-count" style={{ margin: 0 }}>
          Showing <strong>{filteredMembers.length}</strong> of {directory.totalMembers} IIC member(s)
        </div>
      </div>

      {/* Members Table */}
      <div className="exact-table-responsive">
        <table className="exact-admin-table">
          <thead>
            <tr>
              <th style={{ width: '56px' }}>Sr. No.</th>
              <th>Name</th>
              <th>Register Number</th>
              <th>Domain</th>
              <th>Designation</th>
            </tr>
          </thead>
          <tbody>
            {filteredMembers.length > 0 ? (
              filteredMembers.map((m, idx) => (
                <tr key={m.id}>
                  <td className="cell-row-num">{selectedDomain === 'ALL' ? idx + 1 : m.srNo}</td>
                  <td style={{ fontWeight: 600, color: '#111827' }}>{m.name}</td>
                  <td>
                    <span className="reg-badge-purple">{m.displayRegNo}</span>
                  </td>
                  <td>
                    <span
                      className="exact-event-type-badge"
                      style={m.department === 'IIC BOARD' ? { background: '#190059', color: '#ffffff' } : undefined}
                    >
                      {m.department}
                    </span>
                  </td>
                  <td style={{
                    fontWeight: m.designation !== 'Member' ? 700 : 500,
                    color: m.designation !== 'Member' ? '#190059' : '#4b5563'
                  }}>
                    {m.designation}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="5" className="exact-table-empty">
                  No IIC members matched &quot;{searchQuery}&quot;.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
