import { InputUnit } from '../types';

export type LatencyProfileId = 'ultra' | 'fast' | 'stable';

export interface LatencyProfile {
  id: LatencyProfileId;
  label: string;
  targetDelaySec: number;
  maxQueueSec: number;
  seedlinkLookbackSec: number;
  description: string;
}

export const LATENCY_PROFILES: LatencyProfile[] = [
  {
    id: 'ultra',
    label: 'Ultra (1 dtk)',
    targetDelaySec: 1.0,
    maxQueueSec: 8.0,
    seedlinkLookbackSec: 2,
    description: 'Jeda minimum untuk koneksi SeedLink TCP stabil',
  },
  {
    id: 'fast',
    label: 'Cepat (2 dtk)',
    targetDelaySec: 2.0,
    maxQueueSec: 10.0,
    seedlinkLookbackSec: 3,
    description: 'Direkomendasikan — halus dan responsif tanpa putus',
  },
  {
    id: 'stable',
    label: 'Stabil (4 dtk)',
    targetDelaySec: 4.0,
    maxQueueSec: 14.0,
    seedlinkLookbackSec: 6,
    description: 'Cadangan lebih besar untuk koneksi internet seluler',
  },
];

export interface AxisCausalState {
  prevRaw: number;
  prevHp: number;
  vel: number;
  dispRaw: number;
  prevDispHp: number;
  initialized: boolean;
}

export interface CausalSeismicState {
  samplingRate: number;
  dt: number;
  hpCutoff: number;
  hpAlpha: number;
  leakFactor: number;
  safeLimit: number;
  maxFeedrate: number;
  unit: InputUnit;
  manualScale: number;
  runningPeak: number;
  x: AxisCausalState;
  y: AxisCausalState;
}

function createAxisState(): AxisCausalState {
  return {
    prevRaw: 0,
    prevHp: 0,
    vel: 0,
    dispRaw: 0,
    prevDispHp: 0,
    initialized: false,
  };
}

/**
 * Create a causal per-sample seismic processor that outputs displacement
 * immediately from sample #1 with no 30-second batch waiting or DC drift runaway.
 */
export function createCausalSeismicState(params: {
  samplingRate: number;
  highPassCutoff: number;
  safeLimit: number;
  maxFeedrate: number;
  unit: InputUnit;
  manualScale: number;
}): CausalSeismicState {
  const samplingRate = Math.max(1, params.samplingRate || 20);
  const dt = 1 / samplingRate;
  const hpCutoff = Math.max(0.05, Math.min(2.0, params.highPassCutoff || 0.3));
  const rc = 1 / (2 * Math.PI * hpCutoff);
  const hpAlpha = rc / (rc + dt);
  // Subtle leaky integrator factor (~0.992 at 20 Hz, time-normalized to dt)
  const leakFactor = Math.exp(-dt / 4.5);

  return {
    samplingRate,
    dt,
    hpCutoff,
    hpAlpha,
    leakFactor,
    safeLimit: Math.max(5, params.safeLimit),
    maxFeedrate: Math.max(100, params.maxFeedrate),
    unit: params.unit,
    manualScale: params.manualScale,
    runningPeak: 0,
    x: createAxisState(),
    y: createAxisState(),
  };
}

function stepAxis(axis: AxisCausalState, sample: number, hpAlpha: number, leak: number, dt: number): number {
  if (!axis.initialized) {
    axis.prevRaw = sample;
    axis.prevHp = 0;
    axis.vel = 0;
    axis.dispRaw = 0;
    axis.prevDispHp = 0;
    axis.initialized = true;
    return 0;
  }

  // 1. 1st-order high-pass DC removal
  const hp = hpAlpha * (axis.prevHp + sample - axis.prevRaw);
  axis.prevRaw = sample;

  // 2. Leaky trapezoidal integration to velocity -> displacement
  axis.vel = axis.vel * leak + 0.5 * (axis.prevHp + hp) * dt;
  axis.prevHp = hp;

  const nextDispRaw = axis.dispRaw * leak + axis.vel * dt;

  // 3. 1st-order anti-drift high-pass on displacement
  const dispHp = hpAlpha * (axis.prevDispHp + nextDispRaw - axis.dispRaw);
  axis.dispRaw = nextDispRaw;
  axis.prevDispHp = dispHp;

  return dispHp;
}

/**
 * Step a single synchronized (X, Y) sample pair through the causal pipeline
 * and return safe clamped displacement in mm (zero batch wait, no sudden gain jumps).
 */
