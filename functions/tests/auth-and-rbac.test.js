/**
 * Authentication, Admin Seed, Coordinator Assignment & Strict RBAC Test Suite
 */

const assert = require('assert');
const http = require('http');
const { InMemoryFirestore } = require('../db/inMemoryFirestore');
const { setDbForTesting } = require('../db/firebaseAdmin');
const { resetSeedStateForTesting, seedAdminAndExistingEvents } = require('../seed/seedAdmin');
const { invalidateUserCache } = require('../auth/middleware');

function startTestServer() {
  const { app } = require('../index');
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function httpReq(baseUrl, path, { method = 'GET', body, cookie = '' } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  const setCookie = res.headers.get('set-cookie') || '';
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, setCookie, json, text };
}

async function runTests() {
  console.log('--- Running Auth, Seed & Strict RBAC Verification Suite ---');
  const db = new InMemoryFirestore();
  setDbForTesting(db);
  resetSeedStateForTesting();
  invalidateUserCache();

  // Pre-seed two events before running seedAdmin
  await db.collection('events').doc('ev_inno_1').set({
    id: 'ev_inno_1',
    eventName: 'Keynote Tech Summit',
    coordinatorName: 'Dr. Kumar',
    school: 'SCOPE',
    eventType: 'Workshop',
    days: [{ dayIndex: 1, date: '2026-12-10', venue: 'Anna Auditorium', startTime: '9:00 AM', endTime: '12:00 PM' }],
    createdAt: '2026-12-09T10:00:00Z'
  });
  await db.collection('events').doc('ev_inno_2').set({
    id: 'ev_inno_2',
    eventName: 'Startup Expo Day 2',
    coordinatorName: 'Dr. Rao',
    school: 'SCORE',
    eventType: 'Expo',
    days: [{ dayIndex: 1, date: '2026-12-11', venue: 'TT Gallery', startTime: '2:00 PM', endTime: '5:00 PM' }],
    createdAt: '2026-12-09T11:00:00Z'
  });

  const seedRes = await seedAdminAndExistingEvents(db);
  assert.strictEqual(seedRes.email, 'nitheshkumar.t2024@vitstudent.ac.in');
  assert.strictEqual(seedRes.newlyAssignedEvents, 2);

  // Check admin user password is bcrypt hashed and never stored in plaintext
  const adminSnap = await db.collection('users').doc(seedRes.adminId).get();
  const adminDoc = adminSnap.data();
  assert(adminDoc.password_hash.startsWith('$2'), 'Admin password must be bcrypt hashed');
  assert.notStrictEqual(adminDoc.password_hash, '24MIS0319');
  assert.strictEqual(adminDoc.role, 'admin');
  assert.strictEqual(adminDoc.is_active, true);

  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Unauthenticated access rejected with 401
    const unauthEvents = await httpReq(baseUrl, '/api/scanner/events');
    assert.strictEqual(unauthEvents.status, 401);

    // 2. No-OTP Admin Login with email (mixed case) + reg_no (lowercase)
    const adminLogin = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: '  NitheshKumar.T2024@vitstudent.ac.in  ', password: '  24mis0319  ' }
    });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(adminLogin.json.user.role, 'admin');
    assert.strictEqual(adminLogin.json.user.password_hash, undefined, 'Must never leak password_hash');
    assert(adminLogin.setCookie.includes('HttpOnly'), 'Must issue HttpOnly session cookie');
    const adminCookie = adminLogin.setCookie.split(';')[0];

    // 3. Admin creates a new event -> auto-assigned to admin in event_assignments
    const createEv = await httpReq(baseUrl, '/api/events', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        id: 'ev_inno_3',
        eventName: 'Hackathon Finals',
        coordinatorName: 'Prof. Iyer',
        school: 'SENSE',
        eventType: 'Hackathon',
        days: [{ dayIndex: 1, date: '2026-12-12', venue: 'SJT 301', startTime: '10:00 AM', endTime: '4:00 PM' }]
      }
    });
    assert.strictEqual(createEv.status, 201);
    const autoAssignCheck = await db.collection('event_assignments').doc(`ev_inno_3__${seedRes.adminId}`).get();
    assert.strictEqual(autoAssignCheck.exists, true, 'New events must auto-assign to seeded admin');

    // 4. Assign Coordinator strictly by reg_no (and verify idempotency on duplicate assign)
    const assignCoord = await httpReq(baseUrl, '/api/events/ev_inno_1/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { reg_no: '24bce1001', email: 'coord1@vitstudent.ac.in', name: 'Coordinator One' }
    });
    assert.strictEqual(assignCoord.status, 201);
    assert.strictEqual(assignCoord.json.coordinator.reg_no, '24BCE1001');
    const coordId = assignCoord.json.coordinator.id;

    // Assign same coordinator again -> idempotent unique (event_id, user_id)
    const assignDup = await httpReq(baseUrl, '/api/events/ev_inno_1/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { reg_no: '24BCE1001' }
    });
    assert.strictEqual(assignDup.status, 201);
    const coordAssignList = await httpReq(baseUrl, '/api/events/ev_inno_1/coordinators', { cookie: adminCookie });
    const coordRows = coordAssignList.json.coordinators.filter((c) => c.reg_no === '24BCE1001');
    assert.strictEqual(coordRows.length, 1, 'Unique constraint (event_id, user_id) must avoid duplicate assignments');

    // 5. Coordinator logs in (No OTP, VIT email + reg_no)
    const coordLogin = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'coord1@vitstudent.ac.in', password: '24BCE1001' }
    });
    assert.strictEqual(coordLogin.status, 200);
    assert.strictEqual(coordLogin.json.user.role, 'coordinator');
    const coordCookie = coordLogin.setCookie.split(';')[0];

    // 6. Strict event-scoped access check: coordinator sees ONLY ev_inno_1
    const coordEvents = await httpReq(baseUrl, '/api/scanner/events', { cookie: coordCookie });
    assert.strictEqual(coordEvents.status, 200);
    assert.strictEqual(coordEvents.json.events.length, 1);
    assert.strictEqual(coordEvents.json.events[0].id, 'ev_inno_1');

    // 7. Server-side 403 enforcement for unassigned event & admin routes
    const unauthAtt = await httpReq(baseUrl, '/api/scanner/events/ev_inno_2/attendance', { cookie: coordCookie });
    assert.strictEqual(unauthAtt.status, 403);

    const unauthScan = await httpReq(baseUrl, '/api/scanner/events/ev_inno_2/scan', {
      method: 'POST',
      cookie: coordCookie,
      body: { regNo: '24MIS0320' }
    });
    assert.strictEqual(unauthScan.status, 403);

    const unauthExportOther = await httpReq(baseUrl, '/api/exports/attendance.xlsx?eventId=ev_inno_2', { cookie: coordCookie });
    assert.strictEqual(unauthExportOther.status, 403);

    const unauthExportAll = await httpReq(baseUrl, '/api/exports/attendance.xlsx', { cookie: coordCookie });
    assert.strictEqual(unauthExportAll.status, 403);

    const unauthStudents = await httpReq(baseUrl, '/api/students/live', { cookie: coordCookie });
    assert.strictEqual(unauthStudents.status, 403);

    const unauthCreateEv = await httpReq(baseUrl, '/api/events', {
      method: 'POST',
      cookie: coordCookie,
      body: { eventName: 'Rogue Event' }
    });
    assert.strictEqual(unauthCreateEv.status, 403);

    const unauthEditTiming = await httpReq(baseUrl, '/api/events/ev_inno_1', {
      method: 'PATCH',
      cookie: coordCookie,
      body: { eventName: 'Hacked Timing' }
    });
    assert.strictEqual(unauthEditTiming.status, 403, 'Coordinators cannot edit event timings');

    const unauthToggleOnspot = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/onspot', {
      method: 'PATCH',
      cookie: coordCookie,
      body: { onspotMode: true }
    });
    assert.strictEqual(unauthToggleOnspot.status, 403, 'Coordinators cannot toggle Onspot mode');

    const unauthDeleteRoster = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/roster', {
      method: 'DELETE',
      cookie: coordCookie
    });
    assert.strictEqual(unauthDeleteRoster.status, 403, 'Coordinators cannot delete registered student list');

    const unauthPutRoster = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/roster', {
      method: 'PUT',
      cookie: coordCookie,
      body: { students: [] }
    });
    assert.strictEqual(unauthPutRoster.status, 403, 'Coordinators cannot modify/delete roster students');

    const manualScanRes = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/scan', {
      method: 'POST',
      cookie: coordCookie,
      body: { regNo: '24MIS0399', source: 'Manual Entry', isManualEntry: true }
    });
    assert.strictEqual(manualScanRes.status, 200);
    assert.strictEqual(manualScanRes.json.record.is_manual_entry, true);
    assert.strictEqual(manualScanRes.json.record.verification_status, 'Pending Verification');

    const unauthDelScan = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/attendance/ev_inno_1__24MIS0399', {
      method: 'DELETE',
      cookie: coordCookie
    });
    assert.strictEqual(unauthDelScan.status, 403, 'Coordinators cannot delete scanned attendance records');

    const unauthRawUpload = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/raw-attendance', {
      method: 'PUT',
      cookie: coordCookie,
      body: { regNumbers: ['24MIS0319'], filename: 'raw.xlsx' }
    });
    assert.strictEqual(unauthRawUpload.status, 403, 'Coordinators cannot upload raw attendance');

    const adminRawUpload = await httpReq(baseUrl, '/api/scanner/events/ev_inno_2/raw-attendance', {
      method: 'PUT',
      cookie: adminCookie,
      body: { regNumbers: ['24MIS0319', '25BEE/0027', '25BEC0187'], filename: 'raw_event2.xlsx' }
    });
    assert.strictEqual(adminRawUpload.status, 200);
    assert.deepStrictEqual(adminRawUpload.json.rawAttendance.regNumbers, ['24MIS0319', '25BEE0027', '25BEC0187']);

    const rawSummary = await httpReq(baseUrl, '/api/scanner/raw-attendance-summary', { cookie: adminCookie });
    assert.strictEqual(rawSummary.status, 200);
    assert.strictEqual(rawSummary.json.rawAttendanceByEvent.ev_inno_2.totalStudents, 3);

    // 8. Instant revocation via is_active = false
    const revokeRes = await httpReq(baseUrl, `/api/users/${coordId}/status`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { is_active: false }
    });
    assert.strictEqual(revokeRes.status, 200);

    const afterRevokeMe = await httpReq(baseUrl, '/api/auth/me', { cookie: coordCookie });
    assert.strictEqual(afterRevokeMe.status, 403);

    const afterRevokeScan = await httpReq(baseUrl, '/api/scanner/events/ev_inno_1/scan', {
      method: 'POST',
      cookie: coordCookie,
      body: { regNo: '24MIS0320' }
    });
    assert.strictEqual(afterRevokeScan.status, 403);

    // 9. Coordinator with 0 events assigned sees empty list cleanly
    const assignZero = await httpReq(baseUrl, '/api/events/ev_inno_1/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { reg_no: '24BCE1002', email: 'coord2@vitstudent.ac.in', name: 'Coord Two' }
    });
    assert.strictEqual(assignZero.status, 201);
    await httpReq(baseUrl, `/api/events/ev_inno_1/coordinators/${assignZero.json.coordinator.id}`, {
      method: 'DELETE',
      cookie: adminCookie
    });
    const c2Login = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'coord2@vitstudent.ac.in', password: '24BCE1002' }
    });
    const c2Cookie = c2Login.setCookie.split(';')[0];
    const c2Events = await httpReq(baseUrl, '/api/scanner/events', { cookie: c2Cookie });
    assert.strictEqual(c2Events.json.events.length, 0);

    console.log('✅ All Auth, Seed & Strict RBAC tests passed!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('❌ RBAC test failed:', err);
  process.exit(1);
});
