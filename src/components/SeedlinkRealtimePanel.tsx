import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  Square,
  Usb,
  Waves,
} from 'lucide-react';
import {
  RealtimeStation,
  RealtimeTransportMode,
  SEEDLINK_SERVER_PRESETS,
  SeedlinkServerPreset,
} from '../utils/seedlink';
import {
  LATENCY_PROFILES,
  LatencyProfileId,
  PlayoutStatus,
} from '../utils/realtimeMotion';

export interface RealtimeStreamTelemetry {
  status: 'idle' | 'connecting' | 'streaming' | 'error';
  activeTransport: 'fdsnws-https' | 'tcp-proxy' | null;
  statusMessage: string;
  packetCount: number;
  bufferFillSec: number;
  windowSeconds: number;
  lastSampleTimeMs: number | null;
  sampleRate: number;
  errorMessage: string | null;
  previewX: number[];
  previewY: number[];
  playoutStatus?: PlayoutStatus;
  playoutLatencySec?: number;
  queueFillSec?: number;
  tcpSessionCount?: number;
  grblRxBytes?: number;
}

interface SeedlinkRealtimePanelProps {
  presets?: SeedlinkServerPreset[];
  selectedPresetId: string;
  onPresetChange: (presetId: string) => void;
  transportMode: RealtimeTransportMode;
  onTransportModeChange: (mode: RealtimeTransportMode) => void;
  tcpProxyAvailable: boolean | null;
  tcpProxyPlatform?: string | null;
  latencyProfileId: LatencyProfileId;
  onLatencyProfileChange: (id: LatencyProfileId) => void;
  networkFilter: string;
  onNetworkFilterChange: (value: string) => void;
  catalog: RealtimeStation[];
  catalogLoading: boolean;
  catalogError: string | null;
  catalogSource: 'fdsnws-https' | 'tcp-proxy' | null;
  onLoadCatalog: () => void;
  selectedStationId: string | null;
  onSelectStation: (stationId: string) => void;
  telemetry: RealtimeStreamTelemetry;
  onStartStream: () => void;
  onStopStream: () => void;
  isSerialConnected: boolean;
  sendToGrbl: boolean;
  onToggleSendToGrbl: (enabled: boolean) => void;
  safeLimit: number;
  onOpenCharts: () => void;
  onOpenSimulator: () => void;
}

function buildSparklinePath(samples: number[], width: number, height: number): string {
  if (samples.length < 2) return '';
  let min = samples[0];
  let max = samples[0];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i] < min) min = samples[i];
    if (samples[i] > max) max = samples[i];
  }
  const span = Math.max(1e-6, max - min);
  const pad = 4;
  const usableH = height - pad * 2;
  const step = Math.max(1, Math.floor(samples.length / 180));
  const points: string[] = [];
  for (let i = 0; i < samples.length; i += step) {
    const x = (i / (samples.length - 1)) * width;
    const norm = (samples[i] - min) / span;
    const y = height - pad - norm * usableH;
    points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(' ');
}