export function stepCausalSeismicPair(
  state: CausalSeismicState,
  rawX: number,
  rawY: number
): { xMm: number; yMm: number } {
  const unitFactor = state.unit === 'ms' ? 1000 : 0.025;
  const scale = state.manualScale * unitFactor;

  const dxRaw = stepAxis(state.x, rawX, state.hpAlpha, state.leakFactor, state.dt) * scale;
  const dyRaw = stepAxis(state.y, rawY, state.hpAlpha, state.leakFactor, state.dt) * scale;

  // Smooth running peak envelope (fast attack, slow release) to prevent frame-to-frame gain jumps
  const instPeak = Math.max(Math.abs(dxRaw), Math.abs(dyRaw));
  if (instPeak > state.runningPeak) {
    state.runningPeak = state.runningPeak * 0.65 + instPeak * 0.35;
  } else {
    state.runningPeak = state.runningPeak * 0.9985 + instPeak * 0.0015;
  }

  let gain = 1;
  if (state.runningPeak > state.safeLimit * 0.92 && state.runningPeak > 0) {
    gain = (state.safeLimit * 0.92) / state.runningPeak;
  }

  // Soft tanh limiter strictly bounds spikes inside ±safeLimit without hard flat-top clipping
  const softClamp = (val: number) => {
    const scaled = val * gain;
    if (Math.abs(scaled) < state.safeLimit * 0.75) return scaled;
    return state.safeLimit * Math.tanh(scaled / state.safeLimit);
  };

  return {
    xMm: softClamp(dxRaw),
    yMm: softClamp(dyRaw),
  };
}

export interface MotionSample {
  timeMs: number;
  xMm: number;
  yMm: number;
}

export type PlayoutStatus = 'idle' | 'filling' | 'locked' | 'underrun';

export interface PlayoutQueueState {
  targetDelaySec: number;
  maxQueueSec: number;
  samples: MotionSample[];
  playheadTimeMs: number | null;
  lastRenderPerfMs: number | null;
  lastOutputX: number;
  lastOutputY: number;
  lastFeedrate: number;
  status: PlayoutStatus;
  latestLatencySec: number;
  fillSec: number;
  samplingRate: number;
  grblCursorTimeMs: number | null;
}

export function createPlayoutQueue(
  targetDelaySec = 2.0,
  maxQueueSec = 10.0,
  samplingRate = 20
): PlayoutQueueState {
  return {
    targetDelaySec: Math.max(0.5, targetDelaySec),
    maxQueueSec: Math.max(4, maxQueueSec),
    samples: [],
    playheadTimeMs: null,
    lastRenderPerfMs: null,
    lastOutputX: 0,
    lastOutputY: 0,
    lastFeedrate: 0,
    status: 'idle',
    latestLatencySec: 0,
    fillSec: 0,
    samplingRate: Math.max(1, samplingRate),
    grblCursorTimeMs: null,
  };
}

/**
 * Append time-stamped motion samples, deduplicating overlapping timestamps
 * (critical for seamless auto-reconnect overlap on SeedLink TCP).
 */
export function enqueueMotionSamples(
  queue: PlayoutQueueState,
  incoming: MotionSample[]
): PlayoutQueueState {
  if (incoming.length === 0) return queue;

  const map = new Map<number, MotionSample>();
  for (const pt of queue.samples) {
    map.set(Math.round(pt.timeMs), pt);
  }
  for (const pt of incoming) {
    map.set(Math.round(pt.timeMs), {
      timeMs: Math.round(pt.timeMs),
      xMm: pt.xMm,
      yMm: pt.yMm,
    });
  }

  const sorted = Array.from(map.values()).sort((a, b) => a.timeMs - b.timeMs);
  const newestMs = sorted[sorted.length - 1].timeMs;
  const minKeepMs = newestMs - queue.maxQueueSec * 1000;
  const trimmed = sorted.filter((pt) => pt.timeMs >= minKeepMs);

  let playheadTimeMs = queue.playheadTimeMs;
  let status = queue.status;

  if (playheadTimeMs === null && trimmed.length >= 2) {
    const spanSec = (newestMs - trimmed[0].timeMs) / 1000;
    if (spanSec >= queue.targetDelaySec * 0.7) {
      playheadTimeMs = Math.max(trimmed[0].timeMs, newestMs - queue.targetDelaySec * 1000);
      status = 'locked';
    } else {
      status = 'filling';
    }
  } else if (playheadTimeMs !== null && playheadTimeMs < trimmed[0].timeMs) {
    playheadTimeMs = trimmed[0].timeMs;
  }

  const fillSec =
    trimmed.length >= 2 ? Number(((newestMs - trimmed[0].timeMs) / 1000).toFixed(2)) : 0;

  return {
    ...queue,
    samples: trimmed,
    playheadTimeMs,
    status,
    fillSec,
  };
}

