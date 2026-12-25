import React, { useState, useEffect, useRef, useMemo, Component } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  Compass,
  Maximize2,
  Minimize2,
  X,
  Calendar,
  Clock,
  MapPin,
  ArrowRight,
  Sparkles,
  RotateCcw,
  Layers,
  List,
  Move
} from 'lucide-react';
import {
  ZONE_DEFS,
  ZONE_ORDER,
  getZoneDef,
  computeExhibitionInstallations
} from './exhibitionLayout';
import { createEventPlaqueTexture } from './exhibitionPlaqueTexture';

function detectWebGLSupport() {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function createGlowSpriteTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class GalleryErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

/**
 * Distinct 3D geometric centerpiece per installation archetype (0..7)
 */
function InstallationSculpture({ archetype, color, isHovered, isSelected, reducedMotion }) {
  const spinRef = useRef(null);
  const accentColor = color || '#ff5b2e';

  useFrame((_, delta) => {
    if (reducedMotion || !spinRef.current) return;
    const speed = isHovered || isSelected ? 0.95 : 0.34;
    spinRef.current.rotation.y += delta * speed;
    spinRef.current.rotation.x += delta * (speed * 0.25);
  });

  const wireOpacity = isHovered || isSelected ? 0.72 : 0.35;
  const emissiveIntensity = isHovered || isSelected ? 1.15 : 0.55;

  return (
    <group ref={spinRef} position={[-1.48, 0.72, 0.14]}>
      {archetype === 0 && (
        <group>
          <mesh>
            <octahedronGeometry args={[0.24, 0]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} roughness={0.2} metalness={0.85} />
          </mesh>
          <mesh rotation={[Math.PI / 3, 0.4, 0]}>
            <torusGeometry args={[0.35, 0.018, 12, 36]} />
            <meshBasicMaterial color="#e2e8f0" transparent opacity={wireOpacity} />
          </mesh>
        </group>
      )}

      {archetype === 1 && (
        <mesh>
          <torusKnotGeometry args={[0.19, 0.052, 48, 8, 2, 3]} />
          <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} roughness={0.22} metalness={0.8} />
        </mesh>
      )}

      {archetype === 2 && (
        <group>
          <mesh>
            <icosahedronGeometry args={[0.2, 0]} />
            <meshStandardMaterial color="#1e293b" emissive={accentColor} emissiveIntensity={emissiveIntensity * 0.75} roughness={0.25} metalness={0.9} />
          </mesh>
          <mesh>
            <icosahedronGeometry args={[0.29, 0]} />
            <meshBasicMaterial color={accentColor} wireframe transparent opacity={wireOpacity} />
          </mesh>
        </group>
      )}

      {archetype === 3 && (
        <group rotation={[0.45, 0.2, 0]}>
          <mesh rotation={[0, Math.PI / 4, 0]}>
            <boxGeometry args={[0.52, 0.032, 0.045]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh rotation={[0, -Math.PI / 4, 0]}>
            <boxGeometry args={[0.52, 0.032, 0.045]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.25} />
          </mesh>
          {[[-0.18, 0.03, -0.18], [0.18, 0.03, -0.18], [-0.18, 0.03, 0.18], [0.18, 0.03, 0.18]].map((p, i) => (
            <mesh key={i} position={p} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.095, 0.014, 8, 22]} />
              <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} />
            </mesh>
          ))}
        </group>
      )}

      {archetype === 4 && (
        <group>
          <mesh rotation={[0.4, 0.4, 0]}>
            <boxGeometry args={[0.28, 0.28, 0.28]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity * 0.6} transparent opacity={0.45} roughness={0.15} metalness={0.7} />
          </mesh>
          <mesh rotation={[-0.3, 0.8, 0.2]}>
            <boxGeometry args={[0.38, 0.38, 0.38]} />
            <meshBasicMaterial color="#f8fafc" wireframe transparent opacity={wireOpacity} />
          </mesh>
        </group>
      )}

      {archetype === 5 && (
        <group>
          <mesh>
            <cylinderGeometry args={[0.21, 0.04, 0.36, 6]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} roughness={0.22} metalness={0.85} />
          </mesh>
          <mesh position={[0, 0.24, 0]}>
            <octahedronGeometry args={[0.09, 0]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
      )}

      {archetype === 6 && (
        <group>
          <mesh>
            <cylinderGeometry args={[0.045, 0.045, 0.46, 12]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
            <torusGeometry args={[0.25, 0.016, 10, 32]} />
            <meshBasicMaterial color={accentColor} transparent opacity={wireOpacity + 0.15} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.08, 0]}>
            <torusGeometry args={[0.17, 0.014, 10, 28]} />
            <meshBasicMaterial color="#e2e8f0" transparent opacity={wireOpacity} />
          </mesh>
        </group>
      )}

      {archetype === 7 && (
        <group>
          <mesh position={[-0.12, -0.05, 0]}>
            <boxGeometry args={[0.09, 0.26, 0.09]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity * 0.7} metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.04, 0]}>
            <boxGeometry args={[0.09, 0.44, 0.09]} />
            <meshStandardMaterial color={accentColor} emissive={accentColor} emissiveIntensity={emissiveIntensity} metalness={0.85} roughness={0.18} />
          </mesh>
          <mesh position={[0.12, -0.01, 0]}>
            <boxGeometry args={[0.09, 0.34, 0.09]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.75} roughness={0.25} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/**
 * Individual floating exhibition installation (smoked-glass panel + luminous bezel + 3D sculpture + floor aura)
 */
