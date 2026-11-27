import { DeterministicPRNG } from './prng.ts';
import type {
  BoundingBox,
  CameraConfig,
  DifficultyLevel,
  EnvironmentPreset,
  LightingConfig,
  SafetyConditions,
  SceneManifest,
  SceneObject,
  SceneRelationship,
  WorldPosition,
} from './types.ts';

const SCENE_WIDTH = 1280;
const SCENE_HEIGHT = 720;

export interface SceneGenerationOptions {
  seed: string;
  difficulty: DifficultyLevel;
  environmentPreset?: EnvironmentPreset;
  sceneId?: string;
}

export function projectPoint(
  world: WorldPosition,
  camera: CameraConfig,
): { sx: number; sy: number; scale: number } {
  const z = Math.max(2.2, world.z);
  const scale = camera.fovPx / z;
  const relX = world.x - camera.panX + (world.z - 8) * Math.tan((camera.angleDeg * Math.PI) / 180) * 0.45;
  const relY = camera.elevationMeters - world.y;
  const horizonY = SCENE_HEIGHT * 0.34;
  const sx = SCENE_WIDTH / 2 + relX * scale;
  const sy = horizonY + relY * scale;
  return { sx, sy, scale };
}

function projectBoundingBox(
  worldPos: WorldPosition,
  worldSize: { w: number; h: number; d: number },
  camera: CameraConfig,
): BoundingBox {
  const base = projectPoint(worldPos, camera);
  let x: number;
  let y: number;
  let wPx: number;
  let hPx: number;

  if (worldSize.h <= 0.32) {
    // Flat floor surface (spill, walkway, restricted_zone): project depth z +/- d/2
    const farPt = projectPoint({ x: worldPos.x, y: 0, z: worldPos.z + worldSize.d / 2 }, camera);
    const nearPt = projectPoint({ x: worldPos.x, y: 0, z: worldPos.z - worldSize.d / 2 }, camera);
    wPx = Math.max(24, Math.round(worldSize.w * base.scale));
    hPx = Math.max(16, Math.round(Math.abs(nearPt.sy - farPt.sy)));
    x = Math.round(base.sx - wPx / 2);
    y = Math.round(Math.min(farPt.sy, nearPt.sy));
  } else {
    const top = projectPoint(
      { x: worldPos.x, y: worldPos.y + worldSize.h, z: worldPos.z },
      camera,
    );
    wPx = Math.max(16, Math.round(worldSize.w * base.scale));
    hPx = Math.max(16, Math.round(Math.abs(base.sy - top.sy)));
    x = Math.round(base.sx - wPx / 2);
    y = Math.round(top.sy);
  }

  // Clamp within canvas while preserving minimum valid dimensions (> 8px)
  const clampedX = Math.max(2, Math.min(SCENE_WIDTH - 20, x));
  const clampedY = Math.max(2, Math.min(SCENE_HEIGHT - 20, y));
  const clampedW = Math.max(12, Math.min(SCENE_WIDTH - clampedX - 2, wPx - Math.max(0, -x)));
  const clampedH = Math.max(12, Math.min(SCENE_HEIGHT - clampedY - 2, hPx - Math.max(0, -y)));

  return { x: clampedX, y: clampedY, w: clampedW, h: clampedH };
}

function boxIntersectionArea(a: BoundingBox, b: BoundingBox): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

function computeOcclusionAndVisibility(objects: SceneObject[]): void {
  // Floor zones and walkways sit flat on floor and don't occlude standing objects
  const flatFloorCategories = new Set(['restricted_zone', 'walkway', 'spill']);

  // Sort back-to-front by z; standing objects nearer to camera (smaller z) occlude objects behind them (larger z)
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    const area = Math.max(1, obj.bbox.w * obj.bbox.h);
    const occluders: string[] = [];
    let occludedUnionApprox = 0;

    if (!flatFloorCategories.has(obj.category)) {
      for (let j = 0; j < objects.length; j++) {
        if (i === j) continue;
        const other = objects[j];
        if (flatFloorCategories.has(other.category)) continue;
        // Other is strictly in front of obj
        if (other.worldPos.z < obj.worldPos.z - 0.15) {
          const inter = boxIntersectionArea(obj.bbox, other.bbox);
          if (inter > area * 0.04) {
            occluders.push(other.id);
            occludedUnionApprox += inter;
          }
        }
      }
    }

    const occludedFraction = Math.min(0.98, occludedUnionApprox / area);
    obj.occludedBy = occluders;
    obj.visibilityRatio = Number(Math.max(0.02, 1 - occludedFraction).toFixed(3));
    obj.visible = obj.visibilityRatio >= 0.25;
  }
}

