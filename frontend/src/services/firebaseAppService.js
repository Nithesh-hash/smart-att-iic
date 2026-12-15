/**
 * Firebase Auth + Cloud Firestore Service Layer
 * Provides full Spark-plan compatible, Firebase-persisted execution for:
 * - No-OTP Credential Login & New User Self-Registration (Name, College Email, Reg No password)
 * - Admin Seed (`nitheshkumar.t2024@vitstudent.ac.in` / `24MIS0319`) & auto-assignment
 * - Admin-only Coordinator Assignment by Registration Number (`event_assignments`)
 * - Strict Event-Scoped Coordinator Access (enforced both client-side and in Firestore Security Rules)
 * - Live 5,000+ Student Directory Import, Search, Pagination & Involvement Details
 * - Duplicate-safe Transactional Attendance Scanning + Unknown/Unlisted Flagging
 * - Sanitized 9-column .xlsx Export + `export_logs` auditing
 */

import bcrypt from 'bcryptjs';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  writeBatch,
  runTransaction
} from 'firebase/firestore';
import ExcelJS from 'exceljs';
import { getDb } from '../firebase/firebaseConfig';
import defaultSchoolsConfig from '../config/schools.json';

const SEED_ADMIN_EMAIL = 'nitheshkumar.t2024@vitstudent.ac.in';
const SEED_ADMIN_REG_NO = '24MIS0319';
const SESSION_UID_KEY = 'smart_att_session_uid';
const SESSION_USER_KEY = 'smart_att_user';

function makeApiError(message, status = 400, payload = null) {
  const err = new Error(message);
  err.status = status;
  err.payload = payload;
  return err;
}

function stripSensitiveUserFields(user) {
  if (!user) return null;
  const { password_hash: _ignoredHash, ...safeUser } = user;
  return safeUser;
}

function saveSessionUser(user) {
  const safeUser = stripSensitiveUserFields(user);
  if (!safeUser) return null;
  try {
    sessionStorage.setItem(SESSION_UID_KEY, safeUser.id);
    sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(safeUser));
  } catch {
    // ignore storage errors
  }
  return safeUser;
}

function clearSessionUser() {
  try {
    sessionStorage.removeItem(SESSION_UID_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
  } catch {
    // ignore
  }
}

function getStoredSessionUid() {
  try {
    const directUid = sessionStorage.getItem(SESSION_UID_KEY);
    if (directUid) return directUid;
    const saved = sessionStorage.getItem(SESSION_USER_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed?.id) return parsed.id;
    }
  } catch {
    // ignore
  }
  return null;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeRegNo(regNo) {
  return String(regNo || '').trim().toUpperCase();
}

function isValidVitEmail(email) {
  return /^[a-z0-9._%+-]+@(vitstudent\.ac\.in|vit\.ac\.in)$/i.test(normalizeEmail(email));
}

function extractRegNo(rawText) {
  if (!rawText) return null;
  const clean = normalizeRegNo(rawText);
  if (/^\d{2}[A-Z]{3}\d{4}$/.test(clean)) return clean;
  const m = clean.match(/\b\d{2}[A-Z]{3}\d{4}\b/g);
  return m && m.length > 0 ? m[0] : null;
}

function isValidVitRegNo(regNo) {
  return /^\d{2}[A-Z]{3}\d{4}$/.test(normalizeRegNo(regNo));
}

function inferSchool(regNo) {
  const clean = normalizeRegNo(regNo);
  if (!/^\d{2}[A-Z]{3}\d{4}$/.test(clean)) return 'VIT';
  const branch = clean.substring(2, 5);
  for (const [school, branches] of Object.entries(defaultSchoolsConfig)) {
    if (Array.isArray(branches) && branches.includes(branch)) return school;
  }
  return 'VIT';
}

function inferBatch(regNo) {
  const clean = normalizeRegNo(regNo);
  return /^\d{2}/.test(clean) ? `20${clean.substring(0, 2)}` : '';
}

function formatDateTimeParts(d) {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return {
    attendanceDate: `${dd}-${mm}-${yyyy}`,
    attendanceTime: `${String(hours).padStart(2, '0')}:${mins} ${ampm}`
  };
}

function sanitizeExcelCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (!str) return '';
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function getLandingAdminDefinitions() {
  const validUsername = (import.meta.env.VITE_AUTH_USERNAME || 'Attendance').trim();
  const validPassword = import.meta.env.VITE_AUTH_PASSWORD || 'SPM@123';

  const validEmail2 = (import.meta.env.VITE_AUTH_EMAIL_2 || 'prasanth.b@vit.ac.in').trim();
  let validPassword2 = import.meta.env.VITE_AUTH_PASSWORD_2 || 'Nov@#7898';
  if (validPassword2 === 'Nov@' || !validPassword2) {
    validPassword2 = 'Nov@#7898';
  }

  return [
    {
      id: 'usr_admin_attendance',
      usernameLower: validUsername.toLowerCase(),
      email: validUsername.includes('@') ? validUsername.toLowerCase() : 'attendance@vit.ac.in',
      username: validUsername,
      reg_no: 'ADMIN_ATT',
      name: 'VIT-IST Admin (Attendance)',
      password: validPassword,
      school: 'VIT-IST',
      department: 'ADMIN',
      batch: ''
    },
    {
      id: 'usr_admin_prasanth',
      usernameLower: validEmail2.toLowerCase(),
      email: validEmail2.toLowerCase(),
      username: validEmail2.toLowerCase(),
      reg_no: 'ADMIN_PRASANTH',
      name: 'Prasanth B (VIT-IST)',
      password: validPassword2,
      school: 'VIT-IST',
      department: 'ADMIN',
      batch: ''
    },
    {
      id: `usr_${SEED_ADMIN_REG_NO}`,
      usernameLower: SEED_ADMIN_EMAIL.toLowerCase(),
      email: SEED_ADMIN_EMAIL.toLowerCase(),
      username: SEED_ADMIN_EMAIL.toLowerCase(),
      reg_no: SEED_ADMIN_REG_NO,
      name: 'Nithesh Kumar T',
      password: SEED_ADMIN_REG_NO,
      school: 'SCOPE',
      department: 'MIS',
      batch: '2024'
    }
  ];
}

async function ensureSeededAdminDoc(db, adminDef) {
  const userRef = doc(db, 'users', adminDef.id);
  const existing = await getDoc(userRef);
  if (existing.exists()) {
    return { id: existing.id, ...existing.data() };
  }

  const now = new Date().toISOString();
  const passwordHash = await bcrypt.hash(adminDef.password, 10);
  const profile = {
    id: adminDef.id,
    uid: adminDef.id,
    email: adminDef.email,
    username: adminDef.username,
    reg_no: adminDef.reg_no,
    name: adminDef.name,
    school: adminDef.school,
    department: adminDef.department,
    batch: adminDef.batch,
    role: 'admin',
    is_active: true,
    password_hash: passwordHash,
    created_at: now,
    updated_at: now
  };
  await setDoc(userRef, profile);
  if (adminDef.reg_no) {
    await setDoc(doc(db, 'users_by_reg', adminDef.reg_no), {
      user_id: adminDef.id,
      reg_no: adminDef.reg_no,
      email: adminDef.email,
      name: adminDef.name,
      created_at: now
    }, { merge: true });
  }
  return profile;
}

async function ensureAdminAutoAssignedToAllEvents(db, adminUser) {
  if (!adminUser || adminUser.role !== 'admin') return;
  try {
    const evSnap = await getDocs(collection(db, 'events'));
    const now = new Date().toISOString();
    for (const evDoc of evSnap.docs) {
      const assignmentId = `${evDoc.id}__${adminUser.id}`;
      const assignRef = doc(db, 'event_assignments', assignmentId);
      const existing = await getDoc(assignRef);
      if (!existing.exists()) {
        await setDoc(assignRef, {
          id: assignmentId,
          event_id: evDoc.id,
          user_id: adminUser.id,
          reg_no: adminUser.reg_no || SEED_ADMIN_REG_NO,
          email: adminUser.email,
          name: adminUser.name || 'Admin',
          role: 'admin',
          assigned_by: 'system_seed',
          assigned_at: now
        });
      }
    }
  } catch (err) {
    console.warn('Admin auto-assign events check warning:', err.message);
  }
}

async function getCurrentActiveUser() {
  const uid = getStoredSessionUid();
  if (!uid) {
    throw makeApiError('Authentication required. Please log in.', 401);
  }
  const db = getDb();
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) {
    clearSessionUser();
    throw makeApiError('Session expired or account not found. Please sign in again.', 401);
  }
  const data = { id: snap.id, ...snap.data() };
  if (data.is_active !== true) {
    clearSessionUser();
    throw makeApiError('Access revoked: your account has been deactivated by an administrator.', 403);
  }
  return stripSensitiveUserFields(data);
}

