import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Search,
  RefreshCw,
  ArrowRight,
  Users,
  X,
  ShieldCheck
} from 'lucide-react';
import { fetchPublicEvents } from '../../services/iw2027Service';
import KineticTypographyBand from './KineticTypographyBand';
import AlphaUnitOnboardingModal from './AlphaUnitOnboardingModal';

function formatDayHeading(isoDate, dayNumber) {
  if (!isoDate) return 'THE EVENTS · OFFICIAL INNOVATION WEEK 2027 LINEUP';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (isNaN(dt.getTime())) return `DAY ${dayNumber} – ${isoDate}`;
  const formatted = dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).toUpperCase();
  return `DAY ${dayNumber} – ${formatted}`;
}

function formatReadableDate(isoDate) {
  if (!isoDate) return '15–19 Mar 2027 · Dates TBA';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

const CATEGORY_META = {
  'Competitions': { color: '#ff5b2e', bg: 'rgba(255, 91, 46, 0.1)', border: 'rgba(255, 91, 46, 0.28)' },
  'Workshops': { color: '#fbbf24', bg: 'rgba(251, 191, 36, 0.14)', border: 'rgba(245, 158, 11, 0.35)' },
  'Startups & ideas': { color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.28)' },
  'Talks & showcases': { color: '#14b8a6', bg: 'rgba(20, 184, 166, 0.12)', border: 'rgba(20, 184, 166, 0.28)' }
};
const OFFICIAL_CATEGORY_ORDER = ['Competitions', 'Workshops', 'Startups & ideas', 'Talks & showcases'];

function getCategoryStyle(category) {
  return CATEGORY_META[category] || {
    color: '#190059',
    bg: 'rgba(25, 0, 89, 0.08)',
    border: 'rgba(25, 0, 89, 0.2)'
  };
}

const DEFAULT_OPENING_CONFIG = {
  openingDate: '2027-03-15',
  openingTime: '09:00',
  timeZone: 'Asia/Kolkata',
  isoTarget: '2027-03-15T09:00:00+05:30'
};

const OFFICIAL_MARQUEE_EVENT_NAMES = [
  'InnoHack 3.0',
  'HCC Fireside Chat',
  'Viksit Bharat 2047',
  'Bug Bounty',
  'Startup IQ',
  'Digital Marketing Workshop',
  'IP Clinic',
  'Startup Expo',
  'Action Plan',
  'SBC Workshop',
  'Innovation Showcase',
  'Business Model Competition (BMC)',
  'AR/VR Workshop',
  'Drone Workshop',
  'Spotlight – A Talk Session',
  'Capture the Flag',
  'Startup / Design Thinking Workshop',
  '3D Design Workshop',
  'Startup Brandstorm',
  'The Conglomerate Trade & Pitch Challenge',
  'Tech Talk',
  'Prompt.jam()',
  'Automate with Intelligence',
  'FDE Workshop'
];

const FIVE_DAY_MILESTONES = [
  {
    day: 1,
    date: '2027-03-15',
    weekday: 'MONDAY',
    month: 'MARCH',
    dayNum: '15',
    accent: '#ff6b42',
    dayLabel: 'DAY ONE',
    badge: 'DAY ONE · MON 15TH MAR',
    footnote: 'Day one is Monday, 15th March. One flagship event kicks off the week — full lineup coming soon.'
  },
  {
    day: 2,
    date: '2027-03-16',
    weekday: 'TUESDAY',
    month: 'MARCH',
    dayNum: '16',
    accent: '#fbbf24',
    dayLabel: 'DAY TWO',
    badge: 'DAY TWO · TUE 16TH MAR',
    footnote: 'Day two is Tuesday, 16th March. A fresh flagship event takes the stage — full lineup coming soon.'
  },
  {
    day: 3,
    date: '2027-03-17',
    weekday: 'WEDNESDAY',
    month: 'MARCH',
    dayNum: '17',
    accent: '#356BEB',
    dayLabel: 'DAY THREE',
    badge: 'DAY THREE · WED 17TH MAR',
    footnote: 'Day three is Wednesday, 17th March. Midweek brings the next flagship event — full lineup coming soon.'
  },
  {
    day: 4,
    date: '2027-03-18',
    weekday: 'THURSDAY',
    month: 'MARCH',
    dayNum: '18',
    accent: '#a78bfa',
    dayLabel: 'DAY FOUR',
    badge: 'DAY FOUR · THU 18TH MAR',
    footnote: 'Day four is Thursday, 18th March. Another flagship event anchors the day — full lineup coming soon.'
  },
  {
    day: 5,
    date: '2027-03-19',
    weekday: 'FRIDAY',
    month: 'MARCH',
    dayNum: '19',
    accent: '#2dd4bf',
    dayLabel: 'DAY FIVE',
    badge: 'DAY FIVE · FRI 19TH MAR',
    footnote: 'Day five is Friday, 19th March. The final flagship event closes the week — full lineup coming soon.'
  }
];

function computeRemainingTime(isoTarget) {
  const targetMs = Date.parse(isoTarget || DEFAULT_OPENING_CONFIG.isoTarget);
  const diff = Math.max(0, (isNaN(targetMs) ? Date.parse(DEFAULT_OPENING_CONFIG.isoTarget) : targetMs) - Date.now());
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return {
    diff,
    groups: [
      { key: 'days', label: 'DAYS', digits: String(days).padStart(2, '0').split('') },
      { key: 'hours', label: 'HOURS', digits: String(hours).padStart(2, '0').split('') },
      { key: 'mins', label: 'MINS', digits: String(mins).padStart(2, '0').split('') },
      { key: 'secs', label: 'SECS', digits: String(secs).padStart(2, '0').split('') }
    ]
  };
}

function CountdownDigitCard({ digit }) {
  const [pair, setPair] = useState({ curr: digit, prev: null, tick: 0 });
  if (digit !== pair.curr) {
    setPair({ curr: digit, prev: pair.curr, tick: pair.tick + 1 });
  }

  return (
    <div className="iw-glass-card">
      {pair.prev !== null && (
        <span
          key={`out-${pair.tick}`}
          className="iw-glass-digit iw-digit-fall-out"
          aria-hidden="true"
        >
          {pair.prev}
        </span>
      )}
      <span
        key={`in-${pair.tick}`}
        className={`iw-glass-digit ${pair.tick > 0 ? 'iw-digit-fall-in' : ''}`}
      >
        {pair.curr}
      </span>
    </div>
  );
}

export default function EventsListingView({ onCoordinatorLoginClick, onJoinAlphaUnit, onPassJoined }) {
  const [events, setEvents] = useState([]);
  const [dates, setDates] = useState([]);
  const [openingConfig, setOpeningConfig] = useState(DEFAULT_OPENING_CONFIG);
  const [countdown, setCountdown] = useState(() => computeRemainingTime(DEFAULT_OPENING_CONFIG.isoTarget));
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPassPreview, setShowPassPreview] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDay, setSelectedDay] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [selectedEvent, setSelectedEvent] = useState(null);

  const loadEvents = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetchPublicEvents();
      setEvents(Array.isArray(res?.events) ? res.events : []);
      setDates(Array.isArray(res?.dates) ? res.dates : []);
      if (res?.openingConfig?.isoTarget) {
        setOpeningConfig(res.openingConfig);
        setCountdown(computeRemainingTime(res.openingConfig.isoTarget));
      }
    } catch (err) {
      setError(err?.message || 'Unable to load Innovation Week 2027 events. Ensure the local backend server is running.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
    const onUpdated = () => loadEvents();
    const onOpenOnboarding = () => setShowOnboarding(true);
    const onFocus = () => {
      if (document.visibilityState === 'visible') loadEvents();
    };
    window.addEventListener('iw2027_events_updated', onUpdated);
    window.addEventListener('iw2027_open_alpha_onboarding', onOpenOnboarding);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('iw2027_events_updated', onUpdated);
      window.removeEventListener('iw2027_open_alpha_onboarding', onOpenOnboarding);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  useEffect(() => {
    const updateTick = () => {
      setCountdown(computeRemainingTime(openingConfig?.isoTarget));
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [openingConfig?.isoTarget]);

  const fiveDaySchedule = useMemo(() => {
    const eventsByDate = new Map();
    events.forEach((ev) => {
      const evDates = new Set(
        (ev.sessions || []).map((s) => s.date).filter(Boolean)
      );
      if (evDates.size === 0 && ev.primaryDate) evDates.add(ev.primaryDate);
      evDates.forEach((d) => {
        if (!eventsByDate.has(d)) eventsByDate.set(d, []);
        eventsByDate.get(d).push(ev);
      });
    });
    return FIVE_DAY_MILESTONES.map((item) => {
      const list = eventsByDate.get(item.date) || [];
      return {
        ...item,
        eventCount: list.length,
        scheduledEvents: list
      };
    });
  }, [events]);

  const activeDayItem = useMemo(
    () => fiveDaySchedule.find((d) => d.date === selectedDay) || null,
    [fiveDaySchedule, selectedDay]
  );

  const timelineRailStyle = activeDayItem
    ? {
        left: `calc(${(activeDayItem.day - 1) * 20}% + 23px)`,
        width: `calc(${100 - (activeDayItem.day - 1) * 20}% - 23px)`,
        '--rail-color': activeDayItem.accent || '#356BEB'
      }
    : {
        left: '0%',
        width: '100%',
        '--rail-color': '#356BEB'
      };

  const categoriesWithCounts = useMemo(() => {
    const counts = new Map();
    events.forEach((ev) => {
      const cat = String(ev.category || 'Innovation Week').trim();
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    const ordered = OFFICIAL_CATEGORY_ORDER.filter((c) => counts.has(c));
    for (const c of counts.keys()) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered.map((name) => ({
      name,
      count: counts.get(name) || 0,
      ...getCategoryStyle(name)
    }));
  }, [events]);

  const dateFilterOptions = useMemo(() => {
    const base = FIVE_DAY_MILESTONES.map((d) => ({
      value: d.date,
      label: `${d.dayNum} Mar 2027 · ${d.weekday.slice(0, 3)}`
    }));
    const seen = new Set(base.map((b) => b.value));
    (dates || []).forEach((d) => {
      if (d && !seen.has(d)) {
        seen.add(d);
        base.push({ value: d, label: formatReadableDate(d) });
      }
    });
    return base;
  }, [dates]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (statusFilter !== 'ALL' && ev.status !== statusFilter) return false;
      if (selectedCategory !== 'ALL' && String(ev.category || '').trim() !== selectedCategory) return false;
      if (dateFilter !== 'ALL') {
        const matchesDate =
          ev.primaryDate === dateFilter ||
          (Array.isArray(ev.sessions) && ev.sessions.some((s) => s.date === dateFilter));
        if (!matchesDate) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = ev.name?.toLowerCase().includes(q);
        const matchesDesc = ev.description?.toLowerCase().includes(q);
        const matchesCat = ev.category?.toLowerCase().includes(q);
        const matchesHighlights = Array.isArray(ev.highlights) && ev.highlights.some((h) => h.toLowerCase().includes(q));
        const matchesVenue = ev.primaryVenue?.toLowerCase().includes(q) ||
          ev.sessions?.some((s) => s.venue?.toLowerCase().includes(q));
        if (!matchesName && !matchesDesc && !matchesCat && !matchesHighlights && !matchesVenue) return false;
      }
      return true;
    });
  }, [events, statusFilter, selectedCategory, dateFilter, searchQuery]);

  // Group events chronologically by scheduled session date (or primary date)
  const groupedByDay = useMemo(() => {
    const dayDates = dates.length > 0
      ? dates
      : Array.from(new Set(filteredEvents.map((e) => e.primaryDate).filter(Boolean))).sort();

    const groups = dayDates.map((dateIso) => {
      const dayNum = (dates.indexOf(dateIso) >= 0 ? dates.indexOf(dateIso) : dayDates.indexOf(dateIso)) + 1;
      const evs = filteredEvents.filter((ev) =>
        ev.sessions?.some((s) => s.date === dateIso) || (!ev.sessions?.length && ev.primaryDate === dateIso)
      );
      return { dateIso, dayNum, events: evs };
    }).filter((g) => g.events.length > 0);

    const unscheduled = filteredEvents.filter(
      (ev) => !ev.primaryDate && (!ev.sessions || ev.sessions.length === 0 || ev.sessions.every((s) => !s.date))
    );
    if (unscheduled.length > 0) {
      groups.push({ dateIso: '', dayNum: groups.length + 1, events: unscheduled });
    }

    return groups;
  }, [filteredEvents, dates]);

  return (
    <div>
      {/* Unified Light Countdown + Midnight Navy Timeline with ONE continuous slanted marquee */}
      <div className="iw-unified-kinetic-stage">
        <KineticTypographyBand theme="unified" />

        {/* Light Frosted Glassmorphism Digital Countdown */}
        <div className="iw-countdown-kinetic-wrap">
          <section className="iw-countdown-stage" aria-label="Innovation Week 2027 Countdown">
            <h1 className="iw-hero-lockup">
              <span className="iw-hero-solid">Innovation Week</span>
              <span className="iw-hero-year">2027</span>
            </h1>
            <p className="iw-countdown-subtitle">begins in</p>

            <div className="iw-countdown-grid">
              {countdown.groups.map((grp) => (
                <div key={grp.key} className="iw-countdown-group">
                  <div className="iw-digit-pair">
                    {grp.digits.map((ch, idx) => (
                      <CountdownDigitCard key={`${grp.key}-${idx}`} digit={ch} />
                    ))}
                  </div>
                  <span className="iw-countdown-label">{grp.label}</span>
                </div>
              ))}
            </div>

            {countdown.diff === 0 && (
              <div className="iw-countdown-meta">
                Inauguration Underway · Innovation Week 2027 is Live
              </div>
            )}
          </section>
        </div>

        {/* Midnight Navy Five-Day Schedule Zone */}
        <div className="iw-ed-schedule-zone">
          <div className="iw-ed-schedule-inner">
          {/* Editorial Five-Day Horizontal Festival Timeline */}
          <section className="iw-ed-timeline" aria-label="Innovation Week Five-Day Schedule">
            <div className="iw-ed-header">
              <div className="iw-ed-header-meta">
                <span className="iw-ed-kicker">FIVE-DAY FESTIVAL TIMELINE</span>
                <span className="iw-ed-sep" aria-hidden="true">/</span>
                <span className="iw-ed-range">15–19 MARCH 2027</span>
              </div>
              {selectedDay !== 'ALL' && (
                <button
                  type="button"
                  className="iw-ed-reset-btn"
                  onClick={() => setSelectedDay('ALL')}
                >
                  All 5 Days
                </button>
              )}
            </div>

            <div className="iw-ed-scroll-wrap">
              <div className="iw-ed-axis-group">
                {/* Connected Horizontal Rail + Smooth Active Progress Line */}
                <div className="iw-ed-rail" aria-hidden="true">
                  <div
                    className={`iw-ed-rail-progress ${activeDayItem ? 'focused' : ''}`}
                    style={timelineRailStyle}
                  />
                </div>

                <div className="iw-ed-track">
                  {fiveDaySchedule.map((item, idx) => {
                    const isSelected = selectedDay === item.date;
                    return (
                      <button
                        key={item.date}
                        type="button"
                        style={{ '--day-accent': item.accent, '--reveal-idx': idx }}
                        className={`iw-ed-day ${isSelected ? 'active' : ''}`}
                        onClick={() => setSelectedDay(isSelected ? 'ALL' : item.date)}
                      >
                        <span className="iw-ed-node" aria-hidden="true">
                          <span className="iw-ed-node-core" />
                        </span>

                        <div className="iw-ed-numeral-row">
                          <span className="iw-ed-numeral">{item.dayNum}</span>
                          <div className="iw-ed-label-stack">
                            <span className="iw-ed-date-full">
                              {item.dayNum} {item.month} — {item.weekday}
                            </span>
                            <span className="iw-ed-count">
                              {item.dayLabel}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Smooth Focused-Day Flagship Editorial Readout */}
            {activeDayItem && (
              <div key={activeDayItem.date} className="iw-ed-agenda">
                <div className="iw-ed-agenda-head">
                  <div className="iw-ed-agenda-title">
                    <span className="iw-ed-agenda-dot" />
                    <span>{activeDayItem.badge}</span>
                  </div>
                </div>

                <p className="iw-ed-flagship-footnote">{activeDayItem.footnote}</p>
              </div>
            )}
          </section>
        </div>
        </div>
      </div>

      {/* Continuous Left-to-Right 24-Event Marquee (Space Grotesk 600) */}
      <section className="iw-marquee" aria-label="Innovation Week 2027 Official Events Marquee">
        <div className="iw-marquee-track">
          <div className="iw-marquee-seq">
            {OFFICIAL_MARQUEE_EVENT_NAMES.map((title) => (
              <span key={`a-${title}`} className="iw-marquee-item">
                <span>{title}</span>
                <span className="iw-marquee-dot" aria-hidden="true" />
              </span>
            ))}
          </div>
          <div className="iw-marquee-seq" aria-hidden="true">
            {OFFICIAL_MARQUEE_EVENT_NAMES.map((title) => (
              <span key={`b-${title}`} className="iw-marquee-item">
                <span>{title}</span>
                <span className="iw-marquee-dot" aria-hidden="true" />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Join Alpha Unit Banner (UI placeholder — onboarding & InnoPass wired separately) */}
      <section className="iw-alpha-banner" aria-label="Join Alpha Unit Coordinator Registration">
        <div className="iw-alpha-banner-content">
          <span className="iw-alpha-badge">INNOPASS · COORDINATOR</span>
          <h2 className="iw-alpha-heading">Join Alpha Unit</h2>
        </div>

        <div className="iw-alpha-actions">
          <button
            type="button"
            className="iw-alpha-ghost-link"
            onClick={() => setShowPassPreview(true)}
          >
            Pass preview
          </button>
          <button
            type="button"
            className="iw-alpha-cta"
            onClick={() => {
              if (onJoinAlphaUnit) {
                onJoinAlphaUnit();
              } else {
                setShowOnboarding(true);
              }
            }}
          >
            <span>Get Started →</span>
          </button>
        </div>
      </section>

      {/* Category Track Filter Tabs */}
      {categoriesWithCounts.length > 0 && (
        <div className="iw-cat-tabs" role="tablist" aria-label="Event Categories">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'ALL'}
            className={`iw-cat-tab ${selectedCategory === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedCategory('ALL')}
          >
            <span>All Events</span>
            <span className="iw-cat-count">{events.length}</span>
          </button>
          {categoriesWithCounts.map((cat) => (
            <button
              key={cat.name}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.name}
              className={`iw-cat-tab ${selectedCategory === cat.name ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat.name)}
            >
              <span className="iw-cat-dot" style={{ background: cat.color }} />
              <span>{cat.name}</span>
              <span className="iw-cat-count">{cat.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Search & Filters */}
      <div className="iw-toolbar-card">
        <div className="iw-search-box">
          <input
            type="text"
            className="iw-input"
            placeholder="Search events by title, venue, or topic..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: 34 }}
          />
          <Search
            size={15}
            color="#64748b"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
          />
        </div>

        <div className="iw-filter-group">
          <select
            className="iw-input iw-filter-select"
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Upcoming">Upcoming</option>
            <option value="Completed">Completed</option>
          </select>

          <select
            className="iw-input iw-filter-select"
            aria-label="Filter by Date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          >
            <option value="ALL">All Dates</option>
            {dateFilterOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Day-wise Navigation Tabs */}
      {dates.length > 0 && (
        <div className="iw-day-tabs" style={{ marginBottom: 22 }}>
          <button
            type="button"
            className={`iw-day-tab ${selectedDay === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedDay('ALL')}
          >
            All Days ({events.length})
          </button>
          {dates.map((d, idx) => (
            <button
              key={d}
              type="button"
              className={`iw-day-tab ${selectedDay === d ? 'active' : ''}`}
              onClick={() => setSelectedDay(d)}
            >
              Day {idx + 1} · {formatReadableDate(d)}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="iw-card" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b', marginBottom: 20 }}>
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="iw-card" style={{ textAlign: 'center', padding: 48, color: '#64748b' }}>
          <RefreshCw size={24} className="spinning-icon" style={{ margin: '0 auto 10px' }} />
          <div>Loading Innovation Week 2027 schedule...</div>
        </div>
      ) : groupedByDay.length === 0 ? (
        <div className="iw-card" style={{ textAlign: 'center', padding: 48, color: '#64748b' }}>
          <Calendar size={32} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>No Innovation Week Events Found</div>
          <div style={{ fontSize: 13 }}>
            {events.length === 0
              ? 'Published events scheduled by Innovation Week Administrators will appear here.'
              : 'Try adjusting your search query, day tab, or status filter.'}
          </div>
        </div>
      ) : (
        groupedByDay.map((group) => (
          <section key={group.dateIso || `day-${group.dayNum}`} className="iw-day-section">
            <div className="iw-day-header">
              <h2 className="iw-day-heading">{formatDayHeading(group.dateIso, group.dayNum)}</h2>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748b' }}>
                {group.events.length} Event{group.events.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="iw-events-stage">
              {/* Full-height Continuous Vertical Side Marquees (run through all events, hidden below 1120px) */}
              <div className="iw-side-rail iw-side-rail-left" aria-hidden="true">
                <div className="iw-side-rail-line">
                  <span className="iw-side-rail-pulse iw-pulse-up" />
                </div>
                <div className="iw-side-marquee-fill iw-fill-left" />
              </div>

              <div className="iw-side-rail iw-side-rail-right" aria-hidden="true">
                <div className="iw-side-marquee-fill iw-fill-right" />
                <div className="iw-side-rail-line">
                  <span className="iw-side-rail-pulse iw-pulse-down" />
                </div>
              </div>

              <div className="iw-events-grid">
              {group.events.map((ev) => {
                const daySessions = ev.sessions?.filter((s) => !group.dateIso || s.date === group.dateIso) || [];
                const displaySession = daySessions[0] || ev.sessions?.[0] || {};
                const catStyle = getCategoryStyle(ev.category);
                const statusClass =
                  ev.status === 'Active'
                    ? 'iw-status-active'
                    : ev.status === 'Completed'
                      ? 'iw-status-completed'
                      : 'iw-status-upcoming';

                const fallbackThumb = ev.order
                  ? `/iw2027-events/${String(ev.order).padStart(2, '0')}.webp`
                  : '';
                const thumbSrc = ev.posterUrl || fallbackThumb;

                return (
                  <article key={`${group.dateIso || 'tba'}_${ev.id}`} className="iw-event-card">
                    {/* Hover-only dark-mode Innovation Week 2027 kinetic marquee */}
                    <div className="iw-card-hover-marquee" aria-hidden="true">
                      <div className="iw-card-mq-rows">
                        {[
                          { dir: 'rtl', solid: true, dur: '26s' },
                          { dir: 'ltr', solid: false, dur: '30s' },
                          { dir: 'rtl', solid: true, dur: '28s' }
                        ].map((row, rIdx) => (
                          <div key={rIdx} className={`iw-card-mq-track iw-card-mq-${row.dir}`} style={{ '--cmq-dur': row.dur }}>
                            {[0, 1].map((half) => (
                              <div key={half} className="iw-card-mq-seq">
                                {[0, 1, 2].map((rep) => (
                                  <span
                                    key={rep}
                                    className={`iw-card-mq-text ${row.solid ? 'is-solid' : 'is-outline'}`}
                                  >
                                    INNOVATION WEEK 2027 ·
                                  </span>
                                ))}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="iw-event-thumb-wrap">
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={ev.name}
                          className="iw-event-thumb"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: catStyle.color, background: catStyle.bg }}>
                          <Calendar size={32} />
                        </div>
                      )}
                      {ev.order && (
                        <span className="iw-event-num-badge">
                          #{String(ev.order).padStart(2, '0')}
                        </span>
                      )}
                    </div>

                    <div className="iw-event-body">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {ev.category && (
                          <span
                            className="iw-cat-pill"
                            style={{ color: '#0f172a', background: catStyle.bg, borderColor: catStyle.border }}
                          >
                            <span className="iw-cat-dot" style={{ background: catStyle.color }} />
                            {ev.category}
                          </span>
                        )}
                        <span className={`iw-status-badge ${statusClass}`}>{ev.status}</span>
                      </div>

                      <h3 style={{ margin: 0, fontSize: 17.5, fontWeight: 800, color: '#0f172a' }}>
                        {ev.name}
                      </h3>

                      {ev.description && (
                        <p style={{
                          margin: 0,
                          fontSize: 13.5,
                          color: '#475569',
                          lineHeight: 1.5
                        }}>
                          {ev.description}
                        </p>
                      )}

                      <div className="iw-event-footer">
                        <div className="iw-event-meta-row">
                          <div className="iw-meta-line">
                            <Calendar size={14} color="#190059" />
                            <span>{formatReadableDate(displaySession.date || ev.primaryDate)}</span>
                          </div>
                          <div className="iw-meta-line">
                            <Clock size={14} color="#190059" />
                            <span>
                              {displaySession.startTime && displaySession.startTime !== 'Dates TBA'
                                ? (displaySession.endTime
                                  ? `${displaySession.startTime} – ${displaySession.endTime}`
                                  : displaySession.startTime)
                                : 'Time TBA'}
                              {ev.sessions?.length > 1 ? ` (${ev.sessions.length} sessions)` : ''}
                            </span>
                          </div>
                          <div className="iw-meta-line">
                            <MapPin size={14} color="#190059" />
                            <span>{displaySession.venue || ev.primaryVenue || 'VIT Vellore'}</span>
                          </div>
                        </div>

                        <div className="iw-event-action">
                          <button
                            type="button"
                            className="iw-btn-primary"
                            onClick={() => setSelectedEvent(ev)}
                          >
                            <span>Start Scanning</span>
                            <ArrowRight size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
              </div>
            </div>
          </section>
        ))
      )}

      {/* Event Details Modal (Public Read-Only View) */}
      {selectedEvent && (
        <div className="iw-modal-backdrop" onClick={() => setSelectedEvent(null)}>
          <div
            className="iw-modal-card iw-event-details-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 940, width: '100%' }}
          >
            <div className="iw-modal-split-body">
              {/* Left Column: Full Vertical Poster with Blurred Side Backdrop */}
              {(selectedEvent.posterUrl || selectedEvent.order) && (() => {
                const modalPosterSrc = selectedEvent.posterUrl || `/iw2027-events/${String(selectedEvent.order).padStart(2, '0')}.webp`;
                return (
                  <div className="iw-modal-poster-pane">
                    <img
                      src={modalPosterSrc}
                      alt=""
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        filter: 'blur(22px) brightness(0.7)',
                        transform: 'scale(1.18)',
                        pointerEvents: 'none'
                      }}
                    />
                    <img
                      src={modalPosterSrc}
                      alt={selectedEvent.name}
                      style={{
                        position: 'relative',
                        zIndex: 1,
                        height: '100%',
                        width: 'auto',
                        maxWidth: '100%',
                        objectFit: 'contain',
                        display: 'block',
                        boxShadow: '0 8px 28px rgba(0, 0, 0, 0.38)'
                      }}
                    />
                  </div>
                );
              })()}

              {/* Right Column: All Event Details & Actions (fits in one screen, no scroll) */}
              <div className="iw-modal-details-pane">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {selectedEvent.category && (
                        <span
                          className="iw-cat-pill"
                          style={{
                            color: '#0f172a',
                            background: getCategoryStyle(selectedEvent.category).bg,
                            borderColor: getCategoryStyle(selectedEvent.category).border
                          }}
                        >
                          <span className="iw-cat-dot" style={{ background: getCategoryStyle(selectedEvent.category).color }} />
                          {selectedEvent.category}
                        </span>
                      )}
                      <span className={`iw-status-badge ${
                        selectedEvent.status === 'Active'
                          ? 'iw-status-active'
                          : selectedEvent.status === 'Completed'
                            ? 'iw-status-completed'
                            : 'iw-status-upcoming'
                      }`}>
                        {selectedEvent.status}
                      </span>
                    </div>
                    <h2 style={{ margin: '10px 0 0', fontSize: 22, fontWeight: 800, color: '#190059', lineHeight: 1.2 }}>
                      {selectedEvent.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="iw-btn-secondary"
                    onClick={() => setSelectedEvent(null)}
                    style={{ padding: 6, flexShrink: 0 }}
                    aria-label="Close event details"
                  >
                    <X size={16} />
                  </button>
                </div>

                {selectedEvent.description && (
                  <p style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.55, margin: '0 0 12px' }}>
                    {selectedEvent.description}
                  </p>
                )}

                {Array.isArray(selectedEvent.highlights) && selectedEvent.highlights.length > 0 && (
                  <ul style={{ margin: '0 0 12px', paddingLeft: 18, color: '#334155', fontSize: 13, lineHeight: 1.55 }}>
                    {selectedEvent.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}

                {selectedEvent.capacity && (
                  <div className="iw-meta-line" style={{ marginBottom: 12 }}>
                    <Users size={15} color="#190059" />
                    <span>Event Capacity: {selectedEvent.capacity} participants</span>
                  </div>
                )}

                <h4 style={{ margin: '4px 0 8px', fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
                  Scheduled Sessions
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                  {(selectedEvent.sessions || []).map((s) => (
                    <div
                      key={s.id}
                      style={{
                        padding: '10px 14px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: 10,
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        fontSize: 13
                      }}
                    >
                      <div>
                        <strong style={{ color: '#190059' }}>{s.label}</strong>
                        <div style={{ color: '#475569', fontSize: 12.5 }}>{s.venue}</div>
                      </div>
                      <div style={{ textAlign: 'right', color: '#334155' }}>
                        <div style={{ fontWeight: 600 }}>{formatReadableDate(s.date)}</div>
                        <div style={{ fontSize: 12.5 }}>
                          {s.endTime
                            ? `${s.startTime} – ${s.endTime}`
                            : (s.startTime && s.startTime !== 'Dates TBA' ? s.startTime : 'Time TBA')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 'auto', display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
                  <button type="button" className="iw-btn-secondary" onClick={() => setSelectedEvent(null)}>
                    Close
                  </button>
                  <button
                    type="button"
                    className="iw-btn-primary iw-modal-scan-btn"
                    onClick={() => {
                      const targetId = selectedEvent.id;
                      setSelectedEvent(null);
                      onCoordinatorLoginClick?.(targetId);
                    }}
                  >
                    <ShieldCheck size={15} />
                    <span>Coordinator Sign-In to Scan</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* InnoPass Sample Preview Modal */}
      {showPassPreview && (
        <div className="iw-modal-backdrop" onClick={() => setShowPassPreview(false)}>
          <div
            className="iw-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 920, width: '100%', background: '#ffffff', borderRadius: 20, overflow: 'hidden' }}
          >
            <div style={{ padding: '20px 24px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a', fontFamily: 'var(--font-primary)' }}>
                  InnoPass · Coordinator Pass Preview
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                  Sample pass generated after Alpha Unit coordinator registration.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPassPreview(false)}
                aria-label="Close pass preview"
                style={{ width: 34, height: 34, borderRadius: 9999, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '20px 24px 24px', background: '#f8fafc', display: 'flex', justifyContent: 'center' }}>
              <img
                src="/innopass-preview.webp"
                alt="InnoPass Coordinator Pass Preview"
                style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 12, boxShadow: '0 10px 30px rgba(15, 23, 42, 0.12)' }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Alpha Unit Onboarding & Dynamic InnoPass Generator Modal */}
      {showOnboarding && (
        <AlphaUnitOnboardingModal
          events={events}
          onClose={() => setShowOnboarding(false)}
          onJoined={(savedPass) => {
            setShowOnboarding(false);
            onPassJoined?.(savedPass);
          }}
        />
      )}
    </div>
  );
}