export interface PlayoutFrame {
  x: number;
  y: number;
  feedrate: number;
  latencySec: number;
  fillSec: number;
  status: PlayoutStatus;
  playheadTimeMs: number | null;
}

/**
 * Sample the adaptive jitter queue continuously at 60 FPS with linear interpolation
 * and gentle playhead rate trim (0.94x - 1.06x) so discrete packet bursts become silky motion.
 * On underrun, glides smoothly back toward (0,0) with exponential damping.
 */
export function samplePlayoutAtPerfTime(
  queue: PlayoutQueueState,
  nowPerfMs: number,
  maxFeedrate = 1800
): PlayoutFrame {
  const samples = queue.samples;
  const dtSec =
    queue.lastRenderPerfMs !== null
      ? Math.min(0.1, Math.max(0, (nowPerfMs - queue.lastRenderPerfMs) / 1000))
      : 0;
  queue.lastRenderPerfMs = nowPerfMs;

  if (samples.length < 2) {
    const damp = dtSec > 0 ? Math.exp(-dtSec * 2.5) : 1;
    queue.lastOutputX *= damp;
    queue.lastOutputY *= damp;
    queue.lastFeedrate = 0;
    queue.status = samples.length === 0 ? 'idle' : 'filling';
    queue.fillSec = 0;
    queue.latestLatencySec = 0;
    return {
      x: queue.lastOutputX,
      y: queue.lastOutputY,
      feedrate: 0,
      latencySec: 0,
      fillSec: 0,
      status: queue.status,
      playheadTimeMs: null,
    };
  }

  const oldestMs = samples[0].timeMs;
  const newestMs = samples[samples.length - 1].timeMs;
  queue.fillSec = Number(Math.max(0, (newestMs - oldestMs) / 1000).toFixed(2));

  if (queue.playheadTimeMs === null) {
    if (queue.fillSec >= queue.targetDelaySec * 0.7) {
      queue.playheadTimeMs = Math.max(oldestMs, newestMs - queue.targetDelaySec * 1000);
      queue.status = 'locked';
    } else {
      queue.status = 'filling';
      return {
        x: queue.lastOutputX,
        y: queue.lastOutputY,
        feedrate: 0,
        latencySec: queue.fillSec,
        fillSec: queue.fillSec,
        status: 'filling',
        playheadTimeMs: null,
      };
    }
  }

  // Gentle rate trim keeps playhead locked to targetDelaySec without snapping
  const aheadSec = (newestMs - queue.playheadTimeMs) / 1000;
  let rate = 1.0;
  if (aheadSec > queue.targetDelaySec * 1.45) {
    rate = Math.min(1.12, 1 + (aheadSec - queue.targetDelaySec) * 0.05);
  } else if (aheadSec < queue.targetDelaySec * 0.45) {
    rate = Math.max(0.88, 1 - (queue.targetDelaySec - aheadSec) * 0.08);
  }

  queue.playheadTimeMs += dtSec * 1000 * rate;

  if (queue.playheadTimeMs >= newestMs) {
    // Underrun: stay at newest sample time and gently damp velocity instead of freezing harshly
    queue.playheadTimeMs = newestMs;
    queue.status = 'underrun';
    const damp = dtSec > 0 ? Math.exp(-dtSec * 2.0) : 1;
    const x = queue.lastOutputX * damp;
    const y = queue.lastOutputY * damp;
    queue.lastOutputX = x;
    queue.lastOutputY = y;
    queue.lastFeedrate = 0;
    queue.latestLatencySec = 0;
    return {
      x,
      y,
      feedrate: 0,
      latencySec: 0,
      fillSec: queue.fillSec,
      status: 'underrun',
      playheadTimeMs: queue.playheadTimeMs,
    };
  }

  if (queue.playheadTimeMs < oldestMs) {
    queue.playheadTimeMs = oldestMs;
  }

  // Binary search bracket for linear interpolation
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].timeMs <= queue.playheadTimeMs) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const spanMs = Math.max(1, b.timeMs - a.timeMs);
  const t = Math.max(0, Math.min(1, (queue.playheadTimeMs - a.timeMs) / spanMs));

  const x = a.xMm + (b.xMm - a.xMm) * t;
  const y = a.yMm + (b.yMm - a.yMm) * t;

  const distMm = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm);
  const feedMmMin = Math.min(maxFeedrate, (distMm / (spanMs / 1000)) * 60);

  queue.lastOutputX = x;
  queue.lastOutputY = y;
  queue.lastFeedrate = feedMmMin;
  queue.status = 'locked';
  queue.latestLatencySec = Number(Math.max(0, (newestMs - queue.playheadTimeMs) / 1000).toFixed(2));

  return {
    x,
    y,
    feedrate: feedMmMin,
    latencySec: queue.latestLatencySec,
    fillSec: queue.fillSec,
    status: 'locked',
    playheadTimeMs: queue.playheadTimeMs,
  };
}

