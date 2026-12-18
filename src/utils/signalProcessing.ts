import { MechanicalParams, ProcessingResult, SignalParams } from '../types';
import { EarthquakeData } from './mseedParser';

// Demean signal
function demean(arr: number[]): number[] {
  if (arr.length === 0) return [];
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return arr.map(v => v - mean);
}

// 1st order High-Pass Filter
function highPassFilter(data: number[], cutoff: number, dt: number): number[] {
  if (data.length === 0) return [];
  const rc = 1 / (2 * Math.PI * cutoff);
  const alpha = rc / (rc + dt);
  const filtered = new Array(data.length);
  filtered[0] = data[0];
  for (let i = 1; i < data.length; i++) {
    filtered[i] = alpha * (filtered[i - 1] + data[i] - data[i - 1]);
  }
  return filtered;
}

// Trapezoidal integration
function integrate(data: number[], dt: number): number[] {
  if (data.length === 0) return [];
  const result = new Array(data.length);
  result[0] = 0;
  let sum = 0;
  for (let i = 1; i < data.length; i++) {
    sum += 0.5 * (data[i - 1] + data[i]) * dt;
    result[i] = sum;
  }
  return result;
}

// Compute FFT magnitude spectrum with Hanning window
function computeFFT(signal: number[], dt: number): { freqs: number[]; mag: number[]; dominantFreq: number } {
  const n = Math.min(signal.length, 2048); // limit for performance
  if (n < 16) return { freqs: [0], mag: [0], dominantFreq: 0 };

  const fs = 1 / dt;
  const real = new Array(n);
  const imag = new Array(n);
  const hanning = new Array(n);

  // Apply Hanning window & demean segment
  const segMean = signal.slice(0, n).reduce((a, b) => a + b, 0) / n;
  for (let i = 0; i < n; i++) {
    hanning[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = (signal[i] - segMean) * hanning[i];
    imag[i] = 0;
  }

  // Simple DFT for power spectrum (or basic FFT)
  const numFreqs = Math.floor(n / 2);
  const freqs = new Array(numFreqs);
  const mag = new Array(numFreqs);

  let maxMag = -1;
  let dominantFreq = 0;

  for (let k = 0; k < numFreqs; k++) {
    const f = (k * fs) / n;
    freqs[k] = Number(f.toFixed(2));

    let sumReal = 0;
    let sumImag = 0;
    for (let t = 0; t < n; t++) {
      const angle = (2 * Math.PI * k * t) / n;
      sumReal += real[t] * Math.cos(angle);
      sumImag -= real[t] * Math.sin(angle);
    }
    const m = Math.sqrt(sumReal * sumReal + sumImag * sumImag) / n;
    mag[k] = Number(m.toFixed(3));

    if (f >= 0.5 && f <= 20 && mag[k] > maxMag) {
      maxMag = mag[k];
      dominantFreq = freqs[k];
    }
  }

  return { freqs, mag, dominantFreq: dominantFreq || 1.5 };
}

export interface MechanicalKinematics {
  beltRatio: number;
  mmPerMotorRev: number;
  stepsPerMm: number;
  safeFeedByRpm: number;
  effectiveMaxFeedrate: number;
}

export function computeMechanicalKinematics(mechParams: MechanicalParams): MechanicalKinematics {
  const motorT = Math.max(1, mechParams.motorBeltMotorT || 16);
  const screwT = Math.max(1, mechParams.motorBeltScrewT || 40);
  const beltRatio = screwT / motorT; // 2.5 for 16T:40T
  const pitch = Math.max(0.5, mechParams.ballscrewPitch || 4);
  const mmPerMotorRev = pitch / beltRatio; // 1.6 mm/rev for 4mm pitch & 2.5:1
  const stepsPerMm = (200 * mechParams.microstep * beltRatio) / pitch;
  const maxSafeRpm = Math.max(100, mechParams.maxSafeRpm ?? 850);
  const safeFeedByRpm = maxSafeRpm * mmPerMotorRev;
  const effectiveMaxFeedrate = Math.max(100, Math.min(mechParams.maxFeedrate, safeFeedByRpm));

  return {
    beltRatio,
    mmPerMotorRev,
    stepsPerMm,
    safeFeedByRpm,
    effectiveMaxFeedrate,
  };
}

export function processEarthquakeSignal(
  raw: EarthquakeData,
  sigParams: SignalParams,
  mechParams: MechanicalParams
): ProcessingResult {
  const dt = 1 / sigParams.samplingRate;
  const time = raw.time;
  const kinematics = computeMechanicalKinematics(mechParams);

  // 1. Demean raw X and Y
  const demX = demean(raw.x);
  const demY = demean(raw.y);

  // 2. High-pass filter raw signal
  const hpX = highPassFilter(demX, sigParams.highPassCutoff, dt);
  const hpY = highPassFilter(demY, sigParams.highPassCutoff, dt);

  // 3. Integration 1x to get displacement
  const intX = integrate(hpX, dt);
  const intY = integrate(hpY, dt);

  // 4. Demean and high-pass displacement to remove integration drift
  const dispDemeanX = demean(intX);
  const dispDemeanY = demean(intY);
  const cleanX = highPassFilter(dispDemeanX, sigParams.highPassCutoff, dt);
  const cleanY = highPassFilter(dispDemeanY, sigParams.highPassCutoff, dt);

  // 5. Unit conversion & scaling
  let scaleFactor = sigParams.manualScale;
  if (sigParams.unit === 'ms') {
    for (let i = 0; i < cleanX.length; i++) {
      cleanX[i] *= 1000;
      cleanY[i] *= 1000;
    }
  } else {
    scaleFactor *= 0.025;
  }

  // Find max absolute displacement for auto-scaling
  let maxAbsX = 0;
  let maxAbsY = 0;
  for (let i = 0; i < cleanX.length; i++) {
    cleanX[i] *= scaleFactor;
    cleanY[i] *= scaleFactor;
    if (Math.abs(cleanX[i]) > maxAbsX) maxAbsX = Math.abs(cleanX[i]);
    if (Math.abs(cleanY[i]) > maxAbsY) maxAbsY = Math.abs(cleanY[i]);
  }

  // Safe limit from mechanical params (default ±60mm)
  const safeLimit = Math.max(5, mechParams.tableSize / 2 - mechParams.safetyMargin);
  const overallMax = Math.max(maxAbsX, maxAbsY);

  if (overallMax > safeLimit) {
    const posAutoScale = safeLimit / overallMax;
    for (let i = 0; i < cleanX.length; i++) {
      cleanX[i] *= posAutoScale;
      cleanY[i] *= posAutoScale;
    }
    maxAbsX *= posAutoScale;
    maxAbsY *= posAutoScale;
  }

  // 5b. Anti-Stall uniform velocity scaling (preserves exact waveform shape & frequency content)
  let rawPeakFeed = 0;
  for (let i = 1; i < cleanX.length; i++) {
    const dx = cleanX[i] - cleanX[i - 1];
    const dy = cleanY[i] - cleanY[i - 1];
    const dist = Math.sqrt(dx * dx + dy * dy);
    const speedMmPerMin = (dist / dt) * 60;
    if (speedMmPerMin > rawPeakFeed) rawPeakFeed = speedMmPerMin;
  }

  let velocityScaleApplied = 1.0;
  const useAntiStall = mechParams.antiStallScale ?? false;
  const targetMaxFeed = useAntiStall ? kinematics.effectiveMaxFeedrate : mechParams.maxFeedrate;

  if (useAntiStall && rawPeakFeed > targetMaxFeed && rawPeakFeed > 0) {
    // 0.98 safety headroom avoids floating-point rounding over targetMaxFeed
    velocityScaleApplied = (targetMaxFeed * 0.98) / rawPeakFeed;
    for (let i = 0; i < cleanX.length; i++) {
      cleanX[i] *= velocityScaleApplied;
      cleanY[i] *= velocityScaleApplied;
    }
    maxAbsX *= velocityScaleApplied;
    maxAbsY *= velocityScaleApplied;
  }

  // 6. Generate G-Code GRBL 1.1 (with optional buffer micro-segment optimization preserving exact dt)
  const gcodeLines: string[] = [];
  gcodeLines.push('; --- MiniSEED to CNC GRBL Shaking Table G-Code ---');
  gcodeLines.push(
    `; Table: ${mechParams.tableSize}x${mechParams.tableSize} mm, Safe Limit: ±${safeLimit} mm, Safe Feed: ${Math.round(targetMaxFeed)} mm/min`
  );
  gcodeLines.push('G21 ; Unit in millimeters');
  gcodeLines.push('G90 ; Absolute positioning');
  gcodeLines.push('G0 X0.000 Y0.000 ; Move to center origin');
  gcodeLines.push('M3 S1000 ; Enable driver / shaker');

  let clampedCount = 0;
  let peakRequiredFeedrate = 0;
  let peakAxisFeed = 0;
  const optimizeBuffer = mechParams.optimizeBufferSegments ?? false;
  const minMoveMm = 0.015;
  const maxMergedDt = 0.04;

  let lastEmittedIdx = 0;
  let lastEmittedX = 0;
  let lastEmittedY = 0;
  for (let i = 0; i < cleanX.length; i++) {
    if (i === 0) {
      const x0 = Number(cleanX[0].toFixed(3));
      const y0 = Number(cleanY[0].toFixed(3));
      gcodeLines.push(`G1 X${x0.toFixed(3)} Y${y0.toFixed(3)} F${Math.round(targetMaxFeed)}`);
      lastEmittedIdx = 0;
      lastEmittedX = x0;
      lastEmittedY = y0;
      continue;
    }

    const isLast = i === cleanX.length - 1;
    const targetX = Number(cleanX[i].toFixed(3));
    const targetY = Number(cleanY[i].toFixed(3));
    const dx = targetX - lastEmittedX;
    const dy = targetY - lastEmittedY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const segmentDt = (i - lastEmittedIdx) * dt;

    if (optimizeBuffer && !isLast && dist < minMoveMm && segmentDt < maxMergedDt) {
      continue;
    }

    if (dist < 0.001) {
      gcodeLines.push(`G4 P${segmentDt.toFixed(3)} ; Dwell seismic micro-pause`);
      lastEmittedIdx = i;
      continue;
    }

    const calculatedFeed = segmentDt > 0 ? (dist / segmentDt) * 60 : 0;
    const maxAxisSpeed = (Math.max(Math.abs(dx), Math.abs(dy)) / segmentDt) * 60;
    if (calculatedFeed > peakRequiredFeedrate) peakRequiredFeedrate = calculatedFeed;

    let feed: number = Math.round(targetMaxFeed);
    if (calculatedFeed <= targetMaxFeed) {
      feed = calculatedFeed < 20
        ? Number(Math.max(0.5, calculatedFeed).toFixed(1))
        : Math.round(calculatedFeed);
      if (maxAxisSpeed > peakAxisFeed) peakAxisFeed = maxAxisSpeed;
    } else {
      clampedCount++;
      peakAxisFeed = Math.max(peakAxisFeed, targetMaxFeed);
    }

    gcodeLines.push(`G1 X${targetX.toFixed(3)} Y${targetY.toFixed(3)} F${feed}`);
    lastEmittedIdx = i;
    lastEmittedX = targetX;
    lastEmittedY = targetY;
  }

  gcodeLines.push('G0 X0.000 Y0.000 ; Return to home / center');
  gcodeLines.push('M5 ; Stop');
  gcodeLines.push('M30 ; Program end');

  const effectivePeakFeed = Math.min(peakRequiredFeedrate, targetMaxFeed);
  const peakMotorRpm = effectivePeakFeed / kinematics.mmPerMotorRev;
  // Simultaneous worst-case 2-axis step rate (steps/sec -> kHz)
  let peakCombinedStepsPerSec = 0;
  for (let i = 1; i < cleanX.length; i++) {
    const vx = Math.abs(cleanX[i] - cleanX[i - 1]) / dt;
    const vy = Math.abs(cleanY[i] - cleanY[i - 1]) / dt;
    const vVec = Math.hypot(vx, vy) * 60;
    const scaleClamp = vVec > targetMaxFeed && vVec > 0 ? targetMaxFeed / vVec : 1;
    const combinedRate = (vx + vy) * scaleClamp * kinematics.stepsPerMm;
    if (combinedRate > peakCombinedStepsPerSec) peakCombinedStepsPerSec = combinedRate;
  }

  // 7. FFT Spectrum
  const fftX = computeFFT(cleanX, dt);
  const fftY = computeFFT(cleanY, dt);

  return {
    time,
    rawX: raw.x,
    rawY: raw.y,
    dispX: cleanX,
    dispY: cleanY,
    gcodeLines,
    maxDispX: Number(maxAbsX.toFixed(2)),
    maxDispY: Number(maxAbsY.toFixed(2)),
    clampedCount,
    fftFreqs: fftX.freqs,
    fftMagX: fftX.mag,
    fftMagY: fftY.mag,
    dominantFreqX: fftX.dominantFreq,
    dominantFreqY: fftY.dominantFreq,
    peakRequiredFeedrate: Math.round(effectivePeakFeed),
    peakMotorRpm: Math.round(peakMotorRpm),
    peakStepRateKhz: Number((peakCombinedStepsPerSec / 1000).toFixed(1)),
    velocityScaleApplied: Number(velocityScaleApplied.toFixed(3)),
  };
}