export const SeedlinkRealtimePanel: React.FC<SeedlinkRealtimePanelProps> = ({
  presets = SEEDLINK_SERVER_PRESETS,
  selectedPresetId,
  onPresetChange,
  transportMode,
  onTransportModeChange,
  tcpProxyAvailable,
  tcpProxyPlatform,
  latencyProfileId,
  onLatencyProfileChange,
  networkFilter,
  onNetworkFilterChange,
  catalog,
  catalogLoading,
  catalogError,
  catalogSource,
  onLoadCatalog,
  selectedStationId,
  onSelectStation,
  telemetry,
  onStartStream,
  onStopStream,
  isSerialConnected,
  sendToGrbl,
  onToggleSendToGrbl,
  safeLimit,
  onOpenCharts,
  onOpenSimulator,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeNetChip, setActiveNetChip] = useState<string>('ALL');

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || presets[0],
    [presets, selectedPresetId]
  );

  const availableNetworks = useMemo(() => {
    const set = new Set<string>();
    for (const s of catalog) set.add(s.network);
    return Array.from(set).sort();
  }, [catalog]);

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((s) => {
      if (activeNetChip !== 'ALL' && s.network !== activeNetChip) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.station.toLowerCase().includes(q) ||
        s.network.toLowerCase().includes(q) ||
        s.siteName.toLowerCase().includes(q)
      );
    });
  }, [catalog, searchQuery, activeNetChip]);

  const selectedStation = useMemo(
    () => catalog.find((s) => s.id === selectedStationId) || null,
    [catalog, selectedStationId]
  );

  const isStreaming = telemetry.status === 'streaming' || telemetry.status === 'connecting';
  const fillPercent = Math.min(
    100,
    Math.round((telemetry.bufferFillSec / Math.max(1, telemetry.windowSeconds)) * 100)
  );

  const sparkX = useMemo(
    () => buildSparklinePath(telemetry.previewX, 420, 64),
    [telemetry.previewX]
  );
  const sparkY = useMemo(
    () => buildSparklinePath(telemetry.previewY, 420, 64),
    [telemetry.previewY]
  );

  const statusBadge = (() => {
    switch (telemetry.status) {
      case 'streaming':
        return {
          text: '● Live',
          cls: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10',
        };
      case 'connecting':
        return {
          text: '◌ Menghubungkan',
          cls: 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10',
        };
      case 'error':
        return {
          text: '✖ Terputus',
          cls: 'text-rose-300 border-rose-500/40 bg-rose-500/10',
        };
      default:
        return {
          text: '○ Siap',
          cls: 'text-slate-300 border-slate-700 bg-slate-800/70',
        };
    }
  })();

  const formattedLastUtc = telemetry.lastSampleTimeMs
    ? new Date(telemetry.lastSampleTimeMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
    : '—';

  return (
    <div className="space-y-4">
      {/* Top Telemetry & Server Control Ribbon */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
              <Radio className="w-5 h-5 text-cyan-400 shrink-0" />
              Data Realtime SeedLink & FDSNWS
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Ambil katalog stasiun langsung dari server, pilih tepat 1 stasiun (otomatis kanal horizontal{' '}
              <span className="font-mono text-slate-200">BHE/BHN</span>), lalu alirkan jendela 30 detik ke grafik dan CNC.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-medium ${statusBadge.cls}`}
            >
              {statusBadge.text}
            </span>
            {tcpProxyAvailable === false && (
              <span className="px-2.5 py-1 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 text-[11px]">
                ▲ Mode FDSNWS HTTPS
              </span>
            )}
            {tcpProxyAvailable === true && (
              <span className="px-2.5 py-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 text-[11px]">
                {tcpProxyPlatform === 'vercel-nodejs'
                  ? 'SeedLink TCP aktif (Vercel Node.js · rotasi 240 dtk)'
                  : 'Proxy TCP SeedLink aktif'}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label
              htmlFor="seedlink-server-preset"
              className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Server Seismik Publik
            </label>
            <div className="relative">
              <Server className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="seedlink-server-preset"
                value={selectedPresetId}
                disabled={isStreaming}
                onChange={(e) => {
                  onPresetChange(e.target.value);
                  setActiveNetChip('ALL');
                }}
                className="w-full h-10 pl-9 pr-3 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.seedlinkHost}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="seedlink-transport-mode"
              className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Mode Koneksi
            </label>
            <select
              id="seedlink-transport-mode"
              value={transportMode}
              disabled={isStreaming}
              onChange={(e) => onTransportModeChange(e.target.value as RealtimeTransportMode)}
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
            >
              <option value="auto">Otomatis (Disarankan)</option>
              <option value="fdsnws-https">FDSNWS HTTPS Langsung</option>
              <option value="tcp-proxy" disabled={tcpProxyAvailable === false}>
                SeedLink TCP Proxy (Port 18000)
                {tcpProxyAvailable === false ? ' — Tidak tersedia' : ''}
              </option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="seedlink-network-filter"
              className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Jaringan (Net)
            </label>
            <input
              id="seedlink-network-filter"
              type="text"
              value={networkFilter}
              disabled={isStreaming}
              onChange={(e) => onNetworkFilterChange(e.target.value.toUpperCase())}
              placeholder="GE,IA"
              className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              onClick={onLoadCatalog}
              disabled={catalogLoading || isStreaming}
              className="w-full h-10 px-4 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              {catalogLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Memuat Katalog...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Muat Katalog Server
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Profil Latensi:
            </span>
            <div
              role="group"
              aria-label="Profil Latensi Playout Realtime"
              className="inline-flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800"
            >
              {LATENCY_PROFILES.map((prof) => {
                const active = latencyProfileId === prof.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    disabled={isStreaming}
                    aria-pressed={active}
                    onClick={() => onLatencyProfileChange(prof.id)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                      active
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    {prof.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-slate-400">
              TCP: {activePreset.seedlinkHost}:{activePreset.seedlinkPort}
            </span>
            <span className="font-mono text-slate-400 truncate max-w-full">
              {activePreset.fdsnwsBaseUrl}
            </span>
          </p>
        </div>
      </section>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Live Single-Station Catalog */}
        <section className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Katalog Stasiun (Pilih 1)
              </h3>
              <p className="text-[11px] text-slate-400">
                {catalog.length > 0 ? (
                  <>
                    Menampilkan <span className="font-mono tabular-nums text-slate-200">{filteredStations.length}</span> dari{' '}
                    <span className="font-mono tabular-nums text-slate-200">{catalog.length}</span> stasiun
                    {catalogSource && (
                      <span className="ml-1.5 text-cyan-400">
                        ({catalogSource === 'tcp-proxy' ? 'SeedLink TCP' : 'FDSNWS HTTPS'})
                      </span>
                    )}
                  </>
                ) : (
                  'Tekan "Muat Katalog Server" untuk mengambil daftar aktif.'
                )}
              </p>
            </div>
          </div>

          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Cari kode atau lokasi stasiun"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode (UGM, JAGI) atau lokasi..."
              className="w-full h-9 pl-9 pr-3 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {availableNetworks.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button
                type="button"
                onClick={() => setActiveNetChip('ALL')}
                className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                  activeNetChip === 'ALL'
                    ? 'bg-cyan-600 text-white border-cyan-500'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                Semua
              </button>
              {availableNetworks.slice(0, 8).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => setActiveNetChip(net)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                    activeNetChip === net
                      ? 'bg-cyan-600 text-white border-cyan-500'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {net}
                </button>
              ))}
            </div>
          )}

          {/* Error state */}
          {catalogError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-rose-100">Gagal memuat katalog server</p>
                  <p className="text-[11px] text-rose-200/90 mt-0.5">{catalogError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLoadCatalog}
                className="px-3 py-1.5 bg-rose-600/80 hover:bg-rose-600 text-white rounded-md text-[11px] font-medium transition-colors"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Loading state */}
          {catalogLoading && catalog.length === 0 && (
            <div className="space-y-2 py-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 rounded-lg bg-slate-950 border border-slate-800 animate-pulse"
                />
              ))}
            </div>
          )}

          {/* Empty state */}
          {!catalogLoading && !catalogError && catalog.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center space-y-2">
              <Server className="w-7 h-7 text-slate-500 mx-auto" />
              <p className="text-xs font-medium text-slate-300">Katalog belum dimuat</p>
              <p className="text-[11px] text-slate-500">
                Aplikasi mengambil data langsung dari server tanpa daftar stasiun palsu. Klik{' '}
                <strong className="text-slate-300">Muat Katalog Server</strong> di atas.
              </p>
            </div>
          )}

          {/* Scrollable radio list (strictly 1 station) */}
          {!catalogError && filteredStations.length > 0 && (
            <fieldset className="max-h-[420px] overflow-y-auto pr-1 space-y-1.5" aria-label="Daftar Stasiun">
              <legend className="sr-only">Pilih satu stasiun seismik</legend>
              {filteredStations.map((st) => {
                const isSelected = st.id === selectedStationId;
                return (
                  <label
                    key={st.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors min-h-[52px] ${
                      isSelected
                        ? 'bg-emerald-500/10 border-emerald-500/50 text-slate-100'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-600 text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="seedlink-single-station"
                      checked={isSelected}
                      onChange={() => onSelectStation(st.id)}
                      className="mt-1 accent-emerald-500 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-100 truncate">
                          {st.id}
                        </span>
                        {st.pair && (
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                              st.pair.isPrimaryBh
                                ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                                : 'text-amber-300 border-amber-500/30 bg-amber-500/10'
                            }`}
                          >
                            {st.pair.xChannel}/{st.pair.yChannel}
                          </span>
                        )}
                      </div>
                      {st.siteName && st.siteName !== st.id && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">{st.siteName}</p>
                      )}
                      <div className="flex items-center gap-3 text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {st.pair && <span>{st.pair.samplingRate} Hz</span>}
                        {st.latitude !== null && st.longitude !== null && (
                          <span>
                            {st.latitude.toFixed(2)}, {st.longitude.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </fieldset>
          )}

          {!catalogError && catalog.length > 0 && filteredStations.length === 0 && (
            <p className="text-xs text-slate-400 py-6 text-center">
              Tidak ada stasiun cocok dengan pencarian "{searchQuery}".
            </p>
          )}
        </section>

        {/* Right Column: Selected Station Detail, 30s Buffer & Stream Controls */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            {!selectedStation ? (
              <div className="py-10 text-center space-y-2">
                <Waves className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-slate-300">Belum ada stasiun dipilih</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Pilih tepat 1 stasiun dari kolom katalog di sebelah kiri. Kanal horizontal{' '}
                  <span className="font-mono text-slate-300">BHE</span> (X) dan{' '}
                  <span className="font-mono text-slate-300">BHN</span> (Y) akan dipetakan otomatis.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xl font-bold text-slate-100">
                        {selectedStation.id}
                      </span>
                      {selectedStation.pair && (
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                            selectedStation.pair.isPrimaryBh
                              ? 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                              : 'text-amber-300 border-amber-500/40 bg-amber-500/10'
                          }`}
                        >
                          {selectedStation.pair.pairLabel}
                        </span>
                      )}
                    </div>
                    {selectedStation.siteName && selectedStation.siteName !== selectedStation.id && (
                      <p className="text-xs text-slate-400 mt-1">{selectedStation.siteName}</p>
                    )}
                    {selectedStation.latitude !== null && selectedStation.longitude !== null && (
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        Lat {selectedStation.latitude.toFixed(4)}° · Lon{' '}
                        {selectedStation.longitude.toFixed(4)}°
                      </p>
                    )}
                  </div>

                  {/* Primary Start / Stop CTA */}
                  <div className="flex items-center gap-2 shrink-0">
                    {!isStreaming ? (
                      <button
                        type="button"
                        disabled={!selectedStation.pair}
                        onClick={onStartStream}
                        className="h-10 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Mulai Realtime
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onStopStream}
                        className="h-10 px-4 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Hentikan
                      </button>
                    )}
                  </div>
                </div>

                {/* Auto-selected Horizontal Channel Info */}
                {selectedStation.pair && (
                  <div
                    className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
                      selectedStation.pair.isPrimaryBh
                        ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-200'
                        : 'bg-amber-500/5 border-amber-500/25 text-amber-200'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-medium text-slate-100">
                        Pemetaan Otomatis 2-Sumbu Horizontal
                      </p>
                      <p className="text-[11px] opacity-90">{selectedStation.pair.note}</p>
                      <div className="flex flex-wrap gap-3 font-mono text-[11px] pt-0.5">
                        <span className="text-emerald-300">
                          Sumbu X: {selectedStation.network}.{selectedStation.station}.
                          {selectedStation.pair.location}.{selectedStation.pair.xChannel}
                        </span>
                        <span className="text-cyan-300">
                          Sumbu Y: {selectedStation.network}.{selectedStation.station}.
                          {selectedStation.pair.location}.{selectedStation.pair.yChannel}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Low-latency playout + 30s history telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                      Latensi Playout
                    </span>
                    <span className="block font-mono tabular-nums text-base font-semibold text-emerald-300 mt-0.5">
                      {(telemetry.playoutLatencySec ?? 0).toFixed(1)}
                      <span className="text-[11px] text-slate-500 ml-1">dtk</span>
                    </span>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                      Status Antrean
                    </span>
                    <span
                      className={`block font-mono text-xs font-semibold mt-1 ${
                        telemetry.playoutStatus === 'locked'
                          ? 'text-emerald-300'
                          : telemetry.playoutStatus === 'filling'
                          ? 'text-cyan-300'
                          : telemetry.playoutStatus === 'underrun'
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {telemetry.playoutStatus === 'locked'
                        ? '● Terkunci 60 FPS'
                        : telemetry.playoutStatus === 'filling'
                        ? '◌ Mengisi'
                        : telemetry.playoutStatus === 'underrun'
                        ? '▲ Menunggu'
                        : '○ Siap'}
                    </span>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                      Paket / Sesi
                    </span>
                    <span className="block font-mono tabular-nums text-base font-semibold text-cyan-300 mt-0.5">
                      {telemetry.packetCount}
                      {(telemetry.tcpSessionCount ?? 0) > 0 && (
                        <span className="text-[11px] text-slate-500 ml-1">
                          (#{telemetry.tcpSessionCount})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                      {isSerialConnected ? 'GRBL RX Buffer' : 'Sumber Aktif'}
                    </span>
                    <span className="block font-mono tabular-nums text-xs font-semibold text-slate-200 mt-1 truncate">
                      {isSerialConnected
                        ? `${telemetry.grblRxBytes ?? 0} / 128 B`
                        : telemetry.activeTransport === 'tcp-proxy'
                        ? 'SeedLink TCP'
                        : telemetry.activeTransport === 'fdsnws-https'
                        ? 'FDSNWS HTTPS'
                        : '—'}
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">
                      {telemetry.statusMessage || 'Siap memulai aliran realtime.'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {fillPercent}%
                    </span>
                  </div>
                  <div className="h-2 bg-slate-950 border border-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${fillPercent}%` }}
                    />
                  </div>
                  <p className="text-[10px] font-mono tabular-nums text-slate-500">
                    Sampel terakhir: {formattedLastUtc}
                  </p>
                </div>

                {/* Live dual-axis waveform preview */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 text-slate-300 font-medium">
                      <Activity className="w-3.5 h-3.5 text-emerald-400" />
                      Pratinjau Gelombang 30 Detik Terakhir
                    </span>
                    <div className="flex items-center gap-3 font-mono text-[10px]">
                      <span className="text-emerald-400">
                        — X ({selectedStation.pair?.xChannel || 'BHE'})
                      </span>
                      <span className="text-cyan-400">
                        — Y ({selectedStation.pair?.yChannel || 'BHN'})
                      </span>
                    </div>
                  </div>
                  {sparkX || sparkY ? (
                    <div className="space-y-1.5">
                      <svg
                        viewBox="0 0 420 64"
                        className="w-full h-14 bg-slate-900/60 rounded border border-slate-800/80"
                        role="img"
                        aria-label="Pratinjau gelombang sumbu X"
                      >
                        {sparkX && (
                          <path
                            d={sparkX}
                            fill="none"
                            stroke="#34d399"
                            strokeWidth="1.5"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                      <svg
                        viewBox="0 0 420 64"
                        className="w-full h-14 bg-slate-900/60 rounded border border-slate-800/80"
                        role="img"
                        aria-label="Pratinjau gelombang sumbu Y"
                      >
                        {sparkY && (
                          <path
                            d={sparkY}
                            fill="none"
                            stroke="#22d3ee"
                            strokeWidth="1.5"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                    </div>
                  ) : (
                    <div className="h-24 flex items-center justify-center text-[11px] text-slate-500 border border-dashed border-slate-800 rounded">
                      Gelombang akan tampil otomatis saat paket data masuk.
                    </div>
                  )}
                </div>

                {/* Error callout if streaming fails */}
                {telemetry.errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{telemetry.errorMessage}</span>
                  </div>
                )}

                {/* Optional GRBL hardware forwarding & quick nav */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sendToGrbl}
                      disabled={!isSerialConnected}
                      onChange={(e) => onToggleSendToGrbl(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 disabled:opacity-40"
                    />
                    <Usb className="w-3.5 h-3.5 text-slate-400" />
                    <span className={!isSerialConnected ? 'text-slate-500' : ''}>
                      Kirim gerak realtime ke GRBL (aman ±{safeLimit} mm)
                    </span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenCharts}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-[11px] font-medium text-slate-200 transition-colors"
                    >
                      Grafik & FFT →
                    </button>
                    <button
                      type="button"
                      onClick={onOpenSimulator}
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-lg text-[11px] font-medium text-white transition-colors"
                    >
                      Simulator CNC →
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
