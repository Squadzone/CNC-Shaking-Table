export interface MotionSegment {
  lineIndex: number;
  rawLine: string;
  command: 'G0' | 'G1';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  feedrate: number; // mm/min
  distance: number; // mm
  durationSec: number;
  startTimeSec: number;
  endTimeSec: number;
}

export interface SimulationState {
  x: number;
  y: number;
  feedrate: number;
  lineIndex: number;
  rawLine: string;
  elapsedSec: number;
  totalDurationSec: number;
  progress: number; // 0..1
  isSafe: boolean;
}

const G0_DEFAULT_FEED = 2400; // mm/min rapid move simulation speed

export function parseGCodeToSegments(
  gcodeLines: string[],
  fallbackFeedrate = 1800
): { segments: MotionSegment[]; totalDurationSec: number } {
  const segments: MotionSegment[] = [];
  let curX = 0;
  let curY = 0;
  let curFeed = fallbackFeedrate;
  let curTime = 0;

  for (let i = 0; i < gcodeLines.length; i++) {
    const raw = gcodeLines[i].trim();
    if (!raw || raw.startsWith(';')) continue;

    // Strip inline comments
    const clean = raw.split(';')[0].trim().toUpperCase();
    if (!clean) continue;

    const isG0 = /\bG0?0\b/.test(clean);
    const isG1 = /\bG0?1\b/.test(clean);
    const isG4 = /\bG0?4\b/.test(clean);
    const isG92 = /\bG92\b/.test(clean);

    const xMatch = clean.match(/X(-?\d+(?:\.\d+)?)/);
    const yMatch = clean.match(/Y(-?\d+(?:\.\d+)?)/);
    const fMatch = clean.match(/F(\d+(?:\.\d+)?)/);
    const pMatch = clean.match(/P(\d+(?:\.\d+)?)/);

    if (fMatch) {
      const parsedF = parseFloat(fMatch[1]);
      if (parsedF > 0) curFeed = parsedF;
    }

    if (isG92) {
      if (xMatch) curX = parseFloat(xMatch[1]);
      if (yMatch) curY = parseFloat(yMatch[1]);
      continue;
    }

    if (isG4 && pMatch) {
      const dwellSec = Math.max(0.001, parseFloat(pMatch[1]));
      segments.push({
        lineIndex: i,
        rawLine: raw,
        command: 'G1',
        startX: curX,
        startY: curY,
        endX: curX,
        endY: curY,
        feedrate: 0,
        distance: 0,
        durationSec: dwellSec,
        startTimeSec: curTime,
        endTimeSec: curTime + dwellSec,
      });
      curTime += dwellSec;
      continue;
    }

    if (isG0 || isG1) {
      const nextX = xMatch ? parseFloat(xMatch[1]) : curX;
      const nextY = yMatch ? parseFloat(yMatch[1]) : curY;

      const dx = nextX - curX;
      const dy = nextY - curY;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const effectiveFeed = isG0 ? Math.max(G0_DEFAULT_FEED, curFeed) : Math.max(0.1, curFeed);
      const durationSec = distance > 0 ? (distance / effectiveFeed) * 60 : 0.01;

      segments.push({
        lineIndex: i,
        rawLine: raw,
        command: isG0 ? 'G0' : 'G1',
        startX: curX,
        startY: curY,
        endX: nextX,
        endY: nextY,
        feedrate: effectiveFeed,
        distance,
        durationSec,
        startTimeSec: curTime,
        endTimeSec: curTime + durationSec,
      });

      curX = nextX;
      curY = nextY;
      curTime += durationSec;
    }
  }

  return { segments, totalDurationSec: curTime };
}

