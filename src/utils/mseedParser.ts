import { ComponentMapping, SeedChannel } from '../types';

/**
 * MiniSEED (.mseed) Parser, Encoder, & Realistic Earthquake Generator
 * Supports 1-component and 3-component SEED records (Steim-1, Steim-2, Int16, Int32, Float32, Float64).
 */

export interface EarthquakeData {
  time: number[];
  x: number[];
  y: number[];
  samplingRate: number;
  channels: SeedChannel[];
  mapping: ComponentMapping;
}

export interface ParsedMiniSeedBundle {
  channels: SeedChannel[];
  samplingRate: number;
  defaultMapping: ComponentMapping;
}

/**
 * Determine optimal X-Y component mapping for a 2-axis horizontal CNC shaking table.
 * - 3-component (*E/*1, *N/*2, *Z): picks Horizontal East/1 -> X and North/2 -> Y.
 * - 1-component: picks that component -> X and Y = NONE (pure 1-axis linear motion).
 */
export function selectBestComponents(channels: SeedChannel[]): ComponentMapping {
  if (channels.length === 0) {
    return {
      xChannelId: '',
      yChannelId: 'NONE',
      recommendationNote: 'Tidak ada komponen MiniSEED ditemukan.',
    };
  }

  if (channels.length === 1) {
    const ch = channels[0];
    return {
      xChannelId: ch.id,
      yChannelId: 'NONE',
      recommendationNote: `Terdeteksi 1 komponen (${ch.channel}). Otomatis dipetakan ke Sumbu X (Sumbu Y = 0 mm) agar gerakan 1D akurat tanpa distorsi.`,
    };
  }

  const findBySuffix = (suffixes: string[]) =>
    channels.find((c) => suffixes.some((s) => c.channel.toUpperCase().endsWith(s)));

  const eastOr1 = findBySuffix(['E', '1']);
  const northOr2 = findBySuffix(['N', '2']);
  const vertical = findBySuffix(['Z']);

  if (eastOr1 && northOr2) {
    return {
      xChannelId: eastOr1.id,
      yChannelId: northOr2.id,
      recommendationNote: vertical
        ? `Optimal 3-Komponen: Sumbu X = ${eastOr1.channel} (Timur-Barat), Sumbu Y = ${northOr2.channel} (Utara-Selatan). Komponen vertikal ${vertical.channel} dilewati karena meja CNC 2-sumbu bergerak horizontal.`
        : `Optimal 2-Komponen Horizontal: Sumbu X = ${eastOr1.channel}, Sumbu Y = ${northOr2.channel}.`,
    };
  }

  // Fallback for 2+ non-standard channels
  const nonZ = channels.filter((c) => !c.channel.toUpperCase().endsWith('Z'));
  if (nonZ.length >= 2) {
    return {
      xChannelId: nonZ[0].id,
      yChannelId: nonZ[1].id,
      recommendationNote: `Dipilih 2 komponen horizontal: Sumbu X = ${nonZ[0].channel}, Sumbu Y = ${nonZ[1].channel}.`,
    };
  }

  return {
    xChannelId: channels[0].id,
    yChannelId: channels[1].id,
    recommendationNote: `Dipilih 2 komponen tersedia: Sumbu X = ${channels[0].channel}, Sumbu Y = ${channels[1].channel}.`,
  };
}

export function buildEarthquakeDataFromChannels(
  channels: SeedChannel[],
  mapping: ComponentMapping
): EarthquakeData {
  const chX = channels.find((c) => c.id === mapping.xChannelId) || channels[0];
  const chY =
    mapping.yChannelId === 'NONE'
      ? null
      : channels.find((c) => c.id === mapping.yChannelId) || null;

  const samplingRate = chX?.samplingRate || 100;
  const xSamples = chX ? chX.samples : [];
  const len = chY ? Math.min(xSamples.length, chY.samples.length) : xSamples.length;

  const time: number[] = new Array(len);
  const x: number[] = new Array(len);
  const y: number[] = new Array(len);

  for (let i = 0; i < len; i++) {
    time[i] = Number((i / samplingRate).toFixed(3));
    x[i] = xSamples[i];
    y[i] = chY ? chY.samples[i] : 0;
  }

  return {
    time,
    x,
    y,
    samplingRate,
    channels,
    mapping,
  };
}

