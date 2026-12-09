/**
 * Idempotent Admin Seed & Event Auto-Assignment Utility
 * Seeds the VIT-IST Administrator account:
 * - Email: nitheshkumar.t2024@vitstudent.ac.in
 * - Initial Password: hashed('24MIS0319')
 * - Role: 'admin'
 * - Auto-assigns all existing and newly created events in `event_assignments`.
 */

const { getDb } = require('../db/firebaseAdmin');
const { normalizeEmail, normalizeRegNo, hashPassword } = require('../auth/password');
const { invalidateUserCache } = require('../auth/middleware');

const ADMIN_SEED_EMAIL = normalizeEmail(
  process.env.SEED_ADMIN_EMAIL || 'nitheshkumar.t2024@vitstudent.ac.in'
);
const ADMIN_SEED_REG_NO = normalizeRegNo(
  process.env.SEED_ADMIN_REG_NO || '24MIS0319'
);
const ADMIN_SEED_USER_ID = `usr_${ADMIN_SEED_REG_NO}`;
const ADMIN_SEED_NAME = process.env.SEED_ADMIN_NAME || 'Nithesh Kumar T';

let seededOncePromise = null;

async function upsertAdminUser(db) {
  const existingByEmail = await db
    .collection('users')
    .where('email', '==', ADMIN_SEED_EMAIL)
    .limit(1)
    .get();

  const now = new Date().toISOString();
  let userId = ADMIN_SEED_USER_ID;
  let existingData = null;

  if (!existingByEmail.empty) {
    const docSnap = existingByEmail.docs[0];
    userId = docSnap.id;
    existingData = docSnap.data();
  } else {
    const directSnap = await db.collection('users').doc(ADMIN_SEED_USER_ID).get();
    if (directSnap.exists) {
      existingData = directSnap.data();
    }
  }

  // Only hash and set initial password if account does not already have a password_hash
  const passwordHash =
    existingData && existingData.password_hash
      ? existingData.password_hash
      : await hashPassword(ADMIN_SEED_REG_NO);

  const adminUser = {
    id: userId,
    email: ADMIN_SEED_EMAIL,
    reg_no: ADMIN_SEED_REG_NO,
    name: existingData?.name || ADMIN_SEED_NAME,
    school: existingData?.school || 'SCOPE',
    department: existingData?.department || 'MIS',
    batch: existingData?.batch || '2024',
    role: 'admin',
    is_active: existingData?.is_active !== undefined ? existingData.is_active : true,
    password_hash: passwordHash,
    created_at: existingData?.created_at || now,
    updated_at: now
  };

  await db.collection('users').doc(userId).set(adminUser, { merge: true });
  invalidateUserCache(userId);
  return adminUser;
}

async function autoAssignAdminsToEvent(db, eventId, assignedBy = 'system_seed') {
  if (!eventId) return [];
  const adminsSnap = await db
    .collection('users')
    .where('role', '==', 'admin')
    .get();

  const admins = adminsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!admins.some((a) => a.email === ADMIN_SEED_EMAIL)) {
    const seededAdmin = await upsertAdminUser(db);
    admins.push(seededAdmin);
  }

  const now = new Date().toISOString();
  const assignments = [];
  for (const adminUser of admins) {
    if (adminUser.is_active === false) continue;
    const assignmentId = `${eventId}__${adminUser.id}`;
    const ref = db.collection('event_assignments').doc(assignmentId);
    const snap = await ref.get();
    if (!snap.exists) {
      const payload = {
        id: assignmentId,
        event_id: eventId,
        user_id: adminUser.id,
        reg_no: adminUser.reg_no || '',
        email: adminUser.email || '',
        name: adminUser.name || 'Admin',
        role: 'admin',
        assigned_by: assignedBy,
        assigned_at: now
      };
      await ref.set(payload);
      assignments.push(payload);
    }
  }
  return assignments;
}

async function seedAdminAndExistingEvents(dbParam = null) {
  const db = dbParam || getDb();
  const adminUser = await upsertAdminUser(db);

  const eventsSnap = await db.collection('events').get();
  let assignedCount = 0;
  const now = new Date().toISOString();

  for (const evDoc of eventsSnap.docs) {
    const assignmentId = `${evDoc.id}__${adminUser.id}`;
    const assignRef = db.collection('event_assignments').doc(assignmentId);
    const assignSnap = await assignRef.get();
    if (!assignSnap.exists) {
      await assignRef.set({
        id: assignmentId,
        event_id: evDoc.id,
        user_id: adminUser.id,
        reg_no: adminUser.reg_no,
        email: adminUser.email,
        name: adminUser.name,
        role: 'admin',
        assigned_by: 'system_seed',
        assigned_at: now
      });
      assignedCount++;
    }
  }

  return {
    adminId: adminUser.id,
    email: adminUser.email,
    reg_no: adminUser.reg_no,
    totalEvents: eventsSnap.size,
    newlyAssignedEvents: assignedCount
  };
}

function ensureAdminSeeded(dbParam = null) {
  if (!seededOncePromise) {
    seededOncePromise = seedAdminAndExistingEvents(dbParam).catch((err) => {
      seededOncePromise = null;
      throw err;
    });
  }
  return seededOncePromise;
}

function resetSeedStateForTesting() {
  seededOncePromise = null;
}

if (require.main === module) {
  seedAdminAndExistingEvents()
    .then((res) => {
      console.log('Admin seed complete:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Admin seed failed:', err);
      process.exit(1);
    });
}

module.exports = {
  ADMIN_SEED_EMAIL,
  ADMIN_SEED_REG_NO,
  ADMIN_SEED_USER_ID,
  upsertAdminUser,
  autoAssignAdminsToEvent,
  seedAdminAndExistingEvents,
  ensureAdminSeeded,
  resetSeedStateForTesting
};
