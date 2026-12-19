import { ComponentMapping, SeedChannel } from '../types';
import { EarthquakeData, MiniSEEDTimedRecord } from './mseedParser';

export type RealtimeTransportMode = 'auto' | 'fdsnws-https' | 'tcp-proxy';

export interface SeedlinkServerPreset {
  id: string;
  name: string;
  seedlinkHost: string;
  seedlinkPort: number;
  fdsnwsBaseUrl: string;
  defaultNetworks: string[];
  description: string;
}

export const SEEDLINK_SERVER_PRESETS: SeedlinkServerPreset[] = [
  {
    id: 'geofon',
    name: 'GEOFON GFZ',
    seedlinkHost: 'geofon.gfz.de',
    seedlinkPort: 18000,
    fdsnwsBaseUrl: 'https://geofon.gfz.de/fdsnws',
    defaultNetworks: ['GE', 'IA'],
    description: 'Jaringan global & regional GFZ Potsdam (default direkomendasikan)',
  },
  {
    id: 'iris',
    name: 'EarthScope / IRIS',
    seedlinkHost: 'rtserve.iris.washington.edu',
    seedlinkPort: 18000,
    fdsnwsBaseUrl: 'https://service.iris.edu/fdsnws',
    defaultNetworks: ['IU', 'II', 'GE'],
    description: 'Jaringan seismik broadband global EarthScope (GSN)',
  },
  {
    id: 'ethz',
    name: 'ETHZ Swiss',
    seedlinkHost: 'eida.ethz.ch',
    seedlinkPort: 18000,
    fdsnwsBaseUrl: 'https://eida.ethz.ch/fdsnws',
    defaultNetworks: ['CH'],
    description: 'Swiss Seismological Service (EIDA Node)',
  },
  {
    id: 'ingv',
    name: 'INGV Italia',
    seedlinkHost: 'rtserve.ingv.it',
    seedlinkPort: 18000,
    fdsnwsBaseUrl: 'https://webservices.ingv.it/fdsnws',
    defaultNetworks: ['IV', 'MN'],
    description: 'Istituto Nazionale di Geofisica e Vulcanologia',
  },
];

export const ALLOWED_SEEDLINK_HOSTS = new Set([
  'geofon.gfz.de',
  'geofon.gfz-potsdam.de',
  'rtserve.iris.washington.edu',
  'rtserve.beg.utexas.edu',
  'eida.ethz.ch',
  'rtserve.ingv.it',
]);

export const ALLOWED_FDSNWS_HOSTS = new Set([
  'geofon.gfz.de',
  'geofon.gfz-potsdam.de',
  'service.iris.edu',
  'eida.ethz.ch',
  'webservices.ingv.it',
]);

export interface RealtimeChannelInfo {
  location: string; // normalized e.g. '00' or '--'
  channel: string; // e.g. 'BHE', 'BHN', 'HHE'
  samplingRate: number;
}

export interface HorizontalChannelPair {
  xChannel: string;
  yChannel: string;
  location: string;
  samplingRate: number;
  isPrimaryBh: boolean;
  pairLabel: string;
  note: string;
}

export interface RealtimeStation {
  id: string; // "NET.STA"
  network: string;
  station: string;
  siteName: string;
  latitude: number | null;
  longitude: number | null;
  channels: RealtimeChannelInfo[];
  pair: HorizontalChannelPair | null;
}

const HORIZONTAL_PAIR_PRIORITY: Array<[string, string, boolean, string]> = [
  ['BHE', 'BHN', true, 'Utama (BHE/BHN)'],
  ['HHE', 'HHN', false, 'Fallback Broadband (HHE/HHN)'],
  ['EHE', 'EHN', false, 'Fallback Short-Period (EHE/EHN)'],
  ['BH1', 'BH2', false, 'Fallback Ortogonal (BH1/BH2)'],
  ['HH1', 'HH2', false, 'Fallback Ortogonal (HH1/HH2)'],
  ['EH1', 'EH2', false, 'Fallback Ortogonal (EH1/EH2)'],
  ['SHE', 'SHN', false, 'Fallback Short-Period (SHE/SHN)'],
  ['LHE', 'LHN', false, 'Fallback Long-Period (LHE/LHN)'],
];