// --------------------------------------------------------------------------
// AUTH: LOGIN, REGISTER (TRY ID SCANNING ONLY), LOGOUT, ME
// --------------------------------------------------------------------------

export async function firebaseRegisterUser({ name, email, reg_no }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = normalizeEmail(email);
  const cleanReg = normalizeRegNo(reg_no);

  if (!cleanName || cleanName.length < 2) {
    throw makeApiError('Please enter your full name.', 400);
  }
  if (!isValidVitEmail(cleanEmail)) {
    throw makeApiError('Please enter a valid college mail ID (@vitstudent.ac.in or @vit.ac.in).', 400);
  }
  if (!cleanReg || cleanReg.length < 6) {
    throw makeApiError('Registration Number (password) must be at least 6 characters (e.g. 24MIS0319).', 400);
  }

  const db = getDb();

  // Check if already registered in Firestore users by email or reg_no
  const [emailSnap, regIdxSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('email', '==', cleanEmail))),
    getDoc(doc(db, 'users_by_reg', cleanReg))
  ]);

  if (!emailSnap.empty) {
    throw makeApiError('An account with this college mail ID already exists. Please switch to Sign In and use your Registration Number as password.', 409);
  }
  if (regIdxSnap.exists()) {
    throw makeApiError(`Registration number ${cleanReg} is already registered. Please switch to Sign In instead.`, 409);
  }

  const uid = `usr_${cleanReg}`;
  const now = new Date().toISOString();
  const passwordHash = await bcrypt.hash(cleanReg, 10);
  const isSeedAdmin = cleanEmail === SEED_ADMIN_EMAIL;

  const userProfile = {
    id: uid,
    uid,
    email: cleanEmail,
    reg_no: cleanReg,
    name: cleanName,
    school: inferSchool(cleanReg),
    department: /^\d{2}[A-Z]{3}/.test(cleanReg) ? cleanReg.substring(2, 5) : '',
    batch: inferBatch(cleanReg),
    role: isSeedAdmin ? 'admin' : 'coordinator',
    is_active: true,
    password_hash: passwordHash,
    created_at: now,
    updated_at: now
  };

  try {
    await setDoc(doc(db, 'users', uid), userProfile);
    await setDoc(doc(db, 'users_by_reg', cleanReg), {
      user_id: uid,
      reg_no: cleanReg,
      email: cleanEmail,
      name: cleanName,
      created_at: now
    });
  } catch (dbErr) {
    console.error('Firestore profile write error:', dbErr);
    throw makeApiError('Could not save user profile in Firebase.', 500);
  }

  if (isSeedAdmin) {
    await ensureAdminAutoAssignedToAllEvents(db, userProfile);
  }

  const safeUser = saveSessionUser(userProfile);
  return {
    success: true,
    user: safeUser,
    assignedEventsCount: 0
  };
}

