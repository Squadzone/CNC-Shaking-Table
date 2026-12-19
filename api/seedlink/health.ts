export const config = {
  runtime: 'nodejs',
  maxDuration: 10,
};

export default function handler(_req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    available: true,
    protocol: 'seedlink-v3-tcp',
    platform: 'vercel-nodejs',
    maxDurationSec: 300,
    rotateAtSec: 240,
  });
}
