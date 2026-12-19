import { MechanicalParams } from '../types';
import { SimulationState } from './cncSimulation';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface IsometricCamera {
  originX: number;
  originY: number;
  scale: number;
}

/**
 * Projects a 3D machine coordinate (mm, Z-up) onto 2D canvas pixels using
 * an isometric view matching the reference CNC photo:
 *   +X goes toward front-right (moving top carriage on Y bridge)
 *   +Y goes toward back-right  (fixed bottom rails on base plate)
 *   +Z goes straight up
 * Closest corner to viewer is (+X, -Y); farthest corner is (-X, +Y).
 */
export function projectIso(p: Vec3, cam: IsometricCamera): Point2D {
  const cosX = 0.84;
  const sinX = 0.44;
  const cosY = 0.86;
  const sinY = 0.40;

  const sx = p.x * cosX + p.y * cosY;
  const sy = p.x * sinX - p.y * sinY - p.z * 0.98;

  return {
    x: cam.originX + sx * cam.scale,
    y: cam.originY + sy * cam.scale,
  };
}

/**
 * Returns clamped visual mm coordinates so amplified preview never visually
 * disconnects the carriage off the rails while leaving DRO readouts exact.
 */
export function getVisualDisplacement(
  xMm: number,
  yMm: number,
  visualZoom: number,
  maxTravelMm = 54
): { vx: number; vy: number } {
  const clamp = (v: number) => Math.max(-maxTravelMm, Math.min(maxTravelMm, v));
  return {
    vx: clamp(xMm * visualZoom),
    vy: clamp(yMm * visualZoom),
  };
}

interface BoxColors {
  top: string;
  left: string; // -Y face (front-left)
  right: string; // +X face (front-right)
  stroke?: string;
}

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  cam: IsometricCamera,
  x0: number,
  y0: number,
  z0: number,
  dx: number,
  dy: number,
  dz: number,
  colors: BoxColors
) {
  const x1 = x0 + dx;
  const y1 = y0 + dy;
  const z1 = z0 + dz;

  const p000 = projectIso({ x: x0, y: y0, z: z0 }, cam);
  const p100 = projectIso({ x: x1, y: y0, z: z0 }, cam);
  const p110 = projectIso({ x: x1, y: y1, z: z0 }, cam);

  const p001 = projectIso({ x: x0, y: y0, z: z1 }, cam);
  const p101 = projectIso({ x: x1, y: y0, z: z1 }, cam);
  const p111 = projectIso({ x: x1, y: y1, z: z1 }, cam);
  const p011 = projectIso({ x: x0, y: y1, z: z1 }, cam);

  ctx.lineWidth = 0.9;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = colors.stroke ?? 'rgba(15, 23, 42, 0.55)';

  const drawFace = (pts: Point2D[], fill: string) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
  };

  // Visible vertical faces for viewer at (+X, -Y, +Z)
  drawFace([p000, p100, p101, p001], colors.left); // -Y
  drawFace([p100, p110, p111, p101], colors.right); // +X
  drawFace([p001, p101, p111, p011], colors.top); // +Z
}