export function sampleSimulationAtTime(
  segments: MotionSegment[],
  totalDurationSec: number,
  elapsedSec: number,
  safeLimit: number
): SimulationState {
  if (segments.length === 0 || totalDurationSec <= 0) {
    return {
      x: 0,
      y: 0,
      feedrate: 0,
      lineIndex: 0,
      rawLine: 'G0 X0.000 Y0.000',
      elapsedSec: 0,
      totalDurationSec: 0,
      progress: 0,
      isSafe: true,
    };
  }

  const clampedTime = Math.max(0, Math.min(elapsedSec, totalDurationSec));

  // Binary search for active segment
  let lo = 0;
  let hi = segments.length - 1;
  let seg = segments[segments.length - 1];

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = segments[mid];
    if (clampedTime < candidate.startTimeSec) {
      hi = mid - 1;
    } else if (clampedTime > candidate.endTimeSec) {
      lo = mid + 1;
    } else {
      seg = candidate;
      break;
    }
  }

  const localT =
    clampedTime >= seg.endTimeSec || seg.durationSec <= 0
      ? 1
      : Math.max(0, Math.min(1, (clampedTime - seg.startTimeSec) / seg.durationSec));

  const x = seg.startX + (seg.endX - seg.startX) * localT;
  const y = seg.startY + (seg.endY - seg.startY) * localT;
  const isSafe = Math.abs(x) <= safeLimit + 0.05 && Math.abs(y) <= safeLimit + 0.05;

  return {
    x,
    y,
    feedrate: clampedTime >= totalDurationSec ? 0 : seg.feedrate,
    lineIndex: seg.lineIndex,
    rawLine: seg.rawLine,
    elapsedSec: clampedTime,
    totalDurationSec,
    progress: clampedTime / totalDurationSec,
    isSafe,
  };
}

export function buildTrailPoints(
  segments: MotionSegment[],
  elapsedSec: number,
  maxPoints = 180
): Array<{ x: number; y: number }> {
  if (segments.length === 0) return [];
  const points: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.startTimeSec > elapsedSec) break;

    if (elapsedSec <= seg.endTimeSec) {
      const localT =
        seg.durationSec > 0
          ? Math.max(0, Math.min(1, (elapsedSec - seg.startTimeSec) / seg.durationSec))
          : 1;
      points.push({
        x: seg.startX + (seg.endX - seg.startX) * localT,
        y: seg.startY + (seg.endY - seg.startY) * localT,
      });
      break;
    } else {
      points.push({ x: seg.endX, y: seg.endY });
    }
  }

  if (points.length <= maxPoints) return points;
  return points.slice(points.length - maxPoints);
}

export interface ParsedGrblStatus {
  state: string;
  x?: number;
  y?: number;
  isMPos?: boolean;
  wcoX?: number;
  wcoY?: number;
  feedrate?: number;
}

/**
 * Parse GRBL 1.1 status report e.g.:
 * <Run|MPos:12.340,-5.670,0.000|FS:1450,0>
 * <Idle|WPos:0.000,0.000,0.000|FS:0,0|WCO:0.000,0.000,0.000>
 */
export function parseGrblStatusReport(line: string): ParsedGrblStatus | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('<') || !trimmed.endsWith('>')) return null;

  const inner = trimmed.slice(1, -1);
  const parts = inner.split('|');
  if (parts.length === 0) return null;

  const result: ParsedGrblStatus = {
    state: parts[0].split(':')[0] || 'Unknown',
  };

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (part.startsWith('WPos:')) {
      const coords = part.slice(5).split(',').map(Number);
      if (coords.length >= 2 && !isNaN(coords[0]) && !isNaN(coords[1])) {
        result.x = coords[0];
        result.y = coords[1];
        result.isMPos = false;
      }
    } else if (part.startsWith('MPos:')) {
      const coords = part.slice(5).split(',').map(Number);
      if (coords.length >= 2 && !isNaN(coords[0]) && !isNaN(coords[1])) {
        result.x = coords[0];
        result.y = coords[1];
        result.isMPos = true;
      }
    } else if (part.startsWith('WCO:')) {
      const coords = part.slice(4).split(',').map(Number);
      if (coords.length >= 2 && !isNaN(coords[0]) && !isNaN(coords[1])) {
        result.wcoX = coords[0];
        result.wcoY = coords[1];
      }
    } else if (part.startsWith('FS:')) {
      const fs = part.slice(3).split(',').map(Number);
      if (fs.length >= 1 && !isNaN(fs[0])) {
        result.feedrate = fs[0];
      }
    } else if (part.startsWith('F:')) {
      const f = Number(part.slice(2));
      if (!isNaN(f)) {
        result.feedrate = f;
      }
    }
  }

  return result;
}

export function clampJogTarget(
  currentX: number,
  currentY: number,
  dx: number,
  dy: number,
  safeLimit: number
): { nextX: number; nextY: number; clampedDx: number; clampedDy: number } {
  const nextX = Number(Math.max(-safeLimit, Math.min(safeLimit, currentX + dx)).toFixed(3));
  const nextY = Number(Math.max(-safeLimit, Math.min(safeLimit, currentY + dy)).toFixed(3));
  return {
    nextX,
    nextY,
    clampedDx: Number((nextX - currentX).toFixed(3)),
    clampedDy: Number((nextY - currentY).toFixed(3)),
  };
}