/**
 * Check if an IP literal or hostname resolves to loopback, private, or link-local ranges.
 */
export function isPrivateOrLocalIp(value: string): boolean {
  const host = value.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    host === '::' ||
    host === '0.0.0.0'
  ) {
    return true;
  }

  // IPv6 unique local / link-local
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:')
    ) {
      const mapped = host.replace(/^::ffff:/, '');
      if (/^\d+\.\d+\.\d+\.\d+$/.test(mapped)) {
        return isPrivateOrLocalIp(mapped);
      }
      return true;
    }
    return false;
  }

  // IPv4 literal check
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

/**
 * Strictly validate SeedLink host against known public seismic servers.
 */
export function validateSeedlinkHost(host: string): string | null {
  const cleaned = host.trim().toLowerCase();
  if (!cleaned || isPrivateOrLocalIp(cleaned)) return null;
  if (!ALLOWED_SEEDLINK_HOSTS.has(cleaned)) return null;
  return cleaned;
}

export function sanitizePort(portInput: number | string | undefined, fallback = 18000): number {
  const num = Number(portInput ?? fallback);
  if (!Number.isInteger(num) || num !== 18000) return fallback;
  return num;
}

/**
 * Strictly validate FDSNWS HTTPS base URL against allowlist and https scheme.
 */
