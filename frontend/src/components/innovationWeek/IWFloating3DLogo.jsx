import React, { useEffect, useRef } from 'react';

// True 3D extruded polygon geometry matching the Innovation Week "iW" logo
const W_FRONT_POLY = [
  [-0.08, -0.10],
  [ 0.14,  0.46],
  [ 0.30,  0.46],
  [ 0.44,  0.04],
  [ 0.58,  0.46],
  [ 0.74,  0.46],
  [ 0.96, -0.34],
  [ 0.74, -0.34],
  [ 0.64,  0.14],
  [ 0.51, -0.34],
  [ 0.37, -0.34],
  [ 0.23,  0.14],
  [ 0.11, -0.16]
];

// Build smooth curved tapering swoosh polygon in XY space
function buildSwooshPoly() {
  const outer = [];
  const inner = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Outer sweeping edge from bottom-left up toward top-right tip
    const ox = -0.82 + 1.24 * Math.pow(t, 0.88) - 0.10 * Math.sin(t * Math.PI);
    const oy =  0.46 - 1.12 * t + 0.08 * Math.sin(t * Math.PI);
    // Thickness tapers cleanly to a sharp tip at t=1
    const thickness = 0.26 * Math.pow(1 - t, 1.15);
    const ix = ox + thickness;
    const iy = oy + thickness * 0.22;
    outer.push([ox, oy]);
    inner.push([ix, iy]);
  }
  return [...outer, ...inner.reverse()];
}

const SWOOSH_POLY = buildSwooshPoly();

// 3D rotation around Y axis + perspective projection
function project3D(x, y, z, cosY, sinY, fov, scale, cx, cy) {
  const rx = x * cosY + z * sinY;
  const rz = -x * sinY + z * cosY;
  const factor = fov / (fov + rz);
  return {
    sx: cx + rx * scale * factor,
    sy: cy + y * scale * factor,
    rx,
    ry: y,
    rz
  };
}

// Normal lighting helper (directional key light from top-left-front)
function shadeRGB(base, normal, ambient = 0.42) {
  const lx = -0.45;
  const ly = -0.52;
  const lz = -0.72;
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / len;
  const ny = normal[1] / len;
  const nz = normal[2] / len;
  const dot = Math.max(0, nx * lx + ny * ly + nz * lz);
  const bright = Math.min(1.18, ambient + dot * 0.72);
  const r = Math.min(255, Math.round(base[0] * bright));
  const g = Math.min(255, Math.round(base[1] * bright));
  const b = Math.min(255, Math.round(base[2] * bright));
  return `rgb(${r},${g},${b})`;
}

// Build extruded faces (front, back, and solid side quads) for any 2D polygon
function buildExtrudedFaces(poly2D, halfDepth, frontRGB, sideRGB, cosY, sinY, fov, scale, cx, cy) {
  const faces = [];
  const frontPts = poly2D.map(([x, y]) => project3D(x, y, -halfDepth, cosY, sinY, fov, scale, cx, cy));
  const backPts = poly2D.map(([x, y]) => project3D(x, y, halfDepth, cosY, sinY, fov, scale, cx, cy));

  // Front cap normal rotated by Y: (sinY, 0, -cosY)
  const frontNormal = [sinY, 0, -cosY];
  const backNormal = [-sinY, 0, cosY];

  const frontZ = frontPts.reduce((s, p) => s + p.rz, 0) / frontPts.length;
  const backZ = backPts.reduce((s, p) => s + p.rz, 0) / backPts.length;

  // Front cap
  faces.push({
    pts: frontPts,
    z: frontZ,
    fill: shadeRGB(frontRGB, frontNormal, 0.56),
    stroke: shadeRGB(frontRGB, frontNormal, 0.52)
  });

  // Back cap
  faces.push({
    pts: backPts,
    z: backZ,
    fill: shadeRGB(frontRGB, backNormal, 0.52),
    stroke: shadeRGB(frontRGB, backNormal, 0.48)
  });

  // Side walls (solid quads connecting every edge from front to back)
  for (let i = 0; i < poly2D.length; i++) {
    const j = (i + 1) % poly2D.length;
    const p1 = frontPts[i];
    const p2 = frontPts[j];
    const p3 = backPts[j];
    const p4 = backPts[i];

    const dx = poly2D[j][0] - poly2D[i][0];
    const dy = poly2D[j][1] - poly2D[i][1];
    // Outward 2D edge normal rotated around Y
    const enx = dy;
    const eny = -dx;
    const rnx = enx * cosY;
    const rnz = -enx * sinY;

    const avgZ = (p1.rz + p2.rz + p3.rz + p4.rz) / 4;
    faces.push({
      pts: [p1, p2, p3, p4],
      z: avgZ,
      fill: shadeRGB(sideRGB, [rnx, eny, rnz], 0.42),
      stroke: shadeRGB(sideRGB, [rnx, eny, rnz], 0.36)
    });
  }

  return faces;
}

