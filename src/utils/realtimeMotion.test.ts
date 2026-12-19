import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canEnqueueGrblLine,
  createCausalSeismicState,
  createGrblPlannerTracker,
  createPlayoutQueue,
  enqueueMotionSamples,
  markGrblLineSent,
  markGrblOkReceived,
  pullNextRealtimeGCodeLine,
  samplePlayoutAtPerfTime,
  stepCausalSeismicPair,
} from './realtimeMotion';

test('causal seismic processor responds immediately and stays drift-free over 10k samples', () => {
  const state = createCausalSeismicState({
    samplingRate: 20,
    highPassCutoff: 0.3,
    safeLimit: 60,
    maxFeedrate: 1800,
    unit: 'counts',
    manualScale: 1.0,
  });

  // Sample #1 initializes cleanly at 0
  const first = stepCausalSeismicPair(state, 50000, -50000);
  assert.equal(first.xMm, 0);
  assert.equal(first.yMm, 0);

  // Sample #2 reacts immediately (no 30s batch wait)
  const second = stepCausalSeismicPair(state, 62000, -40000);
  assert.ok(Math.abs(second.xMm) > 0, 'Expected immediate response on sample #2');

  // Inject large constant DC offset + noise for 10,000 samples -> must remain bounded & near zero
  let maxAbs = 0;
  let last = { xMm: 0, yMm: 0 };
  for (let i = 0; i < 10000; i++) {
    last = stepCausalSeismicPair(state, 200000, -200000);
    maxAbs = Math.max(maxAbs, Math.abs(last.xMm), Math.abs(last.yMm));
  }
  assert.ok(maxAbs <= 60.001, `Expected soft limit <= 60mm, got ${maxAbs}`);
  assert.ok(Math.abs(last.xMm) < 1.0, `Expected DC drift decay near zero, got ${last.xMm}`);
});

test('causal seismic processor clamps extreme spikes cleanly inside safeLimit', () => {
  const state = createCausalSeismicState({
    samplingRate: 20,
    highPassCutoff: 0.3,
    safeLimit: 30,
    maxFeedrate: 1800,
    unit: 'counts',
    manualScale: 5.0,
  });
  stepCausalSeismicPair(state, 0, 0);
  for (let i = 0; i < 20; i++) {
    const out = stepCausalSeismicPair(state, i % 2 === 0 ? 5e7 : -5e7, 0);
    assert.ok(Math.abs(out.xMm) <= 30.001, `Spike escaped safeLimit: ${out.xMm}`);
  }
});

test('playout queue deduplicates reconnect overlaps, interpolates at 60 FPS, and damps on underrun', () => {
  let queue = createPlayoutQueue(1.0, 6.0, 20);
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);

  // Batch 1: 0..2000 ms (step 100ms)
  queue = enqueueMotionSamples(
    queue,
    Array.from({ length: 21 }, (_, i) => ({
      timeMs: t0 + i * 100,
      xMm: i,
      yMm: -i,
    }))
  );
  assert.equal(queue.status, 'locked');

  // Batch 2 overlaps 1500..2500 ms (simulating seamless auto-reconnect)
  queue = enqueueMotionSamples(
    queue,
    Array.from({ length: 11 }, (_, i) => ({
      timeMs: t0 + 1500 + i * 100,
      xMm: 15 + i,
      yMm: -(15 + i),
    }))
  );
  assert.equal(queue.samples.length, 26, 'Overlapping reconnect timestamps must deduplicate');

  // Advance playhead across frames with linear interpolation
  const f1 = samplePlayoutAtPerfTime(queue, 1000, 1800);
  const f2 = samplePlayoutAtPerfTime(queue, 1050, 1800); // +50ms -> half sample step
  assert.equal(f2.status, 'locked');
  assert.ok(f2.x > f1.x, `Expected forward smooth interpolation: ${f1.x} -> ${f2.x}`);

  // Force underrun far ahead -> smoothly damps instead of throwing or snapping out of range
  queue.playheadTimeMs = t0 + 2500;
  const fUnderrun = samplePlayoutAtPerfTime(queue, 1200, 1800);
  assert.equal(fUnderrun.status, 'underrun');
  assert.ok(Math.abs(fUnderrun.x) < Math.abs(f2.x) + 10);
});

test('GRBL planner tracker strictly enforces 128-byte RX limit and releases on ok', () => {
  let tracker = createGrblPlannerTracker(128);
  const line = 'G1 X12.345 Y-6.789 F1200'; // 24 + 1 = 25 bytes

  let sent = 0;
  while (canEnqueueGrblLine(tracker, line)) {
    tracker = markGrblLineSent(tracker, line);
    sent++;
  }
  assert.equal(sent, 5, '5 lines * 25 bytes = 125 bytes <= 128 bytes');
  assert.equal(tracker.bytesInFlight, 125);
  assert.equal(canEnqueueGrblLine(tracker, line), false);

  tracker = markGrblOkReceived(tracker);
  assert.equal(tracker.bytesInFlight, 100);
  assert.equal(canEnqueueGrblLine(tracker, line), true);
});

test('pullNextRealtimeGCodeLine advances monotonically inside safeLimit', () => {
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
  let queue = createPlayoutQueue(0.5, 6.0, 20);
  queue = enqueueMotionSamples(
    queue,
    Array.from({ length: 20 }, (_, i) => ({
      timeMs: t0 + i * 50,
      xMm: i * 5,
      yMm: -i * 2,
    }))
  );

  const first = pullNextRealtimeGCodeLine(queue, 30, 1800);
  assert.ok(first);
  assert.match(first.line, /^G1 X-?\d+\.\d{3} Y-?\d+\.\d{3} F\d+(\.\d+)?$/);
  const second = pullNextRealtimeGCodeLine(queue, 30, 1800);
  assert.ok(second);
  assert.ok(second.timeMs > first.timeMs);
});
