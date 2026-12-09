/**
 * Authentication & Strict RBAC Authorization Middleware
 * - Verifies HttpOnly JWT session cookie
 * - Enforces user `is_active === true` on every authenticated request (with short cache & instant invalidation)
 * - Enforces `admin` role or `(event_id, user_id)` record in `event_assignments`, returning 403 Forbidden otherwise
 */

const jwt = require('jsonwebtoken');
const { getDb } = require('../db/firebaseAdmin');

const SESSION_COOKIE_NAME = 'smart_att_session';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours
const AUTH_JWT_SECRET = process.env.AUTH_JWT_SECRET || 'smart-att-iic-portal-session-secret-key';

// Short-lived in-memory user cache (invalidated immediately on status update)
const userCache = new Map();
const USER_CACHE_TTL_MS = 10 * 1000;

function invalidateUserCache(userId) {
  if (userId) {
    userCache.delete(userId);
  } else {
    userCache.clear();
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    reg_no: user.reg_no,
    name: user.name || '',
    school: user.school || '',
    department: user.department || '',
    batch: user.batch || '',
    role: user.role === 'admin' ? 'admin' : 'coordinator',
    is_active: user.is_active !== false,
    created_at: user.created_at || null,
    updated_at: user.updated_at || null
  };
}

function signSessionToken(user) {
  return jwt.sign(
    {
      uid: user.id,
      email: user.email,
      reg_no: user.reg_no,
      role: user.role === 'admin' ? 'admin' : 'coordinator'
    },
    AUTH_JWT_SECRET,
    { expiresIn: '8h' }
  );
}

function issueSessionCookie(res, user) {
  const token = signSessionToken(user);
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: SESSION_MAX_AGE_MS
  });
  return token;
}

function clearSessionCookie(res) {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/'
  });
}

async function loadUserById(db, userId) {
  const now = Date.now();
  const cached = userCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }

  const snap = await db.collection('users').doc(userId).get();
  if (!snap.exists) {
    userCache.delete(userId);
    return null;
  }

  const user = { id: snap.id, ...snap.data() };
  userCache.set(userId, { user, expiresAt: now + USER_CACHE_TTL_MS });
  return user;
}

function extractTokenFromRequest(req) {
  if (req.cookies && req.cookies[SESSION_COOKIE_NAME]) {
    return req.cookies[SESSION_COOKIE_NAME];
  }
  const authHeader = req.headers && req.headers.authorization;
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

async function requireAuth(req, res, next) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, AUTH_JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Session expired or invalid. Please log in again.' });
    }

    const db = getDb();
    const user = await loadUserById(db, decoded.uid);
    if (!user) {
      return res.status(401).json({ error: 'User account no longer exists.' });
    }

    if (user.is_active !== true) {
      return res.status(403).json({ error: 'Access revoked: your account is deactivated.' });
    }

    req.user = sanitizeUser(user);
    return next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Administrator access required.' });
  }
  return next();
}

function requireEventAccess(eventIdResolver = (req) => req.params.eventId || req.query.eventId || req.body?.eventId) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (req.user.role === 'admin') {
        return next();
      }

      const eventId = typeof eventIdResolver === 'function' ? eventIdResolver(req) : null;
      if (!eventId) {
        return res.status(403).json({ error: 'Forbidden: Event identifier is required for coordinator access.' });
      }

      const db = getDb();
      const assignmentId = `${eventId}__${req.user.id}`;
      const snap = await db.collection('event_assignments').doc(assignmentId).get();
      if (!snap.exists) {
        return res.status(403).json({ error: 'Forbidden: You are not assigned to this event.' });
      }

      req.eventAssignment = { id: snap.id, ...snap.data() };
      return next();
    } catch (err) {
      console.error('Event authorization error:', err);
      return res.status(500).json({ error: 'Authorization check failed.' });
    }
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  invalidateUserCache,
  sanitizeUser,
  signSessionToken,
  issueSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireAdmin,
  requireEventAccess
};
