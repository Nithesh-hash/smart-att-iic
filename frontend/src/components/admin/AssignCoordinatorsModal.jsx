/**
 * Admin Coordinator Assignment Modal
 * Allows admins to assign/unassign coordinators to an event either by picking a registered user
 * or entering a Registration Number (`reg_no`), and toggle `is_active` for instant revocation.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { UserPlus, Trash2, X, ShieldCheck, UserX, UserCheck } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';

export default function AssignCoordinatorsModal({ event, onClose }) {
  const [coordinators, setCoordinators] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [selectedUserReg, setSelectedUserReg] = useState('');
  const [regNo, setRegNo] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [needsEmail, setNeedsEmail] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadData = useCallback(async () => {
    if (!event?.id) return;
    setIsLoading(true);
    try {
      const [coordRes, usersRes] = await Promise.all([
        apiRequest(`/api/events/${encodeURIComponent(event.id)}/coordinators`),
        apiRequest('/api/users').catch(() => ({ users: [] }))
      ]);
      setCoordinators(Array.isArray(coordRes?.coordinators) ? coordRes.coordinators : []);
      setAllUsers(Array.isArray(usersRes?.users) ? usersRes.users : []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to load assigned coordinators.' });
    } finally {
      setIsLoading(false);
    }
  }, [event?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const unassignedRegisteredUsers = useMemo(() => {
    const assignedIds = new Set(coordinators.map((c) => c.user_id));
    return allUsers.filter((u) => !assignedIds.has(u.id) && u.reg_no);
  }, [allUsers, coordinators]);

  const assignByReg = async (targetReg, overrideEmail = '', overrideName = '') => {
    const cleanReg = String(targetReg || '').trim().toUpperCase();
    if (!cleanReg) {
      setFeedback({ type: 'error', text: 'Select a user or enter a coordinator Registration Number.' });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const body = { reg_no: cleanReg };
      if (overrideEmail.trim()) body.email = overrideEmail.trim().toLowerCase();
      if (overrideName.trim()) body.name = overrideName.trim();

      const res = await apiRequest(`/api/events/${encodeURIComponent(event.id)}/coordinators`, {
        method: 'POST',
        body
      });

      setRegNo('');
      setSelectedUserReg('');
      setEmail('');
      setName('');
      setNeedsEmail(false);
      setFeedback({
        type: 'success',
        text: `Assigned ${res?.coordinator?.name || cleanReg} (${res?.coordinator?.reg_no || cleanReg}) to this event.`
      });
      await loadData();
    } catch (err) {
      if (err?.payload?.needsEmail) {
        setNeedsEmail(true);
      }
      setFeedback({ type: 'error', text: err.message || 'Could not assign coordinator.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAssignSubmit = (e) => {
    e.preventDefault();
    assignByReg(regNo || selectedUserReg, email, name);
  };

  const handleUnassign = async (coord) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/events/${encodeURIComponent(event.id)}/coordinators/${encodeURIComponent(coord.user_id)}`,
        { method: 'DELETE' }
      );
      setFeedback({ type: 'info', text: `Unassigned ${coord.reg_no || coord.email} from this event.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to unassign coordinator.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (coord) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const nextStatus = !coord.is_active;
      await apiRequest(`/api/users/${encodeURIComponent(coord.user_id)}/status`, {
        method: 'PATCH',
        body: { is_active: nextStatus }
      });
      setFeedback({
        type: 'info',
        text: `${coord.reg_no || coord.email} access ${nextStatus ? 'restored' : 'revoked'}.`
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to toggle coordinator status.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="manual-entry-modal-backdrop" onClick={onClose}>
      <div
        className="manual-entry-modal-content roster-manager-modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="manual-modal-header">
          <div className="modal-title-left">
            <ShieldCheck size={20} className="modal-icon-purple" />
            <div>
              <h4 className="modal-title-text">Assign Event Coordinators</h4>
              <p className="roster-modal-event-sub">{event?.eventName}</p>
            </div>
          </div>
          <button type="button" className="btn-close-modal" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {feedback && (
          <div className={`roster-feedback-banner type-${feedback.type}`} style={{ marginBottom: 12 }}>
            <span>{feedback.text}</span>
            <button type="button" className="btn-close-banner" onClick={() => setFeedback(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        <form onSubmit={handleAssignSubmit} style={{ marginBottom: 16 }}>
          {unassignedRegisteredUsers.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 4 }}>
                Pick a Registered User:
              </label>
              <select
                className="exact-form-input"
                value={selectedUserReg}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedUserReg(val);
                  if (val) setRegNo(val);
                }}
                disabled={isSubmitting}
              >
                <option value="">-- Select registered user by Name / Reg No --</option>
                {unassignedRegisteredUsers.map((u) => (
                  <option key={u.id} value={u.reg_no}>
                    {u.name} — {u.reg_no} ({u.email})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="exact-form-input"
              style={{ flex: '1 1 180px', textTransform: 'uppercase' }}
              placeholder="Or enter Reg. No (e.g. 24BCE1001)"
              value={regNo}
              onChange={(e) => {
                setRegNo(e.target.value.toUpperCase());
                setSelectedUserReg('');
              }}
              disabled={isSubmitting}
            />
            {needsEmail && (
              <>
                <input
                  type="email"
                  className="exact-form-input"
                  style={{ flex: '1 1 220px' }}
                  placeholder="College Mail ID"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                />
                <input
                  type="text"
                  className="exact-form-input"
                  style={{ flex: '1 1 160px' }}
                  placeholder="Coordinator Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={isSubmitting}
                />
              </>
            )}
            <button
              type="submit"
              className="btn-upload-roster-purple"
              disabled={isSubmitting}
            >
              <UserPlus size={14} />
              <span>{isSubmitting ? 'Assigning...' : 'Assign Coordinator'}</span>
            </button>
          </div>
        </form>

        <div className="roster-modal-table-wrap">
          {isLoading ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#6b7280' }}>Loading coordinators...</div>
          ) : coordinators.length > 0 ? (
            <table className="exact-admin-table roster-modal-table">
              <thead>
                <tr>
                  <th>Reg. No</th>
                  <th>Name & Email</th>
                  <th>Role</th>
                  <th>Access</th>
                  <th style={{ textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {coordinators.map((coord) => (
                  <tr key={coord.assignmentId}>
                    <td>
                      <span className="reg-badge-purple">{coord.reg_no || '—'}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: '#111827' }}>{coord.name}</div>
                      <div style={{ fontSize: 12, color: '#6b7280' }}>{coord.email}</div>
                    </td>
                    <td>
                      <span className="exact-event-type-badge">
                        {coord.role === 'admin' ? 'Admin' : 'Coordinator'}
                      </span>
                    </td>
                    <td>
                      <span className={`breakdown-status-badge ${coord.is_active ? 'st-attended' : 'st-absent'}`}>
                        {coord.is_active ? 'Active' : 'Revoked'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        {coord.role !== 'admin' && (
                          <>
                            <button
                              type="button"
                              className="btn-admin-breakdown"
                              disabled={isSubmitting}
                              onClick={() => handleToggleActive(coord)}
                              title={coord.is_active ? 'Revoke access immediately' : 'Restore access'}
                            >
                              {coord.is_active ? <UserX size={13} /> : <UserCheck size={13} />}
                              <span>{coord.is_active ? 'Revoke' : 'Activate'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn-delete-row-att"
                              disabled={isSubmitting}
                              onClick={() => handleUnassign(coord)}
                              title="Unassign coordinator from this event"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="roster-modal-empty">
              <h5>No Coordinators Assigned</h5>
              <p>Select a registered user or enter a registration number above to assign them to this event.</p>
            </div>
          )}
        </div>

        <div className="roster-modal-footer">
          <span style={{ fontSize: 12.5, color: '#6b7280' }}>
            Total Assigned: {coordinators.length}
          </span>
          <button type="button" className="btn-cancel-modal" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
