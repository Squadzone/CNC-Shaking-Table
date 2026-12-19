import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGCodeToSegments,
  sampleSimulationAtTime,
  buildTrailPoints,
  parseGrblStatusReport,
  clampJogTarget,
} from './cncSimulation';
import {
  generateRealisticEarthquake,
  encodeMiniSEED,
  parseMiniSEEDBinary,
  selectBestComponents,
} from './mseedParser';
import { processEarthquakeSignal } from './signalProcessing';
import { projectIso, getVisualDisplacement } from './cncIsometricRenderer';

test('parseGCodeToSegments parses G0 and G1 moves with correct distance and duration', () => {
  const lines = [
    '; header',
    'G21',
    'G90',
    'G0 X0 Y0',
    'G1 X30 Y0 F1800', // 30mm @ 1800 mm/min = 30 mm/s -> 1.0 sec
    'G1 X30 Y40 F1200', // 40mm @ 1200 mm/min = 20 mm/s -> 2.0 sec
  ];

  const { segments, totalDurationSec } = parseGCodeToSegments(lines, 1800);
  assert.equal(segments.length, 3);
  assert.equal(segments[1].distance, 30);
  assert.ok(Math.abs(segments[1].durationSec - 1.0) < 1e-6);
  assert.equal(segments[2].distance, 40);
  assert.ok(Math.abs(segments[2].durationSec - 2.0) < 1e-6);
  assert.ok(Math.abs(totalDurationSec - 3.01) < 1e-6);
});

test('sampleSimulationAtTime interpolates position accurately across segments', () => {
  const lines = [
    'G0 X0 Y0',
    'G1 X20 Y0 F1200',
    'G1 X20 Y20 F1200',
  ];

  const { segments, totalDurationSec } = parseGCodeToSegments(lines, 1200);
  const midFirst = sampleSimulationAtTime(segments, totalDurationSec, 0.51, 60);
  assert.ok(Math.abs(midFirst.x - 10) < 0.5);
  assert.ok(Math.abs(midFirst.y - 0) < 0.5);
  assert.equal(midFirst.isSafe, true);

  const endState = sampleSimulationAtTime(segments, totalDurationSec, totalDurationSec, 60);
  assert.equal(endState.x, 20);
  assert.equal(endState.y, 20);
  assert.equal(endState.progress, 1);
  assert.equal(endState.feedrate, 0);
});

test('buildTrailPoints collects points up to elapsed time', () => {
  const lines = [
    'G1 X10 Y0 F1200',
    'G1 X10 Y10 F1200',
    'G1 X0 Y10 F1200',
  ];
  const { segments } = parseGCodeToSegments(lines, 1200);
  const trail = buildTrailPoints(segments, 0.75, 100);
  assert.equal(trail.length, 2);
  assert.equal(trail[0].x, 10);
  assert.equal(trail[0].y, 0);
  assert.equal(trail[1].x, 10);
  assert.ok(trail[1].y > 0 && trail[1].y < 10);
});

test('parseGrblStatusReport parses WPos, MPos, WCO, and FS fields', () => {
  const runReport = parseGrblStatusReport('<Run|MPos:15.250,-8.500,0.000|FS:1620,0>');
  assert.ok(runReport);
  assert.equal(runReport.state, 'Run');
  assert.equal(runReport.x, 15.25);
  assert.equal(runReport.y, -8.5);
  assert.equal(runReport.isMPos, true);
  assert.equal(runReport.feedrate, 1620);

  const wposReport = parseGrblStatusReport('<Idle|WPos:0.000,-12.340,0.000|FS:0,0|WCO:5.000,5.000,0.000>');
  assert.ok(wposReport);
  assert.equal(wposReport.state, 'Idle');
  assert.equal(wposReport.isMPos, false);
  assert.equal(wposReport.y, -12.34);
  assert.equal(wposReport.wcoX, 5);
});

test('MiniSEED 3-component and 1-component encode/decode round-trip and optimal mapping', () => {
  const eq3 = generateRealisticEarthquake('3c', 6, 100);
  assert.equal(eq3.channels.length, 3);
  assert.equal(eq3.mapping.xChannelId, 'XX.SMPL.00.BHE');
  assert.equal(eq3.mapping.yChannelId, 'XX.SMPL.00.BHN');

  const mseedBytes = encodeMiniSEED(eq3.channels);
  assert.equal(mseedBytes.length % 512, 0);

  const decoded = parseMiniSEEDBinary(mseedBytes);
  assert.equal(decoded.channels.length, 3);
  assert.equal(decoded.samplingRate, 100);
  assert.equal(decoded.defaultMapping.xChannelId, 'XX.SMPL.00.BHE');
  assert.equal(decoded.defaultMapping.yChannelId, 'XX.SMPL.00.BHN');
  assert.deepEqual(decoded.channels[0].samples.slice(0, 50), eq3.channels[0].samples.slice(0, 50));

  const eq1 = generateRealisticEarthquake('1c', 6, 100);
  assert.equal(eq1.channels.length, 1);
  assert.equal(eq1.mapping.xChannelId, 'XX.SMPL.00.BHE');
  assert.equal(eq1.mapping.yChannelId, 'NONE');
  assert.ok(eq1.y.every((v) => v === 0));

  const zOnlyMapping = selectBestComponents([
    {
      id: 'IA.UGM.00.BHZ',
      network: 'IA',
      station: 'UGM',
      location: '00',
      channel: 'BHZ',
      samplingRate: 100,
      samples: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    },
  ]);
  assert.equal(zOnlyMapping.xChannelId, 'IA.UGM.00.BHZ');
  assert.equal(zOnlyMapping.yChannelId, 'NONE');
});

