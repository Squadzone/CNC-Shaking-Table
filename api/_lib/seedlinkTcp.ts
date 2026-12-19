import dns from 'node:dns/promises';
import net from 'node:net';
import {
  isPrivateOrLocalIp,
  parseSeedlinkInfoStreamsXml,
  sanitizePort,
  sanitizeSeedCode,
  validateSeedlinkHost,
} from '../../src/utils/seedlink';

export interface SeedlinkStreamParams {
  host: string;
  port: number;
  netCode: string;
  staCode: string;
  loc: string;
  chaList: string[];
  startDate: Date;
}

/**
 * Resolve hostname and reject any private, loopback, or link-local addresses.
 */
export async function resolveSafePublicHost(rawHost: string): Promise<string | null> {
  const host = validateSeedlinkHost(rawHost);
  if (!host) return null;
  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) return null;
    for (const rec of records) {
      if (isPrivateOrLocalIp(rec.address)) {
        return null;
      }
    }
    return host;
  } catch {
    return null;
  }
}

/**
 * Format UTC Date as SeedLink TIME command argument: YYYY,MM,DD,HH,MM,SS
 */
export function formatSeedlinkTime(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    p(date.getUTCMonth() + 1),
    p(date.getUTCDate()),
    p(date.getUTCHours()),
    p(date.getUTCMinutes()),
    p(date.getUTCSeconds()),
  ].join(',');
}

/**
 * Resolve safe start time for SeedLink TIME command (defaults to short lookback e.g. 3s ago,
 * or resumes from explicit UTC ISO timestamp during seamless auto-reconnect).
 */
export function resolveStartDate(sinceRaw: string | undefined, lookbackSecRaw: string | undefined): Date {
  const now = Date.now();
  if (sinceRaw && sinceRaw.trim()) {
    const parsed = Date.parse(sinceRaw.trim());
    // Allow resuming up to 10 minutes back, never in the future
    if (Number.isFinite(parsed) && parsed <= now && parsed >= now - 10 * 60 * 1000) {
      // Overlap 1s safely so jitter queue deduplicates seamlessly without gap
      return new Date(parsed - 1000);
    }
  }
  const lb = Number(lookbackSecRaw ?? 3);
  const clampedLb = Number.isFinite(lb) ? Math.max(1, Math.min(60, Math.round(lb))) : 3;
  return new Date(now - clampedLb * 1000);
}

/**
 * Extract XML payload from SeedLink v3 INFO response packets (8-byte header + 512-byte payload).
 */
export function fetchSeedlinkInfoXml(
  host: string,
  port: number,
  infoLevel: 'STREAMS' | 'STATIONS',
  timeoutMs = 3500
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;
    let buffer = Buffer.alloc(0);
    let handshakeDone = false;
    const xmlChunks: Buffer[] = [];
    const maxBytes = 2 * 1024 * 1024;
    let totalXmlBytes = 0;

    const finish = (err: Error | null, xml = '') => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      if (err) reject(err);
      else resolve(xml);
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error(`Timeout menghubungi SeedLink ${host}:${port}`));
    });

    socket.on('error', (err: Error) => {
      finish(err);
    });

    socket.on('connect', () => {
      socket.write(`INFO ${infoLevel}\r\n`);
      handshakeDone = true;
    });

    socket.on('data', (chunk: Buffer) => {
      if (!handshakeDone) return;
      buffer = Buffer.concat([buffer, chunk]);

      while (buffer.length >= 520) {
        const header = buffer.subarray(0, 8).toString('ascii');
        if (!header.startsWith('SL')) {
          const preview = buffer.subarray(0, Math.min(32, buffer.length)).toString('ascii');
          if (preview.includes('ERROR')) {
            finish(new Error(`Server SeedLink menolak permintaan INFO ${infoLevel}.`));
            return;
          }
          buffer = buffer.subarray(1);
          continue;
        }

        const isInfo = header.startsWith('SLINF');
        const isLast = header.charAt(5) === ' ' || (header.startsWith('SLINFO') && header.charAt(7) !== '*');
        const payload = buffer.subarray(8, 520);
        buffer = buffer.subarray(520);

        if (isInfo) {
          const nulIdx = payload.indexOf(0);
          const clean = nulIdx >= 0 ? payload.subarray(0, nulIdx) : payload;
          totalXmlBytes += clean.length;
          if (totalXmlBytes > maxBytes) {
            finish(new Error('Ukuran katalog SeedLink melebihi batas aman 2 MB.'));
            return;
          }
          xmlChunks.push(Buffer.from(clean));
          if (isLast) {
            finish(null, Buffer.concat(xmlChunks).toString('utf8'));
            return;
          }
        }
      }
    });

    socket.on('close', () => {
      if (!settled) {
        if (xmlChunks.length > 0) {
          finish(null, Buffer.concat(xmlChunks).toString('utf8'));
        } else {
          finish(new Error(`Koneksi SeedLink ${host}:${port} ditutup sebelum mengirim katalog.`));
        }
      }
    });

    socket.connect(port, host);
  });
}

