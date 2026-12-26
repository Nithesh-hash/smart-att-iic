/**
 * Innovation Week 2027 — Express API Routes
 *
 * Three strictly separated access levels:
 * 1. Public (/public/*): published events listing & details (no credentials/scans exposed)
 * 2. Event Coordinator (/coordinator/*): HttpOnly JWT cookie (`iw2027_coord_session`),
 *    strictly scoped to assigned events + active status + session window/override.
 * 3. Admin (/admin/*): existing `requireAuth, requireAdmin` portal admin role only.
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const admin = require('firebase-admin');
const { getDb, isTestingMode } = require('../db/firebaseAdmin');
const { requireAuth, requireAdmin, issueSessionCookie } = require('../auth/middleware');
const iw = require('../services/innovationWeekService');
const {
  seedOfficialIW2027Events,
  ensureOfficialIW2027EventsSeeded
} = require('../seed/officialIW2027Events');
const {
  ADMIN_SEED_EMAIL,
  ADMIN_SEED_REG_NO,
  ADMIN_SEED_NAME,
  upsertAdminUser
} = require('../seed/seedAdmin');

const router = express.Router();

const COORD_COOKIE_NAME = 'iw2027_coord_session';
const COORD_JWT_SECRET = process.env.IW2027_JWT_SECRET || process.env.AUTH_JWT_SECRET || 'smart-att-iw2027-coord-secret-key';
const SESSION_MS = 12 * 60 * 60 * 1000;

function signCoordToken(coord) {
  return jwt.sign(
    {
      coordId: coord.id,
      email: coord.email,
      regNo: coord.regNo,
      role: 'iw_coordinator',
      isGlobalAdmin: Boolean(coord.isGlobalAdmin)
    },
    COORD_JWT_SECRET,
    { expiresIn: '12h' }
  );
}

function issueCoordCookie(res, coord) {
  const token = signCoordToken(coord);
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(COORD_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: SESSION_MS
  });
  return token;
}

function clearCoordCookie(res) {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(COORD_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/'
  });
}

async function requireCoordinatorAuth(req, res, next) {
  try {
    let token = req.cookies?.[COORD_COOKIE_NAME] || null;
    if (!token && req.headers?.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }
    if (!token) {
      return res.status(401).json({ error: 'Coordinator authentication required.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, COORD_JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Coordinator session expired or invalid. Please sign in again.' });
    }

    if (decoded.role !== 'iw_coordinator' || !decoded.coordId) {
      return res.status(403).json({ error: 'Invalid coordinator credential scope.' });
    }

    const db = getDb();
    if (decoded.isGlobalAdmin === true && iw.normalizeEmail(decoded.email) === ADMIN_SEED_EMAIL) {
      const adminUser = await upsertAdminUser(db);
      if (adminUser.is_active === false) {
        return res.status(403).json({ error: 'Administrator account is disabled.' });
      }
      req.coordinator = {
        id: decoded.coordId,
        name: adminUser.name || ADMIN_SEED_NAME,
        email: ADMIN_SEED_EMAIL,
        regNo: adminUser.reg_no || ADMIN_SEED_REG_NO,
        isActive: true,
        isGlobalAdmin: true,
        role: 'admin',
        assignedEventIds: []
      };
      return next();
    }

    const coordSnap = await db.collection(iw.COLLECTIONS.COORDINATORS).doc(decoded.coordId).get();
    if (!coordSnap.exists) {
      return res.status(401).json({ error: 'Coordinator account not found.' });
    }

    const coord = { id: coordSnap.id, ...coordSnap.data(), isGlobalAdmin: false };
    if (coord.isActive !== true) {
      return res.status(403).json({ error: 'Your coordinator access has been revoked by an administrator.' });
    }

    req.coordinator = coord;
    return next();
  } catch (err) {
    console.error('Coordinator auth middleware error:', err);
    return res.status(500).json({ error: 'Coordinator authorization check failed.' });
  }
}

/* ============================================================================
 * 1. PUBLIC EVENT LISTING & DETAILS (No auth required, zero sensitive data)
 * ============================================================================ */

function toPublicEvent(ev) {
  return {
    id: ev.id,
    order: ev.order || null,
    name: ev.name,
    description: ev.description || '',
    highlights: Array.isArray(ev.highlights) ? ev.highlights : [],
    posterUrl: ev.posterUrl || '',
    category: ev.category || 'Innovation Week',
    status: ev.status || 'Upcoming',
    capacity: ev.capacity || null,
    scanningEnabled: ev.scanningEnabled !== false,
    primaryDate: ev.primaryDate || '',
    primaryStartTime: ev.primaryStartTime || '',
    primaryEndTime: ev.primaryEndTime || '',
    primaryVenue: ev.primaryVenue || '',
    sessions: (ev.sessions || []).map((s) => ({
      id: s.id,
      eventId: s.eventId,
      label: s.label || 'Main Session',
      date: s.date || '',
      dayNumber: s.dayNumber || 1,
      startTime: s.startTime || '',
      endTime: s.endTime || '',
      venue: s.venue || '',
      scanningEnabled: s.scanningEnabled !== false
    }))
  };
}

function buildOpeningConfig(settingsData = {}) {
  const openingDate = String(settingsData?.openingDate || '2027-03-15').trim();
  const openingTime = String(settingsData?.openingTime || '09:00').trim();
  // Normalize HH:MM (24h) for exact Asia/Kolkata (+05:30) timestamp
  let hh = 9;
  let mm = 0;
  const m24 = openingTime.match(/^(\d{1,2}):(\d{2})$/);
  const m12 = openingTime.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (m24) {
    hh = Math.min(23, Math.max(0, parseInt(m24[1], 10)));
    mm = Math.min(59, Math.max(0, parseInt(m24[2], 10)));
  } else if (m12) {
    hh = parseInt(m12[1], 10);
    mm = m12[2] ? parseInt(m12[2], 10) : 0;
    const mod = m12[3].toUpperCase();
    if (mod === 'PM' && hh < 12) hh += 12;
    if (mod === 'AM' && hh === 12) hh = 0;
  }
  const time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return {
    openingDate,
    openingTime: time24,
    timeZone: 'Asia/Kolkata',
    isoTarget: `${openingDate}T${time24}:00+05:30`
  };
}