export async function firebaseLoginUser(emailOrUsername, password) {
  const rawIdentifier = String(emailOrUsername || '').trim();
  const cleanLower = rawIdentifier.toLowerCase();
  const rawPass = String(password || '').trim();
  const upperPass = normalizeRegNo(rawPass);

  if (!rawIdentifier || !rawPass) {
    throw makeApiError('Username / College Mail ID and Password are required.', 400);
  }

  const db = getDb();
  let matchedProfile = null;

  // 1. Check built-in Landing Page / Seeded Admin accounts
  const builtInAdmins = getLandingAdminDefinitions();
  const builtInMatch = builtInAdmins.find(
    (def) => def.usernameLower === cleanLower || def.email === cleanLower
  );

  if (builtInMatch) {
    const adminDoc = await ensureSeededAdminDoc(db, builtInMatch);
    if (adminDoc.is_active !== true) {
      throw makeApiError('Access revoked: your account has been deactivated by an administrator.', 403);
    }

    let passwordMatches = false;
    if (adminDoc.password_hash) {
      passwordMatches =
        (await bcrypt.compare(rawPass, adminDoc.password_hash)) ||
        (upperPass !== rawPass && (await bcrypt.compare(upperPass, adminDoc.password_hash)));
    }
    if (!passwordMatches && (rawPass === builtInMatch.password || upperPass === builtInMatch.password)) {
      passwordMatches = true;
    }

    if (!passwordMatches) {
      throw makeApiError('Invalid username/email or password.', 401);
    }
    matchedProfile = adminDoc;
  } else {
    // 2. Query Firestore users by email (college mail ID)
    const qSnap = await getDocs(query(collection(db, 'users'), where('email', '==', cleanLower)));
    if (qSnap.empty) {
      throw makeApiError('Account not found. Please verify your College Mail ID or Register inside Try ID Scanning.', 401);
    }

    const foundDoc = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
    if (foundDoc.is_active !== true) {
      throw makeApiError('Access revoked: your account has been deactivated by an administrator.', 403);
    }

    let valid = false;
    if (foundDoc.password_hash) {
      valid =
        (await bcrypt.compare(upperPass, foundDoc.password_hash)) ||
        (rawPass !== upperPass && (await bcrypt.compare(rawPass, foundDoc.password_hash)));
    }
    if (!valid && foundDoc.reg_no && normalizeRegNo(foundDoc.reg_no) === upperPass) {
      // Backfill password_hash if doc predated hash storage
      const newHash = await bcrypt.hash(normalizeRegNo(foundDoc.reg_no), 10);
      await setDoc(doc(db, 'users', foundDoc.id), { password_hash: newHash, updated_at: new Date().toISOString() }, { merge: true });
      valid = true;
    }

    if (!valid) {
      throw makeApiError('Invalid College Mail ID or Registration Number (password).', 401);
    }
    matchedProfile = foundDoc;
  }

  if (matchedProfile.role === 'admin') {
    await ensureAdminAutoAssignedToAllEvents(db, matchedProfile);
  }

  const assignSnap = matchedProfile.role === 'admin'
    ? await getDocs(collection(db, 'events'))
    : await getDocs(query(collection(db, 'event_assignments'), where('user_id', '==', matchedProfile.id)));

  const safeUser = saveSessionUser(matchedProfile);
  return {
    success: true,
    user: safeUser,
    assignedEventsCount: assignSnap.size
  };
}

export async function firebaseLogoutUser() {
  clearSessionUser();
  return { success: true };
}

export async function firebaseGetMe() {
  const user = await getCurrentActiveUser();
  const db = getDb();
  const assignSnap = user.role === 'admin'
    ? await getDocs(collection(db, 'events'))
    : await getDocs(query(collection(db, 'event_assignments'), where('user_id', '==', user.id)));

  saveSessionUser(user);
  return {
    user,
    assignedEventsCount: assignSnap.size
  };
}

// --------------------------------------------------------------------------
// EVENTS & COORDINATOR ASSIGNMENTS
// --------------------------------------------------------------------------

export async function firebaseGetEvents() {
  const db = getDb();
  const user = await getCurrentActiveUser();

  if (user.role === 'admin') {
    const snap = await getDocs(collection(db, 'events'));
    const events = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return { events };
  }

  const assignSnap = await getDocs(
    query(collection(db, 'event_assignments'), where('user_id', '==', user.id))
  );
  const eventIds = [...new Set(assignSnap.docs.map((d) => d.data().event_id).filter(Boolean))];
  if (eventIds.length === 0) return { events: [] };

  const docs = await Promise.all(eventIds.map((evId) => getDoc(doc(db, 'events', evId))));
  const events = docs
    .filter((d) => d.exists())
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  return { events };
}

