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

function formatDayHeading(isoDate, dayNumber) {
  if (!isoDate) return `DAY ${dayNumber || 1}`;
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
  if (!isoDate) return 'Date TBD';
  const dt = new Date(`${isoDate}T00:00:00`);
  if (isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function EventsListingView({ onCoordinatorLoginClick }) {
  const [events, setEvents] = useState([]);
  const [dates, setDates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDay, setSelectedDay] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedEvent, setSelectedEvent] = useState(null);

  const loadEvents = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetchPublicEvents();
      setEvents(Array.isArray(res?.events) ? res.events : []);
      setDates(Array.isArray(res?.dates) ? res.dates : []);
    } catch (err) {
      setError(err?.message || 'Unable to load Innovation Week 2027 events. Ensure the local backend server is running.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (statusFilter !== 'ALL' && ev.status !== statusFilter) return false;
      if (selectedDay !== 'ALL') {
        const hasDay = ev.sessions?.some((s) => s.date === selectedDay) || ev.primaryDate === selectedDay;
        if (!hasDay) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = ev.name?.toLowerCase().includes(q);
        const matchesDesc = ev.description?.toLowerCase().includes(q);
        const matchesVenue = ev.primaryVenue?.toLowerCase().includes(q) ||
          ev.sessions?.some((s) => s.venue?.toLowerCase().includes(q));
        if (!matchesName && !matchesDesc && !matchesVenue) return false;
      }
      return true;
    });
  }, [events, statusFilter, selectedDay, searchQuery]);

  // Group events chronologically by scheduled session date (or primary date)
  const groupedByDay = useMemo(() => {
    const dayDates = dates.length > 0
      ? (selectedDay === 'ALL' ? dates : dates.filter((d) => d === selectedDay))
      : Array.from(new Set(filteredEvents.map((e) => e.primaryDate).filter(Boolean))).sort();

    const groups = dayDates.map((dateIso) => {
      const dayNum = (dates.indexOf(dateIso) >= 0 ? dates.indexOf(dateIso) : dayDates.indexOf(dateIso)) + 1;
      const evs = filteredEvents.filter((ev) =>
        ev.sessions?.some((s) => s.date === dateIso) || (!ev.sessions?.length && ev.primaryDate === dateIso)
      );
      return { dateIso, dayNum, events: evs };
    }).filter((g) => g.events.length > 0);

    const unscheduled = filteredEvents.filter((ev) => !ev.primaryDate && (!ev.sessions || ev.sessions.length === 0));
    if (unscheduled.length > 0 && selectedDay === 'ALL') {
      groups.push({ dateIso: '', dayNum: groups.length + 1, events: unscheduled });
    }

    return groups;
  }, [filteredEvents, dates, selectedDay]);

  return (
    <div>
      {/* Institutional Hero */}
      <section className="iw-hero-banner">
        <div>
          <h1 className="iw-hero-title">Innovation Week 2027</h1>
          <p className="iw-hero-desc">
            Official VIT-IST event schedule and public programme directory. Explore sessions, timings, and venues across Innovation Week 2027.
          </p>
        </div>
        <div className="iw-hero-badge">
          <img
            src="/innovation-week-2027-logo.png"
            alt="Innovation Week 2027"
            style={{ height: 40, width: 'auto', objectFit: 'contain', filter: 'brightness(1.15)' }}
          />
          <div>
            <div style={{ fontSize: 12, opacity: 0.85, fontWeight: 600 }}>Published Events</div>
            <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>{events.length}</div>
          </div>
        </div>
      </section>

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

        <select
          className="iw-input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ width: 'auto', minWidth: 140 }}
        >
          <option value="ALL">All Statuses</option>
          <option value="Upcoming">Upcoming</option>
          <option value="Active">Active</option>
          <option value="Completed">Completed</option>
        </select>

        <button type="button" className="iw-btn-secondary" onClick={loadEvents} disabled={isLoading}>
          <RefreshCw size={14} className={isLoading ? 'spinning-icon' : ''} />
          <span>Refresh</span>
        </button>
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

            <div className="iw-events-grid">
              {group.events.map((ev) => {
                const daySessions = ev.sessions?.filter((s) => !group.dateIso || s.date === group.dateIso) || [];
                const displaySession = daySessions[0] || ev.sessions?.[0] || {};
                const statusClass =
                  ev.status === 'Active'
                    ? 'iw-status-active'
                    : ev.status === 'Completed'
                      ? 'iw-status-completed'
                      : 'iw-status-upcoming';

                return (
                  <article key={`${group.dateIso}_${ev.id}`} className="iw-event-card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
                        <span className={`iw-status-badge ${statusClass}`}>{ev.status}</span>
                        {ev.posterUrl && (
                          <img
                            src={ev.posterUrl}
                            alt={ev.name}
                            style={{ height: 34, width: 34, borderRadius: 6, objectFit: 'cover', border: '1px solid #e2e8f0' }}
                          />
                        )}
                      </div>

                      <h3 style={{ margin: '0 0 6px', fontSize: 16.5, fontWeight: 800, color: '#0f172a' }}>
                        {ev.name}
                      </h3>

                      {ev.description && (
                        <p style={{
                          margin: '0 0 12px',
                          fontSize: 13,
                          color: '#475569',
                          lineHeight: 1.5,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden'
                        }}>
                          {ev.description}
                        </p>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="iw-meta-line">
                          <Calendar size={14} color="#190059" />
                          <span>{formatReadableDate(displaySession.date || ev.primaryDate)}</span>
                        </div>
                        <div className="iw-meta-line">
                          <Clock size={14} color="#190059" />
                          <span>
                            {displaySession.startTime
                              ? `${displaySession.startTime} – ${displaySession.endTime || ''}`
                              : 'Schedule TBD'}
                            {ev.sessions?.length > 1 ? ` (${ev.sessions.length} sessions)` : ''}
                          </span>
                        </div>
                        <div className="iw-meta-line">
                          <MapPin size={14} color="#190059" />
                          <span>{displaySession.venue || ev.primaryVenue || 'VIT Campus'}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="iw-btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => setSelectedEvent(ev)}
                    >
                      <span>View Event Details</span>
                      <ArrowRight size={15} />
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}

      {/* Event Details Modal (Public Read-Only View) */}
      {selectedEvent && (
        <div className="iw-modal-backdrop" onClick={() => setSelectedEvent(null)}>
          <div className="iw-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
              <div>
                <span className={`iw-status-badge ${
                  selectedEvent.status === 'Active'
                    ? 'iw-status-active'
                    : selectedEvent.status === 'Completed'
                      ? 'iw-status-completed'
                      : 'iw-status-upcoming'
                }`}>
                  {selectedEvent.status}
                </span>
                <h2 style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 800, color: '#190059' }}>
                  {selectedEvent.name}
                </h2>
              </div>
              <button
                type="button"
                className="iw-btn-secondary"
                onClick={() => setSelectedEvent(null)}
                style={{ padding: 6 }}
                aria-label="Close event details"
              >
                <X size={16} />
              </button>
            </div>

            {selectedEvent.posterUrl && (
              <img
                src={selectedEvent.posterUrl}
                alt={selectedEvent.name}
                style={{ width: '100%', maxHeight: 220, objectFit: 'contain', background: '#f8fafc', borderRadius: 8, marginBottom: 14, border: '1px solid #e2e8f0' }}
              />
            )}

            {selectedEvent.description && (
              <p style={{ fontSize: 13.5, color: '#334155', lineHeight: 1.6, marginBottom: 16 }}>
                {selectedEvent.description}
              </p>
            )}

            {selectedEvent.capacity && (
              <div className="iw-meta-line" style={{ marginBottom: 14 }}>
                <Users size={15} color="#190059" />
                <span>Event Capacity: {selectedEvent.capacity} participants</span>
              </div>
            )}

            <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
              Scheduled Sessions
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20 }}>
              {(selectedEvent.sessions || []).map((s) => (
                <div
                  key={s.id}
                  style={{
                    padding: '10px 14px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: 8,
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
                    <div style={{ fontSize: 12.5 }}>{s.startTime} – {s.endTime}</div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap', borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
              <button type="button" className="iw-btn-secondary" onClick={() => setSelectedEvent(null)}>
                Close
              </button>
              <button
                type="button"
                className="iw-btn-primary"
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
      )}
    </div>
  );
}
