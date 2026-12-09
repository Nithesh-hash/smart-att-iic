/**
 * Edit Registered Event Modal
 * Allows editing timing, date, venue, multi-day schedule, and event details
 * directly from Admin Panel -> Events.
 */

import React, { useState } from 'react';
import { Pencil, X, Plus, Trash2 } from 'lucide-react';
import { EVENT_TYPES, SCHOOL_OPTIONS, updateEvent } from '../../services/dataService';

const HOURS_LIST = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const MINUTES_LIST = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

function parseTimeString(timeStr, fallback = { hour: '9', minute: '00', modifier: 'AM' }) {
  if (!timeStr || typeof timeStr !== 'string') return fallback;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return fallback;
  const rawHour = String(parseInt(match[1], 10));
  const rawMin = match[2].padStart(2, '0');
  const rawMod = match[3].toUpperCase();
  return {
    hour: HOURS_LIST.includes(rawHour) ? rawHour : fallback.hour,
    minute: rawMin,
    modifier: rawMod === 'PM' ? 'PM' : 'AM'
  };
}

function buildEditableDay(d, idx) {
  const start = parseTimeString(d?.startTime, { hour: '9', minute: '00', modifier: 'AM' });
  const end = parseTimeString(d?.endTime, { hour: '5', minute: '00', modifier: 'PM' });
  return {
    dayIndex: d?.dayIndex || idx + 1,
    date: d?.date || '',
    venue: d?.venue || '',
    fromHour: start.hour,
    fromMinute: start.minute,
    fromModifier: start.modifier,
    toHour: end.hour,
    toMinute: end.minute,
    toModifier: end.modifier
  };
}

