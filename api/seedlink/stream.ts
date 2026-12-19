import { openSeedlinkTcpStream, validateStreamParams } from '../_lib/seedlinkTcp';

export const config = {
  runtime: 'nodejs',
  maxDuration: 300,
};

const VERCEL_SAFE_ROTATION_MS = 240_000;

export default async function handler(req: any, res: any) {
  const validated = await validateStreamParams({
    host: req.query?.host ? String(req.query.host) : undefined,
    port: req.query?.port ? String(req.query.port) : undefined,
    net: req.query?.net ? String(req.query.net) : undefined,
    sta: req.query?.sta ? String(req.query.sta) : undefined,
    loc: req.query?.loc ? String(req.query.loc) : undefined,
    cha: req.query?.cha ? String(req.query.cha) : undefined,
    since: req.query?.since ? String(req.query.since) : undefined,
    lookbackSec: req.query?.lookbackSec ? String(req.query.lookbackSec) : undefined,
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

  let ended = false;
  const sendEvent = (event: string, data: unknown) => {
    if (ended || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const keepAlive = setInterval(() => {
    if (!ended && !res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 15000);

  let stopStream: (() => void) | null = null;
  const finish = () => {
    if (ended) return;
    ended = true;
    clearInterval(keepAlive);
    stopStream?.();
    if (!res.writableEnded) {
      res.end();
    }
  };

  req.on('close', finish);
  res.on('close', finish);

  stopStream = openSeedlinkTcpStream(
    validated.params,
    {
      onStatus: (message) => sendEvent('status', { message }),
      onReady: (info) => sendEvent('ready', info),
      onPacket: (packet) => sendEvent('packet', packet),
      onReconnect: (info) => {
        sendEvent('reconnect', info);
        finish();
      },
      onError: (message) => {
        sendEvent('stream-error', { message });
        finish();
      },
      onEnd: (message) => {
        sendEvent('stream-end', { message });
        finish();
      },
    },
    VERCEL_SAFE_ROTATION_MS
  );
}
