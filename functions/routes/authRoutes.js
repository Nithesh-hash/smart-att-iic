/**
 * No-OTP Credential Authentication Routes
 * - POST /api/auth/login: VIT email (lowercase) + reg_no/password (bcrypt-verified) -> HttpOnly cookie
 * - POST /api/auth/logout: Clears HttpOnly session cookie
 * - GET  /api/auth/me: Returns authenticated user profile & assigned event count
 */

const express = require('express');
const { getDb } = require('../db/firebaseAdmin');
const {
  normalizeEmail,
  normalizeRegNo,
  isValidVitEmail,
  hashPassword,
  verifyPassword
} = require('../auth/password');
const {
  issueSessionCookie,
  clearSessionCookie,
  sanitizeUser,
  requireAuth
} = require('../auth/middleware');
const { ensureAdminSeeded } = require('../seed/seedAdmin');

const router = express.Router();

router.post('/register', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = normalizeEmail(req.body?.email);
    const regNo = normalizeRegNo(req.body?.reg_no || req.body?.password);

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!isValidVitEmail(email)) {
      return res.status(400).json({ error: 'Please use a valid college mail ID (@vitstudent.ac.in or @vit.ac.in).' });
    }
    if (!regNo || regNo.length < 6) {
      return res.status(400).json({ error: 'Registration number (password) must be at least 6 characters.' });
    }

    const db = getDb();
    await ensureAdminSeeded(db).catch(() => {});

    const [emailSnap, regSnap] = await Promise.all([
      db.collection('users').where('email', '==', email).limit(1).get(),
      db.collection('users').where('reg_no', '==', regNo).limit(1).get()
    ]);

    if (!emailSnap.empty || !regSnap.empty) {
      return res.status(409).json({ error: 'An account with this college mail ID or registration number already exists.' });
    }

    const userId = `usr_${regNo}`;
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(regNo);
    const userPayload = {
      id: userId,
      email,
      reg_no: regNo,
      name,
      role: 'coordinator',
      is_active: true,
      password_hash: passwordHash,
      created_at: now,
      updated_at: now
    };

    await db.collection('users').doc(userId).set(userPayload);
    issueSessionCookie(res, userPayload);

    return res.status(201).json({
      success: true,
      user: sanitizeUser(userPayload),
      assignedEventsCount: 0
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Registration failed.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '').trim();

    if (!email || !password) {
      return res.status(400).json({ error: 'VIT email and password (registration number) are required.' });
    }

    const db = getDb();
    await ensureAdminSeeded(db).catch((err) => {
      console.warn('Lazy admin seed warning:', err.message);
    });

    const userSnap = await db
      .collection('users')
      .where('email', '==', email)
      .limit(1)
      .get();

    if (userSnap.empty) {
      return res.status(401).json({ error: 'Invalid VIT email or registration number.' });
    }

    const userDoc = userSnap.docs[0];
    const userData = { id: userDoc.id, ...userDoc.data() };

    if (userData.is_active !== true) {
      return res.status(403).json({
        error: 'Your account has been deactivated by an administrator. Contact VIT-IST support.'
      });
    }

    const passwordValid = await verifyPassword(password, userData.password_hash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid VIT email or registration number.' });
    }

    issueSessionCookie(res, userData);

    let assignedEventsCount = 0;
    if (userData.role === 'admin') {
      const evSnap = await db.collection('events').get();
      assignedEventsCount = evSnap.size;
    } else {
      const assignSnap = await db
        .collection('event_assignments')
        .where('user_id', '==', userData.id)
        .get();
      assignedEventsCount = assignSnap.size;
    }

    return res.json({
      success: true,
      user: sanitizeUser(userData),
      assignedEventsCount
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Authentication service failed. Please try again.' });
  }
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  return res.json({ success: true });
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    let assignedEventsCount = 0;
    if (req.user.role === 'admin') {
      const evSnap = await db.collection('events').get();
      assignedEventsCount = evSnap.size;
    } else {
      const assignSnap = await db
        .collection('event_assignments')
        .where('user_id', '==', req.user.id)
        .get();
      assignedEventsCount = assignSnap.size;
    }

    return res.json({
      user: req.user,
      assignedEventsCount
    });
  } catch (err) {
    console.error('Auth me error:', err);
    return res.status(500).json({ error: 'Failed to load session profile.' });
  }
});

module.exports = router;