// Deterministic pseudo-random helper for reproducible seismic coda/noise
function seededNoise(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/**
 * Generate realistic tectonic earthquake waveform modeled after broadband seismic records
 * (station IA.BBJI.00, 100 Hz, P-wave onset + S-wave + dispersive surface waves + coda decay).
 */
export function generateRealisticEarthquake(
  mode: '3c' | '1c' = '3c',
  durationSec = 24,
  samplingRate = 100
): EarthquakeData {
  const totalPoints = durationSec * samplingRate;
  const dt = 1 / samplingRate;

  const bheSamples: number[] = new Array(totalPoints);
  const bhnSamples: number[] = new Array(totalPoints);
  const bhzSamples: number[] = new Array(totalPoints);

  const pOnset = 2.5;
  const sOnset = 5.8;

  for (let i = 0; i < totalPoints; i++) {
    const t = i * dt;

    // 1. Pre-event microseism background
    const micro =
      0.03 * Math.sin(2 * Math.PI * 0.28 * t) + 0.025 * seededNoise(i + 17);

    // 2. P-wave packet (2.5s - 5.8s): high freq 5.2 - 7.5 Hz, strongest on vertical Z
    let pEnv = 0;
    if (t >= pOnset) {
      const tp = t - pOnset;
      pEnv = Math.min(1, tp / 0.35) * Math.exp(-tp / 1.8);
    }
    const pWave =
      pEnv *
      (0.55 * Math.sin(2 * Math.PI * 5.6 * t + 0.4) +
        0.35 * Math.sin(2 * Math.PI * 7.2 * t + 1.1) +
        0.2 * seededNoise(i * 3 + 5));

    // 3. S-wave & dispersive surface wave main shock (5.8s - 15s)
    let sEnv = 0;
    if (t >= sOnset) {
      const ts = t - sOnset;
      // Fast rise, multi-pulse rupture envelope + exponential coda decay
      const mainPulse = Math.pow(ts / 2.2, 1.3) * Math.exp(1.3 * (1 - ts / 2.2));
      const afterPulse = 0.65 * Math.exp(-Math.pow(ts - 5.4, 2) / 5.5);
      const coda = 0.3 * Math.exp(-ts / 6.5);
      sEnv = Math.min(1.35, Math.max(0, mainPulse * 0.85 + afterPulse + coda));
    }

    // Dispersive crustal frequencies (1.4 Hz - 3.1 Hz)
    const fDisp1 = 1.55 + 0.25 * Math.sin(0.35 * t);
    const fDisp2 = 2.35 - 0.2 * Math.cos(0.25 * t);
    const fDisp3 = 3.15;

    const sWaveE =
      sEnv *
      (0.95 * Math.sin(2 * Math.PI * fDisp1 * t + 0.2) +
        0.72 * Math.sin(2 * Math.PI * fDisp2 * t + 1.35) +
        0.32 * Math.sin(2 * Math.PI * fDisp3 * t + 2.1) +
        0.18 * seededNoise(i * 7 + 11));

    const sWaveN =
      sEnv *
      (0.85 * Math.cos(2 * Math.PI * (fDisp1 * 0.94) * t + 0.85) +
        0.78 * Math.sin(2 * Math.PI * (fDisp2 * 1.06) * t - 0.4) +
        0.28 * Math.cos(2 * Math.PI * fDisp3 * t + 0.7) +
        0.16 * seededNoise(i * 11 + 29));

    const sWaveZ =
      sEnv *
      0.52 *
      (Math.sin(2 * Math.PI * 1.9 * t + 1.0) +
        0.45 * Math.sin(2 * Math.PI * 2.9 * t));

    // Scale to realistic broadband integer counts
    bheSamples[i] = Math.round((micro + 0.28 * pWave + sWaveE) * 18000);
    bhnSamples[i] = Math.round((micro + 0.25 * pWave + sWaveN) * 16500);
    bhzSamples[i] = Math.round((micro + 0.95 * pWave + sWaveZ) * 14000);
  }

  const channels: SeedChannel[] =
    mode === '1c'
      ? [
          {
            id: 'IA.BBJI.00.BHE',
            network: 'IA',
            station: 'BBJI',
            location: '00',
            channel: 'BHE',
            samplingRate,
            samples: bheSamples,
          },
        ]
      : [
          {
            id: 'IA.BBJI.00.BHE',
            network: 'IA',
            station: 'BBJI',
            location: '00',
            channel: 'BHE',
            samplingRate,
            samples: bheSamples,
          },
          {
            id: 'IA.BBJI.00.BHN',
            network: 'IA',
            station: 'BBJI',
            location: '00',
            channel: 'BHN',
            samplingRate,
            samples: bhnSamples,
          },
          {
            id: 'IA.BBJI.00.BHZ',
            network: 'IA',
            station: 'BBJI',
            location: '00',
            channel: 'BHZ',
            samplingRate,
            samples: bhzSamples,
          },
        ];

  const mapping = selectBestComponents(channels);
  return buildEarthquakeDataFromChannels(channels, mapping);
}

/**
 * Encode SeedChannel[] into a standard 512-byte Big-Endian MiniSEED binary
 * (FSDH 48 bytes + Blockette 1000 8 bytes + Int32 BE data payload, 112 samples/record).
 */
export function encodeMiniSEED(channels: SeedChannel[]): Uint8Array {
  const RECORD_SIZE = 512;
  const DATA_OFFSET = 64;
  const SAMPLES_PER_RECORD = (RECORD_SIZE - DATA_OFFSET) / 4; // 112 int32 samples per 512B record

  const records: Uint8Array[] = [];
  let seqNum = 1;

  const padAscii = (str: string, len: number) =>
    str.slice(0, len).padEnd(len, ' ');

  for (const ch of channels) {
    const samples = ch.samples;
    const rate = Math.max(1, Math.round(ch.samplingRate));

    for (let idx = 0; idx < samples.length; idx += SAMPLES_PER_RECORD) {
      const chunk = samples.slice(idx, idx + SAMPLES_PER_RECORD);
      const rec = new Uint8Array(RECORD_SIZE);
      const view = new DataView(rec.buffer);

      // Sequence number (6 ASCII digits) + 'D' + ' '
      const seqStr = String(seqNum++).padStart(6, '0').slice(-6);
      const headerMeta =
        seqStr +
        'D ' +
        padAscii(ch.station, 5) +
        padAscii(ch.location, 2) +
        padAscii(ch.channel, 3) +
        padAscii(ch.network, 2);

      for (let i = 0; i < 20; i++) {
        rec[i] = headerMeta.charCodeAt(i);
      }

      // BTIME (bytes 20..29) starting from 2026-01-01 00:00:00 + offset
      const startSec = idx / rate;
      const totalSec = Math.floor(startSec);
      const frac0001 = Math.round((startSec - totalSec) * 10000);
      const hour = Math.floor(totalSec / 3600) % 24;
      const min = Math.floor(totalSec / 60) % 60;
      const sec = totalSec % 60;

      view.setUint16(20, 2026, false); // year
      view.setUint16(22, 1, false); // day of year
      rec[24] = hour;
      rec[25] = min;
      rec[26] = sec;
      rec[27] = 0;
      view.setUint16(28, frac0001, false);

      view.setUint16(30, chunk.length, false); // numSamples
      view.setInt16(32, rate, false); // sample rate factor
      view.setInt16(34, 1, false); // sample rate multiplier
      rec[36] = 0; // activity flags
      rec[37] = 0; // IO flags
      rec[38] = 0; // quality flags
      rec[39] = 1; // 1 blockette follows (Blockette 1000)
      view.setInt32(40, 0, false); // time correction
      view.setUint16(44, DATA_OFFSET, false); // beginning of data
      view.setUint16(46, 48, false); // first blockette offset

      // Blockette 1000 at offset 48 (8 bytes)
      view.setUint16(48, 1000, false); // blockette type
      view.setUint16(50, 0, false); // next blockette offset
      rec[52] = 3; // encoding = 3 (32-bit integer, standard SEED)
      rec[53] = 1; // word order = 1 (Big-Endian)
      rec[54] = 9; // record length = 2^9 = 512 bytes
      rec[55] = 0; // reserved

      for (let s = 0; s < chunk.length; s++) {
        view.setInt32(DATA_OFFSET + s * 4, Math.round(chunk[s]), false);
      }

      records.push(rec);
    }
  }

  const totalBytes = records.length * RECORD_SIZE;
  const out = new Uint8Array(totalBytes);
  for (let i = 0; i < records.length; i++) {
    out.set(records[i], i * RECORD_SIZE);
  }
  return out;
}

function signExtend(val: number, bits: number): number {
  const shift = 32 - bits;
  return (val << shift) >> shift;
}

function decodeSteim(
  uint8: Uint8Array,
  dataStart: number,
  recordEnd: number,
  numSamples: number,
  littleEndian: boolean,
  isSteim2: boolean
): number[] {
  const samples: number[] = [];
  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
  let prev = 0;
  let firstSample = true;

  const pushDiff = (diff: number) => {
    if (samples.length >= numSamples) return;
    if (firstSample) {
      samples.push(prev);
      firstSample = false;
    } else {
      prev += diff;
      samples.push(prev);
    }
  };

  for (
    let frameOffset = dataStart;
    frameOffset + 64 <= recordEnd && samples.length < numSamples;
    frameOffset += 64
  ) {
    const nibbles = view.getUint32(frameOffset, littleEndian);
    for (let w = 1; w < 16 && samples.length < numSamples; w++) {
      const code = (nibbles >>> ((15 - w) * 2)) & 0x03;
      const wordPos = frameOffset + w * 4;

      if (frameOffset === dataStart && (w === 1 || w === 2)) {
        if (w === 1) {
          prev = view.getInt32(wordPos, littleEndian);
        }
        continue;
      }

      if (code === 0) continue;

      if (code === 1) {
        // 4 x 8-bit signed diffs (same for Steim-1 and Steim-2)
        for (let b = 0; b < 4 && samples.length < numSamples; b++) {
          const byteIdx = littleEndian ? wordPos + (3 - b) : wordPos + b;
          pushDiff(view.getInt8(byteIdx));
        }
      } else if (!isSteim2) {
        if (code === 2) {
          for (let h = 0; h < 2 && samples.length < numSamples; h++) {
            const halfIdx = littleEndian ? wordPos + (1 - h) * 2 : wordPos + h * 2;
            pushDiff(view.getInt16(halfIdx, littleEndian));
          }
        } else if (code === 3) {
          pushDiff(view.getInt32(wordPos, littleEndian));
        }
      } else {
        // Steim-2 decompression via top 2-bit dnib
        const word = view.getUint32(wordPos, littleEndian);
        const dnib = (word >>> 30) & 0x03;

        if (code === 2) {
          if (dnib === 1) {
            pushDiff(signExtend(word & 0x3fffffff, 30));
          } else if (dnib === 2) {
            pushDiff(signExtend((word >>> 15) & 0x7fff, 15));
            pushDiff(signExtend(word & 0x7fff, 15));
          } else if (dnib === 3) {
            pushDiff(signExtend((word >>> 20) & 0x3ff, 10));
            pushDiff(signExtend((word >>> 10) & 0x3ff, 10));
            pushDiff(signExtend(word & 0x3ff, 10));
          }
        } else if (code === 3) {
          if (dnib === 0) {
            for (let k = 4; k >= 0; k--) {
              pushDiff(signExtend((word >>> (k * 6)) & 0x3f, 6));
            }
          } else if (dnib === 1) {
            for (let k = 5; k >= 0; k--) {
              pushDiff(signExtend((word >>> (k * 5)) & 0x1f, 5));
            }
          } else if (dnib === 2) {
            for (let k = 6; k >= 0; k--) {
              pushDiff(signExtend((word >>> (k * 4)) & 0x0f, 4));
            }
          }
        }
      }
    }
  }

  return samples;
}

/**
 * Parse FDSN MiniSEED (.mseed) binary buffer into 1 or 3+ SEED channels.
 */
export function parseMiniSEEDBinary(uint8: Uint8Array): ParsedMiniSeedBundle {
  if (uint8.length < 64) {
    throw new Error('Ukuran file MiniSEED terlalu kecil (< 64 byte).');
  }

  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
  const decoder = new TextDecoder('ascii');
  const channelMap = new Map<string, SeedChannel>();
  let offset = 0;

  while (offset + 48 <= uint8.length) {
    const station = decoder.decode(uint8.slice(offset + 8, offset + 13)).trim() || 'STA';
    const location = decoder.decode(uint8.slice(offset + 13, offset + 15)).trim() || '00';
    const channel = decoder.decode(uint8.slice(offset + 15, offset + 18)).trim() || 'CH1';
    const network = decoder.decode(uint8.slice(offset + 18, offset + 20)).trim() || 'XX';
    const id = `${network}.${station}.${location}.${channel}`;

    const yearBE = view.getUint16(offset + 20, false);
    const littleEndianHeader = yearBE < 1900 || yearBE > 2100;

    const numSamples = view.getUint16(offset + 30, littleEndianHeader);
    const rateFactor = view.getInt16(offset + 32, littleEndianHeader);
    const rateMult = view.getInt16(offset + 34, littleEndianHeader);
    const dataOffsetRaw = view.getUint16(offset + 44, littleEndianHeader);
    const firstBlocketteOffset = view.getUint16(offset + 46, littleEndianHeader);

    let recRate = 100;
    if (rateFactor > 0 && rateMult > 0) {
      recRate = rateFactor * rateMult;
    } else if (rateFactor > 0 && rateMult < 0) {
      recRate = rateFactor / Math.abs(rateMult);
    } else if (rateFactor < 0 && rateMult > 0) {
      recRate = rateMult / Math.abs(rateFactor);
    } else if (rateFactor < 0 && rateMult < 0) {
      recRate = 1 / (Math.abs(rateFactor) * Math.abs(rateMult));
    }
    const samplingRate = recRate > 0 && recRate <= 2000 ? Math.round(recRate) : 100;

    let encoding = 3;
    let wordLittleEndian = littleEndianHeader;
    let recordSize = 512;

    let blkOffset = firstBlocketteOffset;
    let guard = 0;
    while (blkOffset >= 48 && offset + blkOffset + 8 <= uint8.length && guard < 10) {
      guard++;
      const blkType = view.getUint16(offset + blkOffset, littleEndianHeader);
      const nextBlk = view.getUint16(offset + blkOffset + 2, littleEndianHeader);
      if (blkType === 1000) {
        encoding = uint8[offset + blkOffset + 4];
        wordLittleEndian = uint8[offset + blkOffset + 5] === 0;
        const recExp = uint8[offset + blkOffset + 6];
        if (recExp >= 8 && recExp <= 16) {
          recordSize = 1 << recExp;
        }
        break;
      }
      if (nextBlk === 0 || nextBlk <= blkOffset) break;
      blkOffset = nextBlk;
    }

    const dataOffset = dataOffsetRaw >= 48 && dataOffsetRaw < recordSize ? dataOffsetRaw : 64;
    const recordEnd = Math.min(uint8.length, offset + recordSize);
    const targetSamples =
      numSamples > 0 ? numSamples : Math.floor((recordEnd - (offset + dataOffset)) / 4);

    let recSamples: number[] = [];
    if (encoding === 10 || encoding === 11) {
      recSamples = decodeSteim(
        uint8,
        offset + dataOffset,
        recordEnd,
        targetSamples,
        wordLittleEndian,
        encoding === 11
      );
    } else if (encoding === 1) {
      for (let p = offset + dataOffset; p + 2 <= recordEnd && recSamples.length < targetSamples; p += 2) {
        recSamples.push(view.getInt16(p, wordLittleEndian));
      }
    } else if (encoding === 4) {
      for (let p = offset + dataOffset; p + 4 <= recordEnd && recSamples.length < targetSamples; p += 4) {
        const val = view.getFloat32(p, wordLittleEndian);
        if (isFinite(val)) recSamples.push(val);
      }
    } else if (encoding === 5) {
      for (let p = offset + dataOffset; p + 8 <= recordEnd && recSamples.length < targetSamples; p += 8) {
        const val = view.getFloat64(p, wordLittleEndian);
        if (isFinite(val)) recSamples.push(val);
      }
    } else {
      for (let p = offset + dataOffset; p + 4 <= recordEnd && recSamples.length < targetSamples; p += 4) {
        const val = view.getInt32(p, wordLittleEndian);
        if (!isNaN(val) && Math.abs(val) < 2e9) recSamples.push(val);
      }
    }

    if (recSamples.length > 0) {
      const existing = channelMap.get(id);
      if (existing) {
        existing.samples.push(...recSamples);
      } else {
        channelMap.set(id, {
          id,
          network,
          station,
          location,
          channel,
          samplingRate,
          samples: recSamples,
        });
      }
    }

    offset += recordSize;
  }

  const channels = Array.from(channelMap.values()).filter((c) => c.samples.length >= 10);
  if (channels.length === 0) {
    throw new Error('File tidak berisi record MiniSEED yang valid.');
  }

  const defaultMapping = selectBestComponents(channels);
  return {
    channels,
    samplingRate: channels[0].samplingRate,
    defaultMapping,
  };
}

export async function parseUploadedMiniSEED(file: File): Promise<EarthquakeData> {
  const buffer = await file.arrayBuffer();
  const uint8 = new Uint8Array(buffer);
  const bundle = parseMiniSEEDBinary(uint8);
  return buildEarthquakeDataFromChannels(bundle.channels, bundle.defaultMapping);
}

export interface MiniSEEDTimedRecord {
  id: string;
  network: string;
  station: string;
  location: string;
  channel: string;
  samplingRate: number;
  startTimeMs: number;
  samples: number[];
}

function seedBtimeToEpochMs(
  year: number,
  dayOfYear: number,
  hour: number,
  min: number,
  sec: number,
  frac0001: number
): number {
  if (year < 1970 || year > 2100 || dayOfYear < 1 || dayOfYear > 366) {
    return Date.now();
  }
  const baseUtc = Date.UTC(year, 0, dayOfYear, hour, min, sec);
  return baseUtc + frac0001 / 10;
}

/**
 * Decode one or more MiniSEED records preserving each record's UTC startTimeMs.
 * Suitable for realtime 512-byte SeedLink packets and FDSNWS dataselect segments.
 */
export function decodeMiniSEEDRecordsWithTime(uint8: Uint8Array): MiniSEEDTimedRecord[] {
  if (uint8.length < 48) return [];

  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
  const decoder = new TextDecoder('ascii');
  const records: MiniSEEDTimedRecord[] = [];
  let offset = 0;

  while (offset + 48 <= uint8.length) {
    const station = decoder.decode(uint8.slice(offset + 8, offset + 13)).trim();
    const location = decoder.decode(uint8.slice(offset + 13, offset + 15)).trim() || '';
    const channel = decoder.decode(uint8.slice(offset + 15, offset + 18)).trim();
    const network = decoder.decode(uint8.slice(offset + 18, offset + 20)).trim();

    if (!station || !channel || !network) {
      offset += 512;
      continue;
    }

    const locNorm = location || '00';
    const id = `${network}.${station}.${locNorm}.${channel}`;

    const yearBE = view.getUint16(offset + 20, false);
    const littleEndianHeader = yearBE < 1900 || yearBE > 2100;

    const year = view.getUint16(offset + 20, littleEndianHeader);
    const dayOfYear = view.getUint16(offset + 22, littleEndianHeader);
    const hour = uint8[offset + 24];
    const min = uint8[offset + 25];
    const sec = uint8[offset + 26];
    const frac0001 = view.getUint16(offset + 28, littleEndianHeader);
    const startTimeMs = seedBtimeToEpochMs(year, dayOfYear, hour, min, sec, frac0001);

    const numSamples = view.getUint16(offset + 30, littleEndianHeader);
    const rateFactor = view.getInt16(offset + 32, littleEndianHeader);
    const rateMult = view.getInt16(offset + 34, littleEndianHeader);
    const dataOffsetRaw = view.getUint16(offset + 44, littleEndianHeader);
    const firstBlocketteOffset = view.getUint16(offset + 46, littleEndianHeader);

    let recRate = 20;
    if (rateFactor > 0 && rateMult > 0) {
      recRate = rateFactor * rateMult;
    } else if (rateFactor > 0 && rateMult < 0) {
      recRate = rateFactor / Math.abs(rateMult);
    } else if (rateFactor < 0 && rateMult > 0) {
      recRate = rateMult / Math.abs(rateFactor);
    } else if (rateFactor < 0 && rateMult < 0) {
      recRate = 1 / (Math.abs(rateFactor) * Math.abs(rateMult));
    }
    const samplingRate = recRate > 0 && recRate <= 2000 ? recRate : 20;

    let encoding = 3;
    let wordLittleEndian = littleEndianHeader;
    let recordSize = 512;

    let blkOffset = firstBlocketteOffset;
    let guard = 0;
    while (blkOffset >= 48 && offset + blkOffset + 8 <= uint8.length && guard < 10) {
      guard++;
      const blkType = view.getUint16(offset + blkOffset, littleEndianHeader);
      const nextBlk = view.getUint16(offset + blkOffset + 2, littleEndianHeader);
      if (blkType === 1000) {
        encoding = uint8[offset + blkOffset + 4];
        wordLittleEndian = uint8[offset + blkOffset + 5] === 0;
        const recExp = uint8[offset + blkOffset + 6];
        if (recExp >= 8 && recExp <= 16) {
          recordSize = 1 << recExp;
        }
        break;
      }
      if (nextBlk === 0 || nextBlk <= blkOffset) break;
      blkOffset = nextBlk;
    }

    const dataOffset = dataOffsetRaw >= 48 && dataOffsetRaw < recordSize ? dataOffsetRaw : 64;
    const recordEnd = Math.min(uint8.length, offset + recordSize);
    const targetSamples =
      numSamples > 0 ? numSamples : Math.floor((recordEnd - (offset + dataOffset)) / 4);

    let recSamples: number[] = [];
    if (encoding === 10 || encoding === 11) {
      recSamples = decodeSteim(
        uint8,
        offset + dataOffset,
        recordEnd,
        targetSamples,
        wordLittleEndian,
        encoding === 11
      );
    } else if (encoding === 1) {
      for (let p = offset + dataOffset; p + 2 <= recordEnd && recSamples.length < targetSamples; p += 2) {
        recSamples.push(view.getInt16(p, wordLittleEndian));
      }
    } else if (encoding === 4) {
      for (let p = offset + dataOffset; p + 4 <= recordEnd && recSamples.length < targetSamples; p += 4) {
        const val = view.getFloat32(p, wordLittleEndian);
        if (isFinite(val)) recSamples.push(val);
      }
    } else if (encoding === 5) {
      for (let p = offset + dataOffset; p + 8 <= recordEnd && recSamples.length < targetSamples; p += 8) {
        const val = view.getFloat64(p, wordLittleEndian);
        if (isFinite(val)) recSamples.push(val);
      }
    } else {
      for (let p = offset + dataOffset; p + 4 <= recordEnd && recSamples.length < targetSamples; p += 4) {
        const val = view.getInt32(p, wordLittleEndian);
        if (!isNaN(val) && Math.abs(val) < 2e9) recSamples.push(val);
      }
    }

    if (recSamples.length > 0) {
      records.push({
        id,
        network,
        station,
        location: locNorm,
        channel,
        samplingRate,
        startTimeMs,
        samples: recSamples,
      });
    }

    offset += recordSize;
  }

  return records;
}