export function validateFdsnwsBaseUrl(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'https:') return null;
    if (isPrivateOrLocalIp(parsed.hostname)) return null;
    if (!ALLOWED_FDSNWS_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Sanitize SEED code (network, station, location, channel) before TCP SeedLink commands
 * or FDSNWS query params to block CRLF, spaces, or unexpected control characters.
 */
export function sanitizeSeedCode(
  raw: string,
  maxLen: number,
  options?: { allowEmpty?: boolean; allowWildcard?: boolean }
): string | null {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return options?.allowEmpty ? '' : null;
  if (trimmed.length > maxLen) return null;
  const pattern = options?.allowWildcard ? /^[A-Z0-9*?_-]+$/ : /^[A-Z0-9_-]+$/;
  if (!pattern.test(trimmed)) return null;
  return trimmed;
}

/**
 * Automatically pick optimal horizontal channel pair (X, Y) for a single station.
 * Prioritizes BHE/BHN and falls back cleanly to HHE/HHN, EHE/EHN, BH1/BH2, etc.
 */
export function selectHorizontalChannels(
  channels: RealtimeChannelInfo[]
): HorizontalChannelPair | null {
  if (channels.length === 0) return null;

  // Group by location code so X and Y come from the same sensor when possible
  const byLocation = new Map<string, RealtimeChannelInfo[]>();
  for (const ch of channels) {
    const loc = (ch.location || '').trim() || '--';
    const list = byLocation.get(loc) || [];
    if (!list.some((item) => item.channel.toUpperCase() === ch.channel.toUpperCase())) {
      list.push({
        location: loc,
        channel: ch.channel.toUpperCase(),
        samplingRate: ch.samplingRate > 0 ? ch.samplingRate : 20,
      });
    }
    byLocation.set(loc, list);
  }

  // Prefer location '00', then '--', then alphabetical
  const sortedLocations = Array.from(byLocation.keys()).sort((a, b) => {
    if (a === '00' && b !== '00') return -1;
    if (b === '00' && a !== '00') return 1;
    if (a === '--' && b !== '--') return -1;
    if (b === '--' && a !== '--') return 1;
    return a.localeCompare(b);
  });

  // 1. Check strict priority list across locations
  for (const [xCode, yCode, isPrimaryBh, pairLabel] of HORIZONTAL_PAIR_PRIORITY) {
    for (const loc of sortedLocations) {
      const list = byLocation.get(loc)!;
      const xInfo = list.find((c) => c.channel === xCode);
      const yInfo = list.find((c) => c.channel === yCode);
      if (xInfo && yInfo) {
        const rate = Math.round(xInfo.samplingRate || yInfo.samplingRate || 20);
        return {
          xChannel: xInfo.channel,
          yChannel: yInfo.channel,
          location: loc,
          samplingRate: rate,
          isPrimaryBh,
          pairLabel,
          note: isPrimaryBh
            ? `Kanal utama otomatis: X=${xInfo.channel} (Timur-Barat), Y=${yInfo.channel} (Utara-Selatan), lokasi ${loc}, ${rate} Hz.`
            : `Stasiun tidak memiliki BHE/BHN. Otomatis fallback ke X=${xInfo.channel}, Y=${yInfo.channel} (lokasi ${loc}, ${rate} Hz).`,
        };
      }
    }
  }

  // 2. Fallback: any pair of non-vertical channels sharing the same location and 2-char prefix
  for (const loc of sortedLocations) {
    const nonZ = byLocation.get(loc)!.filter((c) => !c.channel.endsWith('Z'));
    if (nonZ.length >= 2) {
      const eastLike = nonZ.find((c) => c.channel.endsWith('E') || c.channel.endsWith('1'));
      const northLike = nonZ.find((c) => c.channel.endsWith('N') || c.channel.endsWith('2'));
      const xInfo = eastLike && northLike && eastLike.channel !== northLike.channel ? eastLike : nonZ[0];
      const yInfo =
        eastLike && northLike && eastLike.channel !== northLike.channel
          ? northLike
          : nonZ.find((c) => c.channel !== xInfo.channel)!;
      const rate = Math.round(xInfo.samplingRate || yInfo.samplingRate || 20);
      return {
        xChannel: xInfo.channel,
        yChannel: yInfo.channel,
        location: loc,
        samplingRate: rate,
        isPrimaryBh: false,
        pairLabel: `Fallback (${xInfo.channel}/${yInfo.channel})`,
        note: `Otomatis menggunakan kanal horizontal tersedia: X=${xInfo.channel}, Y=${yInfo.channel} (lokasi ${loc}, ${rate} Hz).`,
      };
    }
  }

  return null;
}

/**
 * Parse FDSNWS station service pipe-delimited text (level=channel or level=station).
 */
export function parseFdsnwsStationText(text: string): RealtimeStation[] {
  const lines = text.split(/\r?\n/);
  const stationMap = new Map<
    string,
    {
      network: string;
      station: string;
      siteName: string;
      latitude: number | null;
      longitude: number | null;
      channels: RealtimeChannelInfo[];
    }
  >();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('|');
    if (cols.length < 4) continue;

    const network = cols[0].trim().toUpperCase();
    const station = cols[1].trim().toUpperCase();
    if (!network || !station) continue;

    const key = `${network}.${station}`;
    let entry = stationMap.get(key);

    // Format level=channel:
    // Net|Sta|Loc|Cha|Lat|Lon|Elev|Depth|Azimuth|Dip|SensorDesc|Scale|ScaleFreq|ScaleUnits|SampleRate|StartTime|EndTime
    // Format level=station:
    // Net|Sta|Lat|Lon|Elev|SiteName|StartTime|EndTime
    const isChannelRow = cols.length >= 15;

    const latRaw = isChannelRow ? cols[4] : cols[2];
    const lonRaw = isChannelRow ? cols[5] : cols[3];
    const latNum = Number(latRaw);
    const lonNum = Number(lonRaw);
    const siteName = isChannelRow ? cols[10]?.trim() || `${network}.${station}` : cols[5]?.trim() || `${network}.${station}`;

    if (!entry) {
      entry = {
        network,
        station,
        siteName,
        latitude: Number.isFinite(latNum) ? latNum : null,
        longitude: Number.isFinite(lonNum) ? lonNum : null,
        channels: [],
      };
      stationMap.set(key, entry);
    }

    if (isChannelRow) {
      const location = cols[2].trim().toUpperCase() || '--';
      const channel = cols[3].trim().toUpperCase();
      const rateNum = Number(cols[14]);
      if (channel) {
        entry.channels.push({
          location,
          channel,
          samplingRate: Number.isFinite(rateNum) && rateNum > 0 ? rateNum : 20,
        });
      }
    }
  }

  const stations: RealtimeStation[] = [];
  for (const [id, entry] of stationMap.entries()) {
    const pair = selectHorizontalChannels(entry.channels);
    if (entry.channels.length > 0 && !pair) {
      continue;
    }
    stations.push({
      id,
      network: entry.network,
      station: entry.station,
      siteName: entry.siteName,
      latitude: entry.latitude,
      longitude: entry.longitude,
      channels: entry.channels,
      pair,
    });
  }

  stations.sort((a, b) => {
    // Sort stations with primary BHE/BHN first, then by network.station
    const aBh = a.pair?.isPrimaryBh ? 0 : 1;
    const bBh = b.pair?.isPrimaryBh ? 0 : 1;
    if (aBh !== bBh) return aBh - bBh;
    return a.id.localeCompare(b.id);
  });

  return stations;
}