router.get('/public/events', async (req, res) => {
  try {
    const db = getDb();
    if (!isTestingMode()) {
      await ensureOfficialIW2027EventsSeeded(db);
    }
    const [evSnap, sessSnap, settingsSnap] = await Promise.all([
      db.collection(iw.COLLECTIONS.EVENTS).get(),
      db.collection(iw.COLLECTIONS.SESSIONS).get(),
      db.collection(iw.COLLECTIONS.SETTINGS).doc('global').get()
    ]);

    const publishedEvents = evSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((e) => !e.archived);
    const sessions = sessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const { events, dates } = iw.attachDayNumbersAndGroupEvents(publishedEvents, sessions);
    return res.json({
      events: events.map(toPublicEvent),
      dates,
      openingConfig: buildOpeningConfig(settingsSnap.exists ? settingsSnap.data() : {})
    });
  } catch (err) {
    console.error('GET /public/events error:', err);
    return res.status(500).json({ error: 'Failed to load Innovation Week 2027 events.' });
  }
});

router.get('/public/events/:eventId', async (req, res) => {
  try {
    const db = getDb();
    const [evSnap, allSessSnap] = await Promise.all([
      db.collection(iw.COLLECTIONS.EVENTS).doc(req.params.eventId).get(),
      db.collection(iw.COLLECTIONS.SESSIONS).get()
    ]);

    if (!evSnap.exists || evSnap.data()?.archived) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const ev = { id: evSnap.id, ...evSnap.data() };
    const sessions = allSessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const { events } = iw.attachDayNumbersAndGroupEvents([ev], sessions);
    return res.json({ event: toPublicEvent(events[0]) });
  } catch (err) {
    console.error('GET /public/events/:eventId error:', err);
    return res.status(500).json({ error: 'Failed to load event details.' });
  }
});

/* ============================================================================
 * 2. COORDINATOR AUTHENTICATION & EVENT-SCOPED SCANNING
 * ============================================================================ */