export default function EditEventModal({ event, onSaved, onClose }) {
  const initialDays = Array.isArray(event?.days) && event.days.length > 0
    ? event.days.map((d, i) => buildEditableDay(d, i))
    : [buildEditableDay({ date: event?.date || '', venue: event?.venue || '' }, 0)];

  const [eventName, setEventName] = useState(event?.eventName || '');
  const [coordinatorName, setCoordinatorName] = useState(event?.coordinatorName || '');
  const [school, setSchool] = useState(event?.school || 'SCOPE');
  const [phoneNumber, setPhoneNumber] = useState(event?.phoneNumber || event?.coordinatorContact || '');
  const [eventType, setEventType] = useState(event?.eventType || EVENT_TYPES[0]);
  const [isMultiDay, setIsMultiDay] = useState(
    Boolean(event?.isMultiDay || initialDays.length > 1)
  );
  const [days, setDays] = useState(initialDays);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleToggleMultiDay = (checked) => {
    setIsMultiDay(checked);
    if (checked && days.length < 2) {
      setDays((prev) => [
        ...prev,
        buildEditableDay({ dayIndex: 2, date: '', venue: prev[0]?.venue || '' }, 1)
      ]);
    } else if (!checked && days.length > 1) {
      setDays((prev) => [prev[0]]);
    }
  };

  const handleDayChange = (idx, field, value) => {
    setDays((prev) =>
      prev.map((d, i) => (i === idx ? { ...d, [field]: value } : d))
    );
  };

  const handleAddDay = () => {
    setDays((prev) => [
      ...prev,
      buildEditableDay({ dayIndex: prev.length + 1, venue: prev[0]?.venue || '' }, prev.length)
    ]);
  };

  const handleRemoveDay = (idx) => {
    if (days.length <= 2) return;
    setDays((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((d, i) => ({ ...d, dayIndex: i + 1 }))
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!eventName.trim()) {
      setErrorMsg('Event name is required.');
      return;
    }
    if (!coordinatorName.trim()) {
      setErrorMsg('Faculty coordinator name is required.');
      return;
    }

    const activeDays = isMultiDay ? days : [days[0]];
    for (let i = 0; i < activeDays.length; i++) {
      if (!activeDays[i].date) {
        setErrorMsg(`Please select a date for Day ${i + 1}.`);
        return;
      }
      if (!activeDays[i].venue.trim()) {
        setErrorMsg(`Please enter a venue for Day ${i + 1}.`);
        return;
      }
    }

    const compiledDays = activeDays.map((d, i) => ({
      dayIndex: i + 1,
      date: d.date,
      venue: d.venue.trim(),
      startTime: `${d.fromHour}:${d.fromMinute} ${d.fromModifier}`,
      endTime: `${d.toHour}:${d.toMinute} ${d.toModifier}`
    }));

    setIsSaving(true);
    try {
      const updated = await updateEvent(event.id, {
        eventName: eventName.trim(),
        coordinatorName: coordinatorName.trim(),
        school: school.trim() || 'SCOPE',
        phoneNumber: phoneNumber.trim(),
        coordinatorContact: phoneNumber.trim(),
        eventType,
        isMultiDay: Boolean(isMultiDay && compiledDays.length > 1),
        days: compiledDays
      });
      if (onSaved) onSaved(updated);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to update event.');
    } finally {
      setIsSaving(false);
    }
  };

  const renderMinuteOptions = (currentMinute) => {
    const mins = MINUTES_LIST.includes(currentMinute)
      ? MINUTES_LIST
      : [...MINUTES_LIST, currentMinute].sort();
    return mins.map((m) => (
      <option key={m} value={m}>{m}</option>
    ));
  };

  return (
    <div className="manual-entry-modal-backdrop" onClick={onClose}>
      <div
        className="manual-entry-modal-content edit-event-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="manual-modal-header">
          <div className="modal-title-left">
            <Pencil size={18} className="modal-icon-purple" />
            <div>
              <h4 className="modal-title-text">Edit Registered Event</h4>
              <p className="roster-modal-event-sub">Update timing, date, venue, or coordinator details</p>
            </div>
          </div>
          <button type="button" className="btn-close-modal" onClick={onClose} aria-label="Close edit modal">
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div className="roster-feedback-banner type-error" style={{ marginBottom: 12 }}>
            <span>{errorMsg}</span>
            <button type="button" className="btn-close-banner" onClick={() => setErrorMsg('')}>
              <X size={14} />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="edit-event-form-scroll">
          <div className="edit-event-fields-grid">
            <div className="exact-form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="exact-form-label">Event Name</label>
              <input
                type="text"
                className="exact-form-input"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                required
              />
            </div>

            <div className="exact-form-group">
              <label className="exact-form-label">Faculty Coordinator</label>
              <input
                type="text"
                className="exact-form-input"
                value={coordinatorName}
                onChange={(e) => setCoordinatorName(e.target.value)}
                required
              />
            </div>

            <div className="exact-form-group">
              <label className="exact-form-label">School</label>
              <select
                className="exact-form-input"
                value={school}
                onChange={(e) => setSchool(e.target.value)}
              >
                {SCHOOL_OPTIONS.map((sc) => (
                  <option key={sc} value={sc}>{sc}</option>
                ))}
              </select>
            </div>

            <div className="exact-form-group">
              <label className="exact-form-label">Phone Number</label>
              <input
                type="text"
                className="exact-form-input"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit contact"
              />
            </div>

            <div className="exact-form-group">
              <label className="exact-form-label">Event Type</label>
              <select
                className="exact-form-input"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="exact-checkbox-group" style={{ margin: '8px 0 14px' }}>
            <input
              id="edit-multiday-toggle"
              type="checkbox"
              className="exact-checkbox-input"
              checked={isMultiDay}
              onChange={(e) => handleToggleMultiDay(e.target.checked)}
            />
            <label htmlFor="edit-multiday-toggle" className="exact-checkbox-label">
              Multi-day Event
            </label>
          </div>

          {(isMultiDay ? days : [days[0]]).map((day, idx) => (
            <div key={idx} className="edit-event-day-box">
              <div className="edit-event-day-header">
                <span className="multiday-day-badge">
                  {isMultiDay ? `Day ${idx + 1}` : 'Schedule & Timing'}
                </span>
                {isMultiDay && days.length > 2 && (
                  <button
                    type="button"
                    className="btn-clear-roster-outline"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => handleRemoveDay(idx)}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                )}
              </div>

              <div className="edit-event-fields-grid">
                <div className="exact-form-group">
                  <label className="exact-form-label">Date</label>
                  <input
                    type="date"
                    className="exact-form-input"
                    value={day.date}
                    onChange={(e) => handleDayChange(idx, 'date', e.target.value)}
                    required
                  />
                </div>

                <div className="exact-form-group">
                  <label className="exact-form-label">Venue</label>
                  <input
                    type="text"
                    className="exact-form-input"
                    value={day.venue}
                    onChange={(e) => handleDayChange(idx, 'venue', e.target.value)}
                    placeholder="Enter venue"
                    required
                  />
                </div>
              </div>

              <div className="exact-timing-container" style={{ gap: 20 }}>
                <div className="exact-timing-col">
                  <span className="timing-label-sub">From</span>
                  <div className="timing-dropdowns-row">
                    <select
                      className="exact-select-mini"
                      value={day.fromHour}
                      onChange={(e) => handleDayChange(idx, 'fromHour', e.target.value)}
                    >
                      {HOURS_LIST.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                    <select
                      className="exact-select-mini"
                      value={day.fromMinute}
                      onChange={(e) => handleDayChange(idx, 'fromMinute', e.target.value)}
                    >
                      {renderMinuteOptions(day.fromMinute)}
                    </select>
                    <select
                      className="exact-select-mini"
                      value={day.fromModifier}
                      onChange={(e) => handleDayChange(idx, 'fromModifier', e.target.value)}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>

                <div className="exact-timing-col">
                  <span className="timing-label-sub">To</span>
                  <div className="timing-dropdowns-row">
                    <select
                      className="exact-select-mini"
                      value={day.toHour}
                      onChange={(e) => handleDayChange(idx, 'toHour', e.target.value)}
                    >
                      {HOURS_LIST.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                    <select
                      className="exact-select-mini"
                      value={day.toMinute}
                      onChange={(e) => handleDayChange(idx, 'toMinute', e.target.value)}
                    >
                      {renderMinuteOptions(day.toMinute)}
                    </select>
                    <select
                      className="exact-select-mini"
                      value={day.toModifier}
                      onChange={(e) => handleDayChange(idx, 'toModifier', e.target.value)}
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {isMultiDay && (
            <button
              type="button"
              className="btn-add-day-pill"
              style={{ marginBottom: 14 }}
              onClick={handleAddDay}
            >
              <Plus size={14} /> Add Another Day
            </button>
          )}

          <div className="roster-modal-footer">
            <button type="button" className="btn-cancel-modal" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn-upload-roster-purple"
              disabled={isSaving}
            >
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