export async function firebaseCreateEvent(body) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const id = body?.id || `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();
  const eventPayload = {
    ...body,
    id,
    eventName: String(body?.eventName || '').trim(),
    createdBy: user.email,
    createdAt: body?.createdAt || now,
    updatedAt: now
  };

  await setDoc(doc(db, 'events', id), eventPayload);
  await setDoc(doc(db, 'event_assignments', `${id}__${user.id}`), {
    id: `${id}__${user.id}`,
    event_id: id,
    user_id: user.id,
    reg_no: user.reg_no || '',
    email: user.email,
    name: user.name || 'Admin',
    role: 'admin',
    assigned_by: user.email,
    assigned_at: now
  });
  const seedAdminId = `usr_${SEED_ADMIN_REG_NO}`;
  if (user.id !== seedAdminId) {
    await setDoc(doc(db, 'event_assignments', `${id}__${seedAdminId}`), {
      id: `${id}__${seedAdminId}`,
      event_id: id,
      user_id: seedAdminId,
      reg_no: SEED_ADMIN_REG_NO,
      email: SEED_ADMIN_EMAIL,
      name: 'Nithesh Kumar T',
      role: 'admin',
      assigned_by: 'system_seed',
      assigned_at: now
    }, { merge: true });
  }
  return { event: eventPayload };
}

export async function firebaseUpdateEvent(eventId, updates) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const ref = doc(db, 'events', eventId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw makeApiError('Event not found.', 404);

  const merged = {
    ...snap.data(),
    ...updates,
    id: eventId,
    updatedAt: new Date().toISOString()
  };
  await setDoc(ref, merged, { merge: true });
  return { event: merged };
}

export async function firebaseDeleteEvent(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  await deleteDoc(doc(db, 'events', eventId));
  await deleteDoc(doc(db, 'event_rosters', eventId)).catch(() => {});

  const [assignSnap, attSnap] = await Promise.all([
    getDocs(query(collection(db, 'event_assignments'), where('event_id', '==', eventId))),
    getDocs(query(collection(db, 'event_attendance_records'), where('event_id', '==', eventId)))
  ]);
  await Promise.all([
    ...assignSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
    ...attSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {}))
  ]);
  return { success: true };
}

export async function firebaseListUsers() {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  await Promise.all(getLandingAdminDefinitions().map((def) => ensureSeededAdminDoc(db, def)));

  const snap = await getDocs(collection(db, 'users'));
  const users = snap.docs
    .map((d) => stripSensitiveUserFields({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.role === 'admin' ? -1 : 1) || (a.name || '').localeCompare(b.name || ''));
  return { users };
}

export async function firebaseSetUserStatus(userId, isActive) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const ref = doc(db, 'users', userId);
  await setDoc(ref, { is_active: Boolean(isActive), updated_at: new Date().toISOString() }, { merge: true });
  const snap = await getDoc(ref);
  return { user: stripSensitiveUserFields({ id: snap.id, ...snap.data() }) };
}

export async function firebaseListEventCoordinators(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const assignSnap = await getDocs(
    query(collection(db, 'event_assignments'), where('event_id', '==', eventId))
  );
  const coordinators = await Promise.all(
    assignSnap.docs.map(async (d) => {
      const a = d.data();
      const uSnap = await getDoc(doc(db, 'users', a.user_id));
      const u = uSnap.exists() ? uSnap.data() : {};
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
  return { coordinators };
}

export async function firebaseAssignCoordinator(eventId, { reg_no, email, name }) {
  const db = getDb();
  const adminUser = await getCurrentActiveUser();
  if (adminUser.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const cleanReg = normalizeRegNo(reg_no);
  if (!cleanReg || cleanReg.length < 4) {
    throw makeApiError('Valid registration number is required.', 400);
  }

  let targetUser = null;

  // 1. Check users_by_reg lookup
  const regIndexSnap = await getDoc(doc(db, 'users_by_reg', cleanReg));
  if (regIndexSnap.exists()) {
    const uid = regIndexSnap.data().user_id;
    const uSnap = await getDoc(doc(db, 'users', uid));
    if (uSnap.exists()) targetUser = { id: uSnap.id, ...uSnap.data() };
  }

  // 2. Fallback query on users collection
  if (!targetUser) {
    const uQuerySnap = await getDocs(query(collection(db, 'users'), where('reg_no', '==', cleanReg)));
    if (!uQuerySnap.empty) {
      const d = uQuerySnap.docs[0];
      targetUser = { id: d.id, ...d.data() };
    }
  }

  // 3. Provision coordinator profile directly in Firestore (bcrypt-hashed password_hash)
  if (!targetUser) {
    const dirSnap = await getDoc(doc(db, 'students_directory', cleanReg));
    const dirData = dirSnap.exists() ? dirSnap.data() : null;
    const resolvedEmail = normalizeEmail(email || dirData?.email);

    if (!resolvedEmail) {
      throw makeApiError(
        `No registered user found for ${cleanReg}. Provide their college email & name or ask them to register inside Try ID Scanning first.`,
        400,
        { needsEmail: true }
      );
    }

    const uid = `usr_${cleanReg}`;
    const now = new Date().toISOString();
    const passwordHash = await bcrypt.hash(cleanReg, 10);
    targetUser = {
      id: uid,
      uid,
      email: resolvedEmail,
      reg_no: cleanReg,
      name: String(name || dirData?.name || `Coordinator ${cleanReg}`).trim(),
      school: dirData?.school || inferSchool(cleanReg),
      department: dirData?.department || (/^\d{2}[A-Z]{3}/.test(cleanReg) ? cleanReg.substring(2, 5) : ''),
      batch: dirData?.batch || inferBatch(cleanReg),
      role: 'coordinator',
      is_active: true,
      password_hash: passwordHash,
      created_at: now,
      updated_at: now
    };
    await setDoc(doc(db, 'users', uid), targetUser);
    await setDoc(doc(db, 'users_by_reg', cleanReg), {
      user_id: uid,
      reg_no: cleanReg,
      email: resolvedEmail,
      name: targetUser.name,
      created_at: now
    });
  }

  const safeCoordinator = stripSensitiveUserFields(targetUser);
  const assignmentId = `${eventId}__${safeCoordinator.id}`;
  const assignPayload = {
    id: assignmentId,
    event_id: eventId,
    user_id: safeCoordinator.id,
    reg_no: safeCoordinator.reg_no || cleanReg,
    email: safeCoordinator.email,
    name: safeCoordinator.name || cleanReg,
    role: safeCoordinator.role || 'coordinator',
    assigned_by: adminUser.email,
    assigned_at: new Date().toISOString()
  };

  await setDoc(doc(db, 'event_assignments', assignmentId), assignPayload, { merge: true });
  return {
    success: true,
    assignment: assignPayload,
    coordinator: safeCoordinator
  };
}

export async function firebaseUnassignCoordinator(eventId, userId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  await deleteDoc(doc(db, 'event_assignments', `${eventId}__${userId}`));
  return { success: true };
}

// --------------------------------------------------------------------------
// EVENT-SCOPED SCANNER OPERATIONS
// --------------------------------------------------------------------------

async function assertEventAuthorized(db, user, eventId) {
  if (user.role === 'admin') return;
  const assignSnap = await getDoc(doc(db, 'event_assignments', `${eventId}__${user.id}`));
  if (!assignSnap.exists()) {
    throw makeApiError('Forbidden: You are not assigned to this event.', 403);
  }
}

export async function firebaseGetScannerEvents() {
  const { events } = await firebaseGetEvents();
  const db = getDb();

  const enriched = await Promise.all(
    events.map(async (ev) => {
      try {
        const [rosterSnap, attSnap] = await Promise.all([
          getDoc(doc(db, 'event_rosters', ev.id)),
          getDocs(query(collection(db, 'event_attendance_records'), where('event_id', '==', ev.id)))
        ]);
        const roster = rosterSnap.exists() ? rosterSnap.data() : null;
        return {
          ...ev,
          rosterCount: roster?.totalStudents || 0,
          onspotMode: Boolean(roster?.onspotMode),
          scannedCount: attSnap.size
        };
      } catch {
        return { ...ev, rosterCount: 0, onspotMode: false, scannedCount: 0 };
      }
    })
  );

  return { events: enriched };
}

export async function firebaseGetEventAttendance(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  await assertEventAuthorized(db, user, eventId);

  const [evSnap, attSnap, rosterSnap] = await Promise.all([
    getDoc(doc(db, 'events', eventId)),
    getDocs(query(collection(db, 'event_attendance_records'), where('event_id', '==', eventId))),
    getDoc(doc(db, 'event_rosters', eventId))
  ]);

  if (!evSnap.exists()) throw makeApiError('Event not found.', 404);
  const records = attSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));

  return {
    event: { id: evSnap.id, ...evSnap.data() },
    roster: rosterSnap.exists() ? rosterSnap.data() : null,
    records
  };
}

export async function firebaseRecordScan(eventId, body) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  await assertEventAuthorized(db, user, eventId);

  const rawReg = body?.regNo || body?.reg_no || body?.student_id;
  const cleanRegNo = extractRegNo(rawReg) || normalizeRegNo(rawReg);
  if (!cleanRegNo || !isValidVitRegNo(cleanRegNo)) {
    throw makeApiError(`Invalid registration number "${rawReg || ''}". Must be 9-char VIT ID.`, 400);
  }

  const [evSnap, rosterSnap, dirSnap] = await Promise.all([
    getDoc(doc(db, 'events', eventId)),
    getDoc(doc(db, 'event_rosters', eventId)),
    getDoc(doc(db, 'students_directory', cleanRegNo))
  ]);

  if (!evSnap.exists()) throw makeApiError('Event not found.', 404);
  const eventData = evSnap.data();
  const rosterData = rosterSnap.exists() ? rosterSnap.data() : null;
  const isOnspotMode = Boolean(rosterData?.onspotMode);
  const rosterMap = rosterData?.studentsMap || {};
  const hasRoster = Object.keys(rosterMap).length > 0;
  const rosterMatch = hasRoster ? rosterMap[cleanRegNo] || null : null;
  const dirMatch = dirSnap.exists() ? dirSnap.data() : null;

  if (hasRoster && !isOnspotMode && !rosterMatch && !body?.bypassRosterCheck) {
    return {
      success: false,
      notRegistered: true,
      regNo: cleanRegNo,
      studentName: dirMatch?.name || '',
      message: `${dirMatch?.name ? `${dirMatch.name} (${cleanRegNo})` : cleanRegNo} is not registered in this event.`
    };
  }

  const isUnknownStudent = !dirMatch && !rosterMatch;
  const branchCode = cleanRegNo.substring(2, 5);
  const now = new Date();
  const { attendanceDate, attendanceTime } = formatDateTimeParts(now);
  const firstDay = eventData?.days?.[0] || {};
  const source = String(body?.source || body?.method || 'Mobile Barcode Scanner').trim();
  const isManualEntry =
    Boolean(body?.isManualEntry) ||
    Boolean(body?.bypassRosterCheck) ||
    source.toLowerCase().includes('manual');
  const verificationStatus = isManualEntry ? 'Pending Verification' : 'Verified Scan';
  const sessionLabel = String(
    body?.session || (firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}`.trim() : 'Main Session')
  ).trim();

  const recordId = `${eventId}__${cleanRegNo}`;
  const docRef = doc(db, 'event_attendance_records', recordId);

  const recordPayload = {
    id: recordId,
    event_id: eventId,
    eventId,
    event_name: eventData?.eventName || 'Event',
    eventName: eventData?.eventName || 'Event',
    eventDate: firstDay.date || eventData?.date || attendanceDate,
    eventVenue: firstDay.venue || eventData?.venue || 'Campus',
    eventTime: firstDay.startTime ? `${firstDay.startTime} - ${firstDay.endTime || ''}` : 'Scheduled',
    session: sessionLabel,
    student_id: cleanRegNo,
    reg_no: cleanRegNo,
    regNo: cleanRegNo,
    studentName: rosterMatch?.name || dirMatch?.name || (isUnknownStudent ? 'Unknown / Unlisted Student' : 'VIT Student'),
    studentEmail: rosterMatch?.email || dirMatch?.email || '',
    school: dirMatch?.school || inferSchool(cleanRegNo),
    department: dirMatch?.department || branchCode,
    batch: dirMatch?.batch || inferBatch(cleanRegNo),
    status: isUnknownStudent ? 'Unlisted' : 'Present',
    is_unknown_student: isUnknownStudent,
    source,
    method: source,
    is_manual_entry: isManualEntry,
    entry_type: isManualEntry ? 'Manual Entry' : 'ID Card Barcode',
    verification_status: verificationStatus,
    isManualOverride: Boolean(body?.bypassRosterCheck),
    scanned_by_user_id: user.id,
    scanned_by_email: user.email,
    scanned_by_reg_no: user.reg_no || '',
    scanned_by_name: user.name || user.email,
    recordedBy: user.name || user.email,
    scanned_at: now.toISOString(),
    scannedAt: now.toISOString(),
    attendanceDate,
    attendanceTime,
    client_scan_id: body?.client_scan_id || null
  };

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(docRef);
      if (existing.exists()) {
        const dupErr = makeApiError(
          `Already checked in: ${cleanRegNo} at ${existing.data().attendanceTime || 'earlier today'}.`,
          409,
          { duplicate: true, existingRecord: existing.data() }
        );
        throw dupErr;
      }
      tx.set(docRef, recordPayload);
    });
  } catch (err) {
    if (err.status === 409) throw err;
    if (err.code === 'permission-denied') {
      const snap = await getDoc(docRef).catch(() => null);
      if (snap && snap.exists()) {
        throw makeApiError(
          `Already checked in: ${cleanRegNo} at ${snap.data().attendanceTime || 'earlier today'}.`,
          409,
          { duplicate: true, existingRecord: snap.data() }
        );
      }
      throw makeApiError('Forbidden: Not authorized to scan for this event.', 403);
    }
    throw err;
  }

  return {
    success: true,
    isDuplicate: false,
    is_unknown_student: isUnknownStudent,
    record: recordPayload,
    message: isUnknownStudent
      ? `Marked Unlisted ID: ${cleanRegNo} (flagged as unknown/unlisted)`
      : `Marked Present: ${cleanRegNo}`
  };
}