router.post('/coordinator/activate', async (req, res) => {
  try {
    const email = iw.normalizeEmail(req.body?.email);
    const regNo = iw.normalizeRegNo(req.body?.regNo);
    const activationCode = String(req.body?.activationCode || '').trim();
    const newPassword = String(req.body?.newPassword || '').trim();

    if (!iw.isValidVitStudentEmail(email)) {
      return res.status(400).json({ error: 'Coordinator email must end with @vitstudent.ac.in.' });
    }
    if (!iw.isValidVitRegNo(regNo)) {
      return res.status(400).json({ error: 'Please enter a valid 9-character VIT registration number.' });
    }
    if (!activationCode || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Activation code and a new password (at least 8 characters) are required.' });
    }
    if (iw.normalizeRegNo(newPassword) === regNo) {
      return res.status(400).json({ error: 'Password cannot be your registration number alone. Choose a strong personal password.' });
    }

    const db = getDb();
    const snap = await db.collection(iw.COLLECTIONS.COORDINATORS).where('email', '==', email).limit(1).get();
    if (snap.empty) {
      return res.status(401).json({ error: 'No Innovation Week coordinator assignment found for this email.' });
    }

    const coordDoc = snap.docs[0];
    const coord = { id: coordDoc.id, ...coordDoc.data() };
    if (coord.isActive !== true) {
      return res.status(403).json({ error: 'Coordinator access has been revoked by an administrator.' });
    }
    if (iw.normalizeRegNo(coord.regNo) !== regNo) {
      return res.status(401).json({ error: 'Registration number does not match the assigned coordinator profile.' });
    }

    const codeMatches = coord.activationCodeHash
      ? await iw.verifyPassword(activationCode, coord.activationCodeHash)
      : false;
    if (!codeMatches) {
      return res.status(401).json({ error: 'Invalid activation code. Request a fresh activation code from the Admin.' });
    }

    const passwordHash = await iw.hashPassword(newPassword);
    const updated = {
      ...coord,
      passwordHash,
      activationCodeHash: null,
      mustActivate: false,
      activatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await db.collection(iw.COLLECTIONS.COORDINATORS).doc(coord.id).set(updated);
    issueCoordCookie(res, updated);

    return res.json({
      success: true,
      coordinator: iw.sanitizeCoordinator(updated)
    });
  } catch (err) {
    console.error('POST /coordinator/activate error:', err);
    return res.status(500).json({ error: 'Coordinator activation failed.' });
  }
});

router.post('/coordinator/login', async (req, res) => {
  try {
    const email = iw.normalizeEmail(req.body?.email);
    const regNoInput = req.body?.regNo ? iw.normalizeRegNo(req.body.regNo) : '';
    const password = String(req.body?.password || '').trim();

    if (!iw.isValidVitStudentEmail(email)) {
      return res.status(400).json({ error: 'Only official VIT student emails (@vitstudent.ac.in) are permitted.' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password is required.' });
    }

    const db = getDb();
    const normalizedPasswordAsReg = iw.normalizeRegNo(password);

    // Seeded Super-Admin / Global Coordinator credential: sees & scans ALL Innovation Week events
    if (email === ADMIN_SEED_EMAIL) {
      const adminUser = await upsertAdminUser(db);
      if (adminUser.is_active === false) {
        return res.status(403).json({ error: 'Administrator account is disabled.' });
      }
      if (regNoInput && regNoInput !== iw.normalizeRegNo(adminUser.reg_no || ADMIN_SEED_REG_NO)) {
        return res.status(401).json({ error: 'Registration number does not match this account.' });
      }

      let adminVerified = await iw.verifyPassword(password, adminUser.password_hash);
      if (!adminVerified && normalizedPasswordAsReg && normalizedPasswordAsReg !== password) {
        adminVerified = await iw.verifyPassword(normalizedPasswordAsReg, adminUser.password_hash);
      }

      if (!adminVerified) {
        return res.status(401).json({ error: 'Invalid coordinator email or registration number.' });
      }

      const globalAdminCoord = {
        id: `iwc_${ADMIN_SEED_REG_NO}`,
        name: adminUser.name || ADMIN_SEED_NAME,
        email: ADMIN_SEED_EMAIL,
        regNo: adminUser.reg_no || ADMIN_SEED_REG_NO,
        isActive: true,
        isGlobalAdmin: true,
        role: 'admin',
        assignedEventIds: []
      };

      issueCoordCookie(res, globalAdminCoord);
      return res.json({
        success: true,
        needsPasswordChange: false,
        coordinator: iw.sanitizeCoordinator(globalAdminCoord)
      });
    }

    const snap = await db.collection(iw.COLLECTIONS.COORDINATORS).where('email', '==', email).limit(1).get();
    if (snap.empty) {
      return res.status(401).json({ error: 'Invalid coordinator email or credential.' });
    }

    const docSnap = snap.docs[0];
    const coord = { id: docSnap.id, ...docSnap.data(), isGlobalAdmin: false };

    if (coord.isActive !== true) {
      return res.status(403).json({ error: 'Your coordinator access has been revoked by an administrator.' });
    }
    if (regNoInput && regNoInput !== iw.normalizeRegNo(coord.regNo)) {
      return res.status(401).json({ error: 'Registration number does not match this coordinator account.' });
    }

    let authenticated = false;
    if (coord.passwordHash) {
      authenticated = await iw.verifyPassword(password, coord.passwordHash);
      if (!authenticated && normalizedPasswordAsReg && normalizedPasswordAsReg !== password) {
        authenticated = await iw.verifyPassword(normalizedPasswordAsReg, coord.passwordHash);
      }
    } else if (coord.regNo && normalizedPasswordAsReg === iw.normalizeRegNo(coord.regNo)) {
      authenticated = true;
      const upgradedHash = await iw.hashPassword(normalizedPasswordAsReg);
      await db.collection(iw.COLLECTIONS.COORDINATORS).doc(coord.id).set(
        {
          ...coord,
          passwordHash: upgradedHash,
          activationCodeHash: null,
          mustActivate: false,
          activatedAt: coord.activatedAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    } else if (coord.activationCodeHash) {
      authenticated = await iw.verifyPassword(password, coord.activationCodeHash);
    }

    if (!authenticated) {
      return res.status(401).json({ error: 'Invalid coordinator email or registration number.' });
    }

    issueCoordCookie(res, coord);
    return res.json({
      success: true,
      needsPasswordChange: false,
      coordinator: iw.sanitizeCoordinator(coord)
    });
  } catch (err) {
    console.error('POST /coordinator/login error:', err);
    return res.status(500).json({ error: 'Coordinator sign-in failed.' });
  }
});

/**
 * POST /api/iw2027/coordinator/google-login
 * Verifies a Firebase Google ID token strictly restricted to @vitstudent.ac.in
 * and issues the same HttpOnly coordinator session cookie if authorized.
 */
router.post('/coordinator/google-login', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      return res.status(400).json({ error: 'Google ID token is required.' });
    }

    const db = getDb();
    let decoded;
    try {
      // In local dev, getDb() uses InMemoryFirestore without initializing firebase-admin.
      // verifyIdToken() only needs the projectId to verify Google's public RS256 signature.
      if (admin.apps.length === 0) {
        admin.initializeApp({
          projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'smart-att-iic'
        });
      }
      decoded = await admin.auth().verifyIdToken(idToken);
    } catch (verifyErr) {
      console.error('Google verifyIdToken error:', verifyErr?.code || '', verifyErr?.message || verifyErr);
      return res.status(401).json({
        error: `Google token verification failed (${verifyErr?.code || 'invalid_token'}). Please try again.`
      });
    }

    const email = iw.normalizeEmail(decoded?.email);
    if (!email || decoded?.email_verified !== true) {
      return res.status(401).json({ error: 'A verified Google email address is required.' });
    }
    if (!iw.isValidVitStudentEmail(email)) {
      return res.status(403).json({
        error: 'Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.'
      });
    }

    // Seeded Super-Admin / Global Coordinator credential
    if (email === ADMIN_SEED_EMAIL) {
      const adminUser = await upsertAdminUser(db);
      if (adminUser.is_active === false) {
        return res.status(403).json({ error: 'Administrator account is disabled.' });
      }
      const globalAdminCoord = {
        id: `iwc_${ADMIN_SEED_REG_NO}`,
        name: adminUser.name || decoded?.name || ADMIN_SEED_NAME,
        email: ADMIN_SEED_EMAIL,
        regNo: adminUser.reg_no || ADMIN_SEED_REG_NO,
        isActive: true,
        isGlobalAdmin: true,
        role: 'admin',
        assignedEventIds: []
      };
      issueCoordCookie(res, globalAdminCoord);
      return res.json({
        success: true,
        needsPasswordChange: false,
        coordinator: iw.sanitizeCoordinator(globalAdminCoord)
      });
    }

    const snap = await db.collection(iw.COLLECTIONS.COORDINATORS).where('email', '==', email).limit(1).get();
    if (snap.empty) {
      return res.status(403).json({
        error: 'This VIT Google account is not activated as an event coordinator. Please approach the Admin.'
      });
    }

    const docSnap = snap.docs[0];
    const coord = { id: docSnap.id, ...docSnap.data(), isGlobalAdmin: false };
    if (coord.isActive !== true) {
      return res.status(403).json({ error: 'Your coordinator access has been revoked by an administrator.' });
    }

    issueCoordCookie(res, coord);
    return res.json({
      success: true,
      needsPasswordChange: false,
      coordinator: iw.sanitizeCoordinator(coord)
    });
  } catch (err) {
    console.error('POST /coordinator/google-login error:', err);
    return res.status(500).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

/**
 * POST /api/iw2027/admin/google-login
 * Verifies a Firebase Google ID token strictly restricted to @vitstudent.ac.in
 * and grants Admin dashboard access only to authorized administrators.
 */
router.post('/admin/google-login', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      return res.status(400).json({ error: 'Google ID token is required.' });
    }

    const db = getDb();
    let decoded;
    try {
      if (admin.apps.length === 0) {
        admin.initializeApp({
          projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'smart-att-iic'
        });
      }
      decoded = await admin.auth().verifyIdToken(idToken);
    } catch (verifyErr) {
      console.error('Admin Google verifyIdToken error:', verifyErr?.code || '', verifyErr?.message || verifyErr);
      return res.status(401).json({
        error: `Google token verification failed (${verifyErr?.code || 'invalid_token'}). Please try again.`
      });
    }

    const email = iw.normalizeEmail(decoded?.email);
    if (!email || decoded?.email_verified !== true) {
      return res.status(401).json({ error: 'A verified Google email address is required.' });
    }
    if (!iw.isValidVitStudentEmail(email)) {
      return res.status(403).json({
        error: 'Only official VIT student Google accounts (@vitstudent.ac.in) are permitted.'
      });
    }

    if (email === ADMIN_SEED_EMAIL) {
      const adminUser = await upsertAdminUser(db);
      if (adminUser.is_active === false) {
        return res.status(403).json({ error: 'Administrator account is disabled.' });
      }
      issueSessionCookie(res, adminUser);
      return res.json({
        success: true,
        user: {
          id: adminUser.id,
          name: adminUser.name || decoded?.name || ADMIN_SEED_NAME,
          email: adminUser.email,
          reg_no: adminUser.reg_no || ADMIN_SEED_REG_NO,
          role: 'admin'
        }
      });
    }

    const usersSnap = await db.collection('users').where('email', '==', email).limit(1).get();
    if (usersSnap.empty) {
      return res.status(403).json({
        error: 'This VIT Google account does not have Administrator access.'
      });
    }

    const userDoc = usersSnap.docs[0];
    const userData = { id: userDoc.id, ...userDoc.data() };
    if (userData.is_active === false || userData.role !== 'admin') {
      return res.status(403).json({
        error: 'This VIT Google account does not have Administrator access.'
      });
    }

    issueSessionCookie(res, userData);
    return res.json({
      success: true,
      user: {
        id: userData.id,
        name: userData.name || decoded?.name || 'Admin',
        email: userData.email,
        reg_no: userData.reg_no || '',
        role: 'admin'
      }
    });
  } catch (err) {
    console.error('POST /admin/google-login error:', err);
    return res.status(500).json({ error: 'Admin Google sign-in failed. Please try again.' });
  }
});

router.post('/coordinator/logout', (req, res) => {
  clearCoordCookie(res);
  return res.json({ success: true });
});

router.get('/coordinator/me', requireCoordinatorAuth, async (req, res) => {
  try {
    const db = getDb();
    const coord = req.coordinator;
    const isGlobalAdmin = Boolean(coord.isGlobalAdmin);
    const assignedIds = Array.isArray(coord.assignedEventIds) ? coord.assignedEventIds : [];

    if (!isGlobalAdmin && assignedIds.length === 0) {
      return res.json({ coordinator: iw.sanitizeCoordinator(coord), events: [] });
    }

    let rawEvents = [];
    let sessions = [];
    let attSnap;

    if (isGlobalAdmin) {
      if (!isTestingMode()) {
        await ensureOfficialIW2027EventsSeeded(db);
      }
      const [allEvSnap, sessSnap, allAttSnap] = await Promise.all([
        db.collection(iw.COLLECTIONS.EVENTS).get(),
        db.collection(iw.COLLECTIONS.SESSIONS).get(),
        db.collection(iw.COLLECTIONS.ATTENDANCE).get()
      ]);
      rawEvents = allEvSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((d) => !d.archived);
      sessions = sessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      attSnap = allAttSnap;
    } else {
      const [evDocs, sessSnap, allAttSnap] = await Promise.all([
        Promise.all(assignedIds.map((id) => db.collection(iw.COLLECTIONS.EVENTS).doc(id).get())),
        db.collection(iw.COLLECTIONS.SESSIONS).get(),
        db.collection(iw.COLLECTIONS.ATTENDANCE).get()
      ]);
      rawEvents = evDocs
        .filter((d) => d.exists && !d.data()?.archived)
        .map((d) => ({ id: d.id, ...d.data() }));
      sessions = sessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      attSnap = allAttSnap;
    }

    const { events } = iw.attachDayNumbersAndGroupEvents(rawEvents, sessions);

    const countsByEvent = new Map();
    attSnap.docs.forEach((d) => {
      const evId = d.data()?.eventId;
      if (evId) countsByEvent.set(evId, (countsByEvent.get(evId) || 0) + 1);
    });

    const enriched = events.map((ev) => ({
      ...ev,
      totalScanned: countsByEvent.get(ev.id) || 0
    }));

    return res.json({
      coordinator: iw.sanitizeCoordinator(coord),
      events: enriched
    });
  } catch (err) {
    console.error('GET /coordinator/me error:', err);
    return res.status(500).json({ error: 'Failed to load coordinator profile and assigned events.' });
  }
});

router.get('/coordinator/events/:eventId/access', requireCoordinatorAuth, async (req, res) => {
  try {
    const { eventId } = req.params;
    const sessionId = req.query?.sessionId ? String(req.query.sessionId) : null;
    const db = getDb();

    const authResult = await iw.evaluateCoordinatorScanAuthorization(db, {
      coordinator: req.coordinator,
      eventId,
      sessionId
    });

    if (!authResult.allowed) {
      return res.status(authResult.statusCode).json({
        allowed: false,
        code: authResult.code,
        error: authResult.message
      });
    }

    const activeSessionId = authResult.session.id;
    const [attSnap, logSnap] = await Promise.all([
      db.collection(iw.COLLECTIONS.ATTENDANCE).where('eventId', '==', eventId).get(),
      db.collection(iw.COLLECTIONS.SCAN_LOGS).where('eventId', '==', eventId).get()
    ]);

    const sessionAtt = attSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((r) => r.sessionId === activeSessionId)
      .sort((a, b) => (b.serverTimestampMs || 0) - (a.serverTimestampMs || 0));

    const sessionLogs = logSnap.docs
      .map((d) => d.data())
      .filter((l) => l.sessionId === activeSessionId);

    return res.json({
      allowed: true,
      event: authResult.event,
      session: authResult.session,
      adminOverride: authResult.adminOverride,
      stats: {
        totalSuccessful: sessionAtt.length,
        totalDuplicates: sessionLogs.filter((l) => l.scanType === 'DUPLICATE').length,
        totalInvalid: sessionLogs.filter((l) => l.scanType === 'INVALID_ID').length
      },
      recentRecords: sessionAtt
    });
  } catch (err) {
    console.error('GET /coordinator/events/:eventId/access error:', err);
    return res.status(500).json({ error: 'Failed to validate scanning session access.' });
  }
});

router.post('/coordinator/events/:eventId/scan', requireCoordinatorAuth, async (req, res) => {
  try {
    const { eventId } = req.params;
    const sessionId = req.body?.sessionId ? String(req.body.sessionId) : null;
    const db = getDb();

    const authResult = await iw.evaluateCoordinatorScanAuthorization(db, {
      coordinator: req.coordinator,
      eventId,
      sessionId
    });

    if (!authResult.allowed) {
      return res.status(authResult.statusCode).json({
        success: false,
        unauthorized: true,
        code: authResult.code,
        error: authResult.message,
        message: authResult.message
      });
    }

    const scanOutcome = await iw.recordInnovationWeekScan(db, {
      coordinator: req.coordinator,
      eventData: authResult.event,
      session: authResult.session,
      rawRegNo: req.body?.regNo || req.body?.reg_no,
      studentName: req.body?.studentName || '',
      source: req.body?.source || req.body?.method || 'Mobile Barcode Scanner',
      isManualEntry: Boolean(req.body?.isManualEntry)
    });

    return res.status(scanOutcome.statusCode).json(scanOutcome.body);
  } catch (err) {
    console.error('POST /coordinator/events/:eventId/scan error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record attendance scan.' });
  }
});

router.post('/coordinator/events/:eventId/log-invalid', requireCoordinatorAuth, async (req, res) => {
  try {
    const { eventId } = req.params;
    const sessionId = req.body?.sessionId ? String(req.body.sessionId) : null;
    const db = getDb();

    const authResult = await iw.evaluateCoordinatorScanAuthorization(db, {
      coordinator: req.coordinator,
      eventId,
      sessionId
    });

    if (!authResult.allowed) {
      return res.status(authResult.statusCode).json({ error: authResult.message });
    }

    const scanOutcome = await iw.recordInnovationWeekScan(db, {
      coordinator: req.coordinator,
      eventData: authResult.event,
      session: authResult.session,
      rawRegNo: req.body?.rawInput || 'INVALID',
      source: req.body?.source || 'Mobile Barcode Scanner',
      isManualEntry: false
    });

    return res.status(scanOutcome.statusCode).json(scanOutcome.body);
  } catch (err) {
    console.error('POST /coordinator/events/:eventId/log-invalid error:', err);
    return res.status(500).json({ error: 'Failed to log invalid scan.' });
  }
});

router.delete('/coordinator/events/:eventId/attendance/:recordId', requireCoordinatorAuth, async (req, res) => {
  try {
    if (req.coordinator?.isGlobalAdmin !== true) {
      return res.status(403).json({ error: 'Only administrators can delete attendance records.' });
    }
    const { eventId, recordId } = req.params;
    const db = getDb();
    const ref = db.collection(iw.COLLECTIONS.ATTENDANCE).doc(recordId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Attendance record not found.' });
    }
    if (snap.data()?.eventId !== eventId) {
      return res.status(400).json({ error: 'Attendance record does not belong to this event.' });
    }
    await ref.delete();
    return res.json({ success: true, deletedId: recordId });
  } catch (err) {
    console.error('DELETE /coordinator/events/:eventId/attendance/:recordId error:', err);
    return res.status(500).json({ error: 'Failed to delete attendance record.' });
  }
});

/* ============================================================================
 * 3. ADMIN DASHBOARD ROUTES (Existing Admin Role Only)
 * ============================================================================ */

router.get('/admin/overview', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    if (!isTestingMode()) {
      await ensureOfficialIW2027EventsSeeded(db);
    }
    const [evSnap, sessSnap, coordSnap, attSnap, logSnap, jobSnap, settingsSnap] = await Promise.all([
      db.collection(iw.COLLECTIONS.EVENTS).get(),
      db.collection(iw.COLLECTIONS.SESSIONS).get(),
      db.collection(iw.COLLECTIONS.COORDINATORS).get(),
      db.collection(iw.COLLECTIONS.ATTENDANCE).get(),
      db.collection(iw.COLLECTIONS.SCAN_LOGS).get(),
      db.collection(iw.COLLECTIONS.JOBS).get(),
      db.collection(iw.COLLECTIONS.SETTINGS).doc('global').get()
    ]);

    const rawEvents = evSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const sessions = sessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const { events, dates } = iw.attachDayNumbersAndGroupEvents(rawEvents, sessions);

    const attByEvent = new Map();
    const dupByEvent = new Map();
    const invByEvent = new Map();

    attSnap.docs.forEach((d) => {
      const evId = d.data()?.eventId;
      if (evId) attByEvent.set(evId, (attByEvent.get(evId) || 0) + 1);
    });

    let totalDuplicates = 0;
    let totalInvalid = 0;
    logSnap.docs.forEach((d) => {
      const l = d.data();
      if (l.scanType === 'DUPLICATE') {
        totalDuplicates++;
        if (l.eventId) dupByEvent.set(l.eventId, (dupByEvent.get(l.eventId) || 0) + 1);
      } else if (l.scanType === 'INVALID_ID') {
        totalInvalid++;
        if (l.eventId) invByEvent.set(l.eventId, (invByEvent.get(l.eventId) || 0) + 1);
      }
    });

    const enrichedEvents = events.map((ev) => ({
      ...ev,
      successfulScans: attByEvent.get(ev.id) || 0,
      duplicateScans: dupByEvent.get(ev.id) || 0,
      invalidScans: invByEvent.get(ev.id) || 0
    }));

    const coordinators = coordSnap.docs.map((d) => iw.sanitizeCoordinator({ id: d.id, ...d.data() }));
    const jobs = jobSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.processedAt || 0) - new Date(a.processedAt || 0));

    return res.json({
      events: enrichedEvents,
      dates,
      coordinators,
      jobs,
      settings: settingsSnap.exists
        ? settingsSnap.data()
        : { allowGlobalOverride: false, windowBufferMinutes: 15 },
      stats: {
        totalEvents: rawEvents.filter((e) => !e.archived).length,
        totalSessions: sessions.length,
        totalCoordinators: coordinators.filter((c) => c.isActive).length,
        totalSuccessfulScans: attSnap.size,
        totalDuplicateScans: totalDuplicates,
        totalInvalidScans: totalInvalid
      }
    });
  } catch (err) {
    console.error('GET /admin/overview error:', err);
    return res.status(500).json({ error: 'Failed to load Innovation Week admin overview.' });
  }
});