export default function IWFloating3DLogo({ onClick }) {
  const canvasRef = useRef(null);
  const shadowRef = useRef(null);
  const hoveredRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let angle = 0;
    let lastTime = performance.now();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 92;
    const H = 74;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = W / 2;
    const cy = H / 2 + 4;
    const scale = 34;
    const fov = 3.2;

    const render = (now) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const speed = hoveredRef.current ? 1.85 : 1.05; // rad/s
      angle = (angle + dt * speed) % (Math.PI * 2);

      const cosY = Math.cos(angle);
      const sinY = Math.sin(angle);

      ctx.clearRect(0, 0, W, H);

      // Build solid 3D faces for both W and Swoosh
      const wFaces = buildExtrudedFaces(
        W_FRONT_POLY,
        0.16,
        [16, 36, 102],   // deep navy front (#102466)
        [56, 82, 148],   // metallic slate-blue 3D sides
        cosY, sinY, fov, scale, cx, cy
      );

      const swooshFaces = buildExtrudedFaces(
        SWOOSH_POLY,
        0.14,
        [0, 108, 255],   // glossy royal blue front
        [0, 62, 178],    // deep royal blue 3D sides
        cosY, sinY, fov, scale, cx, cy
      );

      // Floating 3D glossy sphere dot
      const sphere = project3D(-0.26, -0.52, -0.02, cosY, sinY, fov, scale, cx, cy);
      const sphereR = 0.21 * scale * (fov / (fov + sphere.rz));

      const drawables = [
        ...wFaces.map((f) => ({ kind: 'poly', z: f.z, face: f })),
        ...swooshFaces.map((f) => ({ kind: 'poly', z: f.z, face: f })),
        { kind: 'sphere', z: sphere.rz, sx: sphere.sx, sy: sphere.sy, r: sphereR }
      ];

      // Painter's algorithm: draw farthest Z first
      drawables.sort((a, b) => b.z - a.z);

      for (const item of drawables) {
        if (item.kind === 'poly') {
          const { pts, fill, stroke } = item.face;
          ctx.beginPath();
          ctx.moveTo(pts[0].sx, pts[0].sy);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].sx, pts[i].sy);
          }
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 0.45;
          ctx.stroke();
        } else {
          // Glossy shaded 3D sphere
          const grad = ctx.createRadialGradient(
            item.sx - item.r * 0.34,
            item.sy - item.r * 0.34,
            item.r * 0.1,
            item.sx,
            item.sy,
            item.r
          );
          grad.addColorStop(0, '#93c5fd');
          grad.addColorStop(0.28, '#1d7bff');
          grad.addColorStop(0.75, '#0047cc');
          grad.addColorStop(1, '#001f66');
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        }
      }

      // Sync soft contact shadow width subtly with rotation
      if (shadowRef.current) {
        const sx = 0.48 + 0.52 * Math.abs(cosY);
        const op = 0.52 + 0.38 * Math.abs(cosY);
        shadowRef.current.style.transform = `scaleX(${sx.toFixed(3)})`;
        shadowRef.current.style.opacity = op.toFixed(3);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <button
      type="button"
      className="iw-floating-3d-logo"
      onClick={onClick}
      onMouseEnter={() => { hoveredRef.current = true; }}
      onMouseLeave={() => { hoveredRef.current = false; }}
      title="Innovation Week 2027 — Back to top"
      aria-label="Innovation Week 2027 — Scroll to top"
    >
      <canvas ref={canvasRef} className="iw-3d-canvas" aria-hidden="true" />
      <span ref={shadowRef} className="iw-3d-shadow" aria-hidden="true" />
    </button>
  );
}