function getXmlAttr(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(tag);
  return m ? m[1].trim() : '';
}

/**
 * Parse SeedLink v3 INFO STREAMS (or INFO STATIONS) XML response safely without DOM/HTML injection.
 */
export function parseSeedlinkInfoStreamsXml(xml: string): RealtimeStation[] {
  const stations: RealtimeStation[] = [];
  const stationRegex = /<station\b([^>]*)>([\s\S]*?)<\/station>|<station\b([^>]*)\/>/gi;
  let match: RegExpExecArray | null;

  while ((match = stationRegex.exec(xml)) !== null) {
    const attrs = match[1] || match[3] || '';
    const body = match[2] || '';
    const network = getXmlAttr(attrs, 'network').toUpperCase();
    const station = getXmlAttr(attrs, 'name').toUpperCase();
    const desc = getXmlAttr(attrs, 'description') || `${network}.${station}`;
    if (!network || !station) continue;

    const channels: RealtimeChannelInfo[] = [];
    const streamRegex = /<stream\b([^>]*?)\/?>/gi;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = streamRegex.exec(body)) !== null) {
      const sAttrs = sMatch[1];
      const streamType = getXmlAttr(sAttrs, 'type').toUpperCase();
      if (streamType && streamType !== 'D') continue;
      const seedname = getXmlAttr(sAttrs, 'seedname').toUpperCase();
      const loc = getXmlAttr(sAttrs, 'location').toUpperCase() || '--';
      if (seedname) {
        channels.push({
          location: loc,
          channel: seedname,
          samplingRate: seedname.startsWith('H') ? 100 : seedname.startsWith('E') ? 100 : seedname.startsWith('L') ? 1 : 20,
        });
      }
    }

    const pair = selectHorizontalChannels(channels);
    if (channels.length > 0 && !pair) continue;

    stations.push({
      id: `${network}.${station}`,
      network,
      station,
      siteName: desc,
      latitude: null,
      longitude: null,
      channels,
      pair,
    });
  }

  stations.sort((a, b) => {
    const aBh = a.pair?.isPrimaryBh ? 0 : 1;
    const bBh = b.pair?.isPrimaryBh ? 0 : 1;
    if (aBh !== bBh) return aBh - bBh;
    return a.id.localeCompare(b.id);
  });

  return stations;
}