export async function firebaseRecordScanBatch(eventId, scans = []) {
  const results = [];
  for (const item of scans) {
    try {
      const r = await firebaseRecordScan(eventId, item);
      results.push({ client_scan_id: item.client_scan_id || null, statusCode: 200, ...r });
    } catch (err) {
      results.push({
        client_scan_id: item.client_scan_id || null,
        regNo: item.regNo || item.reg_no,
        statusCode: err.status || 400,
        success: false,
        duplicate: err.status === 409,
        error: err.message
      });
    }
  }
  return { success: true, results };
}

export async function firebaseDeleteScan(eventId, recordId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can delete scanned attendance records.', 403);
  }
  await deleteDoc(doc(db, 'event_attendance_records', recordId));
  return { success: true };
}

export async function firebaseSaveRoster(eventId, { students = [], filename = 'Registered_Students.xlsx' }) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can modify or delete students in the registered list.', 403);
  }

  const studentsMap = {};
  const cleanStudents = [];
  for (const s of students) {
    const cleanReg = extractRegNo(s.regNo || s.reg_no || s.registrationNumber);
    if (!cleanReg || studentsMap[cleanReg]) continue;
    const entry = {
      regNo: cleanReg,
      name: String(s.name || 'VIT Student').trim(),
      email: String(s.email || '').trim()
    };
    studentsMap[cleanReg] = entry;
    cleanStudents.push(entry);
  }

  const existingSnap = await getDoc(doc(db, 'event_rosters', eventId));
  const payload = {
    eventId,
    filename,
    totalStudents: cleanStudents.length,
    students: cleanStudents,
    studentsMap,
    onspotMode: existingSnap.exists() ? Boolean(existingSnap.data().onspotMode) : false,
    updatedAt: new Date().toISOString()
  };

  await setDoc(doc(db, 'event_rosters', eventId), payload);
  return { roster: payload };
}

