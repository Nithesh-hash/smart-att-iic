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

import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from 'firebase/auth';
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
import { getDb, getSavedFirebaseConfig } from '../firebase/firebaseConfig';
import defaultSchoolsConfig from '../config/schools.json';

const SEED_ADMIN_EMAIL = 'nitheshkumar.t2024@vitstudent.ac.in';
const SEED_ADMIN_REG_NO = '24MIS0319';
const SECONDARY_APP_NAME = 'smart_att_coordinator_provisioner';

function makeApiError(message, status = 400, payload = null) {
  const err = new Error(message);
  err.status = status;
  err.payload = payload;
  return err;
}

function getMainFirebaseApp() {
  const cfg = getSavedFirebaseConfig();
  return getApps().some((a) => a.name === '[DEFAULT]') ? getApp() : initializeApp(cfg);
}

function getMainAuth() {
  const app = getMainFirebaseApp();
  const auth = getAuth(app);
  setPersistence(auth, browserLocalPersistence).catch(() => {});
  return auth;
}

function getSecondaryAuth() {
  const cfg = getSavedFirebaseConfig();
  const existing = getApps().find((a) => a.name === SECONDARY_APP_NAME);
  const secApp = existing || initializeApp(cfg, SECONDARY_APP_NAME);
  return getAuth(secApp);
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

function waitForInitialAuthUser(auth) {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsub();
      resolve(auth.currentUser || null);
    }, 2500);
    const unsub = onAuthStateChanged(auth, (user) => {
      clearTimeout(timer);
      unsub();
      resolve(user || null);
    });
  });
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

async function loadActiveProfileOrThrow(db, firebaseUser) {
  if (!firebaseUser) return null;
  const userRef = doc(db, 'users', firebaseUser.uid);
  const snap = await getDoc(userRef);
  const cleanEmail = normalizeEmail(firebaseUser.email);

  if (snap.exists()) {
    const data = { id: snap.id, ...snap.data() };
    if (data.is_active !== true) {
      throw makeApiError('Access revoked: your account has been deactivated by an administrator.', 403);
    }
    return data;
  }

  // Bootstrap admin doc if seeded admin email signed in cleanly
  if (cleanEmail === SEED_ADMIN_EMAIL) {
    const now = new Date().toISOString();
    const adminProfile = {
      id: firebaseUser.uid,
      uid: firebaseUser.uid,
      email: SEED_ADMIN_EMAIL,
      reg_no: SEED_ADMIN_REG_NO,
      name: 'Nithesh Kumar T',
      school: 'SCOPE',
      department: 'MIS',
      batch: '2024',
      role: 'admin',
      is_active: true,
      created_at: now,
      updated_at: now
    };
    await setDoc(userRef, adminProfile);
    await setDoc(doc(db, 'users_by_reg', SEED_ADMIN_REG_NO), {
      user_id: firebaseUser.uid,
      reg_no: SEED_ADMIN_REG_NO,
      email: SEED_ADMIN_EMAIL,
      name: adminProfile.name,
      created_at: now
    }, { merge: true });
    await ensureAdminAutoAssignedToAllEvents(db, adminProfile);
    return adminProfile;
  }

  throw makeApiError('User profile not found in Firebase. Please register first.', 404);
}

async function getCurrentActiveUser() {
  const auth = getMainAuth();
  const db = getDb();
  const firebaseUser = await waitForInitialAuthUser(auth);
  if (!firebaseUser) throw makeApiError('Authentication required. Please log in.', 401);
  return loadActiveProfileOrThrow(db, firebaseUser);
}

// --------------------------------------------------------------------------
// AUTH: LOGIN, REGISTER, LOGOUT, ME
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

  const auth = getMainAuth();
  const db = getDb();

  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, cleanEmail, cleanReg);
  } catch (err) {
    if (err?.code === 'auth/email-already-in-use') {
      throw makeApiError('An account with this college mail ID already exists. Please Sign In instead.', 409);
    }
    throw makeApiError(err?.message || 'Registration failed.', 400);
  }

  const uid = cred.user.uid;
  const now = new Date().toISOString();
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

  return {
    success: true,
    user: userProfile,
    assignedEventsCount: 0
  };
}

export async function firebaseLoginUser(email, password) {
  const cleanEmail = normalizeEmail(email);
  const rawPass = String(password || '').trim();
  const upperPass = normalizeRegNo(rawPass);

  if (!cleanEmail || !rawPass) {
    throw makeApiError('College mail ID and registration number (password) are required.', 400);
  }

  const auth = getMainAuth();
  const db = getDb();

  let cred = null;
  try {
    cred = await signInWithEmailAndPassword(auth, cleanEmail, upperPass);
  } catch (err) {
    // Also try exact typed password case if different from uppercase
    if (rawPass !== upperPass) {
      try {
        cred = await signInWithEmailAndPassword(auth, cleanEmail, rawPass);
      } catch (err2) {
        err = err2;
      }
    }

    if (!cred) {
      // Auto-provision seeded admin account cleanly on first login if not yet in Firebase Auth
      if (cleanEmail === SEED_ADMIN_EMAIL && upperPass === SEED_ADMIN_REG_NO) {
        try {
          cred = await createUserWithEmailAndPassword(auth, SEED_ADMIN_EMAIL, SEED_ADMIN_REG_NO);
        } catch (seedErr) {
          throw makeApiError(seedErr?.message || 'Admin credential sign-in failed.', 401);
        }
      } else {
        throw makeApiError('Invalid college mail ID or registration number.', 401);
      }
    }
  }

  let profile;
  try {
    profile = await loadActiveProfileOrThrow(db, cred.user);
  } catch (err) {
    if (err.status === 403) {
      await signOut(auth).catch(() => {});
    }
    throw err;
  }

  if (profile.role === 'admin') {
    await ensureAdminAutoAssignedToAllEvents(db, profile);
  }

  const assignSnap = profile.role === 'admin'
    ? await getDocs(collection(db, 'events'))
    : await getDocs(query(collection(db, 'event_assignments'), where('user_id', '==', profile.id)));

  return {
    success: true,
    user: profile,
    assignedEventsCount: assignSnap.size
  };
}

