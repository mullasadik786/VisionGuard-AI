import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';
import { sha256Buffer } from './prng.ts';
import { projectPoint } from './sceneGenerator.ts';
import type { SceneManifest, SceneObject } from './types.ts';

const IMAGES_DIR = path.resolve(process.cwd(), 'data', 'images');

export function ensureImagesDir(): void {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderFloorZone(obj: SceneObject, manifest: SceneManifest): string {
  const { worldPos, worldSize } = obj;
  const hw = worldSize.w / 2;
  const hd = worldSize.d / 2;
  const tl = projectPoint({ x: worldPos.x - hw, y: 0, z: worldPos.z + hd }, manifest.camera);
  const tr = projectPoint({ x: worldPos.x + hw, y: 0, z: worldPos.z + hd }, manifest.camera);
  const br = projectPoint({ x: worldPos.x + hw, y: 0, z: worldPos.z - hd }, manifest.camera);
  const bl = projectPoint({ x: worldPos.x - hw, y: 0, z: worldPos.z - hd }, manifest.camera);
  const pts = `${tl.sx.toFixed(1)},${tl.sy.toFixed(1)} ${tr.sx.toFixed(1)},${tr.sy.toFixed(1)} ${br.sx.toFixed(1)},${br.sy.toFixed(1)} ${bl.sx.toFixed(1)},${bl.sy.toFixed(1)}`;

  if (obj.category === 'restricted_zone') {
    const cx = (tl.sx + tr.sx + br.sx + bl.sx) / 4;
    const cy = (tl.sy + tr.sy + br.sy + bl.sy) / 4;
    return `
      <polygon points="${pts}" fill="rgba(234, 179, 8, 0.22)" stroke="#eab308" stroke-width="4" stroke-dasharray="14 8" />
      <text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" fill="#facc15" font-family="sans-serif" font-size="14" font-weight="700" opacity="0.9">RESTRICTED ZONE A</text>
    `;
  }
  if (obj.category === 'walkway') {
    const cx = (tl.sx + tr.sx + br.sx + bl.sx) / 4;
    const cy = (tl.sy + tr.sy + br.sy + bl.sy) / 4;
    return `
      <polygon points="${pts}" fill="rgba(22, 163, 74, 0.24)" stroke="#22c55e" stroke-width="3" />
      <text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" fill="#dcfce7" font-family="sans-serif" font-size="12" font-weight="700" opacity="0.85">PEDESTRIAN WALKWAY</text>
    `;
  }
  if (obj.category === 'spill') {
    const base = projectPoint(worldPos, manifest.camera);
    const rx = (worldSize.w * base.scale) / 2;
    const ry = (worldSize.d * base.scale) / 4.2;
    const hazardType = String(obj.attributes.hazardType || 'oil');
    const fill = hazardType === 'coolant' ? '#0ea5e9' : hazardType === 'water' ? '#38bdf8' : '#1e1b18';
    return `
      <ellipse cx="${base.sx.toFixed(1)}" cy="${base.sy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}" opacity="0.84" stroke="#94a3b8" stroke-width="1.5" />
      <ellipse cx="${(base.sx - rx * 0.22).toFixed(1)}" cy="${(base.sy - ry * 0.2).toFixed(1)}" rx="${(rx * 0.35).toFixed(1)}" ry="${(ry * 0.28).toFixed(1)}" fill="#ffffff" opacity="0.24" />
    `;
  }
  return '';
}

function renderObjectSvg(obj: SceneObject, manifest: SceneManifest): string {
  if (obj.category === 'restricted_zone' || obj.category === 'walkway' || obj.category === 'spill') {
    return renderFloorZone(obj, manifest);
  }

  const { x, y, w, h } = obj.bbox;
  const shadowOffsetX = Math.sin((manifest.lighting.shadowAngleDeg * Math.PI) / 180) * h * 0.28;
  const shadowSvg = `<ellipse cx="${(x + w / 2 + shadowOffsetX).toFixed(1)}" cy="${(y + h - 2).toFixed(1)}" rx="${(w * 0.56).toFixed(1)}" ry="${Math.max(5, h * 0.08).toFixed(1)}" fill="#020617" opacity="${manifest.lighting.shadowOpacity}" />`;

  switch (obj.category) {
    case 'emergency_exit': {
      return `${shadowSvg}
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#334155" stroke="#0f172a" stroke-width="3" />
        <rect x="${x + w * 0.08}" y="${y + h * 0.06}" width="${w * 0.84}" height="${h * 0.9}" fill="#475569" stroke="#1e293b" stroke-width="2" />
        <rect x="${x + w * 0.14}" y="${y - 24}" width="${w * 0.72}" height="20" rx="2" fill="#15803d" stroke="#dcfce7" stroke-width="1.5" />
        <text x="${x + w / 2}" y="${y - 10}" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="11" font-weight="700">EXIT</text>
        <rect x="${x + w * 0.16}" y="${y + h * 0.48}" width="${w * 0.68}" height="${Math.max(6, h * 0.05)}" rx="2" fill="#dc2626" />
      `;
    }

    case 'storage_rack': {
      const tiers = 3;
      let bars = '';
      for (let t = 0; t < tiers; t++) {
        const ty = y + (h / tiers) * t + 6;
        bars += `<rect x="${x}" y="${ty.toFixed(1)}" width="${w}" height="8" fill="#ea580c" stroke="#9a3412" stroke-width="1" />`;
        bars += `<rect x="${x + w * 0.1}" y="${(ty - h * 0.17).toFixed(1)}" width="${w * 0.34}" height="${(h * 0.17).toFixed(1)}" fill="#a16207" stroke="#713f12" stroke-width="1" />`;
        bars += `<rect x="${x + w * 0.54}" y="${(ty - h * 0.15).toFixed(1)}" width="${w * 0.34}" height="${(h * 0.15).toFixed(1)}" fill="#ca8a04" stroke="#713f12" stroke-width="1" />`;
      }
      return `${shadowSvg}
        <rect x="${x}" y="${y}" width="8" height="${h}" fill="#1d4ed8" />
        <rect x="${x + w - 8}" y="${y}" width="8" height="${h}" fill="#1d4ed8" />
        ${bars}
      `;
    }

    case 'fire_extinguisher': {
      const cx = x + w / 2;
      return `${shadowSvg}
        <rect x="${x + w * 0.2}" y="${y + h * 0.22}" width="${w * 0.6}" height="${h * 0.76}" rx="${w * 0.2}" fill="#dc2626" stroke="#7f1d1d" stroke-width="2" />
        <rect x="${cx - w * 0.14}" y="${y + h * 0.08}" width="${w * 0.28}" height="${h * 0.14}" fill="#1e293b" />
        <path d="M ${cx + w * 0.12} ${y + h * 0.16} Q ${x + w * 0.98} ${y + h * 0.28} ${x + w * 0.85} ${y + h * 0.68}" fill="none" stroke="#0f172a" stroke-width="3" />
        <rect x="${x + w * 0.26}" y="${y + h * 0.38}" width="${w * 0.48}" height="${h * 0.2}" fill="#f8fafc" opacity="0.85" />
      `;
    }

    case 'warning_sign': {
      const cx = x + w / 2;
      const signType = String(obj.attributes.signType || 'ppe_required');
      const label =
        signType === 'forklift_crossing'
          ? 'FL'
          : signType === 'slippery_floor'
            ? 'SLIP'
            : signType === 'high_voltage'
              ? 'HV'
              : 'PPE';
      return `${shadowSvg}
        <rect x="${cx - 3}" y="${y + h * 0.36}" width="6" height="${h * 0.64}" fill="#475569" />
        <rect x="${x + w * 0.15}" y="${y + h * 0.94}" width="${w * 0.7}" height="${h * 0.06}" fill="#334155" />
        <polygon points="${cx},${y} ${x + w},${y + h * 0.38} ${x},${y + h * 0.38}" fill="#facc15" stroke="#1e293b" stroke-width="3" />
        <text x="${cx}" y="${y + h * 0.31}" text-anchor="middle" fill="#0f172a" font-family="sans-serif" font-size="${Math.max(10, Math.round(w * 0.24))}" font-weight="800">${label}</text>
      `;
    }

    case 'forklift': {
      const bodyY = y + h * 0.36;
      const bodyH = h * 0.52;
      const carrying = Boolean(obj.attributes.carryingLoad);
      return `${shadowSvg}
        <!-- Overhead cage -->
        <rect x="${x + w * 0.18}" y="${y + h * 0.06}" width="${w * 0.56}" height="${h * 0.32}" fill="none" stroke="#1e293b" stroke-width="4" />
        <!-- Amber beacon -->
        <circle cx="${x + w * 0.44}" cy="${y + h * 0.04}" r="${Math.max(4, w * 0.045)}" fill="#f59e0b" />
        <!-- Vertical mast -->
        <rect x="${x + w * 0.74}" y="${y + h * 0.02}" width="${w * 0.08}" height="${h * 0.88}" fill="#334155" />
        <!-- Forks -->
        <rect x="${x + w * 0.82}" y="${y + h * 0.82}" width="${w * 0.18}" height="${Math.max(4, h * 0.05)}" fill="#64748b" />
        ${carrying ? `<rect x="${x + w * 0.8}" y="${y + h * 0.54}" width="${w * 0.24}" height="${h * 0.27}" fill="#b45309" stroke="#78350f" stroke-width="2" />` : ''}
        <!-- Main chassis -->
        <rect x="${x + w * 0.08}" y="${bodyY}" width="${w * 0.66}" height="${bodyH}" rx="6" fill="#ea580c" stroke="#7c2d12" stroke-width="2" />
        <rect x="${x + w * 0.04}" y="${bodyY + bodyH * 0.22}" width="${w * 0.18}" height="${bodyH * 0.78}" rx="4" fill="#1e293b" />
        <!-- Wheels -->
        <circle cx="${x + w * 0.2}" cy="${y + h * 0.9}" r="${Math.max(7, w * 0.1)}" fill="#0f172a" stroke="#475569" stroke-width="2" />
        <circle cx="${x + w * 0.65}" cy="${y + h * 0.9}" r="${Math.max(8, w * 0.11)}" fill="#0f172a" stroke="#475569" stroke-width="2" />
        ${obj.visualTag ? `<text x="${x + w * 0.42}" y="${bodyY + bodyH * 0.55}" text-anchor="middle" fill="#ffffff" font-family="monospace" font-size="${Math.max(10, Math.round(w * 0.12))}" font-weight="700">${escapeXml(obj.visualTag)}</text>` : ''}
      `;
    }

    case 'pallet': {
      const stackState = String(obj.attributes.stackState || 'proper');
      const tiltTransform =
        stackState === 'tilted'
          ? `transform="rotate(-7 ${(x + w / 2).toFixed(1)} ${(y + h).toFixed(1)})"`
          : '';
      const overhangOffset = stackState === 'improper_overhang' ? w * 0.22 : 0;
      return `${shadowSvg}
        <g ${tiltTransform}>
          <rect x="${x}" y="${y + h * 0.84}" width="${w}" height="${h * 0.16}" fill="#92400e" stroke="#451a03" stroke-width="1.5" />
          <rect x="${x + w * 0.06}" y="${y + h * 0.42}" width="${w * 0.44}" height="${h * 0.42}" fill="#d97706" stroke="#78350f" stroke-width="1.5" />
          <rect x="${x + w * 0.5}" y="${y + h * 0.42}" width="${w * 0.44}" height="${h * 0.42}" fill="#b45309" stroke="#78350f" stroke-width="1.5" />
          <rect x="${x + w * 0.14 + overhangOffset}" y="${y + h * 0.08}" width="${w * 0.56}" height="${h * 0.34}" fill="#f59e0b" stroke="#78350f" stroke-width="1.5" />
        </g>
      `;
    }

    case 'hard_hat_lookalike': {
      // Yellow plastic paint bucket upside down — visually similar silhouette/color to a helmet
      return `${shadowSvg}
        <path d="M ${x + w * 0.15} ${y + h * 0.25} L ${x + w * 0.85} ${y + h * 0.25} L ${x + w * 0.94} ${y + h} L ${x + w * 0.06} ${y + h} Z" fill="#facc15" stroke="#a16207" stroke-width="2" />
        <ellipse cx="${x + w / 2}" cy="${y + h * 0.25}" rx="${w * 0.36}" ry="${h * 0.14}" fill="#fde047" stroke="#a16207" stroke-width="1.5" />
        <rect x="${x + w * 0.24}" y="${y + h * 0.5}" width="${w * 0.52}" height="${h * 0.22}" fill="#ffffff" opacity="0.85" />
      `;
    }

    case 'crate': {
      return `${shadowSvg}
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#78350f" stroke="#451a03" stroke-width="2" />
        <line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="#92400e" stroke-width="2" />
        <line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="#92400e" stroke-width="2" />
      `;
    }

    case 'worker': {
      const cx = x + w / 2;
      const hasHelmet = Boolean(obj.attributes.hasHelmet);
      const hasVest = Boolean(obj.attributes.hasHiVisJacket);
      const hasGloves = Boolean(obj.attributes.hasGloves);
      const hasBoots = Boolean(obj.attributes.hasSafetyBoots);

      const torsoColor = hasVest ? '#a3e635' : '#334155';
      const torsoStroke = hasVest ? '#4d7c0f' : '#0f172a';
      const handColor = hasGloves ? '#f97316' : '#f1c27d';
      const bootColor = hasBoots ? '#92400e' : '#e2e8f0';

      const headY = y + h * 0.14;
      const headR = Math.max(7, w * 0.18);

      return `${shadowSvg}
        <!-- Legs -->
        <rect x="${cx - w * 0.2}" y="${y + h * 0.56}" width="${w * 0.16}" height="${h * 0.36}" rx="3" fill="#1e3a8a" />
        <rect x="${cx + w * 0.04}" y="${y + h * 0.56}" width="${w * 0.16}" height="${h * 0.36}" rx="3" fill="#1e3a8a" />
        <!-- Footwear -->
        <rect x="${cx - w * 0.23}" y="${y + h * 0.91}" width="${w * 0.21}" height="${h * 0.09}" rx="2" fill="${bootColor}" stroke="#0f172a" stroke-width="1" />
        <rect x="${cx + w * 0.02}" y="${y + h * 0.91}" width="${w * 0.21}" height="${h * 0.09}" rx="2" fill="${bootColor}" stroke="#0f172a" stroke-width="1" />
        <!-- Torso / Jacket -->
        <rect x="${cx - w * 0.28}" y="${y + h * 0.25}" width="${w * 0.56}" height="${h * 0.34}" rx="5" fill="${torsoColor}" stroke="${torsoStroke}" stroke-width="1.5" />
        ${
          hasVest
            ? `<rect x="${cx - w * 0.27}" y="${y + h * 0.38}" width="${w * 0.54}" height="${Math.max(3, h * 0.04)}" fill="#e2e8f0" />
               <rect x="${cx - w * 0.27}" y="${y + h * 0.48}" width="${w * 0.54}" height="${Math.max(3, h * 0.04)}" fill="#e2e8f0" />`
            : ''
        }
        <!-- Arms & Hands -->
        <rect x="${cx - w * 0.42}" y="${y + h * 0.27}" width="${w * 0.13}" height="${h * 0.28}" rx="3" fill="#475569" />
        <rect x="${cx + w * 0.29}" y="${y + h * 0.27}" width="${w * 0.13}" height="${h * 0.28}" rx="3" fill="#475569" />
        <circle cx="${cx - w * 0.36}" cy="${y + h * 0.56}" r="${Math.max(3, w * 0.07)}" fill="${handColor}" />
        <circle cx="${cx + w * 0.36}" cy="${y + h * 0.56}" r="${Math.max(3, w * 0.07)}" fill="${handColor}" />
        <!-- Head -->
        <circle cx="${cx}" cy="${headY}" r="${headR}" fill="#f1c27d" stroke="#78350f" stroke-width="1" />
        ${
          hasHelmet
            ? `<path d="M ${cx - headR * 1.18} ${headY} A ${headR * 1.18} ${headR * 1.12} 0 0 1 ${cx + headR * 1.18} ${headY} Z" fill="#facc15" stroke="#854d0e" stroke-width="1.5" />
               <rect x="${cx - headR * 1.32}" y="${headY - 2}" width="${headR * 2.64}" height="4" rx="2" fill="#eab308" />`
            : `<path d="M ${cx - headR * 0.95} ${headY - headR * 0.15} A ${headR} ${headR * 0.9} 0 0 1 ${cx + headR * 0.95} ${headY - headR * 0.15} Z" fill="#292524" />`
        }
        <!-- Visual worker badge tag rendered directly in scene pixels -->
        ${
          obj.visualTag
            ? `<rect x="${cx - 12}" y="${y + h * 0.28}" width="24" height="14" rx="2" fill="#0f172a" opacity="0.88" />
               <text x="${cx}" y="${y + h * 0.28 + 10.5}" text-anchor="middle" fill="#ffffff" font-family="monospace" font-size="10" font-weight="700">${escapeXml(obj.visualTag)}</text>`
            : ''
        }
      `;
    }

    default:
      return `${shadowSvg}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#64748b" />`;
  }
}

export function buildSceneSvg(manifest: SceneManifest): string {
  const { width, height } = manifest.dimensions;
  const horizonY = Math.round(height * 0.34);

  const wallColor =
    manifest.environmentPreset === 'dim_storage'
      ? '#1e293b'
      : manifest.environmentPreset === 'night_shift_amber'
        ? '#27272a'
        : manifest.environmentPreset === 'high_glare_loading'
          ? '#475569'
          : '#334155';

  const floorTopColor =
    manifest.environmentPreset === 'dim_storage'
      ? '#334155'
      : manifest.environmentPreset === 'night_shift_amber'
        ? '#3f3f46'
        : '#64748b';

  const floorBotColor =
    manifest.environmentPreset === 'dim_storage'
      ? '#1e293b'
      : manifest.environmentPreset === 'night_shift_amber'
        ? '#27272a'
        : '#475569';

  // Perspective floor concrete expansion joints
  let gridLines = '';
  for (let gx = -8; gx <= 8; gx += 2) {
    const far = projectPoint({ x: gx, y: 0, z: 16 }, manifest.camera);
    const near = projectPoint({ x: gx, y: 0, z: 3 }, manifest.camera);
    gridLines += `<line x1="${far.sx.toFixed(1)}" y1="${horizonY}" x2="${near.sx.toFixed(1)}" y2="${height}" stroke="#0f172a" stroke-width="1" opacity="0.22" />`;
  }
  for (let gz = 4; gz <= 15; gz += 2.2) {
    const row = projectPoint({ x: 0, y: 0, z: gz }, manifest.camera);
    gridLines += `<line x1="0" y1="${row.sy.toFixed(1)}" x2="${width}" y2="${row.sy.toFixed(1)}" stroke="#0f172a" stroke-width="1" opacity="0.18" />`;
  }

  // Floor zones first, then standing objects sorted back-to-front (largest z first)
  const floorZones = manifest.objects.filter(
    (o) => o.category === 'restricted_zone' || o.category === 'walkway' || o.category === 'spill',
  );
  const standingObjects = manifest.objects
    .filter(
      (o) => o.category !== 'restricted_zone' && o.category !== 'walkway' && o.category !== 'spill',
    )
    .sort((a, b) => b.worldPos.z - a.worldPos.z);

  const overheadLights = [260, 640, 1020]
    .map(
      (lx) => `
      <rect x="${lx - 48}" y="18" width="96" height="10" rx="3" fill="#f8fafc" />
      <polygon points="${lx - 44},28 ${lx + 44},28 ${lx + 145},${height} ${lx - 145},${height}" fill="url(#lightCone)" opacity="${manifest.lighting.preset === 'night_shift_amber' ? '0.18' : '0.14'}" />
    `,
    )
    .join('');

  const darknessOverlay =
    manifest.lighting.ambientBrightness < 0.75
      ? `<rect x="0" y="0" width="${width}" height="${height}" fill="#020617" opacity="${(1 - manifest.lighting.ambientBrightness) * 0.55}" />`
      : '';

  const glareOverlay =
    manifest.lighting.glareIntensity > 0.2
      ? `<radialGradient id="glare" cx="78%" cy="18%" r="48%"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.52"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/></radialGradient><rect x="0" y="0" width="${width}" height="${height}" fill="url(#glare)" />`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="wallGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f172a" />
        <stop offset="100%" stop-color="${wallColor}" />
      </linearGradient>
      <linearGradient id="floorGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${floorTopColor}" />
        <stop offset="100%" stop-color="${floorBotColor}" />
      </linearGradient>
      <linearGradient id="lightCone" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${manifest.environmentPreset === 'night_shift_amber' ? '#fde047' : '#ffffff'}" stop-opacity="0.8" />
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
      </linearGradient>
    </defs>

    <!-- Back wall & steel columns -->
    <rect x="0" y="0" width="${width}" height="${horizonY}" fill="url(#wallGrad)" />
    <rect x="0" y="${horizonY - 12}" width="${width}" height="12" fill="#eab308" opacity="0.55" />
    <rect x="110" y="0" width="24" height="${horizonY}" fill="#1e293b" />
    <rect x="1146" y="0" width="24" height="${horizonY}" fill="#1e293b" />

    <!-- Perspective warehouse floor -->
    <rect x="0" y="${horizonY}" width="${width}" height="${height - horizonY}" fill="url(#floorGrad)" />
    ${gridLines}

    <!-- Overhead high-bay lighting -->
    ${overheadLights}

    <!-- Floor markings & spills -->
    ${floorZones.map((o) => renderObjectSvg(o, manifest)).join('\n')}

    <!-- Standing objects back-to-front -->
    ${standingObjects.map((o) => renderObjectSvg(o, manifest)).join('\n')}

    ${darknessOverlay}
    ${glareOverlay}
  </svg>`;
}

export function renderAndSaveScenePng(manifest: SceneManifest): {
  filePath: string;
  pngBuffer: Buffer;
  sha256: string;
} {
  ensureImagesDir();
  const svg = buildSceneSvg(manifest);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: manifest.dimensions.width },
  });
  const pngData = resvg.render();
  const pngBuffer = pngData.asPng();
  const safeName = path.basename(`${manifest.sceneId}.png`);
  const filePath = path.resolve(IMAGES_DIR, safeName);
  if (!filePath.startsWith(IMAGES_DIR + path.sep)) {
    throw new Error('Invalid image destination path');
  }
  fs.writeFileSync(filePath, pngBuffer);
  const sha256 = sha256Buffer(pngBuffer);
  manifest.imageSha256 = sha256;
  return { filePath, pngBuffer, sha256 };
}

export function getSafeSceneImagePath(sceneId: string): string | null {
  ensureImagesDir();
  const sanitized = sceneId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sanitized || sanitized !== sceneId) return null;
  const resolved = path.resolve(IMAGES_DIR, `${sanitized}.png`);
  if (!resolved.startsWith(IMAGES_DIR + path.sep)) return null;
  return fs.existsSync(resolved) ? resolved : null;
}