export async function loadSeedlinkCatalog(
  rawHost: string,
  rawPort: string | undefined,
  rawNetworkFilter: string | undefined
) {
  const port = sanitizePort(rawPort, 18000);
  const safeHost = await resolveSafePublicHost(rawHost);
  if (!safeHost) {
    return {
      ok: false as const,
      status: 400,
      error: 'Host SeedLink tidak diizinkan atau tidak dapat dijangkau secara publik.',
    };
  }

  const allowedNets = (rawNetworkFilter || '')
    .trim()
    .split(',')
    .map((n) => sanitizeSeedCode(n, 4))
    .filter((n): n is string => Boolean(n));

  let xml = '';
  try {
    xml = await fetchSeedlinkInfoXml(safeHost, port, 'STREAMS', 3500);
  } catch (firstErr: any) {
    const msg = String(firstErr?.message || '');
    if (/timeout|econnrefused|ehostunreach|enetunreach/i.test(msg)) {
      throw firstErr;
    }
    xml = await fetchSeedlinkInfoXml(safeHost, port, 'STATIONS', 3000);
  }

  let stations = parseSeedlinkInfoStreamsXml(xml);
  if (allowedNets.length > 0) {
    const netSet = new Set(allowedNets);
    stations = stations.filter((s) => netSet.has(s.network));
  }

  return {
    ok: true as const,
    source: 'seedlink-tcp' as const,
    host: safeHost,
    port,
    count: stations.length,
    stations: stations.slice(0, 600),
  };
}

export async function validateStreamParams(query: {
  host?: string;
  port?: string;
  net?: string;
  sta?: string;
  loc?: string;
  cha?: string;
  since?: string;
  lookbackSec?: string;
}): Promise<{ ok: true; params: SeedlinkStreamParams } | { ok: false; status: number; error: string }> {
  const rawHost = String(query.host || 'geofon.gfz.de');
  const port = sanitizePort(query.port, 18000);
  const netCode = sanitizeSeedCode(String(query.net || ''), 4);
  const staCode = sanitizeSeedCode(String(query.sta || ''), 6);
  const locRaw = String(query.loc || '--');
  const loc = locRaw === '--' ? '' : sanitizeSeedCode(locRaw, 4) ?? '';
  const chaList = String(query.cha || 'BHE,BHN')
    .split(',')
    .map((c) => sanitizeSeedCode(c, 4))
    .filter((c): c is string => Boolean(c))
    .slice(0, 4);

  if (!netCode || !staCode || chaList.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Parameter stasiun atau kanal SeedLink tidak valid.',
    };
  }

  const safeHost = await resolveSafePublicHost(rawHost);
  if (!safeHost) {
    return {
      ok: false,
      status: 400,
      error: 'Host SeedLink tidak diizinkan.',
    };
  }

  return {
    ok: true,
    params: {
      host: safeHost,
      port,
      netCode,
      staCode,
      loc,
      chaList,
      startDate: resolveStartDate(query.since, query.lookbackSec),
    },
  };
}

export interface SeedlinkStreamCallbacks {
  onStatus: (message: string) => void;
  onReady: (info: { host: string; port: number; station: string; location: string; channels: string[] }) => void;
  onPacket: (packet: { seq: string; mseedBase64: string; receivedUtc: string }) => void;
  onReconnect: (info: { resumeUtc: string; lastSeq: string; reason: string }) => void;
  onError: (message: string) => void;
  onEnd: (message: string) => void;
}

/**
 * Open a SeedLink v3 TCP socket and emit events cleanly.
 * If maxSessionMs > 0 (e.g., 240_000 on Vercel Serverless Functions), performs
 * a planned rotation before platform maxDuration and emits resumeUtc so client
 * reconnects seamlessly with zero gap.
 */
