/**
 * RahatSetu Tikapur - demo seed.
 * Run: npm run seed   (wipes the 6 collections and re-creates demo data)
 *
 * Story the data tells:
 *   60 households in Ward 6 & 7 reported needs.
 *   45 already delivered, 15 still open (10 pending + 5 assigned, 4 of them SOS/high priority).
 *   So the dashboard opens at "45/60 served" and the demo's new SOS becomes 46.
 */
require('dotenv').config();
if (process.env.NODE_ENV === 'production') {
  console.error('[seed] refusing to run in production; this script clears application data and creates public demo accounts');
  process.exit(1);
}

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Distribution = require('../models/Distribution');
const Shelter = require('../models/Shelter');
const Alert = require('../models/Alert');
const ArchiveBatch = require('../models/ArchiveBatch');
const { NEED_TO_STOCK_ITEM, DEFAULT_QTY } = require('./items');
const { resetHouseIdCounter } = require('./houseId');

// Deterministic PRNG so every seed gives the same map
let seedState = 20260404;
const rand = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const round4 = (n) => Math.round(n * 10000) / 10000;

const TOLES = [
  'Thapapur Tole',
  'Janaki Tole',
  'Shanti Tole',
  'Buddha Tole',
  'Durga Tole',
  'Milan Tole',
  'Ganesh Tole',
  'Radha Tole',
  'Krishna Tole',
  'Sagarmatha Tole',
];

const NAMES = [
  'Dhan Bahadur Chaudhary',
  'Sita Tharu',
  'Ram Prasad Chaudhary',
  'Gita Devi Chaudhary',
  'Hari Lal Tharu',
  'Maya Devi Chaudhary',
  'Bir Bahadur Dagaura',
  'Sunita Tharu',
  'Karna Bahadur Chaudhary',
  'Parvati Devi Chaudhary',
  'Lakhan Tharu',
  'Phulmati Chaudhary',
  'Nanda Lal Chaudhary',
  'Shanti Devi Tharu',
  'Ramesh Chaudhary',
  'Tulsi Ram Tharu',
  'Kamala Devi Chaudhary',
  'Bharat Lal Tharu',
  'Asha Kumari Chaudhary',
  'Gopal Singh Bista',
  'Manju Devi Tharu',
  'Jagat Bahadur Chaudhary',
  'Radha Devi Tharu',
  'Prem Lal Chaudhary',
  'Saraswati Tharu',
  'Krishna Bahadur Kathayat',
  'Laxmi Devi Chaudhary',
  'Bishnu Prasad Tharu',
  'Anita Chaudhary',
  'Shyam Lal Tharu',
  'Tara Devi Chaudhary',
  'Mohan Lal Tharu',
  'Pabitra Devi Chaudhary',
  'Dip Bahadur Tharu',
  'Kalawati Chaudhary',
  'Narayan Prasad Tharu',
  'Hira Devi Chaudhary',
  'Tek Bahadur Tharu',
  'Bimala Devi Chaudhary',
  'Dambar Bahadur Tharu',
];

const randomPhone = () => `98${Math.floor(10000000 + rand() * 89999999)}`;
const randomCoord = () => ({
  lat: round4(28.52 + rand() * 0.01), // 28.5200 - 28.5300
  lng: round4(81.09 + rand() * 0.02), // 81.0900 - 81.1100
});
const randomNeedTypes = () => {
  const pool = ['rice', 'rice', 'dal', 'water', 'medicine', 'tarpaulin', 'shelter'];
  const count = 1 + Math.floor(rand() * 3);
  const set = new Set();
  while (set.size < count) set.add(pick(pool));
  return [...set];
};

