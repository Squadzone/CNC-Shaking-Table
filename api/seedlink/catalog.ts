import { loadSeedlinkCatalog } from '../_lib/seedlinkTcp';

export const config = {
  runtime: 'nodejs',
  maxDuration: 30,
};

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const rawHost = String(req.query?.host || 'geofon.gfz.de');
  const rawPort = req.query?.port ? String(req.query.port) : undefined;
  const rawNet = req.query?.network ? String(req.query.network) : undefined;

  try {
    const result = await loadSeedlinkCatalog(rawHost, rawPort, rawNet);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(200).json(result);
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || `Gagal mengambil katalog dari ${rawHost}`,
    });
  }
}
