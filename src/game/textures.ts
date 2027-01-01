import { WORLD_HEIGHT, WORLD_WIDTH } from './data';
import type { MapObstacle, ThemeId } from './types';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const groundCache = new Map<string, HTMLCanvasElement>();

export function getGroundCanvas(theme: ThemeId, variantSeed: number): HTMLCanvasElement {
  const key = `${theme}_${variantSeed % 3}`;
  const existing = groundCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  const themeOffset =
    theme === 'hospital'
      ? 500
      : theme === 'deadcity'
        ? 900
        : theme === 'harbor'
          ? 1400
          : theme === 'bunker'
            ? 1900
            : 0;
  const rand = seeded(1000 + (variantSeed % 3) * 97 + themeOffset);

  if (theme === 'highway') {
    // Dusty dusk shoulders
    ctx.fillStyle = '#3d2f28';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Asphalt highway band covering most of arena
    const roadTop = 120;
    const roadBottom = WORLD_HEIGHT - 120;
    const grad = ctx.createLinearGradient(0, roadTop, 0, roadBottom);
    grad.addColorStop(0, '#2b2529');
    grad.addColorStop(0.5, '#252226');
    grad.addColorStop(1, '#2d2629');
    ctx.fillStyle = grad;
    ctx.fillRect(0, roadTop, WORLD_WIDTH, roadBottom - roadTop);

    // Shoulder dirt pebbles & sand drifts
    for (let i = 0; i < 650; i++) {
      const y = rand() < 0.5 ? rand() * roadTop : roadBottom + rand() * (WORLD_HEIGHT - roadBottom);
      ctx.fillStyle = rand() > 0.5 ? 'rgba(130, 92, 62, 0.28)' : 'rgba(25, 18, 16, 0.35)';
      ctx.fillRect(rand() * WORLD_WIDTH, y, 2 + rand() * 8, 2 + rand() * 5);
    }

    // Road edges (white weathered lines)
    ctx.fillStyle = 'rgba(220, 210, 190, 0.42)';
    ctx.fillRect(0, roadTop + 14, WORLD_WIDTH, 10);
    ctx.fillRect(0, roadBottom - 24, WORLD_WIDTH, 10);

    // Double yellow highway centerline
    const midY = WORLD_HEIGHT / 2;
    ctx.fillStyle = 'rgba(218, 165, 52, 0.65)';
    ctx.fillRect(0, midY - 12, WORLD_WIDTH, 7);
    ctx.fillRect(0, midY + 5, WORLD_WIDTH, 7);

    // Dashed lane dividers
    ctx.fillStyle = 'rgba(210, 200, 180, 0.32)';
    for (let x = 20; x < WORLD_WIDTH; x += 130) {
      ctx.fillRect(x, roadTop + (midY - roadTop) * 0.5, 68, 6);
      ctx.fillRect(x, midY + (roadBottom - midY) * 0.5, 68, 6);
    }

    // Tire skid marks
    ctx.strokeStyle = 'rgba(12, 10, 12, 0.36)';
    ctx.lineWidth = 6;
    for (let i = 0; i < 12; i++) {
      const sx = rand() * WORLD_WIDTH;
      const sy = roadTop + 40 + rand() * (roadBottom - roadTop - 80);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + 80, sy + (rand() - 0.5) * 40, sx + 170, sy + (rand() - 0.5) * 32);
      ctx.stroke();
    }

    // Asphalt grain + cracks
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,235,205,0.035)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(rand() * WORLD_WIDTH, rand() * WORLD_HEIGHT, 2 + rand() * 3, 2 + rand() * 3);
    }
    drawCracks(ctx, rand, 32, 'rgba(8,7,10,0.55)');
  } else if (theme === 'hospital') {
    // Cool slate quarantine concrete tiles
    ctx.fillStyle = '#1b262c';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    const tile = 88;
    for (let y = 0; y < WORLD_HEIGHT; y += tile) {
      for (let x = 0; x < WORLD_WIDTH; x += tile) {
        const shade = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0;
        ctx.fillStyle = shade ? '#1f2d34' : '#1b272e';
        ctx.fillRect(x, y, tile, tile);
        if (rand() > 0.6) {
          ctx.fillStyle = 'rgba(94, 158, 160, 0.05)';
          ctx.fillRect(x + 4, y + 4, tile - 8, tile - 8);
        }
        ctx.strokeStyle = 'rgba(10, 16, 20, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, tile, tile);
      }
    }

    // Emergency cross helipad / triage zone in center
    const cx = WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT / 2;
    ctx.strokeStyle = 'rgba(217, 175, 58, 0.35)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 170, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(180, 52, 52, 0.18)';
    ctx.fillRect(cx - 26, cy - 86, 52, 172);
    ctx.fillRect(cx - 86, cy - 26, 172, 52);

    // Hazard stripe quarantine border inside arena
    ctx.save();
    ctx.strokeStyle = 'rgba(212, 168, 42, 0.25)';
    ctx.lineWidth = 14;
    ctx.setLineDash([28, 22]);
    ctx.strokeRect(72, 72, WORLD_WIDTH - 144, WORLD_HEIGHT - 144);
    ctx.restore();

    // Oil & water puddles reflecting faint teal
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.045)';
      ctx.beginPath();
      ctx.ellipse(
        rand() * WORLD_WIDTH,
        rand() * WORLD_HEIGHT,
        35 + rand() * 55,
        22 + rand() * 34,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    drawCracks(ctx, rand, 28, 'rgba(6,10,14,0.55)');
  } else if (theme === 'harbor') {
    // Cursed Harbor — Stormy dark dockyard concrete & deep sea water edges
    ctx.fillStyle = '#0f1f2b';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Concrete pier slabs
    ctx.fillStyle = '#1d2833';
    ctx.fillRect(36, 36, WORLD_WIDTH - 72, WORLD_HEIGHT - 72);

    const slabW = 110;
    const slabH = 90;
    for (let y = 36; y < WORLD_HEIGHT - 36; y += slabH) {
      for (let x = 36; x < WORLD_WIDTH - 36; x += slabW) {
        const alt = (Math.floor(x / slabW) + Math.floor(y / slabH)) % 2 === 0;
        ctx.fillStyle = alt ? '#212e3b' : '#1a2530';
        ctx.fillRect(x, y, slabW, slabH);
        ctx.strokeStyle = 'rgba(7, 13, 19, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, slabW, slabH);
      }
    }

    // Yellow/white crane rail tracks running horizontally
    for (const ry of [280, WORLD_HEIGHT - 280]) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(36, ry - 9, WORLD_WIDTH - 72, 18);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(36, ry - 4, WORLD_WIDTH - 72, 3);
      ctx.fillRect(36, ry + 2, WORLD_WIDTH - 72, 3);
      ctx.fillStyle = 'rgba(234, 179, 8, 0.25)';
      for (let x = 50; x < WORLD_WIDTH - 60; x += 56) {
        ctx.fillRect(x, ry - 15, 28, 4);
        ctx.fillRect(x, ry + 11, 28, 4);
      }
    }

    // Rainstorm puddles reflecting cold moonlight
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.beginPath();
      ctx.ellipse(
        100 + rand() * (WORLD_WIDTH - 200),
        90 + rand() * (WORLD_HEIGHT - 180),
        42 + rand() * 75,
        24 + rand() * 44,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Mooring bollards along pier edges
    for (let x = 140; x < WORLD_WIDTH - 140; x += 260) {
      for (const by of [62, WORLD_HEIGHT - 62]) {
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(x, by, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(x, by, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawCracks(ctx, rand, 28, 'rgba(6,12,18,0.58)');
  } else if (theme === 'bunker') {
    // Zero Bunker — Heavy subterranean ribbed steel plates & nuclear hazard bay
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    const tile = 96;
    for (let y = 0; y < WORLD_HEIGHT; y += tile) {
      for (let x = 0; x < WORLD_WIDTH; x += tile) {
        const shade = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0;
        ctx.fillStyle = shade ? '#27272a' : '#212124';
        ctx.fillRect(x, y, tile, tile);
        // Subtle steel floor rivets
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x + 8, y + 8, 4, 4);
        ctx.fillRect(x + tile - 12, y + 8, 4, 4);
        ctx.fillRect(x + 8, y + tile - 12, 4, 4);
        ctx.fillRect(x + tile - 12, y + tile - 12, 4, 4);
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, tile, tile);
      }
    }

    // Center reactor glow grate
    const cx = WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT / 2;
    const rg = ctx.createRadialGradient(cx, cy, 24, cx, cy, 230);
    rg.addColorStop(0, 'rgba(245, 158, 11, 0.24)');
    rg.addColorStop(0.55, 'rgba(239, 68, 68, 0.08)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, 230, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(245, 158, 11, 0.48)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 130, 0, Math.PI * 2);
    ctx.stroke();

    // Inner metal cooling grate slats
    ctx.fillStyle = 'rgba(9, 9, 11, 0.55)';
    for (let i = -84; i <= 84; i += 24) {
      ctx.fillRect(cx - 72, cy + i - 4, 144, 8);
    }

    // Diagonal nuclear caution stripes along left/right bulkheads
    ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
    for (let y = 80; y < WORLD_HEIGHT - 80; y += 64) {
      ctx.fillRect(58, y, 16, 30);
      ctx.fillRect(WORLD_WIDTH - 74, y, 16, 30);
    }

    // Scorch marks & dust grain
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = rand() > 0.7 ? 'rgba(251, 191, 36, 0.035)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(rand() * WORLD_WIDTH, rand() * WORLD_HEIGHT, 2 + rand() * 3, 2 + rand() * 3);
    }
    drawCracks(ctx, rand, 24, 'rgba(4,4,6,0.72)');
  } else {
    // Dead City Core — obsidian asphalt under blood moon
    ctx.fillStyle = '#181116';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Cross-intersection streets
    ctx.fillStyle = '#20161c';
    ctx.fillRect(0, WORLD_HEIGHT / 2 - 220, WORLD_WIDTH, 440);
    ctx.fillRect(WORLD_WIDTH / 2 - 260, 0, 520, WORLD_HEIGHT);

    // Sidewalk stone slabs in corners
    ctx.strokeStyle = 'rgba(8, 5, 8, 0.65)';
    ctx.lineWidth = 2;
    const slab = 64;
    for (let y = 0; y < WORLD_HEIGHT; y += slab) {
      for (let x = 0; x < WORLD_WIDTH; x += slab) {
        const onRoad =
          Math.abs(y - WORLD_HEIGHT / 2) < 220 || Math.abs(x - WORLD_WIDTH / 2) < 260;
        if (!onRoad) {
          ctx.fillStyle = rand() > 0.5 ? '#261a20' : '#21151b';
          ctx.fillRect(x, y, slab, slab);
          ctx.strokeRect(x, y, slab, slab);
        }
      }
    }

    // Faded crimson crosswalks
    ctx.fillStyle = 'rgba(215, 165, 140, 0.2)';
    for (let i = -210; i <= 180; i += 48) {
      ctx.fillRect(WORLD_WIDTH / 2 - 330, WORLD_HEIGHT / 2 + i, 56, 26);
      ctx.fillRect(WORLD_WIDTH / 2 + 274, WORLD_HEIGHT / 2 + i, 56, 26);
    }

    // Toxic seepage stains
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = 'rgba(132, 204, 22, 0.05)';
      ctx.beginPath();
      ctx.ellipse(
        180 + rand() * (WORLD_WIDTH - 360),
        160 + rand() * (WORLD_HEIGHT - 320),
        28 + rand() * 48,
        18 + rand() * 32,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Ash & crimson embers speckling
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle =
        rand() > 0.85 ? 'rgba(239, 68, 68, 0.08)' : rand() > 0.5 ? 'rgba(255,220,210,0.03)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(rand() * WORLD_WIDTH, rand() * WORLD_HEIGHT, 2 + rand() * 3, 2 + rand() * 3);
    }
    drawCracks(ctx, rand, 44, 'rgba(6,3,6,0.7)');
  }

  // Border curb walls
  const edge = 36;
  ctx.fillStyle =
    theme === 'highway'
      ? '#52443c'
      : theme === 'hospital'
        ? '#2c3d46'
        : theme === 'harbor'
          ? '#1e3a4c'
          : theme === 'bunker'
            ? '#3f3f46'
            : '#2e1d26';
  ctx.fillRect(0, 0, WORLD_WIDTH, edge);
  ctx.fillRect(0, WORLD_HEIGHT - edge, WORLD_WIDTH, edge);
  ctx.fillRect(0, 0, edge, WORLD_HEIGHT);
  ctx.fillRect(WORLD_WIDTH - edge, 0, edge, WORLD_HEIGHT);

  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 4;
  ctx.strokeRect(edge, edge, WORLD_WIDTH - edge * 2, WORLD_HEIGHT - edge * 2);

  // Hazard markings along arena edge
  ctx.save();
  ctx.fillStyle =
    theme === 'deadcity'
      ? 'rgba(239,68,68,0.45)'
      : theme === 'harbor'
        ? 'rgba(56,189,248,0.42)'
        : theme === 'bunker'
          ? 'rgba(250,204,21,0.48)'
          : 'rgba(245,158,11,0.38)';
  for (let x = 60; x < WORLD_WIDTH - 80; x += 90) {
    ctx.fillRect(x, 12, 34, 12);
    ctx.fillRect(x, WORLD_HEIGHT - 24, 34, 12);
  }
  ctx.restore();

  groundCache.set(key, canvas);
  return canvas;
}

function drawCracks(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  count: number,
  color: string
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let i = 0; i < count; i++) {
    let x = 80 + rand() * (WORLD_WIDTH - 160);
    let y = 80 + rand() * (WORLD_HEIGHT - 160);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 3 + Math.floor(rand() * 4);
    for (let s = 0; s < segs; s++) {
      x += (rand() - 0.5) * 60;
      y += (rand() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

export function generateObstacles(theme: ThemeId, stage: number): MapObstacle[] {
  const obs: MapObstacle[] = [];
  const variant = stage % 3;

  if (theme === 'highway') {
    obs.push(
      { x: 310, y: 240, w: 146, h: 66, kind: 'car', color: '#7c2d12', accent: '#a8a29e' },
      { x: 1290, y: 255, w: 152, h: 68, kind: 'car', color: '#334155', accent: '#94a3b8' },
      { x: 420, y: 760, w: 148, h: 68, kind: 'car', color: '#4d7c0f', accent: '#a3a3a3' },
      { x: 1180, y: 740, w: 162, h: 42, kind: 'barrier', color: '#6b7280', accent: '#f59e0b' },
      { x: 250, y: 515, w: 140, h: 36, kind: 'barrier', color: '#6b7280', accent: '#f59e0b' },
      { x: 1360, y: 510, w: 140, h: 36, kind: 'barrier', color: '#6b7280', accent: '#f59e0b' }
    );
    if (variant !== 0) {
      obs.push({ x: 780, y: 205, w: 170, h: 38, kind: 'barrier', color: '#78716c', accent: '#f59e0b' });
      obs.push({ x: 820, y: 830, w: 150, h: 38, kind: 'barrier', color: '#78716c', accent: '#f59e0b' });
    }
  } else if (theme === 'hospital') {
    obs.push(
      { x: 260, y: 220, w: 186, h: 78, kind: 'ambulance', color: '#d6d3d1', accent: '#ef4444' },
      { x: 1295, y: 755, w: 186, h: 78, kind: 'ambulance', color: '#d6d3d1', accent: '#38bdf8' },
      { x: 1280, y: 225, w: 140, h: 44, kind: 'barrier', color: '#475569', accent: '#eab308' },
      { x: 280, y: 775, w: 145, h: 44, kind: 'barrier', color: '#475569', accent: '#eab308' },
      { x: 760, y: 200, w: 220, h: 42, kind: 'wall', color: '#334155', accent: '#64748b' },
      { x: 760, y: 840, w: 220, h: 42, kind: 'wall', color: '#334155', accent: '#64748b' }
    );
  } else if (theme === 'harbor') {
    // Shipping containers & dock barriers
    obs.push(
      { x: 250, y: 205, w: 205, h: 76, kind: 'wall', color: '#0369a1', accent: '#7dd3fc' },
      { x: 1300, y: 205, w: 205, h: 76, kind: 'wall', color: '#9a3412', accent: '#fdba74' },
      { x: 250, y: 785, w: 205, h: 76, kind: 'wall', color: '#166534', accent: '#86efac' },
      { x: 1300, y: 785, w: 205, h: 76, kind: 'wall', color: '#334155', accent: '#94a3b8' },
      { x: 775, y: 495, w: 210, h: 46, kind: 'barrier', color: '#475569', accent: '#38bdf8' }
    );
  } else if (theme === 'bunker') {
    // Reinforced blast pillars & containment walls
    obs.push(
      { x: 300, y: 225, w: 120, h: 90, kind: 'wall', color: '#3f3f46', accent: '#eab308' },
      { x: 1340, y: 225, w: 120, h: 90, kind: 'wall', color: '#3f3f46', accent: '#eab308' },
      { x: 300, y: 745, w: 120, h: 90, kind: 'wall', color: '#3f3f46', accent: '#ef4444' },
      { x: 1340, y: 745, w: 120, h: 90, kind: 'wall', color: '#3f3f46', accent: '#ef4444' },
      { x: 760, y: 195, w: 240, h: 42, kind: 'barrier', color: '#52525b', accent: '#f59e0b' },
      { x: 760, y: 840, w: 240, h: 42, kind: 'barrier', color: '#52525b', accent: '#f59e0b' }
    );
  } else {
    obs.push(
      { x: 290, y: 245, w: 140, h: 86, kind: 'rubble', color: '#3f2e38', accent: '#ef4444' },
      { x: 1320, y: 240, w: 150, h: 88, kind: 'rubble', color: '#3f2e38', accent: '#ef4444' },
      { x: 300, y: 745, w: 156, h: 86, kind: 'rubble', color: '#3f2e38', accent: '#84cc16' },
      { x: 1310, y: 750, w: 142, h: 84, kind: 'rubble', color: '#3f2e38', accent: '#84cc16' },
      { x: 790, y: 205, w: 170, h: 40, kind: 'barrier', color: '#52424a', accent: '#ef4444' },
      { x: 790, y: 830, w: 170, h: 40, kind: 'barrier', color: '#52424a', accent: '#ef4444' },
      { x: 255, y: 500, w: 44, h: 130, kind: 'wall', color: '#47303c', accent: '#dc2626' },
      { x: 1460, y: 500, w: 44, h: 130, kind: 'wall', color: '#47303c', accent: '#dc2626' }
    );
  }

  return obs;
}
