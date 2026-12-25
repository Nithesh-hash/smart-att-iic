/**
 * Shared Firebase Admin / Firestore Access Layer
 * Uses real Cloud Firestore via firebase-admin in production / Cloud Functions / emulator,
 * and supports dependency injection via `setDbForTesting` for deterministic load & unit tests.
 */

const path = require('path');
const admin = require('firebase-admin');
const { InMemoryFirestore } = require('./inMemoryFirestore');

let testDbOverride = null;
let initializedApp = null;
let localFallbackDb = null;

function hasCloudCredentialsOrEmulator() {
  return Boolean(
    process.env.FIREBASE_CONFIG ||
    process.env.K_SERVICE ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    process.env.FIRESTORE_EMULATOR_HOST
  );
}

function setDbForTesting(customDb) {
  testDbOverride = customDb;
}

function isTestingMode() {
  return Boolean(testDbOverride);
}

function getDb() {
  if (testDbOverride) return testDbOverride;

  if (!hasCloudCredentialsOrEmulator()) {
    if (!localFallbackDb) {
      const dbFile = path.join(__dirname, '..', '.local-dev-db.json');
      localFallbackDb = new InMemoryFirestore({ persistFilePath: dbFile });
      console.log(`[Local Dev Store] Using local persistent store (${dbFile}) because no Google Cloud credentials are configured.`);
    }
    return localFallbackDb;
  }

  if (!initializedApp && admin.apps.length === 0) {
    const options = {};
    if (process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID) {
      options.projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
    } else {
      options.projectId = 'smart-att-iic';
    }

    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      try {
        const svc = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        options.credential = admin.credential.cert(svc);
      } catch (err) {
        console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON:', err.message);
      }
    }

    initializedApp = admin.initializeApp(options);
  }

  return admin.firestore();
}

module.exports = {
  admin,
  getDb,
  setDbForTesting,
  isTestingMode
};
