/**
 * Event CRUD, Coordinator Assignment (by reg_no), and Coordinator Access Control Routes
 */

const express = require('express');
const { getDb } = require('../db/firebaseAdmin');
const {
  normalizeEmail,
  normalizeRegNo,
  hashPassword
} = require('../auth/password');
const {
  requireAuth,
  requireAdmin,
  sanitizeUser,
  invalidateUserCache
} = require('../auth/middleware');
const { autoAssignAdminsToEvent } = require('../seed/seedAdmin');

const router = express.Router();

function resolveSchoolAndBatch(regNo, explicitSchool, explicitBatch) {
  const cleanReg = normalizeRegNo(regNo);
  let school = explicitSchool || '';
  if (!school && /^\d{2}[A-Z]{3}\d{4}$/.test(cleanReg)) {
    const branch = cleanReg.substring(2, 5);
    const defaultSchools = require('../config/schools.json');
    for (const [sch, branches] of Object.entries(defaultSchools)) {
      if (Array.isArray(branches) && branches.includes(branch)) {
        school = sch;
        break;
      }
    }
  }
  const batch = explicitBatch || (/^\d{2}/.test(cleanReg) ? `20${cleanReg.substring(0, 2)}` : '');
  return { school: school || 'VIT', batch };
}

/**
 * GET /api/events
 * Admins see all events; Coordinators see strictly their assigned events.
 */
router.get('/events', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    if (req.user.role === 'admin') {
      const snap = await db.collection('events').get();
      const events = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      return res.json({ events });
    }

    const assignSnap = await db
      .collection('event_assignments')
      .where('user_id', '==', req.user.id)
      .get();

    const assignedIds = [...new Set(assignSnap.docs.map((d) => d.data().event_id).filter(Boolean))];
    if (assignedIds.length === 0) {
      return res.json({ events: [] });
    }

    const eventDocs = await Promise.all(
      assignedIds.map((evId) => db.collection('events').doc(evId).get())
    );
    const events = eventDocs
      .filter((d) => d.exists)
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    return res.json({ events });
  } catch (err) {
    console.error('GET /api/events error:', err);
    return res.status(500).json({ error: 'Failed to load events.' });
  }
});

/**
 * POST /api/events (Admin only)
 * Creates an event and auto-assigns all active admin accounts.
 */