router.post('/admin/seed-official-events', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const result = await seedOfficialIW2027Events(db, {
      force: Boolean(req.body?.force),
      createdBy: req.user?.email || 'admin'
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('POST /admin/seed-official-events error:', err);
    return res.status(500).json({ error: 'Failed to sync official Innovation Week 2027 events.' });
  }
});

router.post('/admin/events', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Event name is required.' });
    }

    const rawSessions = Array.isArray(body.sessions) ? body.sessions : [];
    if (rawSessions.length === 0) {
      return res.status(400).json({ error: 'At least one scheduled session (date, start time, end time, venue) is required.' });
    }

    const db = getDb();
    const now = new Date().toISOString();
    const eventId = `iw_ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const eventDoc = {
      id: eventId,
      name,
      description: String(body.description || '').trim(),
      posterUrl: String(body.posterUrl || '').trim(),
      category: String(body.category || 'Innovation Week 2027').trim(),
      status: ['Upcoming', 'Active', 'Completed'].includes(body.status) ? body.status : 'Upcoming',
      capacity: body.capacity ? Number(body.capacity) : null,
      scanningEnabled: body.scanningEnabled !== false,
      adminScanningOverride: Boolean(body.adminScanningOverride),
      archived: false,
      createdBy: req.user.email,
      createdAt: now,
      updatedAt: now
    };

    const createdSessions = [];
    for (let idx = 0; idx < rawSessions.length; idx++) {
      const s = rawSessions[idx];
      if (!s.date) {
        return res.status(400).json({ error: `Session ${idx + 1} is missing an event date.` });
      }
      const sessionId = s.id || `iw_sess_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
      const sessDoc = {
        id: sessionId,
        eventId,
        label: String(s.label || `Session ${idx + 1}`).trim(),
        date: String(s.date).trim(),
        startTime: String(s.startTime || '09:00 AM').trim(),
        endTime: String(s.endTime || '05:00 PM').trim(),
        venue: String(s.venue || 'VIT Campus').trim(),
        scanningEnabled: s.scanningEnabled !== false,
        createdAt: now,
        updatedAt: now
      };
      createdSessions.push(sessDoc);
    }

    const batch = db.batch();
    batch.set(db.collection(iw.COLLECTIONS.EVENTS).doc(eventId), eventDoc);
    for (const s of createdSessions) {
      batch.set(db.collection(iw.COLLECTIONS.SESSIONS).doc(s.id), s);
    }
    await batch.commit();

    return res.status(201).json({ event: { ...eventDoc, sessions: createdSessions } });
  } catch (err) {
    console.error('POST /admin/events error:', err);
    return res.status(500).json({ error: 'Failed to create Innovation Week event.' });
  }
});