const seed = async () => {
  await connectDB();
  console.log('[seed] clearing old data...');
  await Promise.all([
    User.deleteMany({}),
    Need.deleteMany({}),
    Stock.deleteMany({}),
    Distribution.deleteMany({}),
    Shelter.deleteMany({}),
    Alert.deleteMany({}),
    ArchiveBatch.deleteMany({}),
    resetHouseIdCounter(),
  ]);

  // ---------- Users (passwords hashed by User pre-save hook) ----------
  const admin = await User.create({
    name: 'Tikapur Ward Admin',
    email: 'admin@tikapur.gov.np',
    password: 'admin123',
    role: 'wardAdmin',
    ward: 6,
    phone: '091520001',
  });
  const ram = await User.create({
    name: 'Ram Prasad Chaudhary',
    email: 'ram@redcross.org',
    password: 'ram123',
    role: 'volunteer',
    ward: 6,
    phone: '9848012345',
  });
  const sita = await User.create({
    name: 'Sita Tharu',
    email: 'sita@redcross.org',
    password: 'sita123',
    role: 'volunteer',
    ward: 6,
    phone: '9848054321',
  });
  console.log('[seed] users: admin@tikapur.gov.np / ram@redcross.org / sita@redcross.org');

  // ---------- Shelters ----------
  await Shelter.insertMany([
    {
      name: 'Janaki Secondary School',
      ward: 6,
      capacity: 200,
      occupied: 145,
      lat: 28.5245,
      lng: 81.1012,
      contact: '091520110',
      facilities: ['Food', 'First Aid', 'Toilets', 'Drinking Water', 'Separate Women Section'],
    },
    {
      name: 'Tikapur Community Hall',
      ward: 7,
      capacity: 150,
      occupied: 60,
      lat: 28.5281,
      lng: 81.0985,
      contact: '091520111',
      facilities: ['Food', 'Drinking Water', 'Toilets'],
    },
    {
      name: 'Durga Mandir Shelter',
      ward: 6,
      capacity: 80,
      occupied: 75,
      lat: 28.5262,
      lng: 81.1035,
      contact: '091520112',
      facilities: ['Food', 'First Aid', 'Drinking Water'],
    },
  ]);

  // ---------- Stock (remaining in Tikapur Godam) ----------
  await Stock.insertMany([
    { item: 'rice', qty: 800, unit: 'kg', warehouse: 'Tikapur Godam', updatedBy: admin._id },
    { item: 'dal', qty: 200, unit: 'kg', warehouse: 'Tikapur Godam', updatedBy: admin._id },
    { item: 'water_jar', qty: 300, unit: 'pcs', warehouse: 'Tikapur Godam', updatedBy: admin._id },
    { item: 'tarpaulin', qty: 120, unit: 'pcs', warehouse: 'Tikapur Godam', updatedBy: admin._id },
    { item: 'medicine_kit', qty: 80, unit: 'packet', warehouse: 'Tikapur Godam', updatedBy: admin._id },
  ]);

  // ---------- Alert (mock DHM / BIPAD) ----------
  const alertTime = new Date();
  alertTime.setHours(6, 30, 0, 0);
  await Alert.create({
    source: 'DHM 6:30 AM today',
    title: 'Mohana River above danger level',
    level: 'red',
    message: '6.2m at Tikapur station. Evacuate to Janaki School.',
    river: 'Mohana',
    time: alertTime,
  });

  // ---------- Needs ----------
  // OPEN = 15 households (TIK-001..TIK-015):
  //   TIK-001..TIK-004 : 4 high-priority SOS cases (pending)
  //   TIK-005..TIK-010 : 6 normal pending
  //   TIK-011..TIK-015 : 5 assigned to Ram / Sita (volunteer is on the way)
  const openSpecs = [
    // 4 high-priority SOS
    { ward: 6, womanHeaded: true, vulnerable: ['elderly'], needType: ['rice', 'medicine'], isSOS: true, tole: 'Thapapur Tole' },
    { ward: 6, womanHeaded: true, vulnerable: ['pregnant'], needType: ['rice', 'dal', 'water'], isSOS: true, tole: 'Janaki Tole' },
    { ward: 6, womanHeaded: false, vulnerable: ['disabled', 'child'], needType: ['tarpaulin', 'rice'], isSOS: true, tole: 'Shanti Tole' },
    { ward: 7, womanHeaded: true, vulnerable: ['chronic_ill'], needType: ['medicine', 'water'], isSOS: true, tole: 'Buddha Tole' },
    // 6 normal pending (low / medium only)
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['dal'], isSOS: false, familySize: 3, tole: 'Durga Tole' },
    { ward: 7, womanHeaded: false, vulnerable: [], needType: ['water'], isSOS: false, familySize: 3, tole: 'Milan Tole' },
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['rice', 'dal'], isSOS: false, familySize: 4, tole: 'Ganesh Tole' },
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['medicine'], isSOS: false, familySize: 4, tole: 'Radha Tole' },
    { ward: 7, womanHeaded: false, vulnerable: [], needType: ['tarpaulin'], isSOS: false, familySize: 2, tole: 'Krishna Tole' },
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['rice'], isSOS: false, familySize: 3, tole: 'Sagarmatha Tole' },
    // 5 assigned (low / medium only, so priorityCount stays at 4)
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['rice', 'dal'], isSOS: false, familySize: 4, tole: 'Thapapur Tole' },
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['water'], isSOS: false, familySize: 3, tole: 'Janaki Tole' },
    { ward: 7, womanHeaded: false, vulnerable: [], needType: ['rice'], isSOS: false, familySize: 4, tole: 'Buddha Tole' },
    { ward: 6, womanHeaded: false, vulnerable: [], needType: ['tarpaulin'], isSOS: false, familySize: 2, tole: 'Shanti Tole' },
    { ward: 7, womanHeaded: false, vulnerable: [], needType: ['dal'], isSOS: false, familySize: 3, tole: 'Milan Tole' },
  ];

  const needsToInsert = [];

  openSpecs.forEach((spec, i) => {
    const { lat, lng } = randomCoord();
    const familySize = spec.familySize || 2 + Math.floor(rand() * 5);
    needsToInsert.push({
      houseId: `TIK-${String(i + 1).padStart(3, '0')}`,
      reporterName: NAMES[i % NAMES.length],
      phone: randomPhone(),
      ward: spec.ward,
      familySize,
      womanHeaded: spec.womanHeaded,
      vulnerable: spec.vulnerable,
      needType: spec.needType,
      urgency: Need.computeUrgency({
        isSOS: spec.isSOS,
        vulnerable: spec.vulnerable,
        womanHeaded: spec.womanHeaded,
        familySize,
        needType: spec.needType,
      }),
      status: i >= 10 ? 'assigned' : 'pending',
      isSOS: spec.isSOS,
      isPotentialDuplicate: false,
      lat,
      lng,
      tole: spec.tole,
      createdAt: new Date(Date.now() - (i + 1) * 37 * 60 * 1000),
    });
  });

  // 45 DELIVERED households (TIK-016..TIK-060), spread over the last 3 days
  const deliveredNeeds = [];
  for (let i = 15; i < 60; i++) {
    const { lat, lng } = randomCoord();
    const needType = randomNeedTypes();
    const deliveredAt = new Date(Date.now() - (60 - i) * 71 * 60 * 1000);
    deliveredNeeds.push({
      houseId: `TIK-${String(i + 1).padStart(3, '0')}`,
      reporterName: NAMES[(i * 7) % NAMES.length],
      phone: randomPhone(),
      ward: i % 3 === 0 ? 7 : 6,
      familySize: 1 + Math.floor(rand() * 7),
      womanHeaded: rand() > 0.7,
      vulnerable: rand() > 0.75 ? [pick(['elderly', 'child', 'disabled', 'chronic_ill'])] : [],
      needType,
      urgency: 'medium',
      status: 'delivered',
      isSOS: false,
      isPotentialDuplicate: false,
      lat,
      lng,
      tole: pick(TOLES),
      createdAt: new Date(deliveredAt.getTime() - 3 * 60 * 60 * 1000),
      deliveredAt,
    });
  }

  const allNeeds = [...needsToInsert, ...deliveredNeeds].map((n) => ({
    ...n,
    urgency:
      n.status === 'delivered'
        ? Need.computeUrgency(n)
        : n.urgency,
  }));

  const insertedNeeds = await Need.insertMany(allNeeds);
  const byHouse = Object.fromEntries(insertedNeeds.map((n) => [n.houseId, n]));

  // ---------- Distributions ----------
  // 5 open assigned tasks for the volunteer page
  const volunteers = [ram, sita];
  const distributions = [];
  for (let i = 10; i < 15; i++) {
    const need = byHouse[`TIK-${String(i + 1).padStart(3, '0')}`];
    const item = NEED_TO_STOCK_ITEM[need.needType[0]];
    const dq = DEFAULT_QTY[need.needType[0]];
    distributions.push({
      needId: need._id,
      volunteerId: volunteers[i % 2]._id,
      item,
      unit: dq.unit,
      qty: dq.qty,
      status: 'assigned',
      photoUrl: '',
      deliveredAt: null,
      otp: '1234',
      createdAt: new Date(Date.now() - (i - 9) * 25 * 60 * 1000),
    });
  }

  // Delivered history for the 45 completed households (drives "Stock used" on /transparency)
  for (const need of deliveredNeeds) {
    const inserted = byHouse[need.houseId];
    const item = NEED_TO_STOCK_ITEM[need.needType[0]];
    const dq = DEFAULT_QTY[need.needType[0]];
    distributions.push({
      needId: inserted._id,
      volunteerId: volunteers[inserted.houseId.charCodeAt(6) % 2]._id,
      item,
      unit: dq.unit,
      qty: dq.qty,
      status: 'delivered',
      photoUrl: '',
      deliveredAt: need.deliveredAt,
      otp: '1234',
      createdAt: need.createdAt,
    });
  }
  await Distribution.insertMany(distributions);

  const counts = {
    users: await User.countDocuments(),
    shelters: await Shelter.countDocuments(),
    stock: await Stock.countDocuments(),
    needs: await Need.countDocuments(),
    pending: await Need.countDocuments({ status: 'pending' }),
    assigned: await Need.countDocuments({ status: 'assigned' }),
    delivered: await Need.countDocuments({ status: 'delivered' }),
    highPriorityOpen: await Need.countDocuments({ urgency: 'high', status: { $ne: 'delivered' } }),
    distributions: await Distribution.countDocuments(),
    alerts: await Alert.countDocuments(),
  };

  console.log('[seed] done:', counts);
  console.log('[seed] next house id: TIK-061');
  console.log('[seed] login: admin@tikapur.gov.np / admin123 | ram@redcross.org / ram123 | sita@redcross.org / sita123');
};

seed()
  .then(() => mongoose.connection.close())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