export function buildFdsnwsCatalogUrl(
  baseUrl: string,
  networks: string[],
  limit = 120
): string {
  const safeBase = validateFdsnwsBaseUrl(baseUrl) || 'https://geofon.gfz.de/fdsnws';
  const netList = networks
    .map((n) => sanitizeSeedCode(n, 4))
    .filter((n): n is string => Boolean(n));
  const netParam = netList.length > 0 ? netList.join(',') : 'GE';

  const params = new URLSearchParams({
    level: 'channel',
    format: 'text',
    network: netParam,
    channel: 'BHE,BHN,HHE,HHN,EHE,EHN,BH1,BH2,HH1,HH2',
    nodata: '404',
  });
  // Limit station count indirectly via startafter/endbefore active window (currently operating)
  const activeIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString().split('.')[0];
  params.set('endafter', activeIso);
  if (limit > 0 && netList.length === 1 && netList[0] === 'IU') {
    params.set('maxlatitude', '90');
  }
  return `${safeBase}/station/1/query?${params.toString()}`;
}

export function buildFdsnwsDataselectUrl(
  baseUrl: string,
  network: string,
  station: string,
  location: string,
  channels: string[],
  startTimeIso: string,
  endTimeIso: string
): string {
  const safeBase = validateFdsnwsBaseUrl(baseUrl) || 'https://geofon.gfz.de/fdsnws';
  const net = sanitizeSeedCode(network, 4) || 'GE';
  const sta = sanitizeSeedCode(station, 6) || 'UGM';
  const loc = location === '--' || !location.trim() ? '--' : sanitizeSeedCode(location, 4) || '--';
  const cha = channels
    .map((c) => sanitizeSeedCode(c, 4))
    .filter((c): c is string => Boolean(c))
    .join(',');

  const params = new URLSearchParams({
    net,
    sta,
    loc,
    cha,
    start: startTimeIso,
    end: endTimeIso,
    nodata: '204',
  });
  return `${safeBase}/dataselect/1/query?${params.toString()}`;
}

export interface TimedSamplePoint {
  timeMs: number;
  value: number;
}

export interface ChannelRingState {
  samplingRate: number;
  samples: TimedSamplePoint[];
}

export interface RealtimeRingBufferState {
  windowSeconds: number;
  channels: Record<string, ChannelRingState>;
  packetCount: number;
  lastSampleTimeMs: number | null;
}

export function createSlidingBuffer(windowSeconds = 30): RealtimeRingBufferState {
  return {
    windowSeconds,
    channels: {},
    packetCount: 0,
    lastSampleTimeMs: null,
  };
}

/**
 * Append decoded timed MiniSEED records into a sliding window buffer with timestamp deduplication.
 */
export function appendRecordsToBuffer(
  state: RealtimeRingBufferState,
  records: MiniSEEDTimedRecord[]
): RealtimeRingBufferState {
  if (records.length === 0) return state;

  const nextChannels: Record<string, ChannelRingState> = { ...state.channels };
  let lastSampleTimeMs = state.lastSampleTimeMs;
  let packetCount = state.packetCount;

  for (const rec of records) {
    if (!rec.samples.length || rec.samplingRate <= 0) continue;
    const chKey = rec.channel.toUpperCase();
    const dtMs = 1000 / rec.samplingRate;
    const existing = nextChannels[chKey];
    const mergedMap = new Map<number, number>();

    if (existing) {
      for (const pt of existing.samples) {
        mergedMap.set(Math.round(pt.timeMs), pt.value);
      }
    }

    for (let i = 0; i < rec.samples.length; i++) {
      const tMs = Math.round(rec.startTimeMs + i * dtMs);
      mergedMap.set(tMs, rec.samples[i]);
      if (lastSampleTimeMs === null || tMs > lastSampleTimeMs) {
        lastSampleTimeMs = tMs;
      }
    }

    const sorted = Array.from(mergedMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([timeMs, value]) => ({ timeMs, value }));

    const cutoffMs =
      sorted.length > 0 ? sorted[sorted.length - 1].timeMs - state.windowSeconds * 1000 : 0;
    const trimmed = sorted.filter((pt) => pt.timeMs >= cutoffMs);

    nextChannels[chKey] = {
      samplingRate: rec.samplingRate,
      samples: trimmed,
    };
    packetCount += 1;
  }

  return {
    windowSeconds: state.windowSeconds,
    channels: nextChannels,
    packetCount,
    lastSampleTimeMs,
  };
}

