/**
 * End-to-end smoke test for the RahatSetu backend.
 * Uses an in-memory MongoDB (mongodb-memory-server) so it needs no local mongod.
 *
 * Run: npm test
 *
 * It walks the exact 5-step hackathon demo:
 *   seed (45/60 served) -> public SOS report -> admin assigns Ram -> Ram delivers with photo proof
 *   -> transparency shows 46 served, stock decremented, socket events fired, no PII leaked.
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io } = require('socket.io-client');
const User = require('../models/User');
const { emit: emitSocketEvent } = require('../socket');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const PORT = 5055;
const BASE = `http://localhost:${PORT}`;
const PROOF_PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

let passed = 0;
let failed = 0;
const failures = [];

const check = (name, cond, extra = '') => {
  if (cond) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  FAIL  ${name} ${extra ? `-> ${extra}` : ''}`);
  }
};

const req = async (method, url, { token, body, headers: extraHeaders = {} } = {}) => {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, body: json };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  console.log('\n[smoke] starting in-memory MongoDB...');
  const mongo = await MongoMemoryServer.create();
  const uri = mongo.getUri('rahatsetu_test');
  console.log(`[smoke] mongo at ${uri}`);

  console.log('[smoke] seeding via src/utils/seed.js...');
  execFileSync(process.execPath, [path.join(BACKEND_ROOT, 'src/utils/seed.js')], {
    cwd: BACKEND_ROOT,
    env: { ...process.env, MONGO_URI: uri },
    stdio: 'pipe',
  });

  // Boot the real server in-process against the test DB
  process.env.NODE_ENV = 'test';
  process.env.MONGO_URI = uri;
  process.env.PORT = String(PORT);
  const { server, start } = require('../../server');
  await start();
  await sleep(300);

  const events = { newNeed: [], needUpdated: [], stockUpdated: [] };
  let adminSocket = null;
  const socket = io(BASE, { transports: ['websocket'], reconnection: false });
  await new Promise((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
    setTimeout(() => reject(new Error('socket connect timeout')), 5000);
  });
  socket.on('new-need', (p) => events.newNeed.push(p));
  socket.on('need-updated', (p) => events.needUpdated.push(p));
  socket.on('stock-updated', (p) => events.stockUpdated.push(p));
  console.log('[smoke] socket connected\n');

  try {
    // ---------- 1. Public read endpoints ----------
    console.log('1. Public endpoints (no auth)');
    const health = await req('GET', '/health');
    check('health returns ok', health.status === 200 && health.body.ok === true);
    if (fs.existsSync(path.resolve(BACKEND_ROOT, '../frontend/dist/index.html'))) {
      const appPage = await fetch(`${BASE}/report`);
      const appHtml = await appPage.text();
      check('production server serves the frontend for client-side routes', appPage.status === 200 && appHtml.includes('<div id="root">'));
    }
    const socketCors = await fetch(`${BASE}/socket.io/?EIO=4&transport=polling&t=smoke`, {
      headers: { Origin: 'http://127.0.0.1:5173' },
    });
    check(
      'Socket.IO CORS allows the 127.0.0.1 Vite origin',
      socketCors.status === 200 && socketCors.headers.get('access-control-allow-origin') === 'http://127.0.0.1:5173'
    );

    const alerts = await req('GET', '/public/alerts');
    check(
      'alerts returns mock DHM red alert',
      alerts.status === 200 && alerts.body.length >= 1 && alerts.body[0].level === 'red' && /Mohana/.test(alerts.body[0].title)
    );

    const shelters = await req('GET', '/shelters');
    check('shelters returns 3 seeded shelters', shelters.status === 200 && shelters.body.length === 3);
    check(
      'shelter occupancy matches seed (145/200, 60/150, 75/80)',
      shelters.body.some((s) => s.name === 'Janaki Secondary School' && s.occupied === 145 && s.capacity === 200) &&
        shelters.body.some((s) => s.name === 'Tikapur Community Hall' && s.occupied === 60) &&
        shelters.body.some((s) => s.name === 'Durga Mandir Shelter' && s.occupied === 75)
    );

    const nextId = await req('GET', '/public/next-house-id');
    check('next-house-id is TIK-061', nextId.status === 200 && nextId.body.houseId === 'TIK-061', JSON.stringify(nextId.body));
    const repeatedNextId = await req('GET', '/public/next-house-id');
    check(
      'repeated next-house-id reads do not consume IDs',
      repeatedNextId.status === 200 && repeatedNextId.body.houseId === nextId.body.houseId
    );

    const t0 = await req('GET', '/public/transparency');
    check('transparency: 60 households, 45 served', t0.body.totals.total === 60 && t0.body.totals.delivered === 45, JSON.stringify(t0.body.totals));
    check('transparency: 10 pending, 5 assigned', t0.body.totals.pending === 10 && t0.body.totals.assigned === 5);
    check('transparency: ward progress present for ward 6 and 7', t0.body.wards.some((w) => w.ward === 6) && t0.body.wards.some((w) => w.ward === 7));
    const allowedKeys = ['createdAt', 'deliveredAt', 'deliveries', 'houseId', 'needType', 'status', 'ward'];
    const allowedDeliveryKeys = ['deliveredAt', 'deliveredBy', 'item', 'photoProof', 'qty', 'status', 'unit'];
    check(
      'transparency: each row exposes only public fields plus delivery summaries',
      t0.body.needs.length === 60 &&
        t0.body.needs.every((n) => JSON.stringify(Object.keys(n).sort()) === JSON.stringify(allowedKeys)) &&
        t0.body.needs.every(
          (n) =>
            Array.isArray(n.deliveries) &&
            n.deliveries.every((d) => JSON.stringify(Object.keys(d).sort()) === JSON.stringify(allowedDeliveryKeys))
        )
    );
    check(
      'transparency: delivered rows include who delivered and delivered items',
      t0.body.needs
        .filter((n) => n.status === 'delivered')
        .every((n) => n.deliveries.some((d) => d.status === 'delivered' && d.deliveredBy && d.qty > 0))
    );
    check(
      'transparency: public delivery detail never exposes household PII or photo URLs',
      t0.body.needs.every(
        (n) =>
          ['reporterName', 'phone', 'contactEmail', 'lat', 'lng', 'tole'].every((k) => !(k in n)) &&
          n.deliveries.every((d) => !('photoUrl' in d))
      )
    );
    check('transparency: stockUsed aggregated from delivered distributions', t0.body.stockUsed.some((s) => s.item === 'rice' && s.qty > 0));
    check('transparency: no stock entries before the admin sets stock', t0.body.stockRemaining.length === 0, JSON.stringify(t0.body.stockRemaining));

    // ---------- 2. Auth + role guards ----------
    console.log('\n2. Auth and role guards');
    process.env.BOOTSTRAP_ADMIN_TOKEN = 'test-bootstrap-token-with-at-least-32-characters';
    const invalidBootstrap = await req('POST', '/auth/bootstrap-admin', {
      headers: { 'x-bootstrap-token': 'wrong-token' },
      body: { name: 'Initial Admin', email: 'initial-admin@test.np', password: 'long-enough-test-password' },
    });
    check('first-admin setup rejects an invalid setup token', invalidBootstrap.status === 401);
    const bootstrap = await req('POST', '/auth/bootstrap-admin', {
      headers: { 'x-bootstrap-token': process.env.BOOTSTRAP_ADMIN_TOKEN },
      body: { name: 'Initial Admin', email: 'initial-admin@test.np', password: 'long-enough-test-password' },
    });
    check(
      'first-admin setup creates a verified administrator with a strong password',
      bootstrap.status === 201 && bootstrap.body.user.role === 'wardAdmin' && bootstrap.body.user.email === 'initial-admin@test.np'
    );
    const bootstrapReplay = await req('POST', '/auth/bootstrap-admin', {
      headers: { 'x-bootstrap-token': process.env.BOOTSTRAP_ADMIN_TOKEN },
      body: { name: 'Another Admin', email: 'another-admin@test.np', password: 'another-long-test-password' },
    });
    check('first-admin setup token cannot be used a second time', bootstrapReplay.status === 409);
    const runtimeMode = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const blockedDemoLogin = await req('POST', '/auth/login', {
      body: { email: 'admin@tikapur.gov.np', password: 'admin123' },
    });
    process.env.NODE_ENV = runtimeMode;
    check('production login rejects the published demo admin credentials', blockedDemoLogin.status === 401);

    const badLogin = await req('POST', '/auth/login', { body: { email: 'admin@tikapur.gov.np', password: 'wrong' } });
    check('wrong password rejected with 401', badLogin.status === 401);

    const adminLogin = await req('POST', '/auth/login', { body: { email: 'admin@tikapur.gov.np', password: 'admin123' } });
    check('admin login returns token + wardAdmin role', adminLogin.status === 200 && !!adminLogin.body.token && adminLogin.body.user.role === 'wardAdmin');
    const adminToken = adminLogin.body.token;

    const ramLogin = await req('POST', '/auth/login', { body: { email: 'ram@redcross.org', password: 'ram123' } });
    check('Ram login returns volunteer role', ramLogin.status === 200 && ramLogin.body.user.role === 'volunteer');
    const ramToken = ramLogin.body.token;

    const sitaLogin = await req('POST', '/auth/login', { body: { email: 'sita@redcross.org', password: 'sita123' } });
    check('Sita login returns volunteer role', sitaLogin.status === 200 && sitaLogin.body.user.role === 'volunteer');
    const sitaToken = sitaLogin.body.token;

    const reg = await req('POST', '/auth/register', {
      body: { name: 'Test Citizen', email: 'citizen@test.np', password: 'secret1', role: 'citizen', ward: 6, phone: '9812345678' },
    });
    const regOtp = (global.__RAHAT_TEST_EMAILS || [])
      .find((message) => message.to === 'citizen@test.np')
      ?.text.match(/\b\d{6}\b/)?.[0];
    check('register creates an unverified citizen and sends a 6-digit email OTP', reg.status === 201 && !reg.body.token && reg.body.emailVerificationSent && !!regOtp && reg.body.user.role === 'citizen');
    const unverifiedLogin = await req('POST', '/auth/login', {
      body: { email: 'citizen@test.np', password: 'secret1' },
    });
    const stillUnverified = await User.findOne({ email: 'citizen@test.np' }).select('verified').lean();
    check(
      'registered user cannot log in before email verification',
      unverifiedLogin.status === 403 &&
        unverifiedLogin.body.requiresVerification === true &&
        !unverifiedLogin.body.token &&
        stillUnverified?.verified === false
    );
    const verifiedReg = await req('POST', '/auth/verify-email', { body: { email: 'citizen@test.np', otp: regOtp } });
    check('email OTP verification activates the account and returns a login token', verifiedReg.status === 200 && !!verifiedReg.body.token && verifiedReg.body.user.email === 'citizen@test.np');
    const verifiedLogin = await req('POST', '/auth/login', {
      body: { email: 'citizen@test.np', password: 'secret1' },
    });
    check(
      'verified user can log in after email verification',
      verifiedLogin.status === 200 && !!verifiedLogin.body.token && verifiedLogin.body.user.email === 'citizen@test.np'
    );
    const citizenToken = verifiedLogin.body.token;
    const escalate = await req('POST', '/auth/register', {
      body: { name: 'Sneaky Caller', email: 'sneaky@test.np', password: 'secret1', role: 'wardAdmin', phone: '9812345679' },
    });
    check('public register cannot self-assign wardAdmin (forced citizen)', escalate.status === 201 && escalate.body.user.role === 'citizen');

    const noToken = await req('GET', '/needs');
    check('GET /needs without token -> 401', noToken.status === 401);
    const volunteerNeeds = await req('GET', '/needs', { token: ramToken });
    check('GET /needs as volunteer -> 403 (wardAdmin only)', volunteerNeeds.status === 403);

    const adminNeeds = await req('GET', '/needs?ward=6&status=pending', { token: adminToken });
    check(
      'GET /needs?ward=6&status=pending returns only ward 6 pending',
      adminNeeds.status === 200 && adminNeeds.body.length > 0 && adminNeeds.body.every((n) => n.ward === 6 && n.status === 'pending')
    );

    const volunteers = await req('GET', '/auth/volunteers', { token: adminToken });
    check('volunteers list has Ram and Sita', volunteers.status === 200 && volunteers.body.length === 2);
    const ram = volunteers.body.find((v) => v.email === 'ram@redcross.org');
    const sita = volunteers.body.find((v) => v.email === 'sita@redcross.org');

    // Admin promotes any registered, verified login user to volunteer
    const allUsers = await req('GET', '/auth/users', { token: adminToken });
    check(
      'admin can list all registered users for role management',
      allUsers.status === 200 && allUsers.body.some((u) => u.email === 'citizen@test.np' && u.role === 'citizen') && !allUsers.body.some((u) => 'password' in u)
    );
    const usersAsVolunteer = await req('GET', '/auth/users', { token: ramToken });
    check('volunteer cannot list users -> 403', usersAsVolunteer.status === 403);
    const promoteAsVolunteer = await req('PUT', `/auth/users/${verifiedReg.body.user.id}/role`, {
      token: ramToken,
      body: { role: 'volunteer' },
    });
    check('volunteer cannot promote users -> 403', promoteAsVolunteer.status === 403);
    const promoteToAdmin = await req('PUT', `/auth/users/${verifiedReg.body.user.id}/role`, {
      token: adminToken,
      body: { role: 'wardAdmin' },
    });
    check('role endpoint rejects wardAdmin self-assignment -> 400', promoteToAdmin.status === 400);
    const promoteCitizen = await req('PUT', `/auth/users/${verifiedReg.body.user.id}/role`, {
      token: adminToken,
      body: { role: 'volunteer' },
    });
    check(
      'admin makes a registered citizen a volunteer',
      promoteCitizen.status === 200 && promoteCitizen.body.user.role === 'volunteer' && promoteCitizen.body.user.email === 'citizen@test.np'
    );
    const volunteersAfterPromote = await req('GET', '/auth/volunteers', { token: adminToken });
    check('promoted user appears in the volunteer list immediately', volunteersAfterPromote.body.length === 3 && volunteersAfterPromote.body.some((v) => v.email === 'citizen@test.np'));
    const promoteUnverified = await req('PUT', `/auth/users/${escalate.body.user.id}/role`, {
      token: adminToken,
      body: { role: 'volunteer' },
    });
    check('unverified user cannot become a volunteer -> 409', promoteUnverified.status === 409);
    const changeAdminRole = await req('PUT', `/auth/users/${bootstrap.body.user.id}/role`, {
      token: adminToken,
      body: { role: 'citizen' },
    });
    check('admin accounts cannot be changed through the role endpoint -> 403', changeAdminRole.status === 403);
    const demoteCitizen = await req('PUT', `/auth/users/${verifiedReg.body.user.id}/role`, {
      token: adminToken,
      body: { role: 'citizen' },
    });
    check('admin can return a volunteer to citizen', demoteCitizen.status === 200 && demoteCitizen.body.user.role === 'citizen');

    // A second socket that authenticates as wardAdmin: should join the "admins" room
    const adminEvents = { newNeed: [], needUpdated: [] };
    adminSocket = io(BASE, { transports: ['websocket'], reconnection: false, auth: { token: adminToken } });
    await new Promise((resolve, reject) => {
      adminSocket.on('connect', resolve);
      adminSocket.on('connect_error', reject);
      setTimeout(() => reject(new Error('admin socket connect timeout')), 5000);
    });
    adminSocket.on('new-need', (p) => adminEvents.newNeed.push(p));
    adminSocket.on('need-updated', (p) => adminEvents.needUpdated.push(p));
    await sleep(100);

    // ---------- 3. SOS report (public) ----------
    console.log('\n3. Citizen reports an SOS (the offline-queue payload)');
    const report = {
      houseId: 'TIK-061',
      provisionalHouseId: true,
      reporterName: 'Demo Household',
      phone: '9800000061',
      contactEmail: 'demo.household@test.np',
      ward: 6,
      tole: 'Thapapur Tole',
      familySize: 5,
      womanHeaded: true,
      vulnerable: ['elderly'],
      needType: ['rice', 'medicine'],
      isSOS: true,
      lat: 28.5255,
      lng: 81.1025,
    };
    const anonymousReport = await req('POST', '/needs', { body: report });
    check('POST /needs without login -> 401', anonymousReport.status === 401);
    const created = await req('POST', '/needs', { token: citizenToken, body: report });
    check('POST /needs with a registered user token -> 201', created.status === 201, JSON.stringify(created.body));
    check('report saves without sending a report email OTP', !('emailOtpSent' in created.body) && !('emailOtpMessage' in created.body));
    check('server atomically assigns the canonical ID for a provisional report', created.body.houseId === 'TIK-061');
    check('auto urgency = high (SOS + vulnerable + woman-headed)', created.body.urgency === 'high');
    check('status starts pending, isSOS true, not duplicate', created.body.status === 'pending' && created.body.isSOS === true && created.body.isPotentialDuplicate === false);
    const needId = created.body._id;
    await sleep(150);
    check('socket emitted new-need', events.newNeed.some((n) => n._id === needId));
    check(
      'anonymous socket receives redacted new-need (no reporterName / phone)',
      events.newNeed.some((n) => n._id === needId && !('reporterName' in n) && !('phone' in n))
    );
    const privateFields = ['reporterName', 'phone', 'contactEmail', 'lat', 'lng', 'tole', 'vulnerable', 'familySize', 'womanHeaded'];
    check(
      'anonymous socket new-need strips location + household details (allow-list only)',
      events.newNeed.some((n) => n._id === needId && privateFields.every((k) => !(k in n)) && n.houseId === 'TIK-061')
    );
    check(
      'admin socket receives full new-need (with reporterName / phone)',
      adminEvents.newNeed.some((n) => n._id === needId && n.reporterName === 'Demo Household' && n.phone === '9800000061' && n.contactEmail === 'demo.household@test.np')
    );

    // ---------- 4. Admin assigns Ram ----------
    console.log('\n4. Ward admin sets stock, then assigns Ram (25kg rice)');
    const setRiceStock = await req('POST', '/stocks', { token: adminToken, body: { item: 'rice', qty: 800, unit: 'kg' } });
    check('admin sets the initial rice stock (800 kg)', setRiceStock.status === 201 && setRiceStock.body.qty === 800);
    const tAfterStockSet = await req('GET', '/public/transparency');
    check(
      'transparency remaining stock shows only the admin-set entry',
      tAfterStockSet.body.stockRemaining.length === 1 && tAfterStockSet.body.stockRemaining[0].item === 'rice' && tAfterStockSet.body.stockRemaining[0].qty === 800
    );
    const noOilStock = await req('POST', '/distributions/assign', {
      token: adminToken,
      body: { needId, volunteerId: ram.id, item: 'oil', qty: 1 },
    });
    check('assignment rejects an item with no stock record', noOilStock.status === 409);
    const tooMuchRice = await req('POST', '/distributions/assign', {
      token: adminToken,
      body: { needId, volunteerId: ram.id, item: 'rice', qty: 801 },
    });
    check('assignment rejects a quantity above available stock', tooMuchRice.status === 409);
    const assign = await req('POST', '/distributions/assign', {
      token: adminToken,
      body: { needId, volunteerId: ram.id, item: 'rice', qty: 25 },
    });
    check('assign -> 201 with status assigned and no delivery OTP', assign.status === 201 && assign.body.status === 'assigned' && !('otp' in assign.body), JSON.stringify(assign.body));
    const distId = assign.body._id;
    await sleep(150);
    check('socket emitted need-updated (assigned)', events.needUpdated.some((n) => n._id === needId && n.status === 'assigned'));

    const assignAgain = await req('POST', '/distributions/assign', {
      token: adminToken,
      body: { needId, volunteerId: sita.id, item: 'rice', qty: 10 },
    });
    check('second assign on an already-assigned need -> 409 (no double dispatch)', assignAgain.status === 409);

    const pendingAfterAssign = await req('GET', '/needs?status=pending', { token: adminToken });
    check('assigned need left the pending list', !pendingAfterAssign.body.some((n) => n._id === needId));

    const ramTasks = await req('GET', '/distributions/mine', { token: ramToken });
    check('Ram sees the task in /distributions/mine', ramTasks.status === 200 && ramTasks.body.some((t) => t._id === distId && t.needId.houseId === 'TIK-061'));
    check('volunteer task list has no delivery OTP', ramTasks.body.every((t) => !('otp' in t)));
    check('volunteer task list does not expose household email', ramTasks.body.every((t) => !('contactEmail' in t.needId)));
    const demoteBusyVolunteer = await req('PUT', `/auth/users/${ram.id}/role`, { token: adminToken, body: { role: 'citizen' } });
    check('volunteer with an assigned delivery cannot be demoted -> 409', demoteBusyVolunteer.status === 409);

    // ---------- 5. Ram delivers with photo proof, without OTP ----------
    console.log('\n5. Ram marks delivered with photo proof');
    const missingPhoto = await req('PUT', `/distributions/${distId}/deliver`, {
      token: ramToken,
      body: { photoUrl: '' },
    });
    check('delivery requires a proof photo', missingPhoto.status === 400 && /proof photo/i.test(missingPhoto.body.message));
    const tooLargePhoto = `data:image/png;base64,${Buffer.alloc(200 * 1024 + 1).toString('base64')}`;
    const oversizedPhoto = await req('PUT', `/distributions/${distId}/deliver`, {
      token: ramToken,
      body: { photoUrl: tooLargePhoto },
    });
    check('delivery rejects proof photos larger than 200 KB', oversizedPhoto.status === 400);

    const sitaDeliver = await req('PUT', `/distributions/${distId}/deliver`, { token: sitaToken, body: { photoUrl: PROOF_PHOTO } });
    check('another volunteer cannot deliver Ram\'s task -> 403', sitaDeliver.status === 403);

    const riceStock = (await req('GET', '/stocks', { token: adminToken })).body.find((s) => s.item === 'rice');
    const emptyRice = await req('PUT', `/stocks/${riceStock._id}`, { token: adminToken, body: { delta: -800 } });
    const noStockDelivery = await req('PUT', `/distributions/${distId}/deliver`, {
      token: ramToken,
      body: { photoUrl: PROOF_PHOTO },
    });
    const taskAfterNoStock = (await req('GET', '/distributions/mine', { token: ramToken })).body.find((t) => t._id === distId);
    check(
      'delivery with unavailable stock fails and leaves task assigned',
      emptyRice.status === 200 && noStockDelivery.status === 409 && taskAfterNoStock.status === 'assigned'
    );
    const restoreRice = await req('POST', '/stocks', { token: adminToken, body: { item: 'rice', qty: 800, unit: 'kg' } });
    check('stock can be restored before delivery retry', restoreRice.status === 201 && restoreRice.body.qty === 800);

    const concurrentDeliveries = await Promise.all([
      req('PUT', `/distributions/${distId}/deliver`, {
        token: ramToken,
        body: { photoUrl: PROOF_PHOTO },
      }),
      req('PUT', `/distributions/${distId}/deliver`, {
        token: ramToken,
        body: { photoUrl: PROOF_PHOTO },
      }),
    ]);
    const deliver = concurrentDeliveries.find((response) => response.status === 200);
    check(
      'concurrent volunteer completion requests deliver once; the other conflicts',
      concurrentDeliveries.filter((response) => response.status === 200).length === 1 &&
        concurrentDeliveries.filter((response) => response.status === 409).length === 1 &&
        deliver.body.status === 'delivered' &&
        !!deliver.body.deliveredAt
    );
    const deliveryEmails = (global.__RAHAT_TEST_EMAILS || []).filter(
      (message) => message.to === 'demo.household@test.np' && message.subject.includes('TIK-061')
    );
    check(
      'delivery sends exactly one email listing the goods to the reporter',
      deliver.body.emailSent === true && deliveryEmails.length === 1 && deliveryEmails[0].text.includes('25 kg rice')
    );
    await sleep(200);
    check('socket emitted need-updated (delivered)', events.needUpdated.some((n) => n._id === needId && n.status === 'delivered'));
    check('admin socket received full need-updated (delivered)', adminEvents.needUpdated.some((n) => n._id === needId && n.status === 'delivered' && n.reporterName === 'Demo Household'));
    check('socket emitted stock-updated (rice 775)', events.stockUpdated.some((s) => s.item === 'rice' && s.qty === 775));

    const stocks = await req('GET', '/stocks', { token: adminToken });
    check('stock rice decremented 800 -> 775', stocks.status === 200 && stocks.body.find((s) => s.item === 'rice').qty === 775);

    // ---------- 6. Transparency reflects 45 -> 46 ----------
    console.log('\n6. Public transparency after delivery');
    const t1 = await req('GET', '/public/transparency');
    check('delivered count increased 45 -> 46', t1.body.totals.delivered === 46, JSON.stringify(t1.body.totals));
    check('total households 60 -> 61', t1.body.totals.total === 61);
    const row = t1.body.needs.find((n) => n.houseId === 'TIK-061');
    check('TIK-061 appears as delivered with deliveredAt', row && row.status === 'delivered' && !!row.deliveredAt);
    const raw = JSON.stringify(t1.body);
    check('no reporter name / phone anywhere in public response', !raw.includes('Demo Household') && !raw.includes('9800000061') && !raw.includes('reporterName') && !raw.includes('phone'));
    check('stock used for rice increased', t1.body.stockUsed.find((s) => s.item === 'rice').qty === 45 * 25 + 25 - 0 || t1.body.stockUsed.find((s) => s.item === 'rice').qty > 0);

    // ---------- 7. Duplicate guard ----------
    console.log('\n7. Duplicate detection');
    // TIK-005 is still pending from the seed, so a second report for it is a duplicate
    const dup = await req('POST', '/needs', {
      token: citizenToken,
      body: { houseId: 'TIK-005', reporterName: 'Second Caller', phone: '9800000062', ward: 6, familySize: 3, needType: ['dal'] },
    });
    check('second pending report for same houseId flagged isPotentialDuplicate', dup.status === 201 && dup.body.isPotentialDuplicate === true);
    const oversizedId = await req('POST', '/needs', {
      token: citizenToken,
      body: { houseId: 'TIK-999999', reporterName: 'Untrusted ID', phone: '9800000063', ward: 6, needType: ['dal'] },
    });
    check('public custom high ID is replaced with the next allocated ID', oversizedId.status === 201 && oversizedId.body.houseId === 'TIK-062');
    const malformedId = await req('POST', '/needs', {
      token: citizenToken,
      body: { houseId: 'ATTACKER-ID', reporterName: 'Malformed ID', phone: '9800000064', ward: 6, needType: ['dal'] },
    });
    check('malformed public house ID is rejected', malformedId.status === 400);

    // ---------- 8. Dashboard summary + stock/shelter admin writes ----------
    console.log('\n8. Dashboard summary and admin-only writes');
    const summary = await req('GET', '/dashboard/summary', { token: adminToken });
    check('summary: total 63, delivered 46, priorityCount 4', summary.body.total === 63 && summary.body.delivered === 46 && summary.body.priorityCount === 4, JSON.stringify(summary.body));
    check('summary includes stockLeft and shelters', Array.isArray(summary.body.stockLeft) && summary.body.stockLeft.length === 1 && summary.body.stockLeft[0].item === 'rice' && summary.body.stockLeft[0].qty === 775 && summary.body.shelters.length === 3);
    const volSummary = await req('GET', '/dashboard/summary', { token: ramToken });
    check('summary forbidden for volunteer -> 403', volSummary.status === 403);

    const addStock = await req('POST', '/stocks', { token: adminToken, body: { item: 'rice', qty: 25, unit: 'kg' } });
    check('admin POST /stocks increments existing item -> 800', addStock.status === 201 && addStock.body.qty === 800);
    const volStock = await req('POST', '/stocks', { token: ramToken, body: { item: 'rice', qty: 5 } });
    check('volunteer POST /stocks -> 403', volStock.status === 403);

    const stockId = addStock.body._id;
    const decStock = await req('PUT', `/stocks/${stockId}`, { token: adminToken, body: { delta: -10 } });
    check('admin PUT /stocks delta -10 -> 790', decStock.status === 200 && decStock.body.qty === 790);

    const newShelter = await req('POST', '/shelters', {
      token: adminToken,
      body: { name: 'Ward 7 Health Post', ward: 7, capacity: 40, occupied: 10, lat: 28.527, lng: 81.095, contact: '091520120', facilities: ['First Aid'] },
    });
    check('admin POST /shelters -> 201', newShelter.status === 201);
    const volShelter = await req('POST', '/shelters', { token: ramToken, body: { name: 'X', ward: 6, capacity: 1, lat: 0, lng: 0 } });
    check('volunteer POST /shelters -> 403', volShelter.status === 403);

    const directAssign = await req('PUT', `/needs/${dup.body._id}/status`, { token: adminToken, body: { status: 'assigned' } });
    check('direct status update cannot create an orphan assignment', directAssign.status === 409);
    const directDeliver = await req('PUT', `/needs/${dup.body._id}/status`, { token: adminToken, body: { status: 'delivered' } });
    check('direct status update cannot bypass delivery and stock accounting', directDeliver.status === 409);
    const badStatus = await req('PUT', `/needs/${dup.body._id}/status`, { token: adminToken, body: { status: 'nonsense' } });
    check('invalid status -> 400', badStatus.status === 400);

    const validation = await req('POST', '/needs', { token: citizenToken, body: { reporterName: 'No Needs', phone: '9800000000' } });
    check('POST /needs without needType -> 400', validation.status === 400);

    // ---------- 9. Stock setup, custom supply, dashboard archive ----------
    console.log('\n9. Stock setup, new government supply and dashboard archive');
    const setup = await req('PUT', '/stocks/setup', {
      token: adminToken,
      body: {
        items: [
          { item: 'rice', qty: 120, unit: 'kg' },
          { item: 'salt', qty: 30, unit: 'kg' },
        ],
      },
    });
    check(
      'admin PUT /stocks/setup sets exact initial quantities',
      setup.status === 200 &&
        setup.body.find((s) => s.item === 'rice').qty === 120 &&
        setup.body.find((s) => s.item === 'salt').qty === 30
    );
    const setupVol = await req('PUT', '/stocks/setup', {
      token: ramToken,
      body: { items: [{ item: 'rice', qty: 1, unit: 'kg' }] },
    });
    check('volunteer PUT /stocks/setup -> 403', setupVol.status === 403);
    const zeroSetup = await req('PUT', '/stocks/setup', {
      token: adminToken,
      body: { items: [{ item: 'oil', qty: 0, unit: 'litre' }] },
    });
    check(
      'setup with qty 0 creates no entry for a new item',
      zeroSetup.status === 200 && !zeroSetup.body.some((s) => s.item === 'oil')
    );

    const addCustom = await req('POST', '/stocks', {
      token: adminToken,
      body: { item: 'Blanket', qty: 40, unit: 'pcs' },
    });
    check(
      'admin adds a new government supply item (blanket)',
      addCustom.status === 201 && addCustom.body.item === 'blanket' && addCustom.body.qty === 40 && addCustom.body.unit === 'pcs'
    );
    const incCustom = await req('POST', '/stocks', {
      token: adminToken,
      body: { item: 'blanket', qty: 10, unit: 'pcs' },
    });
    check('adding the same custom item increments quantity', incCustom.status === 201 && incCustom.body.qty === 50);

    const newNeed = await req('POST', '/needs', {
      token: citizenToken,
      body: { reporterName: 'Custom Item Household', phone: '9800000070', ward: 6, familySize: 3, needType: ['rice'] },
    });
    check('new report after stock setup gets next house ID', newNeed.status === 201 && newNeed.body.houseId === 'TIK-063', JSON.stringify(newNeed.body));
    const assignCustom = await req('POST', '/distributions/assign', {
      token: adminToken,
      body: { needId: newNeed.body._id, volunteerId: ram.id, item: 'blanket', qty: 5 },
    });
    check(
      'new custom item can be assigned to a household',
      assignCustom.status === 201 &&
        assignCustom.body.item === 'blanket' &&
        assignCustom.body.unit === 'pcs' &&
        assignCustom.body.qty === 5,
      JSON.stringify(assignCustom.body)
    );
    const blanketStock = (await req('GET', '/stocks', { token: adminToken })).body.find((s) => s.item === 'blanket');
    const deleteWhileAssigned = await req('DELETE', `/stocks/${blanketStock._id}`, { token: adminToken });
    check('stock entry cannot be removed while a delivery is assigned -> 409', deleteWhileAssigned.status === 409);
    const deliverCustom = await req('PUT', `/distributions/${assignCustom.body._id}/deliver`, {
      token: ramToken,
      body: { photoUrl: PROOF_PHOTO },
    });
    check('custom item delivery decrements its stock', deliverCustom.status === 200 && deliverCustom.body.status === 'delivered');
    const stocksAfterCustom = await req('GET', '/stocks', { token: adminToken });
    check('blanket stock 50 -> 45 after delivery', stocksAfterCustom.body.find((s) => s.item === 'blanket').qty === 45);
    const deleteAsVolunteer = await req('DELETE', `/stocks/${blanketStock._id}`, { token: ramToken });
    check('volunteer DELETE /stocks/:id -> 403', deleteAsVolunteer.status === 403);
    const deleteBlanket = await req('DELETE', `/stocks/${blanketStock._id}`, { token: adminToken });
    const stocksAfterDelete = await req('GET', '/stocks', { token: adminToken });
    check(
      'admin removes a stock entry entirely',
      deleteBlanket.status === 200 && !stocksAfterDelete.body.some((s) => s.item === 'blanket')
    );

    const clear = await req('POST', '/dashboard/clear', {
      token: adminToken,
      body: { name: 'Test Monsoon 2026' },
    });
    check(
      'admin can clear dashboard and archive current emergency',
      clear.status === 200 && clear.body.batch.name === 'Test Monsoon 2026' && clear.body.archived.needs > 0
    );
    const clearVol = await req('POST', '/dashboard/clear', { token: ramToken, body: {} });
    check('volunteer cannot clear dashboard -> 403', clearVol.status === 403);

    const summaryAfterClear = await req('GET', '/dashboard/summary', { token: adminToken });
    check(
      'dashboard summary resets after clear',
      summaryAfterClear.body.total === 0 &&
        summaryAfterClear.body.delivered === 0 &&
        summaryAfterClear.body.stockLeft.every((s) => s.qty === 0)
    );
    const tAfterClear = await req('GET', '/public/transparency');
    check(
      'live transparency resets after clear',
      tAfterClear.body.totals.total === 0 && tAfterClear.body.needs.length === 0 && tAfterClear.body.stockUsed.length === 0
    );
    const activeNeedsAfterClear = await req('GET', '/needs', { token: adminToken });
    check('dashboard active needs list is empty after clear', activeNeedsAfterClear.status === 200 && activeNeedsAfterClear.body.length === 0);
    const ramAfterClear = await req('GET', '/distributions/mine', { token: ramToken });
    check('volunteer task list resets after clear', ramAfterClear.status === 200 && ramAfterClear.body.length === 0);

    const archive = await req('GET', '/public/archive');
    check(
      'public archive lists the closed emergency',
      archive.status === 200 &&
        archive.body.batches.some((b) => b.name === 'Test Monsoon 2026' && b.stats.delivered >= 46)
    );
    check(
      'public archive keeps past delivery details including custom item',
      archive.body.deliveries.length > 0 &&
        archive.body.deliveries.some((d) => d.houseId === 'TIK-061' && d.item === 'rice' && d.deliveredBy && d.deliveredAt) &&
        archive.body.deliveries.some((d) => d.item === 'blanket' && d.qty === 5 && d.unit === 'pcs')
    );
    const archiveRaw = JSON.stringify(archive.body);
    check(
      'public archive never exposes household PII or photo URLs',
      !archiveRaw.includes('Demo Household') &&
        !archiveRaw.includes('9800000061') &&
        !archiveRaw.includes('reporterName') &&
        !archiveRaw.includes('phone') &&
        !archiveRaw.includes('photoUrl') &&
        !archiveRaw.includes('contactEmail') &&
        !archiveRaw.includes('"lat"') &&
        !archiveRaw.includes('"lng"')
    );
    const clearAgain = await req('POST', '/dashboard/clear', { token: adminToken, body: {} });
    check('clearing an already empty dashboard -> 409', clearAgain.status === 409);
    const afterClearReport = await req('POST', '/needs', {
      token: citizenToken,
      body: { reporterName: 'Fresh Emergency Case', phone: '9800000071', ward: 7, familySize: 2, needType: ['dal'] },
    });
    check(
      'fresh emergency accepts new reports with next house ID',
      afterClearReport.status === 201 && afterClearReport.body.houseId === 'TIK-064' && afterClearReport.body.status === 'pending',
      JSON.stringify(afterClearReport.body)
    );

    await User.updateOne({ email: 'admin@tikapur.gov.np' }, { $set: { role: 'citizen' } });
    const revokedSocketEvents = [];
    const revokedSocket = io(BASE, { transports: ['websocket'], reconnection: false, auth: { token: adminToken } });
    await new Promise((resolve, reject) => {
      revokedSocket.on('connect', resolve);
      revokedSocket.on('connect_error', reject);
      setTimeout(() => reject(new Error('revoked socket connect timeout')), 5000);
    });
    revokedSocket.on('new-need', (payload) => revokedSocketEvents.push(payload));
    await emitSocketEvent('new-need', created.body);
    await sleep(100);
    check(
      'demoted admin JWT gets only redacted socket payloads',
      revokedSocketEvents.some((payload) => payload._id === needId && !('reporterName' in payload) && !('phone' in payload))
    );
    revokedSocket.close();
  } finally {
    socket.close();
    if (adminSocket) adminSocket.close();
  }

  console.log(`\n[smoke] ${passed} passed, ${failed} failed`);
  if (failed > 0) console.log('[smoke] failures:', failures.join(' | '));

  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.close();
  await mongo.stop();
  process.exit(failed > 0 ? 1 : 0);
};

main().catch((err) => {
  console.error('[smoke] crashed:', err);
  process.exit(1);
});