router.post('/events', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.eventName || !String(body.eventName).trim()) {
      return res.status(400).json({ error: 'Event name is required.' });
    }

    const db = getDb();
    const id = body.id || `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const eventPayload = {
      ...body,
      id,
      eventName: String(body.eventName).trim(),
      createdBy: req.user.email,
      createdAt: body.createdAt || now,
      updatedAt: now
    };

    await db.collection('events').doc(id).set(eventPayload);
    await autoAssignAdminsToEvent(db, id, req.user.email);

    return res.status(201).json({ event: eventPayload });
  } catch (err) {
    console.error('POST /api/events error:', err);
    return res.status(500).json({ error: 'Failed to create event.' });
  }
});

/**
 * PATCH /api/events/:eventId (Admin only)
 */
router.patch('/events/:eventId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    const ref = db.collection('events').doc(eventId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const updated = {
      ...snap.data(),
      ...req.body,
      id: eventId,
      updatedAt: new Date().toISOString()
    };
    await ref.set(updated, { merge: true });
    return res.json({ event: updated });
  } catch (err) {
    console.error('PATCH /api/events/:eventId error:', err);
    return res.status(500).json({ error: 'Failed to update event.' });
  }
});

/**
 * DELETE /api/events/:eventId (Admin only)
 */
router.delete('/events/:eventId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();

    await db.collection('events').doc(eventId).delete();
    await db.collection('event_rosters').doc(eventId).delete().catch(() => {});

    const [assignSnap, attSnap] = await Promise.all([
      db.collection('event_assignments').where('event_id', '==', eventId).get(),
      db.collection('event_attendance_records').where('event_id', '==', eventId).get()
    ]);

    const deletes = [];
    assignSnap.docs.forEach((d) => deletes.push(d.ref.delete().catch(() => {})));
    attSnap.docs.forEach((d) => deletes.push(d.ref.delete().catch(() => {})));
    await Promise.all(deletes);

    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /api/events/:eventId error:', err);
    return res.status(500).json({ error: 'Failed to delete event.' });
  }
});

/**
 * GET /api/events/:eventId/coordinators (Admin only)
 */
router.get('/events/:eventId/coordinators', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();

    const assignSnap = await db
      .collection('event_assignments')
      .where('event_id', '==', eventId)
      .get();

    const coordinators = await Promise.all(
      assignSnap.docs.map(async (d) => {
        const a = d.data();
        const userSnap = await db.collection('users').doc(a.user_id).get();
        const u = userSnap.exists ? userSnap.data() : {};
        return {
          assignmentId: d.id,
          event_id: a.event_id,
          user_id: a.user_id,
          reg_no: u.reg_no || a.reg_no || '',
          email: u.email || a.email || '',
          name: u.name || a.name || 'Coordinator',
          role: u.role || a.role || 'coordinator',
          is_active: u.is_active !== false,
          assigned_by: a.assigned_by || '',
          assigned_at: a.assigned_at || ''
        };
      })
    );

    coordinators.sort((a, b) => (a.role === 'admin' ? -1 : 1));
    return res.json({ coordinators });
  } catch (err) {
    console.error('GET /api/events/:eventId/coordinators error:', err);
    return res.status(500).json({ error: 'Failed to load coordinators.' });
  }
});

/**
 * POST /api/events/:eventId/coordinators (Admin only)
 * Assign coordinator by registration number (`reg_no.trim().toUpperCase()`),
 * linking existing user or creating a coordinator user from directory/payload with bcrypt-hashed initial reg_no password.
 */
router.post('/events/:eventId/coordinators', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const regNo = normalizeRegNo(req.body?.reg_no);
    if (!regNo || regNo.length < 4) {
      return res.status(400).json({ error: 'Valid registration number (reg_no) is required.' });
    }

    const db = getDb();
    const eventSnap = await db.collection('events').doc(eventId).get();
    if (!eventSnap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    // 1. Lookup existing user by reg_no
    let userSnap = await db.collection('users').where('reg_no', '==', regNo).limit(1).get();
    let userData = null;

    if (!userSnap.empty) {
      const docSnap = userSnap.docs[0];
      userData = { id: docSnap.id, ...docSnap.data() };
    } else {
      // 2. Look up student profile from students_directory or students collection
      const dirSnap = await db.collection('students_directory').doc(regNo).get();
      let dirData = dirSnap.exists ? dirSnap.data() : null;

      if (!dirData) {
        const legacyStuSnap = await db
          .collection('students')
          .where('registrationNumber', '==', regNo)
          .limit(1)
          .get();
        if (!legacyStuSnap.empty) {
          dirData = legacyStuSnap.docs[0].data();
        }
      }

      const resolvedEmail = normalizeEmail(req.body?.email || dirData?.email);
      if (!resolvedEmail) {
        return res.status(400).json({
          error: `No user or directory record found for ${regNo}. Please provide their VIT email to create coordinator credentials.`,
          needsEmail: true
        });
      }

      // Also check if another user already owns that email
      const emailCheck = await db.collection('users').where('email', '==', resolvedEmail).limit(1).get();
      if (!emailCheck.empty) {
        const docSnap = emailCheck.docs[0];
        userData = { id: docSnap.id, ...docSnap.data() };
      } else {
        const now = new Date().toISOString();
        const userId = `usr_${regNo}`;
        const { school, batch } = resolveSchoolAndBatch(
          regNo,
          req.body?.school || dirData?.school,
          req.body?.batch || dirData?.batch
        );
        const passwordHash = await hashPassword(regNo);
        userData = {
          id: userId,
          email: resolvedEmail,
          reg_no: regNo,
          name: String(req.body?.name || dirData?.name || `Coordinator ${regNo}`).trim(),
          school,
          department: String(req.body?.department || dirData?.department || '').trim(),
          batch,
          role: 'coordinator',
          is_active: true,
          password_hash: passwordHash,
          created_at: now,
          updated_at: now
        };
        await db.collection('users').doc(userId).set(userData);
      }
    }

    // 3. Upsert deterministic composite assignment `(event_id, user_id)`
    const assignmentId = `${eventId}__${userData.id}`;
    const assignPayload = {
      id: assignmentId,
      event_id: eventId,
      user_id: userData.id,
      reg_no: userData.reg_no || regNo,
      email: userData.email,
      name: userData.name || regNo,
      role: userData.role || 'coordinator',
      assigned_by: req.user.email,
      assigned_at: new Date().toISOString()
    };

    await db.collection('event_assignments').doc(assignmentId).set(assignPayload, { merge: true });
    invalidateUserCache(userData.id);

    return res.status(201).json({
      success: true,
      assignment: assignPayload,
      coordinator: sanitizeUser(userData)
    });
  } catch (err) {
    console.error('POST /api/events/:eventId/coordinators error:', err);
    return res.status(500).json({ error: 'Failed to assign coordinator.' });
  }
});

/**
 * DELETE /api/events/:eventId/coordinators/:userId (Admin only)
 */
router.delete('/events/:eventId/coordinators/:userId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId, userId } = req.params;
    const db = getDb();
    const assignmentId = `${eventId}__${userId}`;
    await db.collection('event_assignments').doc(assignmentId).delete();
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE coordinator assignment error:', err);
    return res.status(500).json({ error: 'Failed to unassign coordinator.' });
  }
});

/**
 * GET /api/users (Admin only)
 */
router.get('/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const snap = await db.collection('users').get();
    const users = snap.docs.map((d) => sanitizeUser({ id: d.id, ...d.data() }));
    return res.json({ users });
  } catch (err) {
    console.error('GET /api/users error:', err);
    return res.status(500).json({ error: 'Failed to list users.' });
  }
});

/**
 * PATCH /api/users/:userId/status (Admin only)
 * Instant access revocation via `is_active` flag.
 */
router.patch('/users/:userId/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { userId } = req.params;
    const isActive = Boolean(req.body?.is_active);
    const db = getDb();
    const ref = db.collection('users').doc(userId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'User not found.' });
    }

    await ref.set({ is_active: isActive, updated_at: new Date().toISOString() }, { merge: true });
    invalidateUserCache(userId);

    const updated = { id: snap.id, ...snap.data(), is_active: isActive };
    return res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    console.error('PATCH /api/users/:userId/status error:', err);
    return res.status(500).json({ error: 'Failed to update user status.' });
  }
});

module.exports = router;
