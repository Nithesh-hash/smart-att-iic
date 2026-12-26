import { doc, getDoc, getDocs, setDoc, collection } from 'firebase/firestore';
import { getDb } from '../firebase/firebaseConfig';

const STORAGE_KEY = 'iw2027_innopasses_v1';
const COLLECTION_NAME = 'iw2027_innopasses';

export const ALPHA_UNIT_DOMAINS = [
  'Software Innovations',
  'Hardware Innovations',
  'IPR',
  'Events',
  'Editorial',
  'Design',
  'Social Media',
  'Alumni Connect',
  'Industry Connect',
  'Internships'
];

export function normalizeRegNo(regNo) {
  return String(regNo || '').trim().toUpperCase();
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function validateAlphaUnitForm(form) {
  const errors = {};
  const name = String(form?.name || '').trim();
  const email = normalizeEmail(form?.email);
  const regNo = normalizeRegNo(form?.regNo);
  const domain = String(form?.domain || '').trim();

  if (!name || name.length < 2) {
    errors.name = 'Please enter your full name.';
  }
  if (!email) {
    errors.email = 'Please enter your VIT student email.';
  } else if (!email.endsWith('@vitstudent.ac.in')) {
    errors.email = 'Email must end with @vitstudent.ac.in.';
  }
  if (!regNo) {
    errors.regNo = 'Please enter your register number.';
  } else if (!/^\d{2}[A-Z]{3}\d{4}$/.test(regNo)) {
    errors.regNo = 'Use format YYBBBDDDD (e.g., 24ABC0001).';
  }
  if (!domain) {
    errors.domain = 'Please select your domain.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    cleaned: {
      name: name.toUpperCase(),
      email,
      regNo,
      domain: domain.toUpperCase(),
      assignedEvent: String(form?.assignedEvent || '').trim().toUpperCase() || 'INNOVATION WEEK 2027'
    }
  };
}

