/**
 * Innovation Week 2027 — End-to-End, RBAC, Segregation & 5,000+ Scale Test Suite
 */

const assert = require('assert');
const http = require('http');
const ExcelJS = require('exceljs');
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
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, setCookie, buf, json, text };
}

async function runTests() {
  console.log('--- Running Innovation Week 2027 Verification Suite ---');
  const db = new InMemoryFirestore();
  setDbForTesting(db);
  resetSeedStateForTesting();
  invalidateUserCache();

  await seedAdminAndExistingEvents(db);
  const { server, baseUrl } = await startTestServer();

  try {
    // 1. Admin Sign-In via existing portal admin
    const adminLogin = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'nitheshkumar.t2024@vitstudent.ac.in', password: '24MIS0319' }
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminCookie = adminLogin.setCookie.split(';')[0];

    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // 2. Admin creates 2 Innovation Week events (Day 1 active today, Day 2 future date)
    const ev1Res = await httpReq(baseUrl, '/api/iw2027/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        name: 'AI Innovation Workshop',
        description: 'Hands-on AI lab',
        status: 'Active',
        scanningEnabled: true,
        adminScanningOverride: true,
        sessions: [
          { label: 'Morning Session', date: todayIso, startTime: '09:00 AM', endTime: '05:00 PM', venue: 'Anna Auditorium' }
        ]
      }
    });
    assert.strictEqual(ev1Res.status, 201);
    const ev1 = ev1Res.json.event;

    const ev2Res = await httpReq(baseUrl, '/api/iw2027/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        name: 'Robotics Workshop',
        description: 'Autonomous systems challenge',
        status: 'Upcoming',
        scanningEnabled: true,
        adminScanningOverride: false,
        sessions: [
          { label: 'Day 2 Session', date: '2027-03-16', startTime: '10:00 AM', endTime: '04:00 PM', venue: 'TT Gallery' }
        ]
      }
    });
    assert.strictEqual(ev2Res.status, 201);
    const ev2 = ev2Res.json.event;

    // 3. Public events listing works WITHOUT auth and exposes zero sensitive data
    const pubRes = await httpReq(baseUrl, '/api/iw2027/public/events');
    assert.strictEqual(pubRes.status, 200);
    assert.strictEqual(pubRes.json.events.length, 2);
    assert.strictEqual(pubRes.json.events[0].coordinators, undefined);
    assert.strictEqual(pubRes.json.events[0].adminScanningOverride, undefined);

    // 4. Coordinator email/password guard checks
    const badDomain = await httpReq(baseUrl, '/api/iw2027/admin/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Bad Email', email: 'coord@gmail.com', regNo: '24MIS0320', assignedEventIds: [ev1.id] }
    });
    assert.strictEqual(badDomain.status, 400);

    const regAsPass = await httpReq(baseUrl, '/api/iw2027/admin/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Weak Coord', email: 'coord1@vitstudent.ac.in', regNo: '24MIS0320', password: '24mis0320', assignedEventIds: [ev1.id] }
    });
    assert.strictEqual(regAsPass.status, 400);

    // 5. Assign valid Coordinator 1 -> Event 1 ONLY (auto-issued one-time activation code)
    const coord1Create = await httpReq(baseUrl, '/api/iw2027/admin/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Coordinator One', email: 'coord1@vitstudent.ac.in', regNo: '24MIS0320', assignedEventIds: [ev1.id] }
    });
    assert.strictEqual(coord1Create.status, 201);
    const activationCode = coord1Create.json.issuedActivationCode;
    assert(activationCode && activationCode.startsWith('IW27-'));
    assert.strictEqual(coord1Create.json.coordinator.passwordHash, undefined);
    assert.strictEqual(coord1Create.json.coordinator.activationCodeHash, undefined);

    const storedCoordSnap = await db.collection('iw2027_coordinators').doc('iwc_24MIS0320').get();
    assert(storedCoordSnap.data().activationCodeHash.startsWith('$2'));

    // Activate coordinator 1 with personal strong password
    const actRes = await httpReq(baseUrl, '/api/iw2027/coordinator/activate', {
      method: 'POST',
      body: {
        email: 'coord1@vitstudent.ac.in',
        regNo: '24mis0320',
        activationCode,
        newPassword: 'StrongCoordPassword!27'
      }
    });
    assert.strictEqual(actRes.status, 200);
    const coord1Cookie = actRes.setCookie.split(';')[0];

    // Coordinator cannot hit admin routes (401/403)
    const coordAdminAttempt = await httpReq(baseUrl, '/api/iw2027/admin/overview', { cookie: coord1Cookie });
    assert(coordAdminAttempt.status === 401 || coordAdminAttempt.status === 403);

    // Coordinator cannot scan unassigned Event 2 (403)
    const unassignedScan = await httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev2.id}/scan`, {
      method: 'POST',
      cookie: coord1Cookie,
      body: { regNo: '24BCE0001' }
    });
    assert.strictEqual(unassignedScan.status, 403);

    // 6. Time window gate on Event 2 even when assigned to Coordinator 2 without override
    const coord2Create = await httpReq(baseUrl, '/api/iw2027/admin/coordinators', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        name: 'Coordinator Two',
        email: 'coord2@vitstudent.ac.in',
        regNo: '24BCE0099',
        password: 'CoordTwoPass!27',
        assignedEventIds: [ev2.id]
      }
    });
    assert.strictEqual(coord2Create.status, 201);

    const coord2Login = await httpReq(baseUrl, '/api/iw2027/coordinator/login', {
      method: 'POST',
      body: { email: 'coord2@vitstudent.ac.in', password: 'CoordTwoPass!27' }
    });
    assert.strictEqual(coord2Login.status, 200);
    const coord2Cookie = coord2Login.setCookie.split(';')[0];

    // Blocked outside 2027-03-16 window
    const outWindowScan = await httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev2.id}/scan`, {
      method: 'POST',
      cookie: coord2Cookie,
      body: { regNo: '24BCE0001' }
    });
    assert.strictEqual(outWindowScan.status, 403);

    // Enable Admin scanning override on Event 2 -> scan succeeds!
    await httpReq(baseUrl, `/api/iw2027/admin/events/${ev2.id}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { adminScanningOverride: true, status: 'Active' }
    });
    const ev2Scan = await httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev2.id}/scan`, {
      method: 'POST',
      cookie: coord2Cookie,
      body: { regNo: '24BCE0001' }
    });
    assert.strictEqual(ev2Scan.status, 200);

    // 7. Concurrent duplicate prevention + same participant across DIFFERENT events + invalid scan log
    const burst = await Promise.all([
      httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev1.id}/scan`, {
        method: 'POST',
        cookie: coord1Cookie,
        body: { regNo: '24BCE0001' }
      }),
      httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev1.id}/scan`, {
        method: 'POST',
        cookie: coord1Cookie,
        body: { regNo: '24BCE0001' }
      }),
      httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev1.id}/scan`, {
        method: 'POST',
        cookie: coord1Cookie,
        body: { regNo: '24MIS0319' }
      })
    ]);
    assert.strictEqual(burst.filter((r) => r.status === 200).length, 2);
    assert.strictEqual(burst.filter((r) => r.status === 409).length, 1);
    assert.strictEqual(
      burst.find((r) => r.status === 409).json.message,
      'Already marked present for this event.'
    );

    const invalidScanRes = await httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev1.id}/scan`, {
      method: 'POST',
      cookie: coord1Cookie,
      body: { regNo: 'BAD_CARD_99' }
    });
    assert.strictEqual(invalidScanRes.status, 400);

    // 8. Immediate revocation test
    const revRes = await httpReq(baseUrl, '/api/iw2027/admin/coordinators/iwc_24MIS0320', {
      method: 'DELETE',
      cookie: adminCookie
    });
    assert.strictEqual(revRes.status, 200);
    const blockedAfterRevoke = await httpReq(baseUrl, `/api/iw2027/coordinator/events/${ev1.id}/scan`, {
      method: 'POST',
      cookie: coord1Cookie,
      body: { regNo: '24BCE0002' }
    });
    assert.strictEqual(blockedAfterRevoke.status, 403);

    // 9. Scale test: insert 5,050 unique attendance records for Event 1 & test pagination + exports + bulk segregation
    const batch = db.batch();
    const branches = ['BCE', 'MIS', 'BEC', 'BEE', 'BME'];
    for (let i = 1; i <= 5050; i++) {
      const br = branches[i % branches.length];
      const reg = `24${br}${String(i).padStart(4, '0')}`;
      const recId = `${ev1.id}__${ev1.sessions[0].id}__${reg}`;
      batch.set(db.collection('iw2027_attendance').doc(recId), {
        id: recId,
        eventId: ev1.id,
        eventName: ev1.name,
        sessionId: ev1.sessions[0].id,
        sessionLabel: ev1.sessions[0].label,
        sessionDate: todayIso,
        startTime: '09:00 AM',
        endTime: '05:00 PM',
        venue: 'Anna Auditorium',
        regNo: reg,
        school: br === 'BCE' ? 'SCOPE' : br === 'MIS' ? 'SCORE' : br === 'BEC' ? 'SENSE' : br === 'BEE' ? 'SELECT' : 'SMEC',
        department: br,
        batch: '2024',
        status: 'Present',
        source: 'Scale Test',
        coordinatorId: 'iwc_24MIS0320',
        coordinatorEmail: 'coord1@vitstudent.ac.in',
        coordinatorName: 'Coordinator One',
        attendanceDate: todayIso,
        attendanceTime: '10:00 AM',
        timestamp: new Date().toISOString(),
        serverTimestampMs: Date.now()
      });
    }
    await batch.commit();

    const pagedRes = await httpReq(baseUrl, `/api/iw2027/admin/attendance?eventId=${ev1.id}&page=2&pageSize=50`, {
      cookie: adminCookie
    });
    assert.strictEqual(pagedRes.status, 200);
    assert.strictEqual(pagedRes.json.items.length, 50);
    assert(pagedRes.json.total >= 5052);

    // Individual Event Excel Export check
    const singleExp = await httpReq(baseUrl, `/api/iw2027/admin/events/${ev1.id}/export`, { cookie: adminCookie });
    assert.strictEqual(singleExp.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(singleExp.buf);
    assert(wb.worksheets[0].rowCount >= 5053);

    // Bulk Segregation across Event 1 & Event 2 (reuses existing Segregator)
    const bulkRes = await httpReq(baseUrl, '/api/iw2027/admin/bulk-segregate', {
      method: 'POST',
      cookie: adminCookie,
      body: { eventIds: [ev1.id, ev2.id] }
    });
    assert.strictEqual(bulkRes.status, 200);
    assert.strictEqual(bulkRes.json.summary.totalEventsSelected, 2);
    assert(bulkRes.json.summary.totalValidRecords >= 5053); // 24BCE0001 appears in BOTH ev1 and ev2!
    assert(bulkRes.json.summary.totalSchoolsIdentified >= 5);
    assert(bulkRes.json.zipBase64 && bulkRes.json.zipBase64.length > 500);

    console.log('✅ All Innovation Week 2027 tests (auth, RBAC, scanning, duplicate block, 5,000+ pagination, Excel & bulk segregation ZIP) passed!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Innovation Week 2027 test failed:', err);
  process.exit(1);
});