export function openSeedlinkTcpStream(
  params: SeedlinkStreamParams,
  callbacks: SeedlinkStreamCallbacks,
  maxSessionMs = 0
): () => void {
  let closed = false;
  const socket = new net.Socket();
  let buffer = Buffer.alloc(0);
  let handshakeStage: 'station' | 'select' | 'time' | 'data' | 'streaming' = 'station';
  let selectIdx = 0;
  let lastSeq = '';
  let lastPacketUtc = params.startDate.toISOString();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (rotationTimer) clearTimeout(rotationTimer);
    socket.removeAllListeners();
    socket.destroy();
  };

  const rotationTimer =
    maxSessionMs > 0
      ? setTimeout(() => {
          if (closed) return;
          callbacks.onReconnect({
            resumeUtc: lastPacketUtc,
            lastSeq,
            reason: 'Rotasi sesi otomatis sebelum batas durasi serverless.',
          });
          cleanup();
        }, maxSessionMs)
      : null;

  const writeCmd = (cmd: string) => {
    if (!closed && !socket.destroyed) {
      socket.write(`${cmd}\r\n`);
    }
  };

  const advanceHandshake = () => {
    if (handshakeStage === 'station') {
      handshakeStage = 'select';
      selectIdx = 0;
      writeCmd(`SELECT ${params.loc}${params.chaList[selectIdx]}.D`);
    } else if (handshakeStage === 'select') {
      selectIdx += 1;
      if (selectIdx < params.chaList.length) {
        writeCmd(`SELECT ${params.loc}${params.chaList[selectIdx]}.D`);
      } else {
        handshakeStage = 'time';
        writeCmd(`TIME ${formatSeedlinkTime(params.startDate)}`);
      }
    } else if (handshakeStage === 'time') {
      handshakeStage = 'data';
      writeCmd('DATA');
    } else if (handshakeStage === 'data') {
      handshakeStage = 'streaming';
      writeCmd('END');
      callbacks.onReady({
        host: params.host,
        port: params.port,
        station: `${params.netCode}.${params.staCode}`,
        location: params.loc || '--',
        channels: params.chaList,
      });
    }
  };

  socket.setTimeout(25000, () => {
    callbacks.onError(
      `Timeout menerima paket data dari ${params.host}:${params.port} (${params.netCode}.${params.staCode}).`
    );
    cleanup();
  });

  socket.on('error', (err: Error) => {
    callbacks.onError(`Koneksi SeedLink gagal: ${err.message}`);
    cleanup();
  });

  socket.on('connect', () => {
    callbacks.onStatus(
      `Terhubung ke ${params.host}:${params.port}, memilih ${params.netCode}.${params.staCode}...`
    );
    writeCmd(`STATION ${params.staCode} ${params.netCode}`);
  });

  let textAccum = '';
  socket.on('data', (chunk: Buffer) => {
    if (closed) return;

    if (handshakeStage !== 'streaming') {
      textAccum += chunk.toString('ascii');
      const lines = textAccum.split(/\r?\n/);
      textAccum = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('ERROR')) {
          callbacks.onError(
            `Server SeedLink menolak langganan ${params.netCode}.${params.staCode} (${params.chaList.join(',')}).`
          );
          cleanup();
          return;
        }
        if (trimmed.startsWith('OK')) {
          advanceHandshake();
          if ((handshakeStage as string) === 'streaming' && textAccum.length > 0) {
            buffer = Buffer.concat([buffer, Buffer.from(textAccum, 'binary')]);
            textAccum = '';
          }
        }
      }
      return;
    }

    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 520) {
      const header = buffer.subarray(0, 8).toString('ascii');
      if (!header.startsWith('SL')) {
        buffer = buffer.subarray(1);
        continue;
      }
      const seq = header.slice(2, 8).trim();
      const mseedBytes = buffer.subarray(8, 520);
      buffer = buffer.subarray(520);
      lastSeq = seq;
      lastPacketUtc = new Date().toISOString();

      callbacks.onPacket({
        seq,
        mseedBase64: mseedBytes.toString('base64'),
        receivedUtc: lastPacketUtc,
      });
    }
  });

  socket.on('close', () => {
    if (!closed) {
      callbacks.onEnd('Koneksi SeedLink ditutup oleh server.');
      cleanup();
    }
  });

  socket.connect(params.port, params.host);
  return cleanup;
}
