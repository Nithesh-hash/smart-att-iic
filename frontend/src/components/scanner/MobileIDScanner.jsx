/**
 * Mobile ID Card Scanner Component
 * Uses the smartphone's camera to scan the barcode printed on the back of VIT student ID cards.
 * Powered by @zxing/library & html5-qrcode for high-performance Code 128 / Code 39 decoding.
 * Includes rear-camera preference, flashlight toggle, audio/vibration feedback, and manual entry fallback.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  RefreshCw,
  Edit3,
  CheckCircle2,
  AlertCircle,
  X
} from 'lucide-react';
import {
  extractRegNoFromScannedText,
  isValidVitRegNo,
  playScanSuccessSound,
  playScanWarningSound,
  unlockScannerAudio
} from '../../services/eventAttendanceService';

export default function MobileIDScanner({
  selectedEvent,
  onStudentScanned,
  isPaused = false
}) {
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [facingMode, setFacingMode] = useState('environment'); // 'environment' (rear) or 'user' (front)
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [recentScanFeedback, setRecentScanFeedback] = useState(null); // { type: 'success'|'duplicate'|'error', text, sub }
  const [manualEntryOpen, setManualEntryOpen] = useState(false);
  const [manualRegNo, setManualRegNo] = useState('');
  const [manualError, setManualError] = useState('');

  const html5QrCodeRef = useRef(null);
  const lastScannedTimeRef = useRef({});
  const isProcessingRef = useRef(false);
  const scannerContainerId = 'mobile-barcode-scanner-viewport';

  // 1. Process decoded barcode string
  const handleBarcodeDecoded = useCallback(async (decodedText) => {
    if (!decodedText || isProcessingRef.current || isPaused) return;

    const extractedRegNo = extractRegNoFromScannedText(decodedText);
    if (!extractedRegNo) {
      const invalidNow = Date.now();
      if (invalidNow - (lastScannedTimeRef.current.__invalid || 0) < 1800) return;
      lastScannedTimeRef.current.__invalid = invalidNow;

      // Beep immediately on any scanned ID barcode
      playScanWarningSound();
      setRecentScanFeedback({
        type: 'error',
        text: `Scanned: ${decodedText.substring(0, 16)}`,
        sub: 'Not a valid 9-character VIT Registration Number.'
      });
      setTimeout(() => setRecentScanFeedback(null), 2500);
      return;
    }

    // Debounce to prevent rapid re-triggers while holding the SAME card
    const now = Date.now();
    const lastScan = lastScannedTimeRef.current[extractedRegNo] || 0;
    if (now - lastScan < 2200) {
      return;
    }
    lastScannedTimeRef.current[extractedRegNo] = now;
    isProcessingRef.current = true;

    try {
      if (onStudentScanned && typeof onStudentScanned === 'function') {
        const result = await onStudentScanned(extractedRegNo, 'Mobile Barcode Scanner');

        if (result && result.isDuplicate) {
          playScanWarningSound();
          setRecentScanFeedback({
            type: 'duplicate',
            text: `Already Scanned: ${extractedRegNo}`,
            sub: result.message || 'Already marked present for this event.'
          });
        } else if (result && result.success) {
          playScanSuccessSound();
          setRecentScanFeedback({
            type: 'success',
            text: `Marked Present: ${extractedRegNo}`,
            sub: `${result.record?.attendanceDate || ''} ${result.record?.attendanceTime || ''}`.trim() || 'Attendance Recorded'
          });
        } else {
          playScanWarningSound();
          setRecentScanFeedback({
            type: 'error',
            text: `Failed: ${extractedRegNo}`,
            sub: result?.message || 'Could not record attendance.'
          });
        }
      }
    } catch (err) {
      playScanWarningSound();
      setRecentScanFeedback({
        type: 'error',
        text: `Error: ${extractedRegNo}`,
        sub: err.message || 'Could not record attendance.'
      });
    } finally {
      setTimeout(() => {
        isProcessingRef.current = false;
      }, 250);
      setTimeout(() => {
        setRecentScanFeedback(null);
      }, 2600);
    }
  }, [onStudentScanned, isPaused]);

  // 2. Start Camera and High-Speed Barcode Decoder
  const startCamera = async (targetFacing = facingMode) => {
    setCameraError(null);
    // Unlock mobile Web Audio inside user gesture so scan beeps work reliably
    unlockScannerAudio();

    if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
      try {
        await html5QrCodeRef.current.stop();
      } catch (e) {
        console.warn('Error stopping previous scanner:', e);
      }
    }

    try {
      const scanner = new Html5Qrcode(scannerContainerId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.CODE_128, // Primary VIT ID card 1D barcode
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.CODE_93,
          Html5QrcodeSupportedFormats.CODABAR,
          Html5QrcodeSupportedFormats.QR_CODE
        ],
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true
        },
        verbose: false
      });
      html5QrCodeRef.current = scanner;

      const config = {
        fps: 25,
        qrbox: (viewfinderWidth, viewfinderHeight) => {
          const width = Math.min(viewfinderWidth * 0.9, 360);
          const height = Math.min(viewfinderHeight * 0.44, 150);
          return { width: Math.max(200, Math.floor(width)), height: Math.max(95, Math.floor(height)) };
        },
        videoConstraints: {
          facingMode: targetFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        disableFlip: false
      };

      await scanner.start(
        { facingMode: targetFacing },
        config,
        (decodedText) => {
          handleBarcodeDecoded(decodedText);
        },
        () => {}
      );

      setIsScanning(true);
      setFacingMode(targetFacing);

      // Check for torch capability
      try {
        const capabilities = scanner.getRunningTrackCapabilities();
        if (capabilities && capabilities.torch) {
          setHasTorch(true);
        } else {
          setHasTorch(false);
        }
      } catch (e) {
        setHasTorch(false);
      }
    } catch (err) {
      console.error('Camera startup error:', err);
      setIsScanning(false);
      if (err.name === 'NotAllowedError' || String(err).includes('Permission')) {
        setCameraError('Camera permission denied. Please allow camera access in your browser settings to scan ID cards.');
      } else if (err.name === 'NotFoundError' || String(err).includes('NotFound')) {
        setCameraError('No camera found on this device. You can use manual registration number entry below.');
      } else {
        setCameraError(`Could not start camera: ${err.message || 'Ensure HTTPS is active'}. Use manual entry if needed.`);
      }
    }
  };

  // 3. Stop Camera
  const stopCamera = async () => {
    if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
      try {
        await html5QrCodeRef.current.stop();
        html5QrCodeRef.current.clear();
      } catch (e) {
        console.warn('Error stopping scanner:', e);
      }
    }
    setIsScanning(false);
    setTorchOn(false);
  };

  // 4. Toggle Flashlight / Torch
  const toggleTorch = async () => {
    if (!html5QrCodeRef.current || !hasTorch) return;
    try {
      const nextTorch = !torchOn;
      await html5QrCodeRef.current.applyVideoConstraints({
        advanced: [{ torch: nextTorch }]
      });
      setTorchOn(nextTorch);
    } catch (err) {
      console.warn('Flashlight toggle failed:', err);
    }
  };

  // 5. Flip Camera (Rear <-> Front)
  const flipCamera = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    await stopCamera();
    await startCamera(nextFacing);
  };

  // 6. Manual Entry Submission
  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setManualError('');
    unlockScannerAudio();

    const clean = String(manualRegNo || '').trim().toUpperCase();
    if (!isValidVitRegNo(clean)) {
      playScanWarningSound();
      setManualError('Please enter a valid 9-character VIT Registration Number (e.g. 24MIS0319).');
      return;
    }

    try {
      if (onStudentScanned && typeof onStudentScanned === 'function') {
        const res = await onStudentScanned(clean, 'Manual Entry');
        if (res && res.isDuplicate) {
          playScanWarningSound();
          setManualError(res.message || 'Student is already marked present.');
        } else if (res && res.success) {
          playScanSuccessSound();
          setManualRegNo('');
          setManualEntryOpen(false);
          setRecentScanFeedback({
            type: 'success',
            text: `Marked Present: ${clean}`,
            sub: `${res.record?.attendanceDate || ''} ${res.record?.attendanceTime || ''}`.trim() || 'Manual Entry Recorded'
          });
          setTimeout(() => setRecentScanFeedback(null), 2600);
        }
      }
    } catch (err) {
      setManualError(err.message || 'Failed to record attendance.');
    }
  };

  // Clean cleanup on component unmount
  useEffect(() => {
    return () => {
      if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
        try {
          html5QrCodeRef.current.stop();
          html5QrCodeRef.current.clear();
        } catch (e) {}
      }
    };
  }, []);

  return (
    <div className="mobile-id-scanner-card">
      {/* Top Controls Bar */}
      <div className="scanner-header-bar">
        <div className="scanner-header-left">
          <span className="scanner-badge-status">
            <span className={`status-pulse-dot ${isScanning ? 'pulse-blue' : 'pulse-gray'}`} />
            {isScanning ? 'Live Scanner Ready' : 'Camera Standby'}
          </span>
          {facingMode === 'environment' && isScanning && (
            <span className="camera-type-pill">Rear Camera</span>
          )}
        </div>

        <div className="scanner-controls-actions">
          {isScanning && hasTorch && (
            <button
              type="button"
              className={`scanner-tool-btn ${torchOn ? 'tool-active' : ''}`}
              onClick={toggleTorch}
              title={torchOn ? 'Turn off Flashlight' : 'Turn on Flashlight'}
            >
              {torchOn ? <FlashlightOff size={16} /> : <Flashlight size={16} />}
              <span>{torchOn ? 'Torch On' : 'Torch'}</span>
            </button>
          )}

          {isScanning && (
            <button
              type="button"
              className="scanner-tool-btn"
              onClick={flipCamera}
              title="Switch between front and rear camera"
            >
              <RefreshCw size={16} />
              <span>Flip</span>
            </button>
          )}

          <button
            type="button"
            className="scanner-tool-btn manual-btn"
            onClick={() => {
              unlockScannerAudio();
              setManualEntryOpen(true);
            }}
            title="Manual registration number entry"
          >
            <Edit3 size={16} />
            <span>Manual Entry</span>
          </button>
        </div>
      </div>

      {/* Camera Viewport Wrapper */}
      <div className={`scanner-viewport-container ${isScanning ? 'is-live-scanning' : 'is-standby'}`}>
        {/* Html5Qrcode video render element */}
        <div
          id={scannerContainerId}
          className="scanner-native-video-box"
          style={!isScanning ? { opacity: 0, pointerEvents: 'none' } : undefined}
        />

        {/* Viewfinder Overlay & Animated Laser when scanning */}
        {isScanning && (
          <div className="scanner-target-reticle">
            <div className="reticle-corner top-left" />
            <div className="reticle-corner top-right" />
            <div className="reticle-corner bottom-left" />
            <div className="reticle-corner bottom-right" />
            <div className="laser-beam-line" />
            <span className="reticle-guide-text">Align barcode on back of ID card here</span>
          </div>
        )}

        {/* Standby Placeholder when Camera is stopped */}
        {!isScanning && !cameraError && (
          <div className="scanner-standby-placeholder">
            <div className="standby-icon-circle">
              <Camera size={44} className="standby-cam-icon" />
            </div>
            <h4 className="standby-title">Mobile ID Barcode Scanner</h4>
            <p className="standby-sub">
              Point your phone camera at the barcode on the back of any VIT Student ID card for instant attendance.
            </p>
            <button
              type="button"
              className="btn-start-scanner-main"
              onClick={() => startCamera('environment')}
            >
              <Camera size={18} />
              <span>Start Camera Scanner</span>
            </button>
          </div>
        )}

        {/* Camera Permission / Error Banner */}
        {cameraError && (
          <div className="scanner-error-card">
            <AlertCircle size={36} className="error-card-icon" />
            <h4 className="error-card-title">Camera Access Required</h4>
            <p className="error-card-message">{cameraError}</p>
            <div className="error-card-actions">
              <button
                type="button"
                className="btn-retry-camera"
                onClick={() => startCamera('environment')}
              >
                <RefreshCw size={16} />
                <span>Retry Camera Permission</span>
              </button>
              <button
                type="button"
                className="btn-manual-fallback"
                onClick={() => setManualEntryOpen(true)}
              >
                <Edit3 size={16} />
                <span>Enter Registration Number Manually</span>
              </button>
            </div>
          </div>
        )}

        {/* Real-time Scan Result Toast Notification */}
        {recentScanFeedback && (
          <div className={`scan-feedback-toast toast-${recentScanFeedback.type}`}>
            <div className="toast-icon-side">
              {recentScanFeedback.type === 'success' && <CheckCircle2 size={24} />}
              {recentScanFeedback.type === 'duplicate' && <AlertCircle size={24} />}
              {recentScanFeedback.type === 'error' && <AlertCircle size={24} />}
            </div>
            <div className="toast-text-side">
              <h5 className="toast-main-text">{recentScanFeedback.text}</h5>
              <p className="toast-sub-text">{recentScanFeedback.sub}</p>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Camera Action Bar */}
      {isScanning && (
        <div className="scanner-bottom-bar">
          <button
            type="button"
            className="btn-stop-camera"
            onClick={stopCamera}
          >
            <CameraOff size={16} />
            <span>Stop Camera</span>
          </button>
          <span className="scanner-tip-text">
            Continuous scanning active — cards are automatically validated without pressing any buttons.
          </span>
        </div>
      )}

      {/* Manual Entry Modal Dialog */}
      {manualEntryOpen && (
        <div className="manual-entry-modal-backdrop">
          <div className="manual-entry-modal-content">
            <div className="manual-modal-header">
              <div className="modal-title-left">
                <Edit3 size={18} className="modal-icon-purple" />
                <h4 className="modal-title-text">Manual Registration Number Entry</h4>
              </div>
              <button
                type="button"
                className="btn-close-modal"
                onClick={() => setManualEntryOpen(false)}
                aria-label="Close manual entry"
              >
                <X size={18} />
              </button>
            </div>

            <p className="manual-modal-sub">
              If the student's ID card barcode is scratched or smudged, type their 9-character VIT registration number below:
            </p>

            <form onSubmit={handleManualSubmit} className="manual-entry-form">
              <div className="manual-input-wrapper">
                <input
                  type="text"
                  className="manual-reg-input"
                  placeholder="e.g. 24MIS0319"
                  maxLength={9}
                  value={manualRegNo}
                  onChange={(e) => {
                    setManualRegNo(e.target.value.toUpperCase());
                    setManualError('');
                  }}
                  autoFocus
                />
                <span className="input-char-counter">{manualRegNo.length}/9</span>
              </div>

              {manualError && (
                <div className="manual-error-banner">
                  <AlertCircle size={15} />
                  <span>{manualError}</span>
                </div>
              )}

              <div className="manual-modal-actions">
                <button
                  type="button"
                  className="btn-cancel-modal"
                  onClick={() => setManualEntryOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-submit-attendance-purple"
                  disabled={manualRegNo.length < 9}
                >
                  <CheckCircle2 size={16} />
                  <span>Mark Present</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