/**
 * GRBL 1.1 Character-Counting RX Buffer Tracker (128-byte serial buffer).
 * Keeps 4-6 look-ahead G1 blocks queued inside GRBL without ever overflowing RX.
 */
export interface GrblPlannerTracker {
  rxLimitBytes: number;
  inFlightLengths: number[];
  bytesInFlight: number;
}

export function createGrblPlannerTracker(rxLimitBytes = 128): GrblPlannerTracker {
  return {
    rxLimitBytes: Math.max(32, rxLimitBytes),
    inFlightLengths: [],
    bytesInFlight: 0,
  };
}

export function canEnqueueGrblLine(tracker: GrblPlannerTracker, line: string): boolean {
  const len = line.length + 1; // +1 for '\n'
  return tracker.bytesInFlight + len <= tracker.rxLimitBytes;
}

export function markGrblLineSent(tracker: GrblPlannerTracker, line: string): GrblPlannerTracker {
  const len = line.length + 1;
  return {
    rxLimitBytes: tracker.rxLimitBytes,
    inFlightLengths: [...tracker.inFlightLengths, len],
    bytesInFlight: tracker.bytesInFlight + len,
  };
}

export function markGrblOkReceived(tracker: GrblPlannerTracker): GrblPlannerTracker {
  if (tracker.inFlightLengths.length === 0) return tracker;
  const [oldest, ...rest] = tracker.inFlightLengths;
  return {
    rxLimitBytes: tracker.rxLimitBytes,
    inFlightLengths: rest,
    bytesInFlight: Math.max(0, tracker.bytesInFlight - oldest),
  };
}

/**
 * Pull next synchronized G1 line from the playout queue at native sample rate (20-25 Hz)
 * without re-sending already consumed timestamps.
 */
export function pullNextRealtimeGCodeLine(
  queue: PlayoutQueueState,
  safeLimit: number,
  maxFeedrate: number
): { line: string; timeMs: number } | null {
  const samples = queue.samples;
  if (samples.length < 2) return null;

  const cursor = queue.grblCursorTimeMs;
  let nextIdx = -1;

  if (cursor === null) {
    // Start slightly behind newest sample (~targetDelaySec) to stay aligned with playhead
    const startTarget =
      queue.playheadTimeMs ??
      Math.max(samples[0].timeMs, samples[samples.length - 1].timeMs - queue.targetDelaySec * 1000);
    nextIdx = samples.findIndex((s) => s.timeMs >= startTarget);
  } else {
    // Enforce >= 35ms spacing (~28 Hz max) to match GRBL planner comfort zone
    nextIdx = samples.findIndex((s) => s.timeMs >= cursor + 35);
  }

  if (nextIdx < 0 || nextIdx >= samples.length) return null;

  const curr = samples[nextIdx];
  const prev = nextIdx > 0 ? samples[nextIdx - 1] : curr;
  const dtSec = Math.max(0.02, (curr.timeMs - prev.timeMs) / 1000);

  const tx = Math.max(-safeLimit, Math.min(safeLimit, curr.xMm));
  const ty = Math.max(-safeLimit, Math.min(safeLimit, curr.yMm));
  const px = Math.max(-safeLimit, Math.min(safeLimit, prev.xMm));
  const py = Math.max(-safeLimit, Math.min(safeLimit, prev.yMm));

  const dist = Math.hypot(tx - px, ty - py);
  const rawFeed = dtSec > 0 ? (dist / dtSec) * 60 : 120;
  const feed = Math.max(
    10,
    Math.min(maxFeedrate, rawFeed < 20 ? Number(rawFeed.toFixed(1)) : Math.round(rawFeed))
  );

  queue.grblCursorTimeMs = curr.timeMs;
  return {
    line: `G1 X${tx.toFixed(3)} Y${ty.toFixed(3)} F${feed}`,
    timeMs: curr.timeMs,
  };
}
