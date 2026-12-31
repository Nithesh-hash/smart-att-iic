import React, { useMemo, useState } from 'react';
import {
  Filter,
  TrendingUp,
  Users,
  Grid,
  BarChart3,
  AlertCircle
} from 'lucide-react';

const PRIMARY_DARK = '#27105E';
const REGISTERED_COLOR = '#625CE8';
const SCANNED_COLOR = '#12A6A0';
const SECONDARY_BLUE = '#3997C8';
const HIGHLIGHT_AMBER = '#E5A23C';
const ERROR_CORAL = '#D65B63';
const NOT_SCANNED_COLOR = '#CBD5E1';
const TEXT_MUTED = '#64748B';
const SURFACE_BG = '#F8FAFC';
const CARD_BG = '#FFFFFF';
const BORDER_COLOR = '#E9EDF3';

const DEMO_SCHOOL_WEIGHTS = {
  SCOPE: 0.34,
  SCORE: 0.21,
  SENSE: 0.13,
  SELECT: 0.09,
  SBST: 0.06,
  SCE: 0.05,
  SCHEME: 0.04,
  SMEC: 0.05,
  VITBS: 0.03
};

const DEMO_COORDINATORS = [
  { name: 'Arun Prakash', regNo: '24BCE0142', successRate: 0.96, share: 0.28 },
  { name: 'Divya Krishnan', regNo: '24MIS0218', successRate: 0.93, share: 0.24 },
  { name: 'Karthik Subramanian', regNo: '24BEC0089', successRate: 0.91, share: 0.19 },
  { name: 'Meenakshi R', regNo: '24BCE0415', successRate: 0.94, share: 0.16 },
  { name: 'Rohit Sharma', regNo: '24BDS0112', successRate: 0.88, share: 0.13 }
];

function formatShortDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Math.max(0, Number(m[2]) - 1)] || m[2]}`;
}

function getHeatColor(val, maxVal) {
  if (!val || val <= 0 || !maxVal) return SURFACE_BG;
  const ratio = val / maxVal;
  if (ratio >= 0.8) return '#27105E';
  if (ratio >= 0.6) return '#483DC2';
  if (ratio >= 0.4) return '#625CE8';
  if (ratio >= 0.2) return '#9A96F0';
  return '#DCDDF9';
}

function getHeatTextColor(val, maxVal) {
  if (!val || val <= 0 || !maxVal) return '#94A3B8';
  return val / maxVal >= 0.4 ? '#FFFFFF' : '#27105E';
}

export default function IWAdvancedAnalytics({
  overview,
  scopedEvents,
  dayFilteredEvents,
  eventStatsList,
  totalRegistered,
  totalScanned,
  availableDayOptions,
  getEventDates,
  analyticsDayFilter,
  gaugeEventScope,
  analyticsDemoMode
}) {
  const [hoveredSchool, setHoveredSchool] = useState(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState(null);
  const [hoveredCell, setHoveredCell] = useState(null);
  const [hoveredCoord, setHoveredCoord] = useState(null);

  const notScanned = Math.max(0, totalRegistered - totalScanned);
  const conversionPct = totalRegistered > 0
    ? Math.round((totalScanned / totalRegistered) * 1000) / 10
    : 0;
  const scannedBarWidth = totalRegistered > 0
    ? Math.min(100, Math.round((totalScanned / totalRegistered) * 100))
    : 0;

  // Map eventId -> { registered, scanned, name }
  const eventStatMap = useMemo(() => {
    const map = new Map();
    eventStatsList.forEach((es) => map.set(es.id, es));
    return map;
  }, [eventStatsList]);

  // B. School-wise Registered vs OD Scanned
  const schoolComparison = useMemo(() => {
    const regMap = {};
    const scanMap = {};

    if (analyticsDemoMode) {
      Object.entries(DEMO_SCHOOL_WEIGHTS).forEach(([sch, w]) => {
        const reg = totalRegistered > 0 ? Math.max(0, Math.round(totalRegistered * w)) : 0;
        const rateBias = 0.92 + ((sch.charCodeAt(0) % 9) - 4) * 0.025;
        const scan = totalScanned > 0
          ? Math.min(reg, Math.max(0, Math.round(totalScanned * w * rateBias)))
          : 0;
        if (reg > 0 || scan > 0) {
          regMap[sch] = reg;
          scanMap[sch] = scan;
        }
      });
    } else if (gaugeEventScope !== 'ALL') {
      Object.assign(regMap, overview.stats?.byEventRegisteredSchoolCounts?.[gaugeEventScope] || {});
      Object.assign(scanMap, overview.stats?.byEventSchoolCounts?.[gaugeEventScope] || {});
    } else if (analyticsDayFilter === 'ALL') {
      Object.assign(regMap, overview.stats?.registeredSchoolCounts || {});
      Object.assign(scanMap, overview.stats?.schoolCounts || {});
    } else {
      scopedEvents.forEach((ev) => {
        const evReg = overview.stats?.byEventRegisteredSchoolCounts?.[ev.id] || {};
        Object.entries(evReg).forEach(([sch, c]) => {
          regMap[sch] = (regMap[sch] || 0) + Number(c || 0);
        });
        const evScan = overview.stats?.byEventSchoolCounts?.[ev.id] || {};
        Object.entries(evScan).forEach(([sch, c]) => {
          scanMap[sch] = (scanMap[sch] || 0) + Number(c || 0);
        });
      });
    }

    const allSchools = Array.from(new Set([...Object.keys(regMap), ...Object.keys(scanMap)]));
    return allSchools
      .map((school) => {
        const registered = Number(regMap[school] || 0);
        const scanned = Number(scanMap[school] || 0);
        const pct = registered > 0 ? Math.round((scanned / registered) * 100) : 0;
        return { school, registered, scanned, pct };
      })
      .filter((r) => r.registered > 0 || r.scanned > 0)
      .sort((a, b) => b.registered - a.registered || b.scanned - a.scanned || a.school.localeCompare(b.school));
  }, [analyticsDemoMode, totalRegistered, totalScanned, gaugeEventScope, analyticsDayFilter, overview.stats, scopedEvents]);

  const maxSchoolVal = useMemo(
    () => schoolComparison.reduce((m, s) => Math.max(m, s.registered, s.scanned), 1),
    [schoolComparison]
  );

  // C. Daily Participation Trends
  const dailyTrends = useMemo(() => {
    const daySet = new Set();
    const regByDay = {};
    const scanByDay = {};

    const realDailyScan = overview.stats?.dailyScannedByEvent || {};

    // Collect relevant dates
    if (analyticsDayFilter !== 'ALL' && analyticsDayFilter !== 'TBA') {
      daySet.add(analyticsDayFilter);
    } else {
      availableDayOptions.forEach((d) => daySet.add(d.key));
      if (!analyticsDemoMode) {
        Object.keys(realDailyScan).forEach((d) => daySet.add(d));
      }
    }

    const sortedDays = Array.from(daySet)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();

    sortedDays.forEach((iso) => {
      regByDay[iso] = 0;
      scanByDay[iso] = 0;
    });

    const allEventsPool = gaugeEventScope === 'ALL'
      ? (analyticsDayFilter === 'ALL' ? dayFilteredEvents : scopedEvents)
      : scopedEvents;

    allEventsPool.forEach((ev, idx) => {
      const es = eventStatMap.get(ev.id);
      if (!es) return;
      const ds = getEventDates(ev, idx).filter((d) => sortedDays.includes(d));
      if (ds.length > 0) {
        const shareReg = es.registered / ds.length;
        const shareScan = es.scanned / ds.length;
        ds.forEach((d) => {
          regByDay[d] = (regByDay[d] || 0) + shareReg;
          if (analyticsDemoMode) {
            scanByDay[d] = (scanByDay[d] || 0) + shareScan;
          }
        });
      }
    });

    if (!analyticsDemoMode) {
      const scopedIdSet = new Set(scopedEvents.map((e) => e.id));
      sortedDays.forEach((iso) => {
        const evMap = realDailyScan[iso] || {};
        let sum = 0;
        Object.entries(evMap).forEach(([evId, cnt]) => {
          if (scopedIdSet.has(evId)) sum += Number(cnt || 0);
        });
        scanByDay[iso] = sum;
      });
    }

    return sortedDays.map((iso) => ({
      date: iso,
      label: formatShortDate(iso),
      registered: Math.round(regByDay[iso] || 0),
      scanned: Math.round(scanByDay[iso] || 0)
    }));
  }, [
    analyticsDayFilter,
    availableDayOptions,
    analyticsDemoMode,
    overview.stats,
    gaugeEventScope,
    dayFilteredEvents,
    scopedEvents,
    eventStatMap,
    getEventDates
  ]);

  // D. Event Participation Matrix (Schools x Events)
  const participationMatrix = useMemo(() => {
    const events = scopedEvents;
    const schoolTotals = new Map();
    const matrix = new Map(); // school -> { [eventId]: count }
    let maxCell = 0;

    events.forEach((ev) => {
      let evSchools = {};
      if (analyticsDemoMode) {
        const es = eventStatMap.get(ev.id);
        const evScanned = es?.scanned || 0;
        Object.entries(DEMO_SCHOOL_WEIGHTS).forEach(([sch, w]) => {
          const jitter = 0.8 + ((ev.name.charCodeAt(0) + sch.charCodeAt(1)) % 5) * 0.1;
          const cnt = evScanned > 0 ? Math.max(0, Math.round(evScanned * w * jitter)) : 0;
          if (cnt > 0) evSchools[sch] = cnt;
        });
      } else {
        evSchools = overview.stats?.byEventSchoolCounts?.[ev.id] || {};
      }

      Object.entries(evSchools).forEach(([sch, rawCnt]) => {
        const cnt = Number(rawCnt || 0);
        if (cnt <= 0) return;
        if (!matrix.has(sch)) matrix.set(sch, {});
        matrix.get(sch)[ev.id] = cnt;
        schoolTotals.set(sch, (schoolTotals.get(sch) || 0) + cnt);
        if (cnt > maxCell) maxCell = cnt;
      });
    });

    const schools = Array.from(matrix.keys()).sort(
      (a, b) => (schoolTotals.get(b) || 0) - (schoolTotals.get(a) || 0) || a.localeCompare(b)
    );

    return { schools, events, matrix, maxCell };
  }, [scopedEvents, analyticsDemoMode, eventStatMap, overview.stats]);

  // E. Coordinator-wise Scan Performance (Real Attribution Only in Live Mode)
  const coordinatorPerformance = useMemo(() => {
    const scopedIdSet = new Set(scopedEvents.map((e) => e.id));
    const eventNameById = new Map((overview.events || []).map((e) => [e.id, e.name || e.id]));

    if (analyticsDemoMode) {
      const baseScans = Math.max(0, totalScanned);
      const rows = DEMO_COORDINATORS.map((dc, idx) => {
        const assignedEv = scopedEvents[idx % Math.max(1, scopedEvents.length)];
        const successful = baseScans > 0 ? Math.max(1, Math.round(baseScans * dc.share)) : 0;
        const totalAttempts = successful > 0 ? Math.round(successful / dc.successRate) : 0;
        const failed = Math.max(0, totalAttempts - successful);
        const successPct = totalAttempts > 0 ? Math.round((successful / totalAttempts) * 1000) / 10 : 0;
        return {
          key: dc.regNo,
          name: dc.name,
          regNo: dc.regNo,
          assignedLabel: assignedEv ? assignedEv.name : 'Assigned Events',
          successfulScans: successful,
          failedScans: failed,
          totalAttempts,
          successPct
        };
      });
      return {
        hasData: rows.length > 0 && baseScans > 0,
        rows,
        unattributedValidScans: 0,
        unattributedFailedScans: 0,
        attributionMissing: false
      };
    }

    const attr = overview.stats?.coordinatorScanAttribution || {};
    const rawRows = Array.isArray(attr.rows) ? attr.rows : [];
    const coordAssignedByKey = new Map();
    (overview.coordinators || []).forEach((c) => {
      const key = String(c.email || c.regNo || '').trim().toLowerCase();
      if (key) coordAssignedByKey.set(key, Array.isArray(c.assignedEventIds) ? c.assignedEventIds : []);
      if (c.regNo) coordAssignedByKey.set(String(c.regNo).trim().toUpperCase(), Array.isArray(c.assignedEventIds) ? c.assignedEventIds : []);
    });

    const filteredRows = rawRows
      .map((r) => {
        const byEv = r.byEvent || {};
        let successful = 0;
        if (gaugeEventScope !== 'ALL' || analyticsDayFilter !== 'ALL') {
          Object.entries(byEv).forEach(([evId, cnt]) => {
            if (scopedIdSet.has(evId)) successful += Number(cnt || 0);
          });
        } else {
          successful = Number(r.successfulScans || 0);
        }
        const failed = gaugeEventScope === 'ALL' && analyticsDayFilter === 'ALL'
          ? Number(r.failedScans || 0)
          : 0;
        const totalAttempts = successful + failed;
        const successPct = totalAttempts > 0 ? Math.round((successful / totalAttempts) * 1000) / 10 : 0;

        const assignedIds =
          coordAssignedByKey.get(String(r.email || '').toLowerCase()) ||
          coordAssignedByKey.get(String(r.regNo || '').toUpperCase()) ||
          Object.keys(byEv);
        const assignedNames = assignedIds
          .map((id) => eventNameById.get(id))
          .filter(Boolean);

        return {
          key: r.key,
          name: r.name || r.email || r.regNo,
          regNo: r.regNo || '',
          assignedLabel: assignedNames.length > 0 ? assignedNames.join(', ') : 'Unassigned / Admin',
          successfulScans: successful,
          failedScans: failed,
          totalAttempts,
          successPct
        };
      })
      .filter((r) => r.successfulScans > 0 || r.failedScans > 0)
      .sort((a, b) => a.name.localeCompare(b.name));

    const unattrValid = Number(attr.unattributedValidScans || 0);
    const unattrFailed = Number(attr.unattributedFailedScans || 0);

    return {
      hasData: filteredRows.length > 0,
      rows: filteredRows,
      unattributedValidScans: unattrValid,
      unattributedFailedScans: unattrFailed,
      attributionMissing: filteredRows.length === 0 && (unattrValid > 0 || totalScanned > 0)
    };
  }, [
    scopedEvents,
    overview.events,
    overview.coordinators,
    overview.stats,
    analyticsDemoMode,
    totalScanned,
    gaugeEventScope,
    analyticsDayFilter
  ]);

  const maxCoordAttempts = useMemo(
    () => coordinatorPerformance.rows.reduce((m, c) => Math.max(m, c.totalAttempts, c.successfulScans), 1),
    [coordinatorPerformance.rows]
  );

  // SVG Line Chart geometry for Daily Participation Trends
  const chartW = 720;
  const chartH = 240;
  const padL = 48;
  const padR = 24;
  const padT = 20;
  const padB = 38;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxTrendY = Math.max(
    1,
    ...dailyTrends.map((d) => Math.max(d.registered, d.scanned))
  );
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxTrendY * t));

  const getX = (idx) => {
    if (dailyTrends.length <= 1) return padL + plotW / 2;
    return padL + (idx / (dailyTrends.length - 1)) * plotW;
  };
  const getY = (val) => padT + plotH - (val / maxTrendY) * plotH;

  const regPath = dailyTrends
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(d.registered).toFixed(1)}`)
    .join(' ');
  const scanPath = dailyTrends
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(d.scanned).toFixed(1)}`)
    .join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* A. OD Conversion Funnel */}
      <div className="iw-card" style={{ background: CARD_BG, border: `1px solid ${BORDER_COLOR}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: PRIMARY_DARK, letterSpacing: '-0.01em' }}>
            <Filter size={16} color={REGISTERED_COLOR} />
            <span>OD Conversion Funnel</span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: 'rgba(18, 166, 160, 0.11)', color: '#0D7873', border: `1px solid ${BORDER_COLOR}` }}>
            Conversion: {conversionPct}%
          </span>
        </div>

        {/* Summary KPI Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 18 }}>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}`, borderTop: `3px solid ${REGISTERED_COLOR}` }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>Total Registered</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: PRIMARY_DARK, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {totalRegistered}
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}`, borderTop: `3px solid ${SCANNED_COLOR}` }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>Successfully OD Scanned</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: SCANNED_COLOR, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {totalScanned}
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}`, borderTop: `3px solid ${NOT_SCANNED_COLOR}` }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>Not Scanned</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#334155', fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {notScanned}
            </div>
          </div>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}`, borderTop: `3px solid ${HIGHLIGHT_AMBER}` }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>OD Conversion Rate</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: PRIMARY_DARK, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
              {conversionPct}%
            </div>
          </div>
        </div>

        {/* Horizontal Funnel Bars */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 14, borderRadius: 12, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 120, fontSize: 12.5, fontWeight: 700, color: '#334155', flexShrink: 0 }}>Registered</span>
            <div style={{ flex: 1, height: 30, borderRadius: 6, background: BORDER_COLOR, overflow: 'hidden' }}>
              <div
                style={{
                  width: totalRegistered > 0 ? '100%' : '0%',
                  height: '100%',
                  borderRadius: 8,
                  background: REGISTERED_COLOR,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  paddingRight: 12,
                  color: '#fff',
                  fontSize: 12.5,
                  fontWeight: 700,
                  transition: 'width 0.3s ease'
                }}
              >
                {totalRegistered > 0 ? `${totalRegistered} (100%)` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 120, fontSize: 12.5, fontWeight: 700, color: '#334155', flexShrink: 0 }}>OD Scanned</span>
            <div style={{ flex: 1, height: 32, borderRadius: 8, background: '#f1f5f9', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${totalScanned > 0 ? Math.max(8, scannedBarWidth) : 0}%`,
                  height: '100%',
                  borderRadius: 8,
                  background: SCANNED_COLOR,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  paddingRight: 12,
                  color: '#fff',
                  fontSize: 12.5,
                  fontWeight: 700,
                  transition: 'width 0.3s ease'
                }}
              >
                {totalScanned > 0 ? `${totalScanned} (${conversionPct}%)` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ width: 120, fontSize: 12.5, fontWeight: 700, color: '#334155', flexShrink: 0 }}>Not Scanned</span>
            <div style={{ flex: 1, height: 32, borderRadius: 8, background: '#f1f5f9', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${notScanned > 0 && totalRegistered > 0 ? Math.max(8, Math.round((notScanned / totalRegistered) * 100)) : 0}%`,
                  height: '100%',
                  borderRadius: 8,
                  background: NOT_SCANNED_COLOR,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  paddingRight: 12,
                  color: '#1e293b',
                  fontSize: 12.5,
                  fontWeight: 700,
                  transition: 'width 0.3s ease'
                }}
              >
                {notScanned > 0 && totalRegistered > 0
                  ? `${notScanned} (${Math.round((notScanned / totalRegistered) * 1000) / 10}%)`
                  : ''}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* B. School-wise Registered vs OD Scanned */}
      <div className="iw-card" style={{ background: CARD_BG, border: `1px solid ${BORDER_COLOR}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }} onMouseLeave={() => setHoveredSchool(null)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: PRIMARY_DARK, letterSpacing: '-0.01em' }}>
            <BarChart3 size={16} color={REGISTERED_COLOR} />
            <span>School-wise Registered vs OD Scanned</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12, fontWeight: 600, color: TEXT_MUTED }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: REGISTERED_COLOR }} />
              Registered
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: SCANNED_COLOR }} />
              OD Scanned
            </span>
          </div>
        </div>

        {schoolComparison.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 28, color: TEXT_MUTED, fontSize: 13 }}>
            No school-wise registration or scan data available for this selection.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 12, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}` }}>
            {schoolComparison.map((row) => {
              const regW = row.registered > 0 ? Math.max(3, Math.round((row.registered / maxSchoolVal) * 100)) : 0;
              const scanW = row.scanned > 0 ? Math.max(3, Math.round((row.scanned / maxSchoolVal) * 100)) : 0;
              const isHover = hoveredSchool === row.school;
              return (
                <div
                  key={row.school}
                  onMouseEnter={() => setHoveredSchool(row.school)}
                  style={{
                    position: 'relative',
                    display: 'grid',
                    gridTemplateColumns: '76px minmax(0, 1fr) 90px',
                    alignItems: 'center',
                    gap: 12,
                    padding: '6px 8px',
                    borderRadius: 10,
                    background: isHover ? '#f8fafc' : 'transparent',
                    transition: 'background 0.15s ease'
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>{row.school}</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ height: 14, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${regW}%`,
                          height: '100%',
                          background: REGISTERED_COLOR,
                          borderRadius: 4,
                          transition: 'width 0.3s ease'
                        }}
                      />
                    </div>
                    <div style={{ height: 14, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${scanW}%`,
                          height: '100%',
                          background: SCANNED_COLOR,
                          borderRadius: 4,
                          transition: 'width 0.3s ease'
                        }}
                      />
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: PRIMARY_DARK }}>
                    <div>{row.registered} / {row.scanned}</div>
                    <div style={{ fontSize: 11, fontWeight: 600, color: SCANNED_COLOR }}>{row.pct}%</div>
                  </div>

                  {isHover && (
                    <div
                      style={{
                        position: 'absolute',
                        right: 98,
                        top: -10,
                        background: PRIMARY_DARK,
                        color: '#fff',
                        padding: '6px 10px',
                        borderRadius: 8,
                        fontSize: 11.5,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        boxShadow: '0 8px 20px rgba(25,0,89,0.22)',
                        pointerEvents: 'none',
                        zIndex: 10
                      }}
                    >
                      {row.school}: {row.registered} registered · {row.scanned} scanned ({row.pct}%)
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* C. Daily Participation Trends */}
      <div className="iw-card" style={{ background: CARD_BG, border: `1px solid ${BORDER_COLOR}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }} onMouseLeave={() => setHoveredTrendIdx(null)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: PRIMARY_DARK, letterSpacing: '-0.01em' }}>
            <TrendingUp size={16} color={SECONDARY_BLUE} />
            <span>Daily Participation Trends</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12, fontWeight: 600, color: TEXT_MUTED }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 14, height: 3, borderRadius: 2, background: REGISTERED_COLOR }} />
              Registered
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 14, height: 3, borderRadius: 2, background: SCANNED_COLOR }} />
              OD Scanned
            </span>
          </div>
        </div>

        {dailyTrends.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 28, color: TEXT_MUTED, fontSize: 13 }}>
            No dated event or scan records yet for this selection.
          </div>
        ) : (
          <div style={{ position: 'relative', width: '100%', overflowX: 'auto', padding: 12, borderRadius: 12, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}` }}>
            <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', minWidth: 380, height: 'auto', display: 'block' }} aria-label="Daily Participation Trends">
              {yTicks.map((tv) => {
                const y = getY(tv);
                return (
                  <g key={tv}>
                    <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                    <text x={padL - 8} y={y + 4} textAnchor="end" style={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }}>
                      {tv}
                    </text>
                  </g>
                );
              })}

              {dailyTrends.length > 1 && (
                <>
                  <path d={regPath} fill="none" stroke={REGISTERED_COLOR} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <path d={scanPath} fill="none" stroke={SCANNED_COLOR} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </>
              )}

              {dailyTrends.map((d, idx) => {
                const cx = getX(idx);
                const yReg = getY(d.registered);
                const yScan = getY(d.scanned);
                const isHover = hoveredTrendIdx === idx;
                return (
                  <g
                    key={d.date}
                    onMouseEnter={() => setHoveredTrendIdx(idx)}
                    style={{ cursor: 'pointer' }}
                  >
                    <rect x={cx - 24} y={padT} width={48} height={plotH} fill={isHover ? 'rgba(79,70,229,0.06)' : 'transparent'} />
                    <circle cx={cx} cy={yReg} r={isHover ? 6.5 : 4.5} fill={REGISTERED_COLOR} stroke="#fff" strokeWidth="2" />
                    <circle cx={cx} cy={yScan} r={isHover ? 6.5 : 4.5} fill={SCANNED_COLOR} stroke="#fff" strokeWidth="2" />
                    <text x={cx} y={chartH - 12} textAnchor="middle" style={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}>
                      {d.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {hoveredTrendIdx !== null && dailyTrends[hoveredTrendIdx] && (() => {
              const d = dailyTrends[hoveredTrendIdx];
              const pct = d.registered > 0 ? Math.round((d.scanned / d.registered) * 100) : 0;
              return (
                <div
                  style={{
                    marginTop: 8,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '6px 12px',
                    borderRadius: 8,
                    background: PRIMARY_DARK,
                    color: '#ffffff',
                    fontSize: 12,
                    fontWeight: 600
                  }}
                >
                  <span>{d.label}</span>
                  <span>Registered: {d.registered}</span>
                  <span>OD Scanned: {d.scanned} ({pct}%)</span>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* D. Event Participation Matrix (Sequential Indigo Heatmap) */}
      <div className="iw-card" style={{ background: CARD_BG, border: `1px solid ${BORDER_COLOR}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }} onMouseLeave={() => setHoveredCell(null)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: PRIMARY_DARK, letterSpacing: '-0.01em' }}>
            <Grid size={16} color={REGISTERED_COLOR} />
            <span>Event Participation Matrix</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>
            <span>Low</span>
            {['#F8FAFC', '#DCDDF9', '#9A96F0', '#625CE8', '#483DC2', '#27105E'].map((bg) => (
              <span key={bg} style={{ width: 14, height: 14, borderRadius: 3, background: bg, border: `1px solid ${BORDER_COLOR}` }} />
            ))}
            <span>High</span>
          </div>
        </div>

        {participationMatrix.schools.length === 0 || participationMatrix.events.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 28, color: '#64748b', fontSize: 13 }}>
            No scanned OD participation data available to populate the matrix yet.
          </div>
        ) : (
          <div>
            <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 12 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#f8fafc' }}>
                    <th style={{ position: 'sticky', left: 0, zIndex: 2, background: '#f8fafc', padding: '10px 12px', textAlign: 'left', fontWeight: 800, color: PRIMARY_DARK, borderBottom: '1px solid #e2e8f0', borderRight: '1px solid #e2e8f0', minWidth: 88 }}>
                      School
                    </th>
                    {participationMatrix.events.map((ev) => (
                      <th
                        key={ev.id}
                        title={ev.name}
                        style={{ padding: '8px 10px', textAlign: 'center', fontWeight: 700, color: '#334155', borderBottom: '1px solid #e2e8f0', minWidth: 84, maxWidth: 120, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      >
                        {ev.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {participationMatrix.schools.map((sch) => (
                    <tr key={sch}>
                      <td style={{ position: 'sticky', left: 0, zIndex: 1, background: '#ffffff', padding: '8px 12px', fontWeight: 700, color: '#334155', borderBottom: '1px solid #f1f5f9', borderRight: '1px solid #e2e8f0' }}>
                        {sch}
                      </td>
                      {participationMatrix.events.map((ev) => {
                        const val = participationMatrix.matrix.get(sch)?.[ev.id] || 0;
                        const isHover = hoveredCell && hoveredCell.school === sch && hoveredCell.eventId === ev.id;
                        return (
                          <td
                            key={ev.id}
                            onMouseEnter={() => setHoveredCell({ school: sch, eventId: ev.id, eventName: ev.name, count: val })}
                            style={{
                              padding: '8px 6px',
                              textAlign: 'center',
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              background: getHeatColor(val, participationMatrix.maxCell),
                              color: getHeatTextColor(val, participationMatrix.maxCell),
                              borderBottom: '1px solid #f1f5f9',
                              borderRight: '1px solid #f8fafc',
                              outline: isHover ? `2px solid ${PRIMARY_DARK}` : 'none',
                              outlineOffset: -2,
                              cursor: 'default'
                            }}
                          >
                            {val > 0 ? val : '–'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {hoveredCell && (
              <div style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 10, padding: '6px 12px', borderRadius: 8, background: PRIMARY_DARK, color: '#fff', fontSize: 12, fontWeight: 600 }}>
                <span>{hoveredCell.school}</span>
                <span>·</span>
                <span>{hoveredCell.eventName}</span>
                <span>·</span>
                <span>{hoveredCell.count} unique OD{hoveredCell.count === 1 ? '' : 's'}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* E. Coordinator-wise Scan Performance */}
      <div className="iw-card" style={{ background: CARD_BG, border: `1px solid ${BORDER_COLOR}`, borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }} onMouseLeave={() => setHoveredCoord(null)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15, color: PRIMARY_DARK, letterSpacing: '-0.01em' }}>
            <Users size={16} color={SECONDARY_BLUE} />
            <span>Coordinator-wise Scan Performance</span>
          </div>
          {!analyticsDemoMode && coordinatorPerformance.unattributedFailedScans > 0 && (
            <span style={{ fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED }}>
              Note: {coordinatorPerformance.unattributedFailedScans} unattributed failed/invalid scan log{coordinatorPerformance.unattributedFailedScans === 1 ? '' : 's'} excluded
            </span>
          )}
        </div>

        {!coordinatorPerformance.hasData ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 16px', borderRadius: 10, background: SURFACE_BG, border: `1px dashed #CBD5E1`, color: TEXT_MUTED, fontSize: 13 }}>
            <AlertCircle size={18} color={TEXT_MUTED} style={{ flexShrink: 0 }} />
            <span>
              {coordinatorPerformance.attributionMissing
                ? 'This analytics section requires coordinator-to-scan attribution data on recorded scans. No attributed scans were found for the current selection.'
                : 'No coordinator scan activity recorded yet for this selection.'}
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Horizontal Bar Chart (Restrained Blue/Teal + Coral for Failed) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 12, background: SURFACE_BG, border: `1px solid ${BORDER_COLOR}` }}>
              {coordinatorPerformance.rows.map((c, idx) => {
                const succW = c.successfulScans > 0 ? Math.max(4, Math.round((c.successfulScans / maxCoordAttempts) * 100)) : 0;
                const failW = c.failedScans > 0 ? Math.max(2, Math.round((c.failedScans / maxCoordAttempts) * 100)) : 0;
                const isHover = hoveredCoord === c.key;
                const succColor = idx % 2 === 0 ? SCANNED_COLOR : SECONDARY_BLUE;
                return (
                  <div
                    key={c.key}
                    onMouseEnter={() => setHoveredCoord(c.key)}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(110px, 180px) minmax(0, 1fr) 74px',
                      alignItems: 'center',
                      gap: 12,
                      padding: '4px 6px',
                      borderRadius: 8,
                      background: isHover ? CARD_BG : 'transparent'
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: PRIMARY_DARK, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {c.name}
                      </div>
                      <div style={{ fontSize: 11, color: TEXT_MUTED, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {c.assignedLabel}
                      </div>
                    </div>
                    <div style={{ display: 'flex', height: 22, background: BORDER_COLOR, borderRadius: 6, overflow: 'hidden' }}>
                      {succW > 0 && (
                        <div
                          title={`Successful: ${c.successfulScans}`}
                          style={{ width: `${succW}%`, background: succColor, height: '100%', transition: 'width 0.3s ease' }}
                        />
                      )}
                      {failW > 0 && (
                        <div
                          title={`Failed/Duplicate: ${c.failedScans}`}
                          style={{ width: `${failW}%`, background: ERROR_CORAL, height: '100%', transition: 'width 0.3s ease' }}
                        />
                      )}
                    </div>
                    <div style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: SCANNED_COLOR }}>
                      {c.successPct}%
                    </div>
                  </div>
                );
              })}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 11.5, fontWeight: 600, color: TEXT_MUTED, paddingTop: 2 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: SCANNED_COLOR }} />
                  Successful Scans (Teal / Blue)
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: ERROR_CORAL }} />
                  Failed / Duplicate Scans
                </span>
              </div>
            </div>

            {/* Breakdown Table */}
            <div className="iw-table-wrap" style={{ border: `1px solid ${BORDER_COLOR}`, borderRadius: 10 }}>
              <table className="iw-table">
                <thead>
                  <tr>
                    <th>Coordinator</th>
                    <th>Assigned Event</th>
                    <th style={{ textAlign: 'right' }}>Total Attempts</th>
                    <th style={{ textAlign: 'right' }}>Successful</th>
                    <th style={{ textAlign: 'right' }}>Failed</th>
                    <th style={{ textAlign: 'right' }}>Success %</th>
                  </tr>
                </thead>
                <tbody>
                  {coordinatorPerformance.rows.map((c) => (
                    <tr key={c.key}>
                      <td style={{ fontWeight: 700, color: PRIMARY_DARK }}>
                        {c.name}
                        {c.regNo ? <span style={{ display: 'block', fontSize: 11.5, fontWeight: 500, color: TEXT_MUTED }}>{c.regNo}</span> : null}
                      </td>
                      <td style={{ fontSize: 12.5, color: '#334155', maxWidth: 260 }}>{c.assignedLabel}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: PRIMARY_DARK }}>{c.totalAttempts}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: SCANNED_COLOR, fontVariantNumeric: 'tabular-nums' }}>{c.successfulScans}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: c.failedScans > 0 ? ERROR_CORAL : TEXT_MUTED, fontVariantNumeric: 'tabular-nums' }}>{c.failedScans}</td>
                      <td style={{ textAlign: 'right', fontWeight: 800, color: PRIMARY_DARK, fontVariantNumeric: 'tabular-nums' }}>{c.successPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