function drawAluminumPlate(
  ctx: CanvasRenderingContext2D,
  cam: IsometricCamera,
  x0: number,
  y0: number,
  z0: number,
  dx: number,
  dy: number,
  dz: number,
  highlightEdgeColor?: string,
  tone: 'base' | 'mid' | 'top' = 'top'
) {
  const x1 = x0 + dx;
  const y1 = y0 + dy;
  const z1 = z0 + dz;

  const p000 = projectIso({ x: x0, y: y0, z: z0 }, cam);
  const p100 = projectIso({ x: x1, y: y0, z: z0 }, cam);
  const p110 = projectIso({ x: x1, y: y1, z: z0 }, cam);

  const p001 = projectIso({ x: x0, y: y0, z: z1 }, cam);
  const p101 = projectIso({ x: x1, y: y0, z: z1 }, cam);
  const p111 = projectIso({ x: x1, y: y1, z: z1 }, cam);
  const p011 = projectIso({ x: x0, y: y1, z: z1 }, cam);

  const sidePalette =
    tone === 'base'
      ? { left: '#8591a0', right: '#5b6675' }
      : tone === 'mid'
      ? { left: '#9faab8', right: '#6f7b8b' }
      : { left: '#b6c1ce', right: '#808d9c' };

  const topGrad = ctx.createLinearGradient(p001.x, p001.y, p111.x, p111.y);
  if (tone === 'base') {
    topGrad.addColorStop(0, '#c8d0da');
    topGrad.addColorStop(0.55, '#aeb8c5');
    topGrad.addColorStop(1, '#94a0b0');
  } else if (tone === 'mid') {
    topGrad.addColorStop(0, '#d8dfe7');
    topGrad.addColorStop(0.5, '#bcc6d2');
    topGrad.addColorStop(1, '#a2adb9');
  } else {
    topGrad.addColorStop(0, '#f1f5f9');
    topGrad.addColorStop(0.45, '#d7dfe8');
    topGrad.addColorStop(1, '#b6c2cf');
  }

  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';

  ctx.beginPath();
  ctx.moveTo(p000.x, p000.y);
  ctx.lineTo(p100.x, p100.y);
  ctx.lineTo(p101.x, p101.y);
  ctx.lineTo(p001.x, p001.y);
  ctx.closePath();
  ctx.fillStyle = sidePalette.left;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p100.x, p100.y);
  ctx.lineTo(p110.x, p110.y);
  ctx.lineTo(p111.x, p111.y);
  ctx.lineTo(p101.x, p101.y);
  ctx.closePath();
  ctx.fillStyle = sidePalette.right;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(p001.x, p001.y);
  ctx.lineTo(p101.x, p101.y);
  ctx.lineTo(p111.x, p111.y);
  ctx.lineTo(p011.x, p011.y);
  ctx.closePath();
  ctx.fillStyle = topGrad;
  ctx.fill();

  if (highlightEdgeColor) {
    ctx.strokeStyle = highlightEdgeColor;
    ctx.lineWidth = 1.6;
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.85;
  }
  ctx.stroke();
}

