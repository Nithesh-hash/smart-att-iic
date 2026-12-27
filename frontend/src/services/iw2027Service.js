/**
 * Innovation Week 2027 — Unified Client Service
 * Powered directly by Firebase Auth + Cloud Firestore (Free Spark Plan, no Cloud Functions required).
 */

export {
  formatSessionScheduleLine,
  fsSubscribeToIWPolicy as subscribeToIWPolicy,
  fsSubscribeToEventAttendance as subscribeToEventAttendance,
  fsFetchPublicEvents as fetchPublicEvents,
  fsFetchPublicEventDetails as fetchPublicEventDetails,
  fsLoginCoordinatorWithGoogle as loginCoordinatorWithGoogle,
  fsLogoutCoordinator as logoutCoordinator,
  fsFetchCoordinatorProfile as fetchCoordinatorProfile,
  fsVerifyCoordinatorEventAccess as verifyCoordinatorEventAccess,
  fsSubmitCoordinatorScan as submitCoordinatorScan,
  fsLogInvalidCoordinatorScan as logInvalidCoordinatorScan,
  fsDeleteCoordinatorAttendanceRecord as deleteCoordinatorAttendanceRecord,
  fsLoginAdminWithGoogle as loginAdminWithGoogle,
  fsFetchAdminOverview as fetchAdminOverview,
  fsCreateIWEvent as createIWEvent,
  fsUpdateIWEvent as updateIWEvent,
  fsDeleteIWEvent as deleteIWEvent,
  fsUpdateIWSettings as updateIWSettings,
  fsCreateOrAssignCoordinator as createOrAssignCoordinator,
  fsUpdateCoordinator as updateCoordinator,
  fsRevokeCoordinator as revokeCoordinator,
  fsFetchAdminAttendance as fetchAdminAttendance,
  fsExportSingleEventExcel as exportSingleEventExcel,
  fsRunBulkSegregation as runBulkSegregation
} from './iw2027FirestoreService';

export function triggerBlobDownload(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

export function base64ToBlob(b64, mimeType = 'application/zip') {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export const activateCoordinatorAccount = async () => {
  throw new Error('Coordinator access is activated by the Admin via VIT Google Sign-In.');
};

export const loginCoordinator = async () => {
  throw new Error('Please use Sign in with VIT Google.');
};

export const loginAdminBackend = async () => {
  throw new Error('Please use Sign in with VIT Google.');
};
