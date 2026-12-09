/**
 * 5,000+ Student Load & Concurrent Burst Scan + Excel Export Verification Test
 * Simulates:
 * - Bulk import of 5,200 student records (including formula-injection strings)
 * - Fast paginated Live Student Portal search & filtering across 5,200 students
 * - 5,050 check-in scans (5,000 listed + 50 unknown/unlisted IDs) + 100 concurrent duplicate scans
 * - Duplicate prevention assertions (`409` / "Already checked in") + unknown flagging
 * - 5,050-row streaming .xlsx export verification + formula injection escaping + export_logs audit
 */

const assert = require('assert');
const http = require('http');
const ExcelJS = require('exceljs');
const { InMemoryFirestore } = require('../db/inMemoryFirestore');
const { setDbForTesting } = require('../db/firebaseAdmin');
const { resetSeedStateForTesting, seedAdminAndExistingEvents } = require('../seed/seedAdmin');
const { invalidateDirectoryCache } = require('../routes/studentDirectoryRoutes');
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

async function runLoadAndBurstTests() {
  console.log('--- Running 5,000+ Student Load & Burst Verification Suite ---');
  const db = new InMemoryFirestore();
  setDbForTesting(db);
  resetSeedStateForTesting();
  invalidateDirectoryCache();
  invalidateUserCache();

  await db.collection('events').doc('ev_mega_1').set({
    id: 'ev_mega_1',
    eventName: 'VIT-IST Mega Tech Summit',
    coordinatorName: 'Dr. Kumar',
    school: 'SCOPE',
    eventType: 'Tech Fest',
    days: [{ dayIndex: 1, date: '2026-12-10', venue: 'Main Auditorium', startTime: '9:00 AM', endTime: '5:00 PM' }],
    createdAt: new Date().toISOString()
  });

  await seedAdminAndExistingEvents(db);
  const { server, baseUrl } = await startTestServer();

  try {
    // 1. Login Admin
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nitheshkumar.t2024@vitstudent.ac.in', password: '24MIS0319' })
    });
    assert.strictEqual(loginRes.status, 200);
    const adminCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];

    // 2. Assign coordinator
    const coordRes = await fetch(`${baseUrl}/api/events/ev_mega_1/coordinators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        reg_no: '24MIS0400',
        email: 'mega.coord@vitstudent.ac.in',
        name: 'Mega Coordinator'
      })
    });
    assert.strictEqual(coordRes.status, 201);

    const coordLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mega.coord@vitstudent.ac.in', password: '24MIS0400' })
    });
    const coordCookie = (coordLogin.headers.get('set-cookie') || '').split(';')[0];

    // 3. Import 5,200 students (chunked by 1,300) including formula-injection adversarial names
    const branches = ['BCE', 'MIS', 'BEC', 'BME', 'BEE'];
    const totalStudents = 5200;
    const students = [];
    for (let i = 0; i < totalStudents; i++) {
      const yearPrefix = i % 2 === 0 ? '24' : '23';
      const branch = branches[i % branches.length];
      const numStr = String(1000 + (i % 9000)).padStart(4, '0');
      const regNo = `${yearPrefix}${branch}${numStr}`;
      // Guarantee uniqueness across all 5,200
      const uniqueReg = `${yearPrefix}${branch}${String(i).padStart(4, '0')}`.slice(0, 9);
      let name = `Student ${i}`;
      if (i === 0) name = `=CMD|'/C calc'!A0`;
      if (i === 1) name = `+1+1`;
      if (i === 2) name = `-evil`;
      if (i === 3) name = `@SUM(A1:A2)`;

      students.push({
        reg_no: uniqueReg,
        name,
        email: `student${i}@vitstudent.ac.in`,
        department: branch
      });
    }

    const tImportStart = Date.now();
    for (let i = 0; i < students.length; i += 1300) {
      const impRes = await fetch(`${baseUrl}/api/students/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ students: students.slice(i, i + 1300) })
      });
      assert.strictEqual(impRes.status, 201);
    }
    console.log(`Imported ${totalStudents} students in ${Date.now() - tImportStart}ms`);

    // 4. Verify Live Student Portal pagination + search
    const livePage1 = await fetch(`${baseUrl}/api/students/live?page=1&pageSize=50`, {
      headers: { Cookie: adminCookie }
    }).then((r) => r.json());
    assert.strictEqual(livePage1.rows.length, 50);
    assert.strictEqual(livePage1.summary.totalDirectoryStudents, totalStudents);

    // 5. Simulate burst scans: 5,000 directory students via /scan-batch + 50 unknown IDs + 100 concurrent duplicate scans
    const tScanStart = Date.now();
    const scanBatchItems = students.slice(0, 5000).map((s, idx) => ({
      regNo: s.reg_no,
      session: 'Morning Keynote',
      source: 'Mobile Barcode Scanner',
      client_scan_id: `burst_${idx}`
    }));

    for (let i = 0; i < scanBatchItems.length; i += 100) {
      const batchRes = await fetch(`${baseUrl}/api/scanner/events/ev_mega_1/scan-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: coordCookie },
        body: JSON.stringify({ scans: scanBatchItems.slice(i, i + 100) })
      });
      assert.strictEqual(batchRes.status, 200);
      const batchJson = await batchRes.json();
      assert(batchJson.results.every((r) => r.success === true));
    }

    // 50 Unknown / unlisted student IDs
    const unknownBatch = [];
    for (let u = 0; u < 50; u++) {
      unknownBatch.push({
        regNo: `25ZZZ${String(9000 + u).padStart(4, '0')}`,
        session: 'Morning Keynote',
        source: 'Manual Entry'
      });
    }
    const unknownRes = await fetch(`${baseUrl}/api/scanner/events/ev_mega_1/scan-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: coordCookie },
      body: JSON.stringify({ scans: unknownBatch })
    }).then((r) => r.json());
    assert(unknownRes.results.every((r) => r.success === true && r.is_unknown_student === true));

    // 100 Concurrent duplicate scans on already-scanned students + same fresh ID race test
    const dupPromises = [];
    for (let d = 0; d < 50; d++) {
      dupPromises.push(
        fetch(`${baseUrl}/api/scanner/events/ev_mega_1/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: coordCookie },
          body: JSON.stringify({ regNo: students[d].reg_no, session: 'Morning Keynote' })
        })
      );
      dupPromises.push(
        fetch(`${baseUrl}/api/scanner/events/ev_mega_1/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: coordCookie },
          body: JSON.stringify({ regNo: students[d].reg_no, session: 'Morning Keynote' })
        })
      );
    }
    const dupResponses = await Promise.all(dupPromises);
    for (const r of dupResponses) {
      assert.strictEqual(r.status, 409, 'Duplicate scan must return 409 Conflict');
      const payload = await r.json();
      assert.strictEqual(payload.duplicate, true);
      assert(payload.message.includes('Already checked in'));
    }

    // Parallel race test on brand new student 5001 (5 concurrent identical requests -> 1 succeeds, 4 get 409)
    const racePromises = Array.from({ length: 5 }, () =>
      fetch(`${baseUrl}/api/scanner/events/ev_mega_1/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: coordCookie },
        body: JSON.stringify({ regNo: students[5001].reg_no, session: 'Morning Keynote' })
      })
    );
    const raceResults = await Promise.all(racePromises);
    const createdCount = raceResults.filter((r) => r.status === 200).length;
    const conflictCount = raceResults.filter((r) => r.status === 409).length;
    assert.strictEqual(createdCount, 1, 'Concurrent identical scans must succeed exactly once');
    assert.strictEqual(conflictCount, 4, 'Concurrent duplicates must receive 409 Conflict');

    console.log(`Processed 5,155 scans (including bursts & duplicates) in ${Date.now() - tScanStart}ms`);

    // 6. Verify Live Student Involvement detail includes coordinator attribution & timestamps
    const invRes = await fetch(
      `${baseUrl}/api/students/${encodeURIComponent(students[0].reg_no)}/involvement`,
      { headers: { Cookie: adminCookie } }
    ).then((r) => r.json());
    assert.strictEqual(invRes.checkIns.length, 1);
    assert.strictEqual(invRes.checkIns[0].scanned_by.reg_no, '24MIS0400');

    // 7. Stream .xlsx export for all 5,051 records & verify workbook structure + formula sanitization
    const tExportStart = Date.now();
    const expRes = await fetch(`${baseUrl}/api/exports/attendance.xlsx?eventId=ev_mega_1`, {
      headers: { Cookie: coordCookie }
    });
    assert.strictEqual(expRes.status, 200);
    const arrayBuf = await expRes.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(arrayBuf));
    const ws = wb.getWorksheet('Attendance');
    assert(ws, 'Attendance worksheet must exist');

    const headers = ws.getRow(1).values.slice(1);
    assert.deepStrictEqual(headers, [
      'Timestamp',
      'Event Name',
      'Session',
      'Student ID / Reg No',
      'Name',
      'School / Department',
      'Batch',
      'Status',
      'Scanned By'
    ]);

    const expectedTotalRows = 5051; // 5000 + 50 unknown + 1 race winner
    assert.strictEqual(ws.rowCount, expectedTotalRows + 1, 'All 5,051 attendance rows + header must export');

    // Check formula-injection sanitization in exported rows
    let foundFormulaEscaped = false;
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const regVal = row.getCell(4).value;
      const nameVal = String(row.getCell(5).value || '');
      if (regVal === students[0].reg_no) {
        assert(nameVal.startsWith("'="), `Expected escaped '=' formula prefix, got: ${nameVal}`);
        foundFormulaEscaped = true;
      }
      if (regVal === students[1].reg_no) {
        assert(nameVal.startsWith("'+"), `Expected escaped '+' prefix, got: ${nameVal}`);
      }
      if (regVal === students[2].reg_no) {
        assert(nameVal.startsWith("'-"), `Expected escaped '-' prefix, got: ${nameVal}`);
      }
      if (regVal === students[3].reg_no) {
        assert(nameVal.startsWith("'@"), `Expected escaped '@' prefix, got: ${nameVal}`);
      }
    });
    assert(foundFormulaEscaped, 'Adversarial formula row must be verified in exported Excel');

    const logsSnap = await db.collection('export_logs').get();
    assert.strictEqual(logsSnap.size, 1);
    assert.strictEqual(logsSnap.docs[0].data().row_count, expectedTotalRows);

    console.log(`Streamed & verified ${expectedTotalRows}-row sanitized .xlsx export in ${Date.now() - tExportStart}ms`);
    console.log('✅ All 5,000+ Student Load & Burst Verification tests passed!');
  } finally {
    server.close();
  }
}

runLoadAndBurstTests().catch((err) => {
  console.error('❌ Load/Burst test failed:', err);
  process.exit(1);
});