function drawBallscrew(
  ctx: CanvasRenderingContext2D,
  cam: IsometricCamera,
  axis: 'x' | 'y',
  fixedCoord: number,
  zCenter: number,
  startPos: number,
  endPos: number,
  radiusMm: number,
  angleRad: number
) {
  const start =
    axis === 'y'
      ? projectIso({ x: fixedCoord, y: startPos, z: zCenter }, cam)
      : projectIso({ x: startPos, y: fixedCoord, z: zCenter }, cam);
  const end =
    axis === 'y'
      ? projectIso({ x: fixedCoord, y: endPos, z: zCenter }, cam)
      : projectIso({ x: endPos, y: fixedCoord, z: zCenter }, cam);

  const pxWidth = Math.max(5, radiusMm * 2 * cam.scale);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (pxWidth / 2);
  const ny = (dx / len) * (pxWidth / 2);

  const cylGrad = ctx.createLinearGradient(start.x + nx, start.y + ny, start.x - nx, start.y - ny);
  cylGrad.addColorStop(0, '#475569');
  cylGrad.addColorStop(0.32, '#f8fafc');
  cylGrad.addColorStop(0.55, '#94a3b8');
  cylGrad.addColorStop(0.85, '#334155');
  cylGrad.addColorStop(1, '#0f172a');

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = cylGrad;
  ctx.lineWidth = pxWidth;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  // Animated helical thread bands
  const pitchMm = 6;
  const phaseMm = (((angleRad / (Math.PI * 2)) * pitchMm) % pitchMm + pitchMm) % pitchMm;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
  ctx.lineWidth = Math.max(1.1, pxWidth * 0.2);

  for (let m = startPos + phaseMm; m < endPos; m += pitchMm) {
    const t = (m - startPos) / (endPos - startPos);
    const px = start.x + dx * t;
    const py = start.y + dy * t;
    ctx.beginPath();
    ctx.moveTo(px + nx * 0.9, py + ny * 0.9 - 1);
    ctx.lineTo(px - nx * 0.9, py - ny * 0.9 + 1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawJawCoupler(
  ctx: CanvasRenderingContext2D,
  cam: IsometricCamera,
  axis: 'x' | 'y',
  fixedCoord: number,
  zCenter: number,
  centerPos: number,
  lengthMm: number,
  angleRad: number
) {
  const half = lengthMm / 2;
  const pA =
    axis === 'y'
      ? projectIso({ x: fixedCoord, y: centerPos - half, z: zCenter }, cam)
      : projectIso({ x: centerPos - half, y: fixedCoord, z: zCenter }, cam);
  const pB =
    axis === 'y'
      ? projectIso({ x: fixedCoord, y: centerPos + half, z: zCenter }, cam)
      : projectIso({ x: centerPos + half, y: fixedCoord, z: zCenter }, cam);

  const mid = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 };
  const pxWidth = Math.max(9, 20 * cam.scale);
  const vx = pB.x - pA.x;
  const vy = pB.y - pA.y;

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = pxWidth;
  ctx.beginPath();
  ctx.moveTo(pA.x, pA.y);
  ctx.lineTo(pB.x, pB.y);
  ctx.stroke();

  // Red polyurethane spider insert
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = pxWidth + 0.5;
  ctx.beginPath();
  ctx.moveTo(mid.x - vx * 0.16, mid.y - vy * 0.16);
  ctx.lineTo(mid.x + vx * 0.16, mid.y + vy * 0.16);
  ctx.stroke();

  // Rotating jaw slot markers
  const len = Math.hypot(vx, vy) || 1;
  const nx = (-vy / len) * (pxWidth * 0.42);
  const ny = (vx / len) * (pxWidth * 0.42);
  for (let i = 0; i < 3; i++) {
    const a = angleRad + (i * Math.PI * 2) / 3;
    if (Math.sin(a) < -0.15) continue;
    const off = Math.cos(a);
    ctx.strokeStyle = i === 0 ? '#0f172a' : 'rgba(15, 23, 42, 0.68)';
    ctx.lineWidth = i === 0 ? 2.2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(pA.x + nx * off, pA.y + ny * off);
    ctx.lineTo(pB.x + nx * off, pB.y + ny * off);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a NEMA 23 stepper motor strictly sorted back-to-front relative to viewer:
 *   - Along X, smaller x (-X) is FARTHER than larger x (+X). So draw rear -> stator -> front.
 *   - Along Y, larger y (+Y) is FARTHER than smaller y (-Y). So draw front -> stator -> rear.
 */
function drawNema23Motor(
  ctx: CanvasRenderingContext2D,
  cam: IsometricCamera,
  axis: 'x' | 'y',
  fixedCoord: number,
  zCenter: number,
  facePos: number, // face touching L-bracket toward ballscrew
  angleRad: number,
  label: string,
  accentColor: string
) {
  const halfBody = 23;
  const segments = [
    { start: 0, len: 9, color: { top: '#cbd5e1', left: '#94a3b8', right: '#64748b' } }, // front bell
    { start: 9, len: 28, color: { top: '#334155', left: '#1e293b', right: '#0f172a' } }, // black stator
    { start: 37, len: 9, color: { top: '#cbd5e1', left: '#94a3b8', right: '#64748b' } }, // rear bell
  ];

  // Correct painter's order for both axes!
  const ordered = axis === 'x' ? [...segments].reverse() : segments;

  for (const seg of ordered) {
    const minCoord = facePos - seg.start - seg.len;
    if (axis === 'y') {
      drawIsoBox(
        ctx,
        cam,
        fixedCoord - halfBody,
        minCoord,
        zCenter - halfBody,
        halfBody * 2,
        seg.len,
        halfBody * 2,
        seg.color
      );
    } else {
      drawIsoBox(
        ctx,
        cam,
        minCoord,
        fixedCoord - halfBody,
        zCenter - halfBody,
        seg.len,
        halfBody * 2,
        halfBody * 2,
        seg.color
      );
    }
  }

  // Spinning rotor angle badge positioned cleanly outside the motor silhouette
  const rearCenter =
    axis === 'y'
      ? projectIso({ x: fixedCoord, y: facePos - 48, z: zCenter }, cam)
      : projectIso({ x: facePos - 48, y: fixedCoord, z: zCenter }, cam);

  const dialR = Math.max(8, 10 * Math.min(1.2, cam.scale * 0.95));
  const dialX = axis === 'y' ? rearCenter.x - dialR * 3.0 : rearCenter.x - dialR * 2.2;
  const dialY = axis === 'y' ? rearCenter.y + dialR * 0.2 : rearCenter.y - dialR * 2.1;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(dialX, dialY, dialR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.translate(dialX, dialY);
  ctx.rotate(angleRad);
  ctx.strokeStyle = '#1e2926';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(dialR - 2, 0);
  ctx.stroke();
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, dialX, axis === 'x' ? dialY - dialR - 4 : dialY + dialR + 11);
  ctx.restore();
}

/**
 * Draws the isometric 2.5D CNC 2-axis shaking table modeled directly from
 * the user's aluminum direct-drive reference design.
 */
export function drawIsometricCncMachine(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: SimulationState,
  trail: Array<{ x: number; y: number }>,
  mechParams: MechanicalParams,
  safeLimit: number,
  visualZoom: number
) {
  const bg = ctx.createRadialGradient(w * 0.52, h * 0.44, 18, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#f8faf9');
  bg.addColorStop(1, '#eaf0ed');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle laboratory engineering grid
  ctx.save();
  ctx.strokeStyle = 'rgba(82, 96, 92, 0.08)';
  ctx.lineWidth = 1;
  const gridStep = 28;
  for (let gx = 0; gx < w; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Generous framing so both NEMA 23 motors, rotor dials, and base corners fit cleanly on mobile & desktop
  const scale = Math.min(w / 565, h / 375);
  const cam: IsometricCamera = {
    originX: w * 0.56,
    originY: h * 0.585,
    scale,
  };

  const { vx, vy } = getVisualDisplacement(state.x, state.y, visualZoom, 54);

  const beltRatio = (mechParams.motorBeltScrewT || 40) / (mechParams.motorBeltMotorT || 16);
  const pitch = Math.max(1, mechParams.ballscrewPitch || 5);
  const angleX = (state.x / pitch) * beltRatio * Math.PI * 2;
  const angleY = (state.y / pitch) * beltRatio * Math.PI * 2;

  // Soft studio ground shadow
  const s00 = projectIso({ x: -162, y: -158, z: -12 }, cam);
  const s10 = projectIso({ x: 162, y: -158, z: -12 }, cam);
  const s11 = projectIso({ x: 162, y: 158, z: -12 }, cam);
  const s01 = projectIso({ x: -162, y: 158, z: -12 }, cam);
  ctx.fillStyle = 'rgba(30, 41, 38, 0.14)';
  ctx.beginPath();
  ctx.moveTo(s00.x, s00.y + 8);
  ctx.lineTo(s10.x, s10.y + 10);
  ctx.lineTo(s11.x, s11.y + 8);
  ctx.lineTo(s01.x, s01.y + 6);
  ctx.closePath();
  ctx.fill();

  // 1. Rubber Feet (4 corners)
  for (const [fx, fy] of [
    [-136, -136],
    [136, -136],
    [136, 136],
    [-136, 136],
  ]) {
    drawIsoBox(ctx, cam, fx - 12, fy - 12, -12, 24, 24, 12, {
      top: '#1e293b',
      left: '#0f172a',
      right: '#020617',
    });
  }

  // 2. Base Plate (300 x 300 x 12 mm)
  drawAluminumPlate(ctx, cam, -150, -150, 0, 300, 300, 12, undefined, 'base');

  // Corner mounting holes
  for (const [hx, hy] of [
    [-132, -132],
    [132, -132],
    [132, 132],
    [-132, 132],
  ]) {
    const p = projectIso({ x: hx, y: hy, z: 12.2 }, cam);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, Math.max(2.5, 5.2 * scale), Math.max(1.5, 2.8 * scale), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Etched X+ / Y+ direction indicators on base plate corner
  const axOrigin = projectIso({ x: 88, y: -128, z: 12.6 }, cam);
  const axX = projectIso({ x: 136, y: -128, z: 12.6 }, cam);
  const axY = projectIso({ x: 88, y: -80, z: 12.6 }, cam);
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#1f5e4b';
  ctx.beginPath();
  ctx.moveTo(axOrigin.x, axOrigin.y);
  ctx.lineTo(axX.x, axX.y);
  ctx.stroke();
  ctx.fillStyle = '#1f5e4b';
  ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('X+', axX.x + 2, axX.y + 8);

  ctx.strokeStyle = '#2e5b7a';
  ctx.beginPath();
  ctx.moveTo(axOrigin.x, axOrigin.y);
  ctx.lineTo(axY.x, axY.y);
  ctx.stroke();
  ctx.fillStyle = '#2e5b7a';
  ctx.fillText('Y+', axY.x - 16, axY.y - 3);
  ctx.restore();

  // 3. Y-Axis Spacer Strips & Dual MGN15 Rails (fixed on base plate)
  const yRailXs = [-95, 95];
  for (const rx of yRailXs) {
    drawAluminumPlate(ctx, cam, rx - 14, -126, 12, 28, 252, 7, undefined, 'base');
    drawIsoBox(ctx, cam, rx - 7.5, -124, 19, 15, 248, 8, {
      top: '#e2e8f0',
      left: '#94a3b8',
      right: '#64748b',
    });
  }

  // Far Y-axis BF10 bearing block (+Y)
  drawIsoBox(ctx, cam, -22, 114, 12, 44, 16, 33, {
    top: '#334155',
    left: '#1e293b',
    right: '#0f172a',
  });

  // Y-Axis Ballscrew SFU1205
  drawBallscrew(ctx, cam, 'y', 0, 28, -118, 118, 6.5, angleY);

  // Y-Axis MGN15H green carriage blocks (slide along vy)
  for (const rx of yRailXs) {
    for (const by of [-44, 44]) {
      drawIsoBox(ctx, cam, rx - 16, vy + by - 20, 21, 32, 40, 15, {
        top: '#15803d',
        left: '#166534',
        right: '#14532d',
      });
      drawIsoBox(ctx, cam, rx - 14, vy + by - 22, 22, 28, 3, 12, {
        top: '#dc2626',
        left: '#b91c1c',
        right: '#991b1b',
      });
    }
  }

  // Y-Axis DSG12H ball nut housing
  drawIsoBox(ctx, cam, -18, vy - 16, 17, 36, 32, 19, {
    top: '#94a3b8',
    left: '#64748b',
    right: '#475569',
  });

  // 4. Y-Carriage Middle Plate (moves along Y)
  drawAluminumPlate(ctx, cam, -138, vy - 74, 36, 276, 148, 10, undefined, 'mid');

  // 5. X-Axis Back-Left Assembly (Motor M-X, L-Bracket, Jaw Coupler, BK10) — BEHIND X rails!
  drawAluminumPlate(ctx, cam, -172, vy - 26, 46, 34, 52, 6, undefined, 'mid'); // horizontal flange
  drawNema23Motor(ctx, cam, 'x', vy, 66, -170, angleX, 'M-X', '#1f5e4b');
  drawAluminumPlate(ctx, cam, -170, vy - 26, 46, 7, 52, 42, undefined, 'mid'); // vertical bracket wall
  drawJawCoupler(ctx, cam, 'x', vy, 66, -150, 22, angleX);
  drawIsoBox(ctx, cam, -136, vy - 21, 46, 18, 42, 34, {
    top: '#334155',
    left: '#1e293b',
    right: '#0f172a',
  });

  // X-Axis Spacer Strips & Dual MGN15 Rails (mounted on Y-carriage)
  const xRailYs = [vy - 50, vy + 50];
  for (const ry of xRailYs) {
    drawAluminumPlate(ctx, cam, -122, ry - 12, 46, 244, 24, 7, undefined, 'mid');
    drawIsoBox(ctx, cam, -120, ry - 7.5, 53, 240, 15, 8, {
      top: '#e2e8f0',
      left: '#94a3b8',
      right: '#64748b',
    });
  }

  // X-Axis Ballscrew SFU1205
  drawBallscrew(ctx, cam, 'x', vy, 62, -118, 118, 6.5, angleX);

  // Far X-axis BF10 bearing block (front-right of Y-carriage)
  drawIsoBox(ctx, cam, 112, vy - 20, 46, 16, 40, 32, {
    top: '#334155',
    left: '#1e293b',
    right: '#0f172a',
  });

  // X-Axis MGN15H green carriage blocks (move with BOTH vx and vy)
  for (const ry of xRailYs) {
    for (const bx of [-42, 42]) {
      drawIsoBox(ctx, cam, vx + bx - 20, ry - 15, 55, 40, 30, 14, {
        top: '#15803d',
        left: '#166534',
        right: '#14532d',
      });
      drawIsoBox(ctx, cam, vx + bx + 19, ry - 13, 56, 3, 26, 12, {
        top: '#dc2626',
        left: '#b91c1c',
        right: '#991b1b',
      });
    }
  }

  // Near Y-Axis BK10, Jaw Coupler, L-Bracket & NEMA 23 Motor (M-Y) — drawn in front of Y-carriage edge
  drawIsoBox(ctx, cam, -22, -126, 12, 44, 18, 34, {
    top: '#334155',
    left: '#1e293b',
    right: '#0f172a',
  });
  drawJawCoupler(ctx, cam, 'y', 0, 28, -142, 22, angleY);
  drawAluminumPlate(ctx, cam, -26, -184, 12, 52, 32, 6, undefined, 'base'); // horizontal flange
  drawAluminumPlate(ctx, cam, -26, -159, 12, 52, 7, 42, undefined, 'mid'); // vertical wall
  drawNema23Motor(ctx, cam, 'y', 0, 28, -159, angleY, 'M-Y', '#2e5b7a');

  // 6. Top Working Table Platen (150 x 150 x 10 mm) — moves in X & Y!
  const platenZ = 69;
  const platenH = 10;
  const edgeColor = state.isSafe ? 'rgba(31, 94, 75, 0.9)' : '#a63a3a';
  drawAluminumPlate(ctx, cam, vx - 75, vy - 75, platenZ, 150, 150, platenH, edgeColor, 'top');

  // 5x5 Tapped Mounting Hole Grid matching the reference aluminum photo
  const topZ = platenZ + platenH + 0.3;
  for (const hx of [-56, -28, 0, 28, 56]) {
    for (const hy of [-56, -28, 0, 28, 56]) {
      const hp = projectIso({ x: vx + hx, y: vy + hy, z: topZ }, cam);
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.ellipse(
        hp.x,
        hp.y,
        Math.max(2.1, 3.4 * scale),
        Math.max(1.2, 1.9 * scale),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  // 7. Projected Safe Zone Outline, Origin Crosshair, Seismic Trail & Live Center Marker
  const trailZ = topZ + 1;
  const sb00 = projectIso({ x: -safeLimit, y: -safeLimit, z: trailZ }, cam);
  const sb10 = projectIso({ x: safeLimit, y: -safeLimit, z: trailZ }, cam);
  const sb11 = projectIso({ x: safeLimit, y: safeLimit, z: trailZ }, cam);
  const sb01 = projectIso({ x: -safeLimit, y: safeLimit, z: trailZ }, cam);
  ctx.save();
  ctx.strokeStyle = state.isSafe ? 'rgba(154, 99, 22, 0.65)' : 'rgba(166, 58, 58, 0.9)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(sb00.x, sb00.y);
  ctx.lineTo(sb10.x, sb10.y);
  ctx.lineTo(sb11.x, sb11.y);
  ctx.lineTo(sb01.x, sb01.y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  const origP = projectIso({ x: 0, y: 0, z: trailZ }, cam);
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(origP.x - 6, origP.y);
  ctx.lineTo(origP.x + 6, origP.y);
  ctx.moveTo(origP.x, origP.y - 4);
  ctx.lineTo(origP.x, origP.y + 4);
  ctx.stroke();
  ctx.restore();

  if (trail.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    for (let i = 1; i < trail.length; i++) {
      const a = getVisualDisplacement(trail[i - 1].x, trail[i - 1].y, visualZoom, 54);
      const b = getVisualDisplacement(trail[i].x, trail[i].y, visualZoom, 54);
      const pa = projectIso({ x: a.vx, y: a.vy, z: trailZ }, cam);
      const pb = projectIso({ x: b.vx, y: b.vy, z: trailZ }, cam);
      const alpha = (i / trail.length) * 0.9;
      ctx.strokeStyle = `rgba(31, 94, 75, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  const curP = projectIso({ x: vx, y: vy, z: trailZ }, cam);
  if (Math.hypot(curP.x - origP.x, curP.y - origP.y) > 2) {
    ctx.save();
    ctx.strokeStyle = 'rgba(46, 91, 122, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(origP.x, origP.y);
    ctx.lineTo(curP.x, curP.y);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = state.isSafe ? 'rgba(31, 94, 75, 0.25)' : 'rgba(166, 58, 58, 0.3)';
  ctx.beginPath();
  ctx.arc(curP.x, curP.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = state.isSafe ? '#1f5e4b' : '#a63a3a';
  ctx.beginPath();
  ctx.arc(curP.x, curP.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // Corner labels
  ctx.save();
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#52605c';
  ctx.fillText('SFU1205 / MGN15H · Direct Drive', 10, 16);
  ctx.fillStyle = visualZoom > 1 ? '#9a6316' : '#6c7a75';
  ctx.fillText(
    visualZoom > 1
      ? `Skala Gerak Visual: ${visualZoom}× (DRO tetap mm asli)`
      : 'Skala Gerak Visual: 1× Asli',
    10,
    h - 10
  );
  ctx.restore();
}