export async function firebaseLogoutUser() {
  const auth = getMainAuth();
  await signOut(auth);
  return { success: true };
}

export async function firebaseSendPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  if (!isValidVitEmail(cleanEmail)) {
    throw makeApiError('Enter a valid college mail ID first to send a password reset link.', 400);
  }
  const auth = getMainAuth();
  await sendPasswordResetEmail(auth, cleanEmail);
  return { success: true };
}

export async function firebaseGetMe() {
  const auth = getMainAuth();
  const db = getDb();
  const firebaseUser = await waitForInitialAuthUser(auth);
  if (!firebaseUser) {
    throw makeApiError('Not authenticated.', 401);
  }
  const user = await loadActiveProfileOrThrow(db, firebaseUser);
  const assignSnap = user.role === 'admin'
    ? await getDocs(collection(db, 'events'))
    : await getDocs(query(collection(db, 'event_assignments'), where('user_id', '==', user.id)));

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

  const snap = await getDocs(collection(db, 'users'));
  const users = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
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
  return { user: { id: snap.id, ...snap.data() } };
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

  // 3. Provision new Firebase Auth coordinator cleanly via secondary Auth app if not registered yet
  if (!targetUser) {
    const dirSnap = await getDoc(doc(db, 'students_directory', cleanReg));
    const dirData = dirSnap.exists() ? dirSnap.data() : null;
    const resolvedEmail = normalizeEmail(email || dirData?.email);

    if (!resolvedEmail) {
      throw makeApiError(
        `No registered user found for ${cleanReg}. Provide their college email & name or ask them to register on the Login page first.`,
        400,
        { needsEmail: true }
      );
    }

    const secAuth = getSecondaryAuth();
    let secCred;
    try {
      secCred = await createUserWithEmailAndPassword(secAuth, resolvedEmail, cleanReg);
      await signOut(secAuth).catch(() => {});
    } catch (err) {
      throw makeApiError(err?.message || 'Failed to provision coordinator account in Firebase.', 400);
    }

    const uid = secCred.user.uid;
    const now = new Date().toISOString();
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

  const assignmentId = `${eventId}__${targetUser.id}`;
  const assignPayload = {
    id: assignmentId,
    event_id: eventId,
    user_id: targetUser.id,
    reg_no: targetUser.reg_no || cleanReg,
    email: targetUser.email,
    name: targetUser.name || cleanReg,
    role: targetUser.role || 'coordinator',
    assigned_by: adminUser.email,
    assigned_at: new Date().toISOString()
  };

  await setDoc(doc(db, 'event_assignments', assignmentId), assignPayload, { merge: true });
  return {
    success: true,
    assignment: assignPayload,
    coordinator: targetUser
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
  await assertEventAuthorized(db, user, eventId);
  await deleteDoc(doc(db, 'event_attendance_records', recordId));
  return { success: true };
}

export async function firebaseSaveRoster(eventId, { students = [], filename = 'Registered_Students.xlsx' }) {
  const db = getDb();
  const user = await getCurrentActiveUser();
  await assertEventAuthorized(db, user, eventId);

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
  await assertEventAuthorized(db, user, eventId);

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
  await assertEventAuthorized(db, user, eventId);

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

  records.forEach((r) => {
    const scannedBy = r.scanned_by_reg_no
      ? `${r.scanned_by_name || r.scanned_by_email} (${r.scanned_by_reg_no})`
      : r.scanned_by_name || r.scanned_by_email || r.recordedBy || '';
    const schoolDept = r.department ? `${r.school || 'VIT'} / ${r.department}` : r.school || 'VIT';

    ws.addRow({
      timestamp: sanitizeExcelCell(r.scanned_at || r.scannedAt || `${r.attendanceDate || ''} ${r.attendanceTime || ''}`.trim()),
      eventName: sanitizeExcelCell(r.event_name || r.eventName || ''),
      session: sanitizeExcelCell(r.session || 'Main Session'),
      regNo: sanitizeExcelCell(r.reg_no || r.regNo || r.student_id || ''),
      name: sanitizeExcelCell(r.studentName || ''),
      schoolDept: sanitizeExcelCell(schoolDept),
      batch: sanitizeExcelCell(r.batch || ''),
      status: sanitizeExcelCell(r.is_unknown_student ? 'Unlisted' : (r.status || 'Present')),
      scannedBy: sanitizeExcelCell(scannedBy)
    });
  });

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
