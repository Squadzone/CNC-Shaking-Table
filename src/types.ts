export type InputUnit = 'counts' | 'ms';

export interface MechanicalParams {
  ballscrewPitch: number; // mm per rev, default 4 (SFU1204)
  motorBeltMotorT: number; // 16
  motorBeltScrewT: number; // 40
  microstep: number; // 8 or 4 (1/8 or 1/4)
  maxFeedrate: number; // mm/min, default 1800 (for 1/8) or 3600 (for 1/4)
  safetyMargin: number; // mm, default 15 (table 150x150 -> max radius 75 - 15 = 60mm)
  tableSize: number; // mm, default 150
  maxSafeRpm?: number; // Safe NEMA 23 motor RPM limit before torque drops, default 850
  acceleration?: number; // GRBL $120/$121 (mm/s^2), default 250
  junctionDeviation?: number; // GRBL $11 (mm), default 0.03
  antiStallScale?: boolean; // Uniformly scale amplitude to prevent motor stall & feedrate clamping
  optimizeBufferSegments?: boolean; // Merge sub-0.015mm micro-segments while keeping exact timing
}

export interface SignalParams {
  samplingRate: number; // Hz, default 100
  highPassCutoff: number; // Hz, default 0.3
  manualScale: number; // multiplier, default 1.0
  unit: InputUnit;
}

export interface SeedChannel {
  id: string; // e.g. "XX.SMPL.00.BHE"
  network: string;
  station: string;
  location: string;
  channel: string; // e.g. "BHE", "BHN", "BHZ"
  samplingRate: number;
  samples: number[];
}

export interface ComponentMapping {
  xChannelId: string;
  yChannelId: string; // 'NONE' if 1-component X-only mode
  recommendationNote: string;
}

export interface ProcessingResult {
  time: number[];
  rawX: number[];
  rawY: number[];
  dispX: number[]; // mm
  dispY: number[]; // mm
  gcodeLines: string[];
  maxDispX: number;
  maxDispY: number;
  clampedCount: number;
  fftFreqs: number[];
  fftMagX: number[];
  fftMagY: number[];
  dominantFreqX: number;
  dominantFreqY: number;
  peakRequiredFeedrate: number;
  peakMotorRpm: number;
  peakStepRateKhz: number;
  velocityScaleApplied: number;
}

export interface LiveMachineStatus {
  connected: boolean;
  state: string;
  x: number;
  y: number;
  feedrate: number;
  activeLine: string;
  source: 'grbl-status' | 'gcode-stream' | 'virtual-sim';
}