function dist2D(a: WorldPosition, b: WorldPosition): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function generateSceneManifest(options: SceneGenerationOptions): SceneManifest {
  const rng = new DeterministicPRNG(`${options.difficulty}:${options.seed}`);
  const sceneId =
    options.sceneId ||
    `scene_${options.difficulty.toLowerCase()}_${options.seed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)}_${Math.floor(rng.next() * 9000 + 1000)}`;

  const preset: EnvironmentPreset =
    options.environmentPreset ||
    (options.difficulty === 'EASY'
      ? 'daylight_bay'
      : options.difficulty === 'MEDIUM'
        ? rng.pick(['daylight_bay', 'high_glare_loading'])
        : options.difficulty === 'HARD'
          ? rng.pick(['dim_storage', 'high_glare_loading', 'night_shift_amber'])
          : rng.pick(['dim_storage', 'night_shift_amber', 'high_glare_loading']));

  const camera: CameraConfig = {
    panX: options.difficulty === 'EASY' ? rng.range(-0.3, 0.3) : rng.range(-1.4, 1.4),
    elevationMeters: options.difficulty === 'EASY' ? 2.8 : rng.range(2.4, 3.6),
    angleDeg: options.difficulty === 'EASY' ? rng.range(-3, 3) : rng.range(-11, 11),
    fovPx: options.difficulty === 'EASY' ? 840 : rng.range(800, 900),
  };

  const lighting: LightingConfig = {
    preset,
    ambientBrightness:
      preset === 'daylight_bay'
        ? 0.94
        : preset === 'high_glare_loading'
          ? 0.88
          : preset === 'dim_storage'
            ? 0.56
            : 0.62,
    shadowAngleDeg: rng.range(-48, 48),
    shadowOpacity: preset === 'dim_storage' ? 0.45 : preset === 'high_glare_loading' ? 0.38 : 0.28,
    glareIntensity: preset === 'high_glare_loading' ? 0.42 : 0.08,
    contrastLevel:
      preset === 'dim_storage' || preset === 'night_shift_amber'
        ? 'low_light'
        : preset === 'high_glare_loading'
          ? 'high_glare'
          : 'normal',
  };

  const objects: SceneObject[] = [];

  // 1. Structural environment fixtures (back wall emergency exit, racks, restricted zone, walkway)
  const exitX = rng.pick([-3.6, 3.8]);
  const exitPos: WorldPosition = { x: exitX, y: 0, z: 14.5 };
  const exitObj: SceneObject = {
    id: 'obj_emergency_exit_1',
    category: 'emergency_exit',
    displayLabel: 'Emergency Exit Door',
    visualTag: 'EXIT',
    worldPos: exitPos,
    worldSize: { w: 1.5, h: 2.35, d: 0.3 },
    orientationDeg: 0,
    bbox: projectBoundingBox(exitPos, { w: 1.5, h: 2.35, d: 0.3 }, camera),
    visibilityRatio: 1,
    visible: true,
    occludedBy: [],
    zoneMembership: [],
    attributes: {
      obstructed: false,
      obstructionIds: [],
    },
  };
  objects.push(exitObj);

  // Storage racks in background/sides
  const rackPositions: WorldPosition[] = [
    { x: -5.4, y: 0, z: 12.2 },
    { x: 5.5, y: 0, z: 12.4 },
  ];
  if (options.difficulty !== 'EASY') {
    rackPositions.push({ x: exitX > 0 ? -5.8 : 5.8, y: 0, z: 8.6 });
  }
  rackPositions.forEach((pos, idx) => {
    objects.push({
      id: `obj_rack_${idx + 1}`,
      category: 'storage_rack',
      displayLabel: `Storage Rack ${idx + 1}`,
      worldPos: pos,
      worldSize: { w: 2.4, h: 3.1, d: 1.1 },
      orientationDeg: 0,
      bbox: projectBoundingBox(pos, { w: 2.4, h: 3.1, d: 1.1 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: [],
      attributes: { tiers: 3 },
    });
  });

  // Marked Restricted Safety Zone on floor
  const zoneX = rng.range(-1.8, 1.8);
  const zoneZ = rng.range(7.2, 9.4);
  const restrictedZone: SceneObject = {
    id: 'obj_restricted_zone_1',
    category: 'restricted_zone',
    displayLabel: 'Restricted Forklift Safety Zone',
    visualTag: 'ZONE A',
    worldPos: { x: zoneX, y: 0, z: zoneZ },
    worldSize: { w: 3.1, h: 0.25, d: 2.4 },
    orientationDeg: 0,
    bbox: projectBoundingBox({ x: zoneX, y: 0, z: zoneZ }, { w: 3.1, h: 0.3, d: 2.4 }, camera),
    visibilityRatio: 1,
    visible: true,
    occludedBy: [],
    zoneMembership: [],
    attributes: { zoneName: 'ZONE A' },
  };
  objects.push(restrictedZone);

  // Designated Pedestrian Walkway
  const walkwayX = exitX < 0 ? -2.4 : 2.4;
  const walkwayPos: WorldPosition = { x: walkwayX, y: 0, z: 10.6 };
  const walkwayObj: SceneObject = {
    id: 'obj_walkway_1',
    category: 'walkway',
    displayLabel: 'Marked Pedestrian Walkway',
    worldPos: walkwayPos,
    worldSize: { w: 1.8, h: 0.18, d: 4.5 },
    orientationDeg: 0,
    bbox: projectBoundingBox(walkwayPos, { w: 1.8, h: 0.22, d: 4.5 }, camera),
    visibilityRatio: 1,
    visible: true,
    occludedBy: [],
    zoneMembership: [],
    attributes: { blocked: false, blockerIds: [] },
  };
  objects.push(walkwayObj);

  // Fire Extinguishers (1-2)
  const extCount = options.difficulty === 'EASY' ? 1 : rng.int(1, 2);
  const extinguisherObjs: SceneObject[] = [];
  for (let i = 0; i < extCount; i++) {
    const exX = i === 0 ? -exitX * 0.72 : rng.range(-4.2, 4.2);
    const exZ = i === 0 ? 13.6 : 11.2;
    const exPos: WorldPosition = { x: exX, y: 0.3, z: exZ };
    const ext: SceneObject = {
      id: `obj_fire_extinguisher_${i + 1}`,
      category: 'fire_extinguisher',
      displayLabel: `Fire Extinguisher ${i + 1}`,
      worldPos: exPos,
      worldSize: { w: 0.42, h: 0.92, d: 0.35 },
      orientationDeg: 0,
      bbox: projectBoundingBox(exPos, { w: 0.42, h: 0.92, d: 0.35 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: [],
      attributes: { obstructed: false, obstructionIds: [] },
    };
    objects.push(ext);
    extinguisherObjs.push(ext);
  }

  // Warning Signs (1-2)
  const signTypes = ['forklift_crossing', 'ppe_required', 'slippery_floor', 'high_voltage'] as const;
  const signCount = options.difficulty === 'EASY' ? 1 : rng.int(1, 2);
  const signObjs: SceneObject[] = [];
  for (let i = 0; i < signCount; i++) {
    const sX = i === 0 ? -2.9 : 3.1;
    const sZ = i === 0 ? 11.8 : 11.4;
    const sPos: WorldPosition = { x: sX, y: 0, z: sZ };
    const sType = rng.pick(signTypes);
    const sign: SceneObject = {
      id: `obj_warning_sign_${i + 1}`,
      category: 'warning_sign',
      displayLabel: `Warning Sign (${sType.replace(/_/g, ' ')})`,
      worldPos: sPos,
      worldSize: { w: 0.68, h: 1.55, d: 0.25 },
      orientationDeg: 0,
      bbox: projectBoundingBox(sPos, { w: 0.68, h: 1.55, d: 0.25 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: [],
      attributes: { signType: sType },
    };
    objects.push(sign);
    signObjs.push(sign);
  }

  // Workers with deterministic non-overlapping floor slots
  const workerCount =
    options.difficulty === 'EASY'
      ? rng.int(1, 2)
      : options.difficulty === 'MEDIUM'
        ? rng.int(2, 3)
        : options.difficulty === 'HARD'
          ? rng.int(3, 4)
          : rng.int(4, 5);

  const workerSlots: WorldPosition[] = rng.shuffle([
    { x: -3.2, y: 0, z: 5.6 },
    { x: -0.9, y: 0, z: 6.2 },
    { x: 1.5, y: 0, z: 5.5 },
    { x: 3.4, y: 0, z: 6.9 },
    { x: -2.0, y: 0, z: 8.8 },
    { x: 2.3, y: 0, z: 9.2 },
  ]);

  const workerObjs: SceneObject[] = [];
  for (let i = 0; i < workerCount; i++) {
    const slot = workerSlots[i];
    const wPos: WorldPosition = {
      x: slot.x + rng.range(-0.25, 0.25),
      y: 0,
      z: slot.z + rng.range(-0.25, 0.25),
    };
    const hasHelmet = options.difficulty === 'EASY' ? rng.chance(0.85) : rng.chance(0.62);
    const hasHiVisJacket = options.difficulty === 'EASY' ? rng.chance(0.9) : rng.chance(0.68);
    const hasGloves = rng.chance(0.65);
    const hasSafetyBoots = rng.chance(0.82);

    const missingPpe: string[] = [];
    if (!hasHelmet) missingPpe.push('Safety helmet');
    if (!hasHiVisJacket) missingPpe.push('High-visibility jacket');
    if (!hasGloves) missingPpe.push('Safety gloves');
    if (!hasSafetyBoots) missingPpe.push('Protective footwear');

    const inRestricted =
      Math.abs(wPos.x - zoneX) < 1.35 && Math.abs(wPos.z - zoneZ) < 1.1;

    const worker: SceneObject = {
      id: `obj_worker_${i + 1}`,
      category: 'worker',
      displayLabel: `Worker ${i + 1}`,
      visualTag: `W${i + 1}`,
      worldPos: wPos,
      worldSize: { w: 0.78, h: 1.78, d: 0.45 },
      orientationDeg: rng.pick([-20, 0, 20]),
      bbox: projectBoundingBox(wPos, { w: 0.78, h: 1.78, d: 0.45 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: inRestricted ? ['obj_restricted_zone_1'] : [],
      attributes: {
        workerNumber: i + 1,
        hasHelmet,
        hasHiVisJacket,
        hasGloves,
        hasSafetyBoots,
        missingPpe,
        compliant: hasHelmet && hasHiVisJacket && hasSafetyBoots,
      },
    };
    objects.push(worker);
    workerObjs.push(worker);
  }

  // Forklifts (0-1 in EASY, 1-2 in MEDIUM..EXPERT)
  const forkliftCount =
    options.difficulty === 'EASY' ? (rng.chance(0.7) ? 1 : 0) : rng.int(1, 2);
  const forkliftSlots: WorldPosition[] = rng.shuffle([
    { x: -1.6, y: 0, z: 7.4 },
    { x: 2.1, y: 0, z: 7.8 },
    { x: 0.3, y: 0, z: 10.1 },
  ]);
  const forkliftObjs: SceneObject[] = [];
  for (let i = 0; i < forkliftCount; i++) {
    const fPos = { ...forkliftSlots[i] };
    // Ensure forklift doesn't completely swallow a worker at identical coordinates
    for (const w of workerObjs) {
      if (dist2D(fPos, w.worldPos) < 1.25) {
        fPos.x += fPos.x > 0 ? 0.9 : -0.9;
      }
    }
    const inRestricted =
      Math.abs(fPos.x - zoneX) < 1.5 && Math.abs(fPos.z - zoneZ) < 1.2;
    const fl: SceneObject = {
      id: `obj_forklift_${i + 1}`,
      category: 'forklift',
      displayLabel: `Forklift ${i + 1}`,
      visualTag: `FL-${i + 1}`,
      worldPos: fPos,
      worldSize: { w: 1.65, h: 2.05, d: 1.8 },
      orientationDeg: rng.pick([-1, 1]) * 15,
      bbox: projectBoundingBox(fPos, { w: 1.65, h: 2.05, d: 1.8 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: inRestricted ? ['obj_restricted_zone_1'] : [],
      attributes: {
        carryingLoad: rng.chance(0.55),
        beaconActive: true,
      },
    };
    objects.push(fl);
    forkliftObjs.push(fl);
  }

  // Pallets & Crates (including hazards: exit obstruction, walkway blockage, improper stacking, zone entry)
  const palletCount =
    options.difficulty === 'EASY'
      ? rng.int(1, 2)
      : options.difficulty === 'MEDIUM'
        ? rng.int(2, 3)
        : rng.int(3, 5);

  const palletObjs: SceneObject[] = [];
  const obstructExit = options.difficulty !== 'EASY' && rng.chance(0.55);
  const blockWalkway = options.difficulty !== 'EASY' && rng.chance(0.55);
  const obstructExtinguisher =
    (options.difficulty === 'HARD' || options.difficulty === 'EXPERT') && rng.chance(0.5);

  for (let i = 0; i < palletCount; i++) {
    let pPos: WorldPosition;
    let stackState: 'proper' | 'improper_overhang' | 'tilted' = 'proper';

    if (i === 0 && obstructExit) {
      pPos = { x: exitX + rng.range(-0.2, 0.2), y: 0, z: 12.8 };
      exitObj.attributes.obstructed = true;
      (exitObj.attributes.obstructionIds as string[]).push(`obj_pallet_${i + 1}`);
    } else if (i === 1 && blockWalkway) {
      pPos = { x: walkwayX + rng.range(-0.2, 0.2), y: 0, z: 9.8 };
      walkwayObj.attributes.blocked = true;
      (walkwayObj.attributes.blockerIds as string[]).push(`obj_pallet_${i + 1}`);
    } else if (i === 2 && obstructExtinguisher && extinguisherObjs[0]) {
      pPos = {
        x: extinguisherObjs[0].worldPos.x + 0.15,
        y: 0,
        z: extinguisherObjs[0].worldPos.z - 1.15,
      };
      extinguisherObjs[0].attributes.obstructed = true;
      (extinguisherObjs[0].attributes.obstructionIds as string[]).push(`obj_pallet_${i + 1}`);
    } else if (i === palletCount - 1 && options.difficulty !== 'EASY' && rng.chance(0.6)) {
      // Place pallet explicitly inside restricted zone
      pPos = { x: zoneX + rng.range(-0.35, 0.35), y: 0, z: zoneZ + rng.range(-0.25, 0.25) };
    } else {
      const side = i % 2 === 0 ? -1 : 1;
      pPos = {
        x: side * rng.range(2.6, 4.6),
        y: 0,
        z: rng.range(6.4, 11.4),
      };
    }

    if (options.difficulty !== 'EASY' && rng.chance(0.45)) {
      stackState = rng.pick(['improper_overhang', 'tilted']);
    }

    const inZone = Math.abs(pPos.x - zoneX) < 1.35 && Math.abs(pPos.z - zoneZ) < 1.1;
    const pallet: SceneObject = {
      id: `obj_pallet_${i + 1}`,
      category: 'pallet',
      displayLabel: `Stacked Pallet ${i + 1}`,
      visualTag: `P${i + 1}`,
      worldPos: pPos,
      worldSize: { w: 1.25, h: 1.18, d: 1.1 },
      orientationDeg: stackState === 'tilted' ? 8 : 0,
      bbox: projectBoundingBox(pPos, { w: 1.25, h: 1.18, d: 1.1 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: inZone ? ['obj_restricted_zone_1'] : [],
      attributes: {
        stackState,
        improperlyStored: stackState !== 'proper',
      },
    };
    objects.push(pallet);
    palletObjs.push(pallet);
  }

  // Standalone safety helmets & lookalike objects (in MEDIUM/HARD/EXPERT)
  if (options.difficulty !== 'EASY' && rng.chance(0.7)) {
    const lookalikeCount = options.difficulty === 'EXPERT' ? 2 : 1;
    for (let i = 0; i < lookalikeCount; i++) {
      const lPos: WorldPosition = {
        x: rng.range(-3.8, 3.8),
        y: 0,
        z: rng.range(4.8, 8.6),
      };
      objects.push({
        id: `obj_lookalike_${i + 1}`,
        category: 'hard_hat_lookalike',
        displayLabel: 'Yellow Paint Bucket (Helmet Lookalike)',
        worldPos: lPos,
        worldSize: { w: 0.44, h: 0.48, d: 0.44 },
        orientationDeg: 0,
        bbox: projectBoundingBox(lPos, { w: 0.44, h: 0.48, d: 0.44 }, camera),
        visibilityRatio: 1,
        visible: true,
        occludedBy: [],
        zoneMembership: [],
        attributes: { isSafetyEquipment: false, color: 'yellow' },
      });
    }
  }

  // Spills (0 in EASY usually, 1-2 in MEDIUM..EXPERT)
  const spillCount =
    options.difficulty === 'EASY'
      ? 0
      : options.difficulty === 'MEDIUM'
        ? (rng.chance(0.55) ? 1 : 0)
        : rng.int(1, 2);

  for (let i = 0; i < spillCount; i++) {
    const spPos: WorldPosition = {
      x: rng.range(-2.6, 2.6),
      y: 0,
      z: rng.range(4.6, 8.8),
    };
    objects.push({
      id: `obj_spill_${i + 1}`,
      category: 'spill',
      displayLabel: `Floor Liquid Spill ${i + 1}`,
      worldPos: spPos,
      worldSize: { w: 1.45, h: 0.16, d: 1.1 },
      orientationDeg: 0,
      bbox: projectBoundingBox(spPos, { w: 1.45, h: 0.16, d: 1.1 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: [],
      attributes: { hazardType: rng.pick(['oil', 'coolant', 'water']) },
    });
  }

  // Intentionally place an occluded crate behind a forklift or pallet in HARD / EXPERT
  // so the validator and occlusion/uncertainty rules have real hidden/occluded ground truth!
  if ((options.difficulty === 'HARD' || options.difficulty === 'EXPERT') && forkliftObjs[0]) {
    const fl = forkliftObjs[0];
    const hiddenPos: WorldPosition = {
      x: fl.worldPos.x,
      y: 0,
      z: fl.worldPos.z + 1.45,
    };
    objects.push({
      id: 'obj_crate_occluded_1',
      category: 'crate',
      displayLabel: 'Small Tool Crate',
      worldPos: hiddenPos,
      worldSize: { w: 0.62, h: 0.58, d: 0.6 },
      orientationDeg: 0,
      bbox: projectBoundingBox(hiddenPos, { w: 0.62, h: 0.58, d: 0.6 }, camera),
      visibilityRatio: 1,
      visible: true,
      occludedBy: [],
      zoneMembership: [],
      attributes: { intentionallyOccludedTest: true },
    });
  }

  // Compute true geometric occlusion ratios
  computeOcclusionAndVisibility(objects);

  // Build deterministic spatial & safety relationships
  const relationships: SceneRelationship[] = [];

  if (exitObj.attributes.obstructed) {
    for (const obsId of exitObj.attributes.obstructionIds as string[]) {
      relationships.push({
        type: 'obstructs',
        subjectId: obsId,
        targetId: exitObj.id,
        description: `${obsId} blocks access to ${exitObj.id}`,
      });
    }
  }

  for (const ext of extinguisherObjs) {
    if (ext.attributes.obstructed) {
      for (const obsId of ext.attributes.obstructionIds as string[]) {
        relationships.push({
          type: 'obstructs',
          subjectId: obsId,
          targetId: ext.id,
          description: `${obsId} obstructs ${ext.id}`,
        });
      }
    }
  }

  for (const obj of objects) {
    if (obj.zoneMembership.includes('obj_restricted_zone_1') && obj.visible) {
      relationships.push({
        type: 'inside_zone',
        subjectId: obj.id,
        targetId: 'obj_restricted_zone_1',
        description: `${obj.displayLabel} is inside Restricted Zone A`,
      });
    }
  }

  let unsafeForkliftProximity = false;
  if (forkliftObjs.length > 0 && workerObjs.length > 0) {
    const fl = forkliftObjs[0];
    const visibleWorkers = workerObjs.filter((w) => w.visible);
    if (visibleWorkers.length > 0) {
      const sorted = [...visibleWorkers].sort(
        (a, b) => dist2D(a.worldPos, fl.worldPos) - dist2D(b.worldPos, fl.worldPos),
      );
      const nearest = sorted[0];
      const d = Number(dist2D(nearest.worldPos, fl.worldPos).toFixed(2));
      if (d < 2.2) unsafeForkliftProximity = true;
      relationships.push({
        type: 'nearest_worker_to_forklift',
        subjectId: nearest.id,
        targetId: fl.id,
        distanceMeters: d,
        description: `${nearest.displayLabel} is closest to ${fl.displayLabel} (${d}m)`,
      });
    }
  }

  // Front/behind relationships between forklift and pallets
  if (forkliftObjs.length > 0 && palletObjs.length > 0) {
    const fl = forkliftObjs[0];
    const p = palletObjs[0];
    if (fl.visible && p.visible) {
      const isInFront = fl.worldPos.z < p.worldPos.z;
      relationships.push({
        type: isInFront ? 'in_front_of' : 'behind',
        subjectId: fl.id,
        targetId: p.id,
        description: `${fl.displayLabel} is ${isInFront ? 'in front of' : 'behind'} ${p.displayLabel}`,
      });
    }
  }

  const safetyConditions: SafetyConditions = {
    emergencyExitObstructed: Boolean(exitObj.attributes.obstructed),
    fireExtinguisherObstructed: extinguisherObjs.some((e) => Boolean(e.attributes.obstructed)),
    walkwayBlocked: Boolean(walkwayObj.attributes.blocked),
    activeSpillsCount: objects.filter((o) => o.category === 'spill' && o.visible).length,
    improperlyStoredCount: palletObjs.filter((p) => Boolean(p.attributes.improperlyStored) && p.visible).length,
    ppeViolationsCount: workerObjs.filter((w) => w.visible && !w.attributes.compliant).length,
    unsafeForkliftProximity,
    overallCompliant: false,
  };
  safetyConditions.overallCompliant =
    !safetyConditions.emergencyExitObstructed &&
    !safetyConditions.fireExtinguisherObstructed &&
    !safetyConditions.walkwayBlocked &&
    safetyConditions.activeSpillsCount === 0 &&
    safetyConditions.improperlyStoredCount === 0 &&
    safetyConditions.ppeViolationsCount === 0 &&
    !safetyConditions.unsafeForkliftProximity;

  return {
    sceneId,
    seed: options.seed,
    difficulty: options.difficulty,
    environmentPreset: preset,
    dimensions: { width: SCENE_WIDTH, height: SCENE_HEIGHT },
    camera,
    lighting,
    objects,
    relationships,
    safetyConditions,
    rendererConfig: {
      engine: 'procedural-2.5d-resvg',
      version: '1.0.0',
      resolution: `${SCENE_WIDTH}x${SCENE_HEIGHT}`,
    },
    imagePath: `/data/images/${sceneId}.png`,
    imageSha256: '',
    createdAt: new Date().toISOString(),
  };
}