export async function firebaseSetOnspot(eventId, onspotMode) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can switch Onspot mode ON or OFF.', 403);
  }

  const ref = doc(db, 'event_rosters', eventId);
  const snap = await getDoc(ref);
  const existing = snap.exists() ? snap.data() : {};
  const payload = {
    eventId,
    filename: existing.filename || '',
    totalStudents: existing.totalStudents || 0,
    students: existing.students || [],
    studentsMap: existing.studentsMap || {},
    onspotMode: Boolean(onspotMode),
    updatedAt: new Date().toISOString()
  };
  await setDoc(ref, payload, { merge: true });
  return { roster: payload };
}

export async function firebaseDeleteRoster(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can delete students from the registered list.', 403);
  }

  const ref = doc(db, 'event_rosters', eventId);
  const snap = await getDoc(ref);
  if (snap.exists() && snap.data()?.onspotMode) {
    const payload = {
      eventId,
      filename: '',
      totalStudents: 0,
      students: [],
      studentsMap: {},
      onspotMode: true,
      updatedAt: new Date().toISOString()
    };
    await setDoc(ref, payload);
    return { roster: payload };
  }
  await deleteDoc(ref);
  return { roster: null };
}

export async function firebaseGetAllRawAttendanceSummary() {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const snap = await getDocs(collection(db, 'event_raw_attendance'));
  const byEvent = {};
  snap.docs.forEach((d) => {
    byEvent[d.id] = { id: d.id, ...d.data() };
  });
  return { rawAttendanceByEvent: byEvent };
}

export async function firebaseGetRawAttendance(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const snap = await getDoc(doc(db, 'event_raw_attendance', eventId));
  return { rawAttendance: snap.exists() ? { id: snap.id, ...snap.data() } : null };
}

export async function firebaseSaveRawAttendance(eventId, { regNumbers = [], filename = 'Raw_Attendance.xlsx' }) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can upload raw Excel attendance for an event.', 403);
  }

  const cleanRegs = [];
  const seen = new Set();
  for (const raw of regNumbers) {
    const cleaned = String(raw || '').trim().toUpperCase().replace(/\//g, '');
    const reg = extractRegNo(cleaned) || (/^\d{2}[A-Z]{2,3}\d{3,4}$/.test(cleaned) ? cleaned : null);
    if (!reg || seen.has(reg)) continue;
    seen.add(reg);
    cleanRegs.push(reg);
  }

  const payload = {
    eventId,
    filename,
    regNumbers: cleanRegs,
    totalStudents: cleanRegs.length,
    uploadedBy: user.email,
    updatedAt: new Date().toISOString()
  };
  await setDoc(doc(db, 'event_raw_attendance', eventId), payload);
  return { rawAttendance: payload };
}

export async function firebaseDeleteRawAttendance(eventId) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') {
    throw makeApiError('Forbidden: Only Admins can clear raw Excel attendance.', 403);
  }
  await deleteDoc(doc(db, 'event_raw_attendance', eventId));
  return { rawAttendance: null };
}

// --------------------------------------------------------------------------
// 5,000+ LIVE STUDENT PORTAL (ADMIN ONLY)
// --------------------------------------------------------------------------

export async function firebaseImportStudentsDirectory(students = []) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const now = new Date().toISOString();
  const deduped = new Map();
  for (const s of students) {
    const regNo = normalizeRegNo(s.reg_no || s.regNo || s.registrationNumber);
    if (!regNo || regNo.length < 4 || deduped.has(regNo)) continue;
    const dept = String(s.department || s.branch || (/^\d{2}[A-Z]{3}/.test(regNo) ? regNo.substring(2, 5) : '')).trim().toUpperCase();
    deduped.set(regNo, {
      reg_no: regNo,
      student_id: regNo,
      name: String(s.name || 'VIT Student').trim(),
      email: normalizeEmail(s.email),
      school: String(s.school || inferSchool(regNo)).trim(),
      department: dept,
      batch: String(s.batch || inferBatch(regNo)).trim(),
      created_at: s.created_at || now,
      updated_at: now
    });
  }

  const list = Array.from(deduped.values());
  const BATCH_LIMIT = 450;
  for (let i = 0; i < list.length; i += BATCH_LIMIT) {
    const slice = list.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    slice.forEach((item) => {
      batch.set(doc(db, 'students_directory', item.reg_no), item, { merge: true });
    });
    await batch.commit();
  }

  return { success: true, importedCount: list.length };
}