function ExhibitionInstallation({
  item,
  isHovered,
  isSelected,
  isDimmed,
  reducedMotion,
  dragDistanceRef,
  onHover,
  onUnhover,
  onSelect
}) {
  const { event, zone, position, rotation, archetype, floatSpeed, floatPhase } = item;
  const groupRef = useRef(null);
  const scaleCurrent = useRef(1);
  const pushCurrent = useRef(0);

  const firstSessionDate = event.sessions?.[0]?.date || '';
  const firstSessionVenue = event.sessions?.[0]?.venue || '';

  const plaqueBundle = useMemo(
    () => createEventPlaqueTexture(event, zone),
    // Recreate plaque when live DB event fields change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      event.id,
      event.name,
      event.description,
      event.posterUrl,
      event.status,
      event.order,
      event.primaryDate,
      event.primaryVenue,
      firstSessionDate,
      firstSessionVenue,
      zone.color,
      zone.label
    ]
  );

  useEffect(() => {
    return () => {
      plaqueBundle.dispose();
    };
  }, [plaqueBundle]);

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    const floatY = reducedMotion ? 0 : Math.sin(t * floatSpeed + floatPhase) * 0.11;
    const gentleTilt = reducedMotion ? 0 : Math.sin(t * 0.45 + floatPhase) * 0.025;

    const targetScale = isSelected ? 1.14 : isHovered ? 1.1 : isDimmed ? 0.94 : 1.0;
    const targetPush = isSelected ? 0.72 : isHovered ? 0.48 : 0;

    scaleCurrent.current = THREE.MathUtils.damp(scaleCurrent.current, targetScale, 8, delta);
    pushCurrent.current = THREE.MathUtils.damp(pushCurrent.current, targetPush, 8, delta);

    const yaw = rotation[1] + gentleTilt;
    const forwardX = Math.sin(yaw) * pushCurrent.current;
    const forwardZ = Math.cos(yaw) * pushCurrent.current;

    groupRef.current.position.set(
      position[0] + forwardX,
      position[1] + floatY,
      position[2] + forwardZ
    );
    groupRef.current.rotation.set(0, yaw, 0);
    groupRef.current.scale.setScalar(scaleCurrent.current);
  });

  const bezelEmissive = isSelected ? 1.85 : isHovered ? 1.45 : isDimmed ? 0.15 : 0.42;
  const panelOpacity = isDimmed ? 0.42 : 0.96;

  return (
    <group>
      {/* Floor shadow/halo disc anchored cleanly beneath the floating installation */}
      <mesh position={[position[0], -1.19, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.72, 0.96, 36]} />
        <meshBasicMaterial
          color={zone.color}
          transparent
          opacity={isHovered || isSelected ? 0.55 : isDimmed ? 0.08 : 0.22}
          side={THREE.DoubleSide}
        />
      </mesh>

      <group
        ref={groupRef}
        position={position}
        rotation={rotation}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHover(item);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'auto';
          onUnhover(item.event.id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (dragDistanceRef.current > 8) return;
          onSelect(item);
        }}
      >
        {/* Outer glowing architectural bezel */}
        <mesh position={[0, 0, -0.02]}>
          <boxGeometry args={[2.82, 1.9, 0.05]} />
          <meshStandardMaterial
            color="#0b0e18"
            emissive={zone.color}
            emissiveIntensity={bezelEmissive * 0.25}
            metalness={0.85}
            roughness={0.22}
            transparent={isDimmed}
            opacity={isDimmed ? 0.5 : 1}
          />
        </mesh>

        {/* Crisp luminous perimeter frame strips */}
        <mesh position={[0, 0.955, 0.006]}>
          <boxGeometry args={[2.84, 0.025, 0.06]} />
          <meshStandardMaterial color={zone.color} emissive={zone.color} emissiveIntensity={bezelEmissive} />
        </mesh>
        <mesh position={[0, -0.955, 0.006]}>
          <boxGeometry args={[2.84, 0.018, 0.06]} />
          <meshStandardMaterial color={zone.color} emissive={zone.color} emissiveIntensity={bezelEmissive * 0.65} />
        </mesh>

        {/* Front Glass Exhibit Plaque displaying HiDPI live DB CanvasTexture */}
        <mesh position={[0, 0, 0.018]}>
          <planeGeometry args={[2.72, 1.81]} />
          <meshStandardMaterial
            map={plaqueBundle.texture}
            roughness={0.18}
            metalness={0.12}
            transparent
            opacity={panelOpacity}
          />
        </mesh>

        {/* Thin specular acrylic clearcoat sheen over the plaque */}
        <mesh position={[0, 0, 0.032]}>
          <planeGeometry args={[2.76, 1.84]} />
          <meshPhysicalMaterial
            color="#ffffff"
            transparent
            opacity={isHovered || isSelected ? 0.14 : 0.07}
            roughness={0.08}
            metalness={0.1}
            clearcoat={1}
            clearcoatRoughness={0.08}
            depthWrite={false}
          />
        </mesh>

        {/* Distinct floating 3D sculpture paired with the installation */}
        <InstallationSculpture
          archetype={archetype}
          color={zone.color}
          isHovered={isHovered}
          isSelected={isSelected}
          reducedMotion={reducedMotion}
        />
      </group>
    </group>
  );
}

