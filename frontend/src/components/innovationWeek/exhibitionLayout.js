/**
 * Spatial Exhibition Layout & Category Zone Engine for Innovation Week 2027 3D Gallery
 * Arranges dynamic events across four color-coded exhibition pavilions in architectural Z-depth
 * (staggered promenade & layered heights — no flat card grid and no orbital ring).
 */

export const ZONE_DEFS = {
  ALL: {
    key: 'ALL',
    label: 'Full Hall',
    subtitle: 'All 4 Pavilions',
    color: '#94a3b8',
    emissive: '#64748b',
    camPos: [0, 3.8, 14.5],
    lookAt: [0, 1.4, -12.5]
  },
  Competitions: {
    key: 'Competitions',
    label: 'Competitions',
    subtitle: 'West Front Pavilion',
    color: '#ff5b2e',
    emissive: '#ff7849',
    camPos: [-2.8, 2.55, 6.2],
    lookAt: [-6.4, 1.5, -5.8],
    anchor: [-6.2, 0, -5.5]
  },
  Workshops: {
    key: 'Workshops',
    label: 'Workshops',
    subtitle: 'East Front Lab',
    color: '#fbbf24',
    emissive: '#f59e0b',
    camPos: [2.8, 2.65, 6.2],
    lookAt: [6.4, 1.55, -7.2],
    anchor: [6.2, 0, -6.8]
  },
  'Startups & ideas': {
    key: 'Startups & ideas',
    label: 'Startups & Ideas',
    subtitle: 'West Deep Venture Wing',
    color: '#8b5cf6',
    emissive: '#a78bfa',
    camPos: [-3.0, 2.75, -10.5],
    lookAt: [-6.4, 1.6, -22.8],
    anchor: [-6.2, 0, -22.5]
  },
  'Talks & showcases': {
    key: 'Talks & showcases',
    label: 'Talks & Showcases',
    subtitle: 'East Deep Keynote Stage',
    color: '#14b8a6',
    emissive: '#2dd4bf',
    camPos: [3.0, 2.75, -14.0],
    lookAt: [6.2, 1.6, -26.5],
    anchor: [6.0, 0, -26.0]
  }
};

export const ZONE_ORDER = [
  'Competitions',
  'Workshops',
  'Startups & ideas',
  'Talks & showcases'
];

export function normalizeZoneKey(category) {
  const c = String(category || '').trim().toLowerCase();
  if (c.includes('competition')) return 'Competitions';
  if (c.includes('workshop')) return 'Workshops';
  if (c.includes('startup') || c.includes('idea')) return 'Startups & ideas';
  if (c.includes('talk') || c.includes('showcase')) return 'Talks & showcases';
  return 'Competitions';
}

export function getZoneDef(categoryOrKey) {
  if (categoryOrKey === 'ALL') return ZONE_DEFS.ALL;
  const key = normalizeZoneKey(categoryOrKey);
  return ZONE_DEFS[key] || ZONE_DEFS.Competitions;
}

/**
 * Picks a distinct sculptural archetype index (0..7) so neighboring installations look visually varied.
 */
function pickSculptureArchetype(event, zoneIdx, globalIdx) {
  const name = String(event?.name || '').toLowerCase();
  if (name.includes('drone')) return 3; // quad-rotor frame
  if (name.includes('3d')) return 4; // nested wireframe matrix cube
  if (name.includes('hack') || name.includes('prompt')) return 0; // faceted crystal octahedron + halo
  if (name.includes('ctf') || name.includes('capture') || name.includes('bug')) return 5; // shielded prism core
  if (name.includes('automate') || name.includes('ar/vr')) return 1; // braided torus-knot neural loop
  if (name.includes('talk') || name.includes('spotlight') || name.includes('fireside')) return 6; // acoustic tower & ring
  if (name.includes('expo') || name.includes('bmc') || name.includes('brand') || name.includes('conglomerate')) return 7; // stepped venture spires
  return (zoneIdx + globalIdx) % 8;
}

/**
 * Computes spatial 3D museum positions dynamically for any list of non-archived events.
 * Supports 24 seeded events cleanly AND scales smoothly if admins add/edit/archive events.
 */
export function computeExhibitionInstallations(events = []) {
  const visibleEvents = (Array.isArray(events) ? events : []).filter((e) => !e?.archived);
  const grouped = new Map(ZONE_ORDER.map((z) => [z, []]));

  visibleEvents.forEach((ev) => {
    const zKey = normalizeZoneKey(ev.category);
    if (!grouped.has(zKey)) grouped.set(zKey, []);
    grouped.get(zKey).push(ev);
  });

  const installations = [];
  let globalCounter = 0;

  // Track the furthest Z reached by front pavilions per side so deep wings never collide
  const frontEndZ = { left: -12.0, right: -12.0 };
  const bayStep = 4.95;

  for (const zKey of ZONE_ORDER) {
    const list = grouped.get(zKey) || [];
    const zone = ZONE_DEFS[zKey];
    const isLeftSide = zKey === 'Competitions' || zKey === 'Startups & ideas';
    const isDeepWing = zKey === 'Startups & ideas' || zKey === 'Talks & showcases';

    const baseX = isLeftSide ? -4.1 : 4.1;
    const xSign = isLeftSide ? -1 : 1;
    const startZ = isDeepWing
      ? Math.min(isLeftSide ? -18.2 : -22.8, (isLeftSide ? frontEndZ.left : frontEndZ.right) - 5.6)
      : -0.8;

    let minZoneZ = startZ;

    list.forEach((ev, idxInZone) => {
      // Staggered museum bays (2 columns alternating depth + layered vertical float)
      const bayDepthIdx = Math.floor(idxInZone / 2);
      const laneIdx = idxInZone % 2;

      const x = baseX + xSign * (laneIdx === 0 ? 0.5 : 4.55) + (bayDepthIdx % 2 === 1 ? xSign * 0.4 : 0);
      const z = startZ - bayDepthIdx * bayStep - (laneIdx === 1 ? 2.15 : 0);
      const y = 1.15 + ((idxInZone + (isDeepWing ? 1 : 0)) % 3) * 0.6;
      if (z < minZoneZ) minZoneZ = z;

      // Subtle inward Museum focus yaw facing slightly toward the center corridor
      const yaw = isLeftSide ? 0.32 - laneIdx * 0.08 : -0.32 + laneIdx * 0.08;

      installations.push({
        event: ev,
        zone,
        zoneKey: zKey,
        indexInZone: idxInZone,
        globalIndex: globalCounter++,
        position: [x, y, z],
        rotation: [0, yaw, 0],
        archetype: pickSculptureArchetype(ev, idxInZone, globalCounter),
        floatSpeed: 0.72 + ((idxInZone * 19 + globalCounter * 7) % 10) * 0.045,
        floatPhase: ((idxInZone * 1.37 + globalCounter * 0.61) % (Math.PI * 2))
      });
    });

    if (!isDeepWing) {
      if (isLeftSide) frontEndZ.left = minZoneZ;
      else frontEndZ.right = minZoneZ;
    }
  }

  return installations;
}