export async function firebaseGetLiveStudents(queryParams = {}) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const search = String(queryParams.search || '').trim().toLowerCase();
  const eventFilter = String(queryParams.eventId || '').trim();
  const statusFilter = String(queryParams.status || 'all').trim();
  const page = Math.max(1, parseInt(queryParams.page, 10) || 1);
  const pageSize = Math.min(200, Math.max(10, parseInt(queryParams.pageSize, 10) || 50));

  const [dirSnap, attSnap, rostersSnap, eventsSnap] = await Promise.all([
    getDocs(collection(db, 'students_directory')),
    eventFilter
      ? getDocs(query(collection(db, 'event_attendance_records'), where('event_id', '==', eventFilter)))
      : getDocs(collection(db, 'event_attendance_records')),
    eventFilter
      ? getDoc(doc(db, 'event_rosters', eventFilter)).then((s) => (s.exists() ? [s] : []))
      : getDocs(collection(db, 'event_rosters')).then((s) => s.docs),
    getDocs(collection(db, 'events'))
  ]);

  const dirList = dirSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  dirList.sort((a, b) => (a.reg_no || '').localeCompare(b.reg_no || ''));

  const scansByReg = new Map();
  const unlistedRegs = new Map();
  attSnap.docs.forEach((d) => {
    const r = d.data();
    const regNo = normalizeRegNo(r.reg_no || r.regNo);
    if (!regNo) return;
    if (!scansByReg.has(regNo)) scansByReg.set(regNo, []);
    scansByReg.get(regNo).push(r);
    if (r.is_unknown_student) unlistedRegs.set(regNo, r);
  });

  const regEventsByReg = new Map();
  rostersSnap.forEach((d) => {
    const roster = d.data();
    const evId = roster?.eventId || d.id;
    const list = Array.isArray(roster?.students) ? roster.students : Object.values(roster?.studentsMap || {});
    list.forEach((stu) => {
      const regNo = normalizeRegNo(stu.regNo || stu.reg_no);
      if (!regNo) return;
      if (!regEventsByReg.has(regNo)) regEventsByReg.set(regNo, []);
      regEventsByReg.get(regNo).push(evId);
    });
  });

  const dirMap = new Map(dirList.map((s) => [s.reg_no, s]));
  const combined = [...dirList];
  scansByReg.forEach((scans, regNo) => {
    if (!dirMap.has(regNo)) {
      combined.push({
        reg_no: regNo,
        name: 'Unlisted / Onspot Student',
        email: '',
        school: inferSchool(regNo),
        department: /^\d{2}[A-Z]{3}/.test(regNo) ? regNo.substring(2, 5) : '',
        batch: inferBatch(regNo),
        is_unlisted_only: true
      });
    }
  });

  const enriched = [];
  for (const s of combined) {
    const scans = scansByReg.get(s.reg_no) || [];
    const regEvents = regEventsByReg.get(s.reg_no) || [];

    if (eventFilter && !scans.some((sc) => (sc.event_id || sc.eventId) === eventFilter) && !regEvents.includes(eventFilter)) {
      continue;
    }
    if (statusFilter === 'checked_in' && scans.length === 0) continue;
    if (statusFilter === 'registered_only' && (regEvents.length === 0 || scans.length > 0)) continue;
    if (statusFilter === 'unlisted' && !s.is_unlisted_only && !scans.some((sc) => sc.is_unknown_student)) continue;

    if (search) {
      const hay = `${s.reg_no || ''} ${s.name || ''} ${s.email || ''} ${s.school || ''} ${s.department || ''} ${s.batch || ''}`.toLowerCase();
      if (!hay.includes(search)) continue;
    }

    scans.sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));
    const latest = scans[0] || null;
    enriched.push({
      reg_no: s.reg_no,
      name: s.name || 'VIT Student',
      email: s.email || '',
      school: s.school || 'VIT',
      department: s.department || '',
      batch: s.batch || '',
      is_unlisted_only: Boolean(s.is_unlisted_only),
      registeredEventsCount: regEvents.length,
      attendedEventsCount: scans.length,
      latestCheckInAt: latest?.scanned_at || latest?.scannedAt || null,
      latestScannedBy: latest?.scanned_by_name || latest?.scanned_by_email || latest?.recordedBy || null,
      latestEventName: latest?.event_name || latest?.eventName || null
    });
  }

  const total = enriched.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    rows: enriched.slice(start, start + pageSize),
    pagination: { page: safePage, pageSize, total, totalPages },
    summary: {
      totalDirectoryStudents: dirList.length,
      totalCheckedInStudents: scansByReg.size,
      totalCheckIns: attSnap.size,
      unlistedScansCount: unlistedRegs.size,
      activeEventsCount: eventsSnap.size
    }
  };
}

export async function firebaseGetStudentInvolvement(regNo) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  if (user.role !== 'admin') throw makeApiError('Forbidden: Admin access required.', 403);

  const cleanRegNo = normalizeRegNo(regNo);
  const [dirSnap, attSnap, rostersSnap, eventsSnap] = await Promise.all([
    getDoc(doc(db, 'students_directory', cleanRegNo)),
    getDocs(query(collection(db, 'event_attendance_records'), where('reg_no', '==', cleanRegNo))),
    getDocs(collection(db, 'event_rosters')),
    getDocs(collection(db, 'events'))
  ]);

  const evLookup = new Map(eventsSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
  const registeredEvents = [];
  rostersSnap.docs.forEach((d) => {
    const roster = d.data();
    if (roster?.studentsMap?.[cleanRegNo]) {
      const ev = evLookup.get(roster.eventId || d.id);
      registeredEvents.push({
        event_id: roster.eventId || d.id,
        event_name: ev?.eventName || 'Event',
        date: ev?.days?.[0]?.date || ev?.date || '',
        venue: ev?.days?.[0]?.venue || ev?.venue || ''
      });
    }
  });

  const checkIns = attSnap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: d.id,
        event_id: r.event_id || r.eventId,
        event_name: r.event_name || r.eventName || 'Event',
        session: r.session || 'Main Session',
        status: r.status || 'Present',
        is_unknown_student: Boolean(r.is_unknown_student),
        source: r.source || r.method || '',
        scanned_at: r.scanned_at || r.scannedAt || '',
        attendanceDate: r.attendanceDate || '',
        attendanceTime: r.attendanceTime || '',
        scanned_by: {
          user_id: r.scanned_by_user_id || '',
          name: r.scanned_by_name || r.recordedBy || '',
          email: r.scanned_by_email || '',
          reg_no: r.scanned_by_reg_no || ''
        }
      };
    })
    .sort((a, b) => new Date(b.scanned_at || 0) - new Date(a.scanned_at || 0));

  const profile = dirSnap.exists()
    ? dirSnap.data()
    : {
        reg_no: cleanRegNo,
        name: checkIns[0]?.studentName || 'Unlisted Student',
        email: '',
        school: inferSchool(cleanRegNo),
        department: /^\d{2}[A-Z]{3}/.test(cleanRegNo) ? cleanRegNo.substring(2, 5) : '',
        batch: inferBatch(cleanRegNo)
      };

  return { profile, registeredEvents, checkIns };
}