/**
 * Ambient museum dust particles drifting gently through exhibition depth
 */
function AtmosphericParticles({ reducedMotion }) {
  const pointsRef = useRef(null);
  const count = 210;

  const [positions, spriteTex] = useMemo(() => {
    const arr = new Float32Array(count * 3);
    // Deterministic spread across the museum hall so render stays pure
    for (let i = 0; i < count; i++) {
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 43758.5453;
      const s3 = Math.sin(i * 45.164) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);
      arr[i * 3] = (r1 - 0.5) * 26;
      arr[i * 3 + 1] = -0.6 + r2 * 6.8;
      arr[i * 3 + 2] = 10 - r3 * 42;
    }
    return [arr, createGlowSpriteTexture()];
  }, []);

  useEffect(() => {
    return () => {
      spriteTex.dispose();
    };
  }, [spriteTex]);

  useFrame((_, delta) => {
    if (reducedMotion || !pointsRef.current) return;
    pointsRef.current.rotation.y += delta * 0.012;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        map={spriteTex}
        size={0.18}
        color="#cbd5e1"
        transparent
        opacity={0.42}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

/**
 * Museum Hall Architecture: Obsidian reflective floor, pavilion beacons, ceiling frames
 */
function MuseumArchitecture() {
  const arches = [-1, -9, -17, -25];

  return (
    <group>
      {/* Reflective dark obsidian floor */}
      <mesh position={[0, -1.22, -12]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[52, 66]} />
        <meshStandardMaterial color="#07090f" roughness={0.28} metalness={0.78} />
      </mesh>

      {/* Subtle architectural central promenade rails */}
      <mesh position={[-1.4, -1.205, -12]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.04, 48]} />
        <meshBasicMaterial color="#334155" transparent opacity={0.45} />
      </mesh>
      <mesh position={[1.4, -1.205, -12]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.04, 48]} />
        <meshBasicMaterial color="#334155" transparent opacity={0.45} />
      </mesh>

      {/* Four colored pavilion floor anchors + atmospheric zone lights */}
      {ZONE_ORDER.map((zKey) => {
        const z = ZONE_DEFS[zKey];
        if (!z.anchor) return null;
        return (
          <group key={zKey} position={[z.anchor[0], -1.2, z.anchor[2]]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[2.8, 3.05, 48]} />
              <meshBasicMaterial color={z.color} transparent opacity={0.22} side={THREE.DoubleSide} />
            </mesh>
            <pointLight position={[0, 4.2, 0]} color={z.color} intensity={16} distance={19} decay={2} />
          </group>
        );
      })}

      {/* Minimalist overhead gallery ribs for realistic spatial depth */}
      {arches.map((zPos, i) => (
        <group key={i} position={[0, 0, zPos]}>
          <mesh position={[-11.5, 2.4, 0]}>
            <boxGeometry args={[0.12, 7.2, 0.14]} />
            <meshStandardMaterial color="#141824" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[11.5, 2.4, 0]}>
            <boxGeometry args={[0.12, 7.2, 0.14]} />
            <meshStandardMaterial color="#141824" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[0, 5.95, 0]}>
            <boxGeometry args={[23.1, 0.12, 0.16]} />
            <meshStandardMaterial color="#141824" emissive="#1e293b" emissiveIntensity={0.35} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Controlled GSAP + damped camera controller with drag-to-explore, mouse parallax, and depth scrolling
 */
function ExhibitionCameraController({
  activeZone,
  focusedInstallation,
  depthOffset,
  dragAnglesRef,
  pointerParallaxRef,
  reducedMotion
}) {
  const rigRef = useRef({
    px: ZONE_DEFS.ALL.camPos[0],
    py: ZONE_DEFS.ALL.camPos[1],
    pz: ZONE_DEFS.ALL.camPos[2],
    tx: ZONE_DEFS.ALL.lookAt[0],
    ty: ZONE_DEFS.ALL.lookAt[1],
    tz: ZONE_DEFS.ALL.lookAt[2]
  });

  const lookAtVec = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    let targetPos;
    let targetLook;

    if (focusedInstallation) {
      const [ix, iy, iz] = focusedInstallation.position;
      const yaw = focusedInstallation.rotation[1] || 0;
      const dist = 4.35;
      targetPos = [ix + Math.sin(yaw) * dist, iy + 0.18, iz + Math.cos(yaw) * dist];
      targetLook = [ix, iy, iz];
    } else {
      const zDef = getZoneDef(activeZone);
      targetPos = zDef.camPos;
      targetLook = zDef.lookAt;
    }

    const duration = reducedMotion ? 0.05 : 1.15;
    gsap.killTweensOf(rigRef.current);
    gsap.to(rigRef.current, {
      px: targetPos[0],
      py: targetPos[1],
      pz: targetPos[2],
      tx: targetLook[0],
      ty: targetLook[1],
      tz: targetLook[2],
      duration,
      ease: 'power3.out'
    });
  }, [activeZone, focusedInstallation, reducedMotion]);

  useFrame((state, delta) => {
    const cam = state.camera;
    const rig = rigRef.current;
    const drag = dragAnglesRef.current;
    const parallax = reducedMotion ? { x: 0, y: 0 } : pointerParallaxRef.current;

    const zRail = focusedInstallation ? 0 : depthOffset;
    const desiredX = rig.px + drag.panX + parallax.x * 0.55;
    const desiredY = THREE.MathUtils.clamp(rig.py + drag.pitch * 3.2 + parallax.y * 0.3, 0.75, 6.2);
    const desiredZ = THREE.MathUtils.clamp(rig.pz + zRail, -30, 18);

    cam.position.set(
      THREE.MathUtils.damp(cam.position.x, desiredX, 6.5, delta),
      THREE.MathUtils.damp(cam.position.y, desiredY, 6.5, delta),
      THREE.MathUtils.damp(cam.position.z, desiredZ, 6.5, delta)
    );

    const lookX = rig.tx + drag.yaw * 7.5 + drag.panX * 0.7;
    const lookY = THREE.MathUtils.clamp(rig.ty - drag.pitch * 2.2, -0.5, 4.5);
    const lookZ = rig.tz + zRail * 0.88;

    lookAtVec.set(
      THREE.MathUtils.damp(lookAtVec.x, lookX, 7, delta),
      THREE.MathUtils.damp(lookAtVec.y, lookY, 7, delta),
      THREE.MathUtils.damp(lookAtVec.z, lookZ, 7, delta)
    );

    cam.lookAt(lookAtVec);
  });

  return null;
}

/**
 * Simplified touch-friendly / non-WebGL fallback gallery
 */
function FallbackGalleryGrid({ installations, activeZone, onSelectZone, onSelectInstallation }) {
  const filtered = activeZone === 'ALL'
    ? installations
    : installations.filter((i) => i.zoneKey === activeZone);

  return (
    <div className="iw3d-fallback">
      <div className="iw3d-fallback-zones">
        <button
          type="button"
          className={`iw3d-zone-pill ${activeZone === 'ALL' ? 'active' : ''}`}
          onClick={() => onSelectZone('ALL')}
        >
          <span>All Pavilions ({installations.length})</span>
        </button>
        {ZONE_ORDER.map((zKey) => {
          const z = ZONE_DEFS[zKey];
          const cnt = installations.filter((i) => i.zoneKey === zKey).length;
          return (
            <button
              key={zKey}
              type="button"
              className={`iw3d-zone-pill ${activeZone === zKey ? 'active' : ''}`}
              onClick={() => onSelectZone(zKey)}
            >
              <span className="iw3d-dot" style={{ background: z.color }} />
              <span>{z.label} ({cnt})</span>
            </button>
          );
        })}
      </div>

      <div className="iw3d-fallback-grid">
        {filtered.map((item) => {
          const { event, zone } = item;
          const imgSrc = event.posterUrl || (event.order ? `/iw2027-events/${String(event.order).padStart(2, '0')}.webp` : '');
          return (
            <button
              key={event.id}
              type="button"
              className="iw3d-fallback-card"
              style={{ '--zone-color': zone.color }}
              onClick={() => onSelectInstallation(item)}
            >
              {imgSrc && <img src={imgSrc} alt={event.name} className="iw3d-fallback-img" loading="lazy" />}
              <div className="iw3d-fallback-body">
                <div className="iw3d-fallback-cat" style={{ color: zone.color }}>
                  <span className="iw3d-dot" style={{ background: zone.color }} />
                  <span>{zone.label}</span>
                  {event.order && <span style={{ marginLeft: 'auto', color: '#94a3b8' }}>#{String(event.order).padStart(2, '0')}</span>}
                </div>
                <h4>{event.name}</h4>
                <p>{event.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function ExhibitionGallery3D({
  events = [],
  onOpenClassicView,
  onViewFullDetails
}) {
  const [webglOk] = useState(() => detectWebGLSupport());
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [touchFallbackMode, setTouchFallbackMode] = useState(false);

  const [activeZone, setActiveZone] = useState('ALL');
  const [hoveredItem, setHoveredItem] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [depthOffset, setDepthOffset] = useState(0);
  const [scrollNavEnabled, setScrollNavEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const containerRef = useRef(null);
  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const dragDistanceRef = useRef(0);
  const dragAnglesRef = useRef({ yaw: 0, pitch: 0, panX: 0 });
  const pointerParallaxRef = useRef({ x: 0, y: 0 });

  const installations = useMemo(() => computeExhibitionInstallations(events), [events]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => setReducedMotion(mqMotion.matches);
    const onResize = () => setIsMobile(window.innerWidth < 768);
    mqMotion.addEventListener?.('change', onMotion);
    window.addEventListener('resize', onResize);
    return () => {
      mqMotion.removeEventListener?.('change', onMotion);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && selectedItem) {
        setSelectedItem(null);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        setDepthOffset((d) => THREE.MathUtils.clamp(d - 1.5, -18, 6));
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        setDepthOffset((d) => THREE.MathUtils.clamp(d + 1.5, -18, 6));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem]);

  const handleSelectZone = (zoneKey) => {
    setSelectedItem(null);
    setActiveZone(zoneKey);
    setDepthOffset(0);
    dragAnglesRef.current = { yaw: 0, pitch: 0, panX: 0 };
  };

  const handleResetView = () => {
    setSelectedItem(null);
    setActiveZone('ALL');
    setDepthOffset(0);
    dragAnglesRef.current = { yaw: 0, pitch: 0, panX: 0 };
  };

  const handleToggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted browsers
    }
  };

  const handleStagePointerDown = (e) => {
    isDraggingRef.current = true;
    dragDistanceRef.current = 0;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleStagePointerMove = (e) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointerParallaxRef.current = {
        x: THREE.MathUtils.clamp(nx, -1, 1),
        y: THREE.MathUtils.clamp(ny, -1, 1)
      };
    }

    if (!isDraggingRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    dragDistanceRef.current += Math.hypot(dx, dy);
    lastPointerRef.current = { x: e.clientX, y: e.clientY };

    dragAnglesRef.current = {
      yaw: THREE.MathUtils.clamp(dragAnglesRef.current.yaw - dx * 0.0022, -0.68, 0.68),
      pitch: THREE.MathUtils.clamp(dragAnglesRef.current.pitch + dy * 0.0018, -0.26, 0.34),
      panX: THREE.MathUtils.clamp(dragAnglesRef.current.panX - dx * 0.0085, -3.8, 3.8)
    };
  };

  const handleStagePointerUp = () => {
    isDraggingRef.current = false;
  };

  const handleStageWheel = (e) => {
    if (!(scrollNavEnabled || isFullscreen || e.ctrlKey || e.shiftKey)) return;
    e.preventDefault();
    setDepthOffset((d) => THREE.MathUtils.clamp(d + e.deltaY * 0.012, -18, 6));
  };

  const fallbackEl = (
    <FallbackGalleryGrid
      installations={installations}
      activeZone={activeZone}
      onSelectZone={handleSelectZone}
      onSelectInstallation={(item) => setSelectedItem(item)}
    />
  );

  return (
    <section
      ref={containerRef}
      className={`iw3d-gallery-shell ${isFullscreen ? 'fullscreen' : ''}`}
      aria-label="Innovation Week 2027 3D Floating Exhibition Gallery"
    >
      {/* Top Floating Exhibition HUD */}
      <div className="iw3d-hud-top">
        <div className="iw3d-brand-pill">
          <Sparkles size={14} color="#fbbf24" />
          <span>3D FLOATING EXHIBITION</span>
          <span className="iw3d-count-badge">{installations.length} Installations</span>
        </div>

        <div className="iw3d-zone-bar" role="tablist" aria-label="Exhibition Zones">
          <button
            type="button"
            role="tab"
            aria-selected={activeZone === 'ALL'}
            className={`iw3d-zone-pill ${activeZone === 'ALL' ? 'active' : ''}`}
            onClick={() => handleSelectZone('ALL')}
          >
            <Compass size={13} />
            <span>Overview</span>
          </button>
          {ZONE_ORDER.map((zKey) => {
            const z = ZONE_DEFS[zKey];
            const count = installations.filter((i) => i.zoneKey === zKey).length;
            return (
              <button
                key={zKey}
                type="button"
                role="tab"
                aria-selected={activeZone === zKey}
                className={`iw3d-zone-pill ${activeZone === zKey ? 'active' : ''}`}
                style={{ '--zone-color': z.color }}
                onClick={() => handleSelectZone(zKey)}
              >
                <span className="iw3d-dot" style={{ background: z.color }} />
                <span>{z.label}</span>
                <span className="iw3d-zone-cnt">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="iw3d-actions">
          {isMobile && webglOk && (
            <button
              type="button"
              className="iw3d-icon-btn"
              onClick={() => setTouchFallbackMode((v) => !v)}
              title="Toggle Touch Card Mode"
            >
              <Layers size={14} />
              <span>{touchFallbackMode ? '3D' : 'Cards'}</span>
            </button>
          )}
          {!touchFallbackMode && webglOk && (
            <>
              <button
                type="button"
                className={`iw3d-icon-btn ${scrollNavEnabled ? 'active' : ''}`}
                onClick={() => setScrollNavEnabled((v) => !v)}
                title="Toggle mouse-wheel scroll exploration inside the 3D hall"
              >
                <Move size={14} />
                <span>{scrollNavEnabled ? 'Scroll Active' : 'Scroll Hall'}</span>
              </button>
              <button type="button" className="iw3d-icon-btn" onClick={handleResetView} title="Reset Camera">
                <RotateCcw size={14} />
              </button>
              <button type="button" className="iw3d-icon-btn" onClick={handleToggleFullscreen} title="Toggle Fullscreen">
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </>
          )}
          {onOpenClassicView && (
            <button type="button" className="iw3d-icon-btn" onClick={onOpenClassicView} title="Switch to Full Schedule List">
              <List size={14} />
              <span>List View</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 3D WebGL Canvas OR Fallback Touch Gallery */}
      {!webglOk || touchFallbackMode ? (
        fallbackEl
      ) : (
        <div
          className="iw3d-canvas-stage"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerLeave={handleStagePointerUp}
          onWheel={handleStageWheel}
        >
          <GalleryErrorBoundary fallback={fallbackEl}>
            <Canvas
              dpr={isMobile ? [1, 1.35] : [1, 2]}
              camera={{ fov: 46, near: 0.1, far: 140, position: ZONE_DEFS.ALL.camPos }}
              gl={{ antialias: true, powerPreference: 'high-performance' }}
            >
              <color attach="background" args={['#06070c']} />
              <fogExp2 attach="fog" args={['#06070c', 0.023]} />

              <ambientLight intensity={0.48} />
              <hemisphereLight args={['#e2e8f0', '#090b12', 0.65]} />
              <directionalLight position={[6, 14, 10]} intensity={1.1} color="#f8fafc" />

              <MuseumArchitecture />
              <AtmosphericParticles reducedMotion={reducedMotion} />

              {installations.map((item) => (
                <ExhibitionInstallation
                  key={item.event.id}
                  item={item}
                  isHovered={hoveredItem?.event?.id === item.event.id}
                  isSelected={selectedItem?.event?.id === item.event.id}
                  isDimmed={activeZone !== 'ALL' && item.zoneKey !== activeZone}
                  reducedMotion={reducedMotion}
                  dragDistanceRef={dragDistanceRef}
                  onHover={(it) => setHoveredItem(it)}
                  onUnhover={(id) =>
                    setHoveredItem((prev) => (prev?.event?.id === id ? null : prev))
                  }
                  onSelect={(it) => {
                    setActiveZone(it.zoneKey);
                    setSelectedItem(it);
                  }}
                />
              ))}

              <ExhibitionCameraController
                activeZone={activeZone}
                focusedInstallation={selectedItem}
                depthOffset={depthOffset}
                dragAnglesRef={dragAnglesRef}
                pointerParallaxRef={pointerParallaxRef}
                reducedMotion={reducedMotion}
              />
            </Canvas>
          </GalleryErrorBoundary>

          {/* Bottom Floating HUD: Hover Reveal Banner + Depth Scrubber */}
          <div className="iw3d-hud-bottom">
            <div className="iw3d-hover-readout">
              {hoveredItem ? (
                <div className="iw3d-hover-pill" style={{ borderColor: hoveredItem.zone.color }}>
                  <span className="iw3d-dot" style={{ background: hoveredItem.zone.color }} />
                  <strong>{hoveredItem.event.name}</strong>
                  <span className="iw3d-hover-cat">{hoveredItem.zone.label}</span>
                  <span className="iw3d-hover-cta">Click to view details</span>
                </div>
              ) : (
                <div className="iw3d-hint-pill">
                  Drag to explore · Click any installation · Select a pavilion above
                </div>
              )}
            </div>

            <div className="iw3d-depth-control">
              <label htmlFor="iw3d-depth-range">Hall Depth</label>
              <input
                id="iw3d-depth-range"
                type="range"
                min="-24"
                max="6"
                step="0.5"
                value={depthOffset}
                onChange={(e) => setDepthOffset(parseFloat(e.target.value))}
              />
            </div>
          </div>
        </div>
      )}

      {/* Event Details Glass Overlay (Click Outside to Close) */}
      {selectedItem && (
        <div
          className="iw3d-overlay-backdrop"
          onClick={() => setSelectedItem(null)}
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.event.name}
        >
          <div className="iw3d-overlay-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="iw3d-overlay-close"
              onClick={() => setSelectedItem(null)}
              aria-label="Close event overlay"
            >
              <X size={17} />
            </button>

            {(selectedItem.event.posterUrl || selectedItem.event.order) && (
              <div className="iw3d-overlay-media">
                <img
                  src={
                    selectedItem.event.posterUrl ||
                    `/iw2027-events/${String(selectedItem.event.order).padStart(2, '0')}.webp`
                  }
                  alt={selectedItem.event.name}
                />
              </div>
            )}

            <div className="iw3d-overlay-content">
              <div className="iw3d-overlay-badges">
                <span
                  className="iw3d-overlay-cat"
                  style={{
                    color: selectedItem.zone.color,
                    borderColor: `${selectedItem.zone.color}66`,
                    background: `${selectedItem.zone.color}18`
                  }}
                >
                  <span className="iw3d-dot" style={{ background: selectedItem.zone.color }} />
                  {selectedItem.zone.label}
                </span>
                <span className="iw3d-overlay-status">{selectedItem.event.status || 'Upcoming'}</span>
              </div>

              <h3>{selectedItem.event.name}</h3>

              {selectedItem.event.description && (
                <p className="iw3d-overlay-desc">{selectedItem.event.description}</p>
              )}

              {Array.isArray(selectedItem.event.highlights) && selectedItem.event.highlights.length > 0 && (
                <ul className="iw3d-overlay-highlights">
                  {selectedItem.event.highlights.map((h, idx) => (
                    <li key={idx}>{h}</li>
                  ))}
                </ul>
              )}

              <div className="iw3d-overlay-meta">
                <div>
                  <Calendar size={14} color={selectedItem.zone.color} />
                  <span>
                    {selectedItem.event.sessions?.[0]?.date ||
                      selectedItem.event.primaryDate ||
                      '15–19 Mar 2027 · Dates TBA'}
                  </span>
                </div>
                <div>
                  <Clock size={14} color={selectedItem.zone.color} />
                  <span>
                    {selectedItem.event.sessions?.[0]?.startTime &&
                    selectedItem.event.sessions[0].startTime !== 'Dates TBA'
                      ? selectedItem.event.sessions[0].endTime
                        ? `${selectedItem.event.sessions[0].startTime} – ${selectedItem.event.sessions[0].endTime}`
                        : selectedItem.event.sessions[0].startTime
                      : 'Time TBA'}
                  </span>
                </div>
                <div>
                  <MapPin size={14} color={selectedItem.zone.color} />
                  <span>
                    {selectedItem.event.sessions?.[0]?.venue ||
                      selectedItem.event.primaryVenue ||
                      'VIT Vellore'}
                  </span>
                </div>
              </div>

              <div className="iw3d-overlay-actions">
                <button
                  type="button"
                  className="iw3d-btn-secondary"
                  onClick={() => setSelectedItem(null)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="iw3d-btn-primary"
                  style={{ background: selectedItem.zone.color, color: selectedItem.zoneKey === 'Workshops' ? '#0f172a' : '#ffffff' }}
                  onClick={() => {
                    const targetEv = selectedItem.event;
                    setSelectedItem(null);
                    onViewFullDetails?.(targetEv);
                  }}
                >
                  <span>View Event</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
