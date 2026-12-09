/**
 * Shared PWA Install Helper
 * Triggers the native browser `beforeinstallprompt` when available,
 * or displays clear platform instructions for adding to Home Screen / Desktop.
 */

export function isRunningAsStandalonePWA() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  );
}

export async function triggerPWAInstall() {
  if (typeof window !== 'undefined' && window.deferredPWAInstallPrompt) {
    try {
      window.deferredPWAInstallPrompt.prompt();
      const choice = await window.deferredPWAInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        window.deferredPWAInstallPrompt = null;
        window.dispatchEvent(new CustomEvent('pwa_installed'));
      }
      return;
    } catch (err) {
      console.warn('Install prompt error:', err);
    }
  }

  alert(
    'To install as WebApp:\n' +
    '• Android (Chrome/Edge): Tap browser Menu (⋮) → "Install app" or "Add to Home screen"\n' +
    '• iPhone / iPad (Safari): Tap Share button (↑) → "Add to Home Screen"\n' +
    '• Desktop (Chrome/Edge): Click the Install icon in the address bar'
  );
}