router.put('/admin/events/:eventId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();
    const evRef = db.collection(iw.COLLECTIONS.EVENTS).doc(eventId);
    const evSnap = await evRef.get();
    if (!evSnap.exists) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const existing = evSnap.data();
    const body = req.body || {};
    const now = new Date().toISOString();

    const updatedEvent = {
      ...existing,
      id: eventId,
      name: body.name !== undefined ? String(body.name).trim() : existing.name,
      description: body.description !== undefined ? String(body.description).trim() : existing.description,
      posterUrl: body.posterUrl !== undefined ? String(body.posterUrl).trim() : existing.posterUrl,
      category: body.category !== undefined ? String(body.category).trim() : existing.category,
      status: ['Upcoming', 'Active', 'Completed'].includes(body.status) ? body.status : existing.status,
      capacity: body.capacity !== undefined ? (body.capacity ? Number(body.capacity) : null) : existing.capacity,
      scanningEnabled: body.scanningEnabled !== undefined ? Boolean(body.scanningEnabled) : existing.scanningEnabled,
      adminScanningOverride: body.adminScanningOverride !== undefined ? Boolean(body.adminScanningOverride) : existing.adminScanningOverride,
      archived: body.archived !== undefined ? Boolean(body.archived) : existing.archived,
      updatedAt: now
    };

    const batch = db.batch();
    batch.set(evRef, updatedEvent);

    let finalSessions = [];
    if (Array.isArray(body.sessions) && body.sessions.length > 0) {
      const existingSessSnap = await db.collection(iw.COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get();
      const incomingIds = new Set();

      body.sessions.forEach((s, idx) => {
        const sid = s.id || `iw_sess_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
        incomingIds.add(sid);
        const sessDoc = {
          id: sid,
          eventId,
          label: String(s.label || `Session ${idx + 1}`).trim(),
          date: String(s.date || '').trim(),
          startTime: String(s.startTime || '09:00 AM').trim(),
          endTime: String(s.endTime || '05:00 PM').trim(),
          venue: String(s.venue || 'VIT Campus').trim(),
          scanningEnabled: s.scanningEnabled !== false,
          createdAt: s.createdAt || now,
          updatedAt: now
        };
        finalSessions.push(sessDoc);
        batch.set(db.collection(iw.COLLECTIONS.SESSIONS).doc(sid), sessDoc);
      });

      existingSessSnap.docs.forEach((d) => {
        if (!incomingIds.has(d.id)) {
          batch.delete(d.ref);
        }
      });
    } else {
      const sessSnap = await db.collection(iw.COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get();
      finalSessions = sessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    await batch.commit();
    return res.json({ event: { ...updatedEvent, sessions: iw.sortSessionsChronologically(finalSessions) } });
  } catch (err) {
    console.error('PUT /admin/events/:eventId error:', err);
    return res.status(500).json({ error: 'Failed to update event.' });
  }
});

router.delete('/admin/events/:eventId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { eventId } = req.params;
    const db = getDb();

    if (req.query?.archive === 'true') {
      const evRef = db.collection(iw.COLLECTIONS.EVENTS).doc(eventId);
      const snap = await evRef.get();
      if (!snap.exists) return res.status(404).json({ error: 'Event not found.' });
      await evRef.set({ ...snap.data(), archived: true, updatedAt: new Date().toISOString() });
      return res.json({ success: true, archived: true });
    }

    const [sessSnap, coordSnap] = await Promise.all([
      db.collection(iw.COLLECTIONS.SESSIONS).where('eventId', '==', eventId).get(),
      db.collection(iw.COLLECTIONS.COORDINATORS).get()
    ]);

    const ops = [db.collection(iw.COLLECTIONS.EVENTS).doc(eventId).delete()];
    sessSnap.docs.forEach((d) => ops.push(d.ref.delete()));
    coordSnap.docs.forEach((d) => {
      const data = d.data();
      if (Array.isArray(data.assignedEventIds) && data.assignedEventIds.includes(eventId)) {
        ops.push(d.ref.set({
          ...data,
          assignedEventIds: data.assignedEventIds.filter((id) => id !== eventId),
          updatedAt: new Date().toISOString()
        }));
      }
    });
    await Promise.all(ops);

    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /admin/events/:eventId error:', err);
    return res.status(500).json({ error: 'Failed to delete event.' });
  }
});

router.patch('/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const ref = db.collection(iw.COLLECTIONS.SETTINGS).doc('global');
    const snap = await ref.get();
    const prev = snap.exists
      ? snap.data()
      : { allowGlobalOverride: false, windowBufferMinutes: 15, openingDate: '2027-03-15', openingTime: '09:00' };
    const next = {
      allowGlobalOverride: req.body?.allowGlobalOverride !== undefined ? Boolean(req.body.allowGlobalOverride) : prev.allowGlobalOverride,
      windowBufferMinutes: req.body?.windowBufferMinutes !== undefined ? Math.max(0, Number(req.body.windowBufferMinutes) || 0) : prev.windowBufferMinutes,
      openingDate: req.body?.openingDate !== undefined ? String(req.body.openingDate).trim() : (prev.openingDate || '2027-03-15'),
      openingTime: req.body?.openingTime !== undefined ? String(req.body.openingTime).trim() : (prev.openingTime || '09:00'),
      updatedBy: req.user.email,
      updatedAt: new Date().toISOString()
    };
    await ref.set(next);
    return res.json({ settings: next });
  } catch (err) {
    console.error('PATCH /admin/settings error:', err);
    return res.status(500).json({ error: 'Failed to update admin settings.' });
  }
});

router.post('/admin/coordinators', requireAuth, requireAdmin, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = iw.normalizeEmail(req.body?.email);
    const regNo = iw.normalizeRegNo(req.body?.regNo);
    const assignedEventIds = Array.isArray(req.body?.assignedEventIds) ? [...new Set(req.body.assignedEventIds.filter(Boolean))] : [];
    const customPassword = req.body?.password ? String(req.body.password).trim() : '';

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Coordinator full name is required.' });
    }
    if (!iw.isValidVitStudentEmail(email)) {
      return res.status(400).json({ error: 'Coordinator username must be an official @vitstudent.ac.in email address.' });
    }
    if (!iw.isValidVitRegNo(regNo)) {
      return res.status(400).json({ error: 'Please provide a valid 9-character VIT registration number.' });
    }
    if (customPassword && customPassword.length < 6) {
      return res.status(400).json({ error: 'Coordinator password must be at least 6 characters long.' });
    }

    const db = getDb();
    const coordId = `iwc_${regNo}`;
    const coordRef = db.collection(iw.COLLECTIONS.COORDINATORS).doc(coordId);
    const [existingById, existingByEmail] = await Promise.all([
      coordRef.get(),
      db.collection(iw.COLLECTIONS.COORDINATORS).where('email', '==', email).limit(1).get()
    ]);

    if (!existingByEmail.empty && existingByEmail.docs[0].id !== coordId) {
      return res.status(409).json({ error: `Email ${email} is already bound to coordinator ${existingByEmail.docs[0].data().regNo}.` });
    }

    const now = new Date().toISOString();
    const issuedActivationCode = null;
    let passwordHash = existingById.exists ? existingById.data().passwordHash || null : null;
    let activationCodeHash = null;
    let mustActivate = false;

    if (customPassword) {
      const normalizedCustom = iw.normalizeRegNo(customPassword);
      passwordHash = await iw.hashPassword(normalizedCustom === regNo ? regNo : customPassword);
    } else if (!passwordHash) {
      passwordHash = await iw.hashPassword(regNo);
    }

    const prevEvents = existingById.exists && Array.isArray(existingById.data().assignedEventIds)
      ? existingById.data().assignedEventIds
      : [];
    const mergedEvents = [...new Set([...prevEvents, ...assignedEventIds])];

    const payload = {
      id: coordId,
      name,
      email,
      regNo,
      assignedEventIds: mergedEvents,
      passwordHash,
      activationCodeHash,
      mustActivate,
      isActive: true,
      assignedBy: req.user.email,
      createdAt: existingById.exists ? existingById.data().createdAt : now,
      updatedAt: now
    };

    await coordRef.set(payload);

    return res.status(existingById.exists ? 200 : 201).json({
      coordinator: iw.sanitizeCoordinator(payload),
      issuedActivationCode
    });
  } catch (err) {
    console.error('POST /admin/coordinators error:', err);
    return res.status(500).json({ error: 'Failed to assign coordinator.' });
  }
});

router.put('/admin/coordinators/:coordId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { coordId } = req.params;
    const db = getDb();
    const ref = db.collection(iw.COLLECTIONS.COORDINATORS).doc(coordId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Coordinator not found.' });
    }

    const existing = snap.data();
    const body = req.body || {};
    let issuedActivationCode = null;
    let activationCodeHash = existing.activationCodeHash || null;
    let passwordHash = existing.passwordHash || null;
    let mustActivate = Boolean(existing.mustActivate);

    if (body.regenerateActivationCode) {
      issuedActivationCode = iw.generateActivationCode();
      activationCodeHash = await iw.hashPassword(issuedActivationCode);
      passwordHash = null;
      mustActivate = true;
    }

    const updated = {
      ...existing,
      id: coordId,
      name: body.name !== undefined ? String(body.name).trim() : existing.name,
      assignedEventIds: Array.isArray(body.assignedEventIds) ? [...new Set(body.assignedEventIds.filter(Boolean))] : existing.assignedEventIds,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
      passwordHash,
      activationCodeHash,
      mustActivate,
      updatedAt: new Date().toISOString()
    };

    await ref.set(updated);
    return res.json({
      coordinator: iw.sanitizeCoordinator(updated),
      issuedActivationCode
    });
  } catch (err) {
    console.error('PUT /admin/coordinators/:coordId error:', err);
    return res.status(500).json({ error: 'Failed to update coordinator.' });
  }
});

router.delete('/admin/coordinators/:coordId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { coordId } = req.params;
    const db = getDb();
    const ref = db.collection(iw.COLLECTIONS.COORDINATORS).doc(coordId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Coordinator not found.' });
    }

    await ref.set({
      ...snap.data(),
      isActive: false,
      assignedEventIds: [],
      updatedAt: new Date().toISOString()
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /admin/coordinators/:coordId error:', err);
    return res.status(500).json({ error: 'Failed to revoke coordinator access.' });
  }
});

router.get('/admin/attendance', requireAuth, requireAdmin, async (req, res) => {
  try {
    const {
      eventId = '',
      sessionId = '',
      date = '',
      search = '',
      scanType = 'VALID',
      page = '1',
      pageSize = '50'
    } = req.query || {};

    const db = getDb();
    const [attSnap, logSnap] = await Promise.all([
      eventId ? db.collection(iw.COLLECTIONS.ATTENDANCE).where('eventId', '==', eventId).get() : db.collection(iw.COLLECTIONS.ATTENDANCE).get(),
      eventId ? db.collection(iw.COLLECTIONS.SCAN_LOGS).where('eventId', '==', eventId).get() : db.collection(iw.COLLECTIONS.SCAN_LOGS).get()
    ]);

    const validItems = attSnap.docs.map((d) => ({
      ...d.data(),
      scanType: 'VALID'
    }));
    const logItems = logSnap.docs.map((d) => d.data());
    const dupCount = logItems.filter((l) => l.scanType === 'DUPLICATE').length;
    const invCount = logItems.filter((l) => l.scanType === 'INVALID_ID').length;

    let combined = [];
    if (scanType === 'VALID') combined = validItems;
    else if (scanType === 'DUPLICATE') combined = logItems.filter((l) => l.scanType === 'DUPLICATE');
    else if (scanType === 'INVALID_ID') combined = logItems.filter((l) => l.scanType === 'INVALID_ID');
    else combined = [...validItems, ...logItems];

    if (sessionId) {
      combined = combined.filter((item) => item.sessionId === sessionId);
    }
    if (date) {
      combined = combined.filter((item) => (item.sessionDate || '').includes(date));
    }
    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      combined = combined.filter((item) =>
        String(item.regNo || item.rawInput || '').toLowerCase().includes(q) ||
        String(item.eventName || '').toLowerCase().includes(q) ||
        String(item.school || '').toLowerCase().includes(q) ||
        String(item.coordinatorEmail || item.coordinatorName || '').toLowerCase().includes(q)
      );
    }

    combined.sort((a, b) => (b.serverTimestampMs || 0) - (a.serverTimestampMs || 0));

    const pNum = Math.max(1, parseInt(page, 10) || 1);
    const pSize = Math.min(200, Math.max(10, parseInt(pageSize, 10) || 50));
    const start = (pNum - 1) * pSize;
    const paged = combined.slice(start, start + pSize);

    return res.json({
      items: paged,
      total: combined.length,
      page: pNum,
      pageSize: pSize,
      totalPages: Math.max(1, Math.ceil(combined.length / pSize)),
      stats: {
        totalSuccessful: validItems.length,
        totalDuplicates: dupCount,
        totalInvalid: invCount
      }
    });
  } catch (err) {
    console.error('GET /admin/attendance error:', err);
    return res.status(500).json({ error: 'Failed to load Innovation Week attendance records.' });
  }
});

router.get('/admin/events/:eventId/export', requireAuth, requireAdmin, async (req, res) => {
  try {
    const db = getDb();
    const out = await iw.buildSingleEventAttendanceWorkbook(db, req.params.eventId);
    if (!out) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    return res.send(Buffer.from(out.buffer));
  } catch (err) {
    console.error('GET /admin/events/:eventId/export error:', err);
    return res.status(500).json({ error: 'Failed to export event attendance Excel.' });
  }
});

router.post('/admin/bulk-segregate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const eventIds = Array.isArray(req.body?.eventIds) ? req.body.eventIds : [];
    const db = getDb();
    const result = await iw.executeBulkSegregationForEvents(db, {
      eventIds,
      processedBy: req.user.email
    });

    if (req.query?.format === 'zip') {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${result.zipFilename}"`);
      return res.send(result.zipBuffer);
    }

    return res.json({
      success: true,
      summary: result.summary,
      zipFilename: result.zipFilename,
      zipBase64: result.zipBuffer.toString('base64')
    });
  } catch (err) {
    console.error('POST /admin/bulk-segregate error:', err);
    return res.status(400).json({ error: err.message || 'Bulk segregation processing failed.' });
  }
});

module.exports = router;