test('processEarthquakeSignal keeps displacement within safety limit and generates valid G-Code', () => {
  const eq = generateRealisticEarthquake('3c', 8, 100);
  const result = processEarthquakeSignal(
    eq,
    { samplingRate: 100, highPassCutoff: 0.3, manualScale: 5.0, unit: 'counts' },
    {
      ballscrewPitch: 4,
      motorBeltMotorT: 16,
      motorBeltScrewT: 40,
      microstep: 8,
      maxFeedrate: 1800,
      safetyMargin: 15,
      tableSize: 150,
    }
  );

  assert.ok(result.maxDispX <= 60.01);
  assert.ok(result.maxDispY <= 60.01);
  assert.ok(result.gcodeLines.some((l) => l.startsWith('G21')));
  assert.ok(result.gcodeLines.some((l) => l.startsWith('G1 X')));
});

test('clampJogTarget keeps manual X+/X-/Y+/Y- jog moves inside safe table boundary', () => {
  const move1 = clampJogTarget(0, 0, 10, 0, 60);
  assert.deepEqual(move1, { nextX: 10, nextY: 0, clampedDx: 10, clampedDy: 0 });

  const moveClamped = clampJogTarget(55, -58, 10, -10, 60);
  assert.deepEqual(moveClamped, { nextX: 60, nextY: -60, clampedDx: 5, clampedDy: -2 });
});

test('antiStallScale preserves waveform frequency while eliminating feedrate clamping and unsafe RPM', () => {
  const eq = generateRealisticEarthquake('3c', 12, 100);
  const baseParams = {
    ballscrewPitch: 4,
    motorBeltMotorT: 16,
    motorBeltScrewT: 40,
    microstep: 4,
    maxFeedrate: 2400,
    safetyMargin: 15,
    tableSize: 150,
    maxSafeRpm: 850,
    antiStallScale: true,
    optimizeBufferSegments: true,
  };

  const withoutGuard = processEarthquakeSignal(
    eq,
    { samplingRate: 100, highPassCutoff: 0.3, manualScale: 10.0, unit: 'counts' },
    { ...baseParams, antiStallScale: false, optimizeBufferSegments: false }
  );

  const withGuard = processEarthquakeSignal(
    eq,
    { samplingRate: 100, highPassCutoff: 0.3, manualScale: 10.0, unit: 'counts' },
    baseParams
  );

  assert.ok(withoutGuard.clampedCount > 0);
  assert.equal(withGuard.clampedCount, 0);
  assert.ok(withGuard.peakMotorRpm <= 850);
  assert.ok(withGuard.velocityScaleApplied < 1);
  // Dominant frequency stays identical because scaling is uniform across all samples
  assert.equal(withGuard.dominantFreqX, withoutGuard.dominantFreqX);
  assert.equal(withGuard.dominantFreqY, withoutGuard.dominantFreqY);

  // Buffer segment optimization still matches real-time earthquake duration
  const parsed = parseGCodeToSegments(withGuard.gcodeLines, baseParams.maxFeedrate);
  assert.ok(Math.abs(parsed.totalDurationSec - 12.0) < 0.25);
});

test('projectIso and getVisualDisplacement map axes cleanly and clamp visual travel', () => {
  const cam = { originX: 300, originY: 200, scale: 1 };
  const p0 = projectIso({ x: 0, y: 0, z: 0 }, cam);
  const px = projectIso({ x: 100, y: 0, z: 0 }, cam);
  const py = projectIso({ x: 0, y: 100, z: 0 }, cam);
  const pz = projectIso({ x: 0, y: 0, z: 50 }, cam);

  // +X goes down-right, +Y goes up-right, +Z goes straight up
  assert.ok(px.x > p0.x && px.y > p0.y);
  assert.ok(py.x > p0.x && py.y < p0.y);
  assert.ok(pz.x === p0.x && pz.y < p0.y);

  assert.deepEqual(getVisualDisplacement(3, -2, 4, 58), { vx: 12, vy: -8 });
  assert.deepEqual(getVisualDisplacement(40, -50, 4, 58), { vx: 58, vy: -58 });
});