// --------------------------------------------------------------------------
// AUTHENTICATED EVENTS DOMAIN .XLSX EXPORT (WITH FORMULA SANITIZATION & AUDIT)
// --------------------------------------------------------------------------

export async function firebaseDownloadExcelExport(params = {}) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  const eventId = params.eventId ? String(params.eventId).trim() : '';

  if (user.role !== 'admin') {
    if (!eventId) throw makeApiError('Forbidden: Event selection is required.', 403);
    await assertEventAuthorized(db, user, eventId);
  }

  const snap = eventId
    ? await getDocs(query(collection(db, 'event_attendance_records'), where('event_id', '==', eventId)))
    : await getDocs(collection(db, 'event_attendance_records'));

  const records = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.scanned_at || b.scannedAt || 0) - new Date(a.scanned_at || a.scannedAt || 0));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT-IST Smart Attendance Segregator';
  workbook.created = new Date();
  const ws = workbook.addWorksheet('Attendance');

  ws.columns = [
    { header: 'Timestamp', key: 'timestamp', width: 24 },
    { header: 'Event Name', key: 'eventName', width: 34 },
    { header: 'Session', key: 'session', width: 22 },
    { header: 'Student ID / Reg No', key: 'regNo', width: 18 },
    { header: 'Name', key: 'name', width: 26 },
    { header: 'School / Department', key: 'schoolDept', width: 22 },
    { header: 'Batch', key: 'batch', width: 12 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Scanned By', key: 'scannedBy', width: 28 }
  ];
  ws.getRow(1).font = { name: 'Calibri', size: 11, bold: true };

  const manualEntries = [];
  records.forEach((r) => {
    const scannedBy = r.scanned_by_reg_no
      ? `${r.scanned_by_name || r.scanned_by_email} (${r.scanned_by_reg_no})`
      : r.scanned_by_name || r.scanned_by_email || r.recordedBy || '';
    const schoolDept = r.department ? `${r.school || 'VIT'} / ${r.department}` : r.school || 'VIT';
    const isManual =
      Boolean(r.is_manual_entry) ||
      Boolean(r.isManualOverride) ||
      String(r.source || r.method || '').toLowerCase().includes('manual');

    let statusText = r.is_unknown_student ? 'Unlisted' : (r.status || 'Present');
    if (isManual) {
      statusText = r.is_unknown_student
        ? 'Manual Entry - Unlisted (Pending Verification)'
        : 'Manual Entry (Pending Verification)';
      manualEntries.push({ r, scannedBy, schoolDept });
    }

    ws.addRow({
      timestamp: sanitizeExcelCell(r.scanned_at || r.scannedAt || `${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim()),
      eventName: sanitizeExcelCell(r.event_name || r.eventName || ''),
      session: sanitizeExcelCell(r.session || 'Main Session'),
      regNo: sanitizeExcelCell(r.reg_no || r.regNo || r.student_id || ''),
      name: sanitizeExcelCell(r.studentName || ''),
      schoolDept: sanitizeExcelCell(schoolDept),
      batch: sanitizeExcelCell(r.batch || ''),
      status: sanitizeExcelCell(statusText),
      scannedBy: sanitizeExcelCell(scannedBy)
    });
  });

  if (manualEntries.length > 0) {
    const manualWs = workbook.addWorksheet('Manual Entries (Verification)');
    manualWs.columns = [
      { header: 'Timestamp', key: 'timestamp', width: 24 },
      { header: 'Event Name', key: 'eventName', width: 34 },
      { header: 'Session', key: 'session', width: 22 },
      { header: 'Student ID / Reg No', key: 'regNo', width: 18 },
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Entry Method', key: 'entryMethod', width: 24 },
      { header: 'Verification Status', key: 'verificationStatus', width: 24 },
      { header: 'Entered By', key: 'scannedBy', width: 28 }
    ];
    manualWs.getRow(1).font = { name: 'Calibri', size: 11, bold: true };
    manualEntries.forEach(({ r, scannedBy }) => {
      manualWs.addRow({
        timestamp: sanitizeExcelCell(r.scanned_at || r.scannedAt || `${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim()),
        eventName: sanitizeExcelCell(r.event_name || r.eventName || ''),
        session: sanitizeExcelCell(r.session || 'Main Session'),
        regNo: sanitizeExcelCell(r.reg_no || r.regNo || r.student_id || ''),
        name: sanitizeExcelCell(r.studentName || ''),
        entryMethod: sanitizeExcelCell(r.source || r.method || 'Manual Entry'),
        verificationStatus: sanitizeExcelCell(r.verification_status || 'Pending Verification'),
        scannedBy: sanitizeExcelCell(scannedBy)
      });
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const ts = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const filename = eventId
    ? `Event_${eventId.replace(/[^a-zA-Z0-9_-]/g, '_')}_Attendance_${ts}.xlsx`
    : `VIT_IST_Events_Attendance_${ts}.xlsx`;

  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);

  const exportLogId = `exp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  setDoc(doc(db, 'export_logs', exportLogId), {
    id: exportLogId,
    exported_by_user_id: user.id,
    exported_by_email: user.email,
    role: user.role,
    filters: { eventId },
    row_count: records.length,
    filename,
    exported_at: new Date().toISOString()
  }).catch(() => {});

  return filename;
}
