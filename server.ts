import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import {
  isPrivateOrLocalIp,
  parseSeedlinkInfoStreamsXml,
  sanitizePort,
  sanitizeSeedCode,
  validateSeedlinkHost,
} from './src/utils/seedlink.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const MAX_ACTIVE_STREAMS = 4;
let activeStreamCount = 0;

/**
 * Resolve hostname and reject any private, loopback, or link-local addresses.
 */
async function resolveSafePublicHost(rawHost: string): Promise<string | null> {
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
function formatSeedlinkTime(date: Date): string {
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
 * Extract XML payload from SeedLink v3 INFO response packets (8-byte header + 512-byte payload).
 * Header starts with "SLINFO" + sequence + termination byte ('*' = more, ' ' = final).
 */
function fetchSeedlinkInfoXml(
  host: string,
  port: number,
  infoLevel: 'STREAMS' | 'STATIONS',
  timeoutMs = 10000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;
    let buffer = Buffer.alloc(0);
    let handshakeDone = false;
    const xmlChunks: Buffer[] = [];
    const maxBytes = 2 * 1024 * 1024; // 2 MB cap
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

    socket.on('error', (err) => {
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
          // Check if server returned ERROR\r\n text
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

async function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Lightweight capability probe for frontend dual-mode auto-detection
  app.get('/api/seedlink/health', (_req: Request, res: Response) => {
    res.json({
      available: true,
      protocol: 'seedlink-v3-tcp',
      activeStreams: activeStreamCount,
      maxStreams: MAX_ACTIVE_STREAMS,
    });
  });

  // Live catalog route over SeedLink TCP port 18000
  app.get('/api/seedlink/catalog', async (req: Request, res: Response) => {
    const rawHost = String(req.query.host || 'geofon.gfz.de');
    const port = sanitizePort(req.query.port as string | undefined, 18000);
    const networkFilterRaw = String(req.query.network || '').trim();

    const safeHost = await resolveSafePublicHost(rawHost);
    if (!safeHost) {
      res.status(400).json({
        error: 'Host SeedLink tidak diizinkan atau tidak dapat dijangkau secara publik.',
      });
      return;
    }

    const allowedNets = networkFilterRaw
      ? networkFilterRaw
          .split(',')
          .map((n) => sanitizeSeedCode(n, 4))
          .filter((n): n is string => Boolean(n))
      : [];

    try {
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

      res.json({
        source: 'seedlink-tcp',
        host: safeHost,
        port,
        count: stations.length,
        stations: stations.slice(0, 600),
      });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || `Gagal mengambil katalog dari ${safeHost}:${port}`,
      });
    }
  });

  // Real-time SeedLink v3 TCP -> SSE packet stream (512-byte MiniSEED records)
  app.get('/api/seedlink/stream', async (req: Request, res: Response) => {
    if (activeStreamCount >= MAX_ACTIVE_STREAMS) {
      res.status(429).json({
        error: 'Batas aliran SeedLink aktif tercapai. Hentikan sesi lain terlebih dahulu.',
      });
      return;
    }

    const rawHost = String(req.query.host || 'geofon.gfz.de');
    const port = sanitizePort(req.query.port as string | undefined, 18000);
    const netCode = sanitizeSeedCode(String(req.query.net || ''), 4);
    const staCode = sanitizeSeedCode(String(req.query.sta || ''), 6);
    const locRaw = String(req.query.loc || '--');
    const loc = locRaw === '--' ? '' : sanitizeSeedCode(locRaw, 4) ?? '';
    const chaList = String(req.query.cha || 'BHE,BHN')
      .split(',')
      .map((c) => sanitizeSeedCode(c, 4))
      .filter((c): c is string => Boolean(c))
      .slice(0, 4);

    if (!netCode || !staCode || chaList.length === 0) {
      res.status(400).json({
        error: 'Parameter stasiun atau kanal SeedLink tidak valid.',
      });
      return;
    }

    const safeHost = await resolveSafePublicHost(rawHost);
    if (!safeHost) {
      res.status(400).json({
        error: 'Host SeedLink tidak diizinkan.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    activeStreamCount += 1;
    let closed = false;
    const socket = new net.Socket();
    let buffer = Buffer.alloc(0);
    let handshakeStage: 'station' | 'select' | 'time' | 'data' | 'streaming' = 'station';
    let selectIdx = 0;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeStreamCount = Math.max(0, activeStreamCount - 1);
      clearInterval(keepAlive);
      socket.removeAllListeners();
      socket.destroy();
      if (!res.writableEnded) {
        res.end();
      }
    };

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15000);

    req.on('close', cleanup);
    res.on('close', cleanup);

    const writeCmd = (cmd: string) => {
      if (!closed && !socket.destroyed) {
        socket.write(`${cmd}\r\n`);
      }
    };

    const advanceHandshake = () => {
      if (handshakeStage === 'station') {
        handshakeStage = 'select';
        selectIdx = 0;
        const selector = `${loc}${chaList[selectIdx]}.D`;
        writeCmd(`SELECT ${selector}`);
      } else if (handshakeStage === 'select') {
        selectIdx += 1;
        if (selectIdx < chaList.length) {
          const selector = `${loc}${chaList[selectIdx]}.D`;
          writeCmd(`SELECT ${selector}`);
        } else {
          handshakeStage = 'time';
          const start = new Date(Date.now() - 35 * 1000);
          writeCmd(`TIME ${formatSeedlinkTime(start)}`);
        }
      } else if (handshakeStage === 'time') {
        handshakeStage = 'data';
        writeCmd('DATA');
      } else if (handshakeStage === 'data') {
        handshakeStage = 'streaming';
        writeCmd('END');
        sendEvent('ready', {
          host: safeHost,
          port,
          station: `${netCode}.${staCode}`,
          location: loc || '--',
          channels: chaList,
        });
      }
    };

    socket.setTimeout(25000, () => {
      sendEvent('stream-error', {
        message: `Timeout menerima paket data dari ${safeHost}:${port} (${netCode}.${staCode}).`,
      });
      cleanup();
    });

    socket.on('error', (err: Error) => {
      sendEvent('stream-error', {
        message: `Koneksi SeedLink gagal: ${err.message}`,
      });
      cleanup();
    });

    socket.on('connect', () => {
      sendEvent('status', { message: `Terhubung ke ${safeHost}:${port}, memilih ${netCode}.${staCode}...` });
      writeCmd(`STATION ${staCode} ${netCode}`);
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
            sendEvent('stream-error', {
              message: `Server SeedLink menolak langganan ${netCode}.${staCode} (${chaList.join(',')}).`,
            });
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

        sendEvent('packet', {
          seq,
          mseedBase64: mseedBytes.toString('base64'),
        });
      }
    });

    socket.on('close', () => {
      if (!closed) {
        sendEvent('stream-end', { message: 'Koneksi SeedLink ditutup oleh server.' });
        cleanup();
      }
    });

    socket.connect(port, safeHost);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server MiniSEED CNC Shaking Table berjalan di http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