/**
 * Convert the current 30-second sliding buffer for the selected X/Y horizontal pair
 * into EarthquakeData compatible with processEarthquakeSignal().
 */
export function buildEarthquakeDataFromBuffer(
  buffer: RealtimeRingBufferState,
  station: RealtimeStation,
  xChannel: string,
  yChannel: string
): EarthquakeData | null {
  const xState = buffer.channels[xChannel.toUpperCase()];
  const yState = buffer.channels[yChannel.toUpperCase()];
  if (!xState && !yState) return null;

  const primary = xState && xState.samples.length > 0 ? xState : yState!;
  const rate = primary.samplingRate || station.pair?.samplingRate || 20;

  const xSamplesRaw = xState ? xState.samples : [];
  const ySamplesRaw = yState ? yState.samples : [];

  if (xSamplesRaw.length < 4 && ySamplesRaw.length < 4) return null;

  // Align tail to common length so X and Y stay synchronized sample-for-sample
  const len =
    xSamplesRaw.length > 0 && ySamplesRaw.length > 0
      ? Math.min(xSamplesRaw.length, ySamplesRaw.length)
      : Math.max(xSamplesRaw.length, ySamplesRaw.length);

  const xSlice = xSamplesRaw.slice(-len);
  const ySlice = ySamplesRaw.slice(-len);

  const time: number[] = new Array(len);
  const x: number[] = new Array(len);
  const y: number[] = new Array(len);

  for (let i = 0; i < len; i++) {
    time[i] = Number((i / rate).toFixed(3));
    x[i] = xSlice.length === len ? xSlice[i].value : 0;
    y[i] = ySlice.length === len ? ySlice[i].value : 0;
  }

  const loc = station.pair?.location || '00';
  const chXId = `${station.network}.${station.station}.${loc}.${xChannel}`;
  const chYId = `${station.network}.${station.station}.${loc}.${yChannel}`;

  const channels: SeedChannel[] = [
    {
      id: chXId,
      network: station.network,
      station: station.station,
      location: loc,
      channel: xChannel,
      samplingRate: rate,
      samples: x,
    },
    {
      id: chYId,
      network: station.network,
      station: station.station,
      location: loc,
      channel: yChannel,
      samplingRate: rate,
      samples: y,
    },
  ];

  const mapping: ComponentMapping = {
    xChannelId: chXId,
    yChannelId: chYId,
    recommendationNote:
      station.pair?.note ||
      `Realtime ${station.id}: Sumbu X = ${xChannel}, Sumbu Y = ${yChannel} (${rate} Hz).`,
  };

  return {
    time,
    x,
    y,
    samplingRate: rate,
    channels,
    mapping,
  };
}

export function decodeBase64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getBufferFillSeconds(buffer: RealtimeRingBufferState, channel?: string): number {
  const keys = channel ? [channel.toUpperCase()] : Object.keys(buffer.channels);
  let maxSpanSec = 0;
  for (const k of keys) {
    const ch = buffer.channels[k];
    if (!ch || ch.samples.length < 2) continue;
    const span = (ch.samples[ch.samples.length - 1].timeMs - ch.samples[0].timeMs) / 1000;
    if (span > maxSpanSec) maxSpanSec = span;
  }
  return Math.min(buffer.windowSeconds, Math.max(0, Number(maxSpanSec.toFixed(1))));
}
