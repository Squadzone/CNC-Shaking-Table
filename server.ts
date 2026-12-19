import path from 'node:path';
import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import {
  loadSeedlinkCatalog,
  openSeedlinkTcpStream,
  validateStreamParams,
} from './api/_lib/seedlinkTcp';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const MAX_ACTIVE_STREAMS = 4;
let activeStreamCount = 0;

async function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/seedlink/health', (_req: Request, res: Response) => {
    res.json({
      available: true,
      protocol: 'seedlink-v3-tcp',
      platform: 'express-node',
      activeStreams: activeStreamCount,
      maxStreams: MAX_ACTIVE_STREAMS,
    });
  });

  app.get('/api/seedlink/catalog', async (req: Request, res: Response) => {
    const rawHost = String(req.query.host || 'geofon.gfz.de');
    const rawPort = req.query.port ? String(req.query.port) : undefined;
    const rawNetwork = req.query.network ? String(req.query.network) : undefined;

    try {
      const result = await loadSeedlinkCatalog(rawHost, rawPort, rawNetwork);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || `Gagal mengambil katalog dari ${rawHost}`,
      });
    }
  });

  app.get('/api/seedlink/stream', async (req: Request, res: Response) => {
    if (activeStreamCount >= MAX_ACTIVE_STREAMS) {
      res.status(429).json({
        error: 'Batas aliran SeedLink aktif tercapai. Hentikan sesi lain terlebih dahulu.',
      });
      return;
    }

    const validated = await validateStreamParams({
      host: req.query.host ? String(req.query.host) : undefined,
      port: req.query.port ? String(req.query.port) : undefined,
      net: req.query.net ? String(req.query.net) : undefined,
      sta: req.query.sta ? String(req.query.sta) : undefined,
      loc: req.query.loc ? String(req.query.loc) : undefined,
      cha: req.query.cha ? String(req.query.cha) : undefined,
      since: req.query.since ? String(req.query.since) : undefined,
      lookbackSec: req.query.lookbackSec ? String(req.query.lookbackSec) : undefined,
    });

    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    activeStreamCount += 1;

    const sendEvent = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const keepAlive = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15000);

    let stopStream: (() => void) | null = null;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeStreamCount = Math.max(0, activeStreamCount - 1);
      clearInterval(keepAlive);
      stopStream?.();
      if (!res.writableEnded) {
        res.end();
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);

    stopStream = openSeedlinkTcpStream(
      validated.params,
      {
        onStatus: (message) => sendEvent('status', { message }),
        onReady: (info) => sendEvent('ready', info),
        onPacket: (packet) => sendEvent('packet', packet),
        onReconnect: (info) => {
          sendEvent('reconnect', info);
          cleanup();
        },
        onError: (message) => {
          sendEvent('stream-error', { message });
          cleanup();
        },
        onEnd: (message) => {
          sendEvent('stream-end', { message });
          cleanup();
        },
      },
      0 // Express local server has no serverless duration cap
    );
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
