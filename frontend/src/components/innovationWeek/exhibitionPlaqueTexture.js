import * as THREE from 'three';

function wrapTextLines(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Untitled Event'];

  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Clamp last line with ellipsis if remaining words didn't fit
  const consumedWords = lines.join(' ').split(/\s+/).length;
  if (consumedWords < words.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }

  return lines;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Generates an offscreen HiDPI CanvasTexture for a floating museum installation panel,
 * painting category accent lighting, crisp typography, schedule badge, and lazy-decoded poster image.
 */
export function createEventPlaqueTexture(event, zone) {
  const width = 768;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  let loadedImg = null;
  let disposed = false;

  const paint = () => {
    if (disposed || !ctx) return;
    ctx.clearRect(0, 0, width, height);

    // 1. Deep smoked obsidian glass base gradient
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#0d101b');
    bgGrad.addColorStop(0.55, '#090b13');
    bgGrad.addColorStop(1, '#101423');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle atmospheric corner wash matching category accent
    const rad = ctx.createRadialGradient(width * 0.16, height * 0.12, 10, width * 0.16, height * 0.12, 420);
    rad.addColorStop(0, `${zone.color}36`);
    rad.addColorStop(1, 'transparent');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);

    // Top luminous hairline accent
    ctx.fillStyle = zone.color;
    ctx.fillRect(0, 0, width, 6);

    // 2. Right-side framed event poster art (when decoded)
    const thumbX = 486;
    const thumbY = 44;
    const thumbW = 242;
    const thumbH = 310;

    drawRoundedRectPath(ctx, thumbX, thumbY, thumbW, thumbH, 16);
    ctx.save();
    ctx.clip();
    if (loadedImg && loadedImg.naturalWidth > 0) {
      // Cover-crop onto thumb box
      const imgRatio = loadedImg.naturalWidth / loadedImg.naturalHeight;
      const boxRatio = thumbW / thumbH;
      let sx = 0;
      let sy = 0;
      let sw = loadedImg.naturalWidth;
      let sh = loadedImg.naturalHeight;
      if (imgRatio > boxRatio) {
        sw = sh * boxRatio;
        sx = (loadedImg.naturalWidth - sw) / 2;
      } else {
        sh = sw / boxRatio;
        sy = (loadedImg.naturalHeight - sh) / 2;
      }
      ctx.drawImage(loadedImg, sx, sy, sw, sh, thumbX, thumbY, thumbW, thumbH);
      // Subtle dark vignette over bottom of photo
      const fade = ctx.createLinearGradient(0, thumbY + thumbH * 0.55, 0, thumbY + thumbH);
      fade.addColorStop(0, 'rgba(9, 11, 19, 0)');
      fade.addColorStop(1, 'rgba(9, 11, 19, 0.72)');
      ctx.fillStyle = fade;
      ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
    } else {
      ctx.fillStyle = '#15192a';
      ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
    }
    ctx.restore();

    // Subtle crisp frame around poster
    drawRoundedRectPath(ctx, thumbX, thumbY, thumbW, thumbH, 16);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Order index pill on poster corner
    if (event.order) {
      const idxLabel = `#${String(event.order).padStart(2, '0')}`;
      drawRoundedRectPath(ctx, thumbX + 14, thumbY + 14, 62, 30, 15);
      ctx.fillStyle = 'rgba(7, 8, 13, 0.82)';
      ctx.fill();
      ctx.strokeStyle = zone.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 15px "Manrope", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(idxLabel, thumbX + 45, thumbY + 30);
    }

    // 3. Left column typography
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Category dot + uppercase label
    drawRoundedRectPath(ctx, 40, 48, 12, 12, 3);
    ctx.fillStyle = zone.color;
    ctx.fill();

    ctx.fillStyle = zone.color;
    ctx.font = '800 17px "Manrope", "Segoe UI", sans-serif';
    ctx.fillText(String(zone.label || event.category || 'INNOVATION WEEK').toUpperCase(), 62, 60);

    // Event Title (bold multi-line)
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 34px "Manrope", "Segoe UI", sans-serif';
    const titleLines = wrapTextLines(ctx, event.name, 412, 3);
    titleLines.forEach((line, i) => {
      ctx.fillText(line, 40, 118 + i * 44);
    });

    // Concise description snippet
    const descStartY = 118 + titleLines.length * 44 + 14;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 19px "Manrope", "Segoe UI", sans-serif';
    const descLines = wrapTextLines(ctx, event.description || '', 412, 3);
    descLines.forEach((line, i) => {
      ctx.fillText(line, 40, descStartY + i * 28);
    });

    // 4. Bottom glass footer bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(40, 392, width - 80, 1.5);

    const firstSess = event.sessions?.[0] || {};
    const dateLabel = firstSess.date || event.primaryDate || '15–19 Mar 2027 · Dates TBA';
    const venueLabel = firstSess.venue || event.primaryVenue || 'VIT Vellore';

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 17px "Manrope", "Segoe UI", sans-serif';
    ctx.fillText(`${dateLabel}  ·  ${venueLabel}`, 40, 444);

    // Status pill on bottom right
    const statusText = String(event.status || 'Upcoming').toUpperCase();
    drawRoundedRectPath(ctx, width - 178, 418, 138, 36, 18);
    ctx.fillStyle = `${zone.color}24`;
    ctx.fill();
    ctx.strokeStyle = `${zone.color}88`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 13px "Manrope", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusText, width - 109, 437);

    texture.needsUpdate = true;
  };

  paint();

  const imgSrc = event.posterUrl || (event.order ? `/iw2027-events/${String(event.order).padStart(2, '0')}.webp` : '');
  if (imgSrc) {
    const img = new Image();
    if (!imgSrc.startsWith('/')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImg = img;
      paint();
    };
    img.onerror = () => {
      // Leave clean dark placeholder on missing image
    };
    img.src = imgSrc;
  }

  return {
    texture,
    dispose: () => {
      disposed = true;
      texture.dispose();
    }
  };
}