function readLocalPasses() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalPasses(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function generateRandomSuffix4() {
  const chars = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function deriveNumericSuffix(regNo) {
  const digits = String(regNo || '').match(/\d{4}$/);
  return digits ? digits[0] : generateRandomSuffix4();
}

export async function generateAndSaveInnoPass(formData) {
  const { valid, errors, cleaned } = validateAlphaUnitForm(formData);
  if (!valid) {
    const firstMsg = Object.values(errors)[0] || 'Please check the form fields.';
    const err = new Error(firstMsg);
    err.fieldErrors = errors;
    throw err;
  }

  const localMap = readLocalPasses();

  // Check existing pass by regNo (local cache first)
  let existing = localMap[cleaned.regNo] || null;
  const usedIds = new Set(Object.values(localMap).map((p) => p?.passId).filter(Boolean));

  // Best-effort Firestore lookup for deduplication & cross-device persistence
  let db = null;
  try {
    db = getDb();
    if (db) {
      const existingSnap = await getDoc(doc(db, COLLECTION_NAME, cleaned.regNo));
      if (existingSnap.exists()) {
        existing = existingSnap.data();
      }
      const allSnap = await getDocs(collection(db, COLLECTION_NAME));
      allSnap.docs.forEach((d) => {
        const pid = d.data()?.passId;
        if (pid) usedIds.add(pid);
      });
    }
  } catch {
    // Offline or Firestore rules restricted — gracefully proceed with localStorage
  }

  let passId = existing?.passId || '';
  if (!passId) {
    const baseSuffix = deriveNumericSuffix(cleaned.regNo);
    let candidate = `INNO-27-${baseSuffix}`;
    let guard = 0;
    while (usedIds.has(candidate) && guard < 20) {
      candidate = `INNO-27-${generateRandomSuffix4()}`;
      guard += 1;
    }
    passId = candidate;
  }

  const now = new Date().toISOString();
  const passRecord = {
    passId,
    unit: 'ALPHA UNIT',
    status: existing?.status || 'REVIEW',
    dates: '15-19 MAR 2027',
    coordinatorName: cleaned.name,
    regNo: cleaned.regNo,
    email: cleaned.email,
    domain: cleaned.domain,
    assignedEvent: cleaned.assignedEvent,
    joinedAlphaUnit: Boolean(existing?.joinedAlphaUnit),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };

  // Do NOT save to Profile or Firestore until the user explicitly clicks "Join Alpha Unit".
  return passRecord;
}

export function getCachedInnoPassByRegNo(regNo) {
  const clean = normalizeRegNo(regNo);
  if (!clean) return null;
  const map = readLocalPasses();
  return map[clean] || null;
}

export function getAllCachedInnoPasses() {
  const map = readLocalPasses();
  return Object.values(map)
    .filter((p) => p?.joinedAlphaUnit === true)
    .sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
}

export async function fetchInnoPassForUser({ email, regNo } = {}) {
  const cleanEmail = normalizeEmail(email);
  const cleanReg = normalizeRegNo(regNo);
  if (!cleanEmail && !cleanReg) return null;

  // Check local cache first (joined members only)
  const localMap = readLocalPasses();
  let match = null;
  if (cleanReg && localMap[cleanReg]?.joinedAlphaUnit === true) {
    const candidate = localMap[cleanReg];
    if (!cleanEmail || normalizeEmail(candidate.email) === cleanEmail || normalizeRegNo(candidate.regNo) === cleanReg) {
      match = candidate;
    }
  }
  if (!match && cleanEmail) {
    match = Object.values(localMap).find(
      (p) => p?.joinedAlphaUnit === true && normalizeEmail(p?.email) === cleanEmail
    ) || null;
  }

  // Best-effort Firestore lookup scoped strictly to this user's regNo / email (joined only)
  try {
    const db = getDb();
    if (db) {
      if (cleanReg) {
        const snap = await getDoc(doc(db, COLLECTION_NAME, cleanReg));
        if (snap.exists() && snap.data()?.joinedAlphaUnit === true) {
          match = snap.data();
        }
      }
      if (!match && cleanEmail) {
        const allSnap = await getDocs(collection(db, COLLECTION_NAME));
        const found = allSnap.docs
          .map((d) => d.data())
          .find((p) => p?.joinedAlphaUnit === true && normalizeEmail(p?.email) === cleanEmail);
        if (found) match = found;
      }
    }
  } catch {
    // Offline or rules fallback — return local match if any
  }

  return match || null;
}

export async function fetchAllInnoPassesForAdmin() {
  const merged = new Map();
  const localMap = readLocalPasses();
  Object.values(localMap).forEach((p) => {
    if (p?.regNo && p?.joinedAlphaUnit === true) merged.set(normalizeRegNo(p.regNo), p);
  });

  try {
    const db = getDb();
    if (db) {
      const snap = await getDocs(collection(db, COLLECTION_NAME));
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data?.joinedAlphaUnit !== true) return;
        const key = normalizeRegNo(data?.regNo || d.id);
        if (key) merged.set(key, data);
      });
    }
  } catch {
    // Offline or rules fallback — return locally cached passes
  }

  return Array.from(merged.values()).sort((a, b) =>
    String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
  );
}

export async function confirmJoinAlphaUnit(passRecord) {
  if (!passRecord?.regNo) {
    throw new Error('Generate your InnoPass before joining Alpha Unit.');
  }
  const now = new Date().toISOString();
  const updated = {
    ...passRecord,
    joinedAlphaUnit: true,
    joinedAt: passRecord.joinedAt || now,
    updatedAt: now
  };

  const localMap = readLocalPasses();
  localMap[updated.regNo] = updated;
  writeLocalPasses(localMap);

  try {
    const db = getDb();
    if (db) {
      await setDoc(doc(db, COLLECTION_NAME, updated.regNo), updated, { merge: true });
    }
  } catch (err) {
    console.warn('[InnoPass] Firestore save failed:', err?.message || err);
  }

  try {
    window.dispatchEvent(new CustomEvent('iw2027_innopass_updated', { detail: updated }));
  } catch {
    // ignore
  }

  return updated;
}
