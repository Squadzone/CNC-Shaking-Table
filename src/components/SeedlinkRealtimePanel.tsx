import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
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
  onResetAll: () => void;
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
  onResetAll,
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
  const canReset =
    isStreaming ||
    catalog.length > 0 ||
    selectedStationId !== null ||
    telemetry.packetCount > 0 ||
    catalogError !== null ||
    telemetry.errorMessage !== null ||
    searchQuery.trim().length > 0;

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
          cls: 'text-[#1f5e4b] border-[#b8d0c7] bg-[#ebf3f0]',
        };
      case 'connecting':
        return {
          text: '◌ Menghubungkan',
          cls: 'text-[#1f5c8a] border-[#b8d2e5] bg-[#eaf2f8]',
        };
      case 'error':
        return {
          text: '✖ Terputus',
          cls: 'text-[#b91c1c] border-[#fecaca] bg-[#fef2f2]',
        };
      default:
        return {
          text: '○ Siap',
          cls: 'text-[#52605c] border-[#dce2e0] bg-[#f6f8f7]',
        };
    }
  })();

  const formattedLastUtc = telemetry.lastSampleTimeMs
    ? new Date(telemetry.lastSampleTimeMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
    : '—';

  const handleResetClick = () => {
    setSearchQuery('');
    setActiveNetChip('ALL');
    onResetAll();
  };

  return (
    <div className="space-y-4">
      {/* Top Telemetry & Server Control Ribbon */}
      <section className="bg-white border border-[#dce2e0] rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#eef2f0]">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
              <Radio className="w-5 h-5 text-[#1f5e4b] shrink-0" />
              Data Realtime SeedLink & FDSNWS
            </h2>
            <p className="text-xs text-[#52605c] mt-0.5">
              Ambil katalog stasiun langsung dari server, pilih tepat 1 stasiun (otomatis kanal horizontal{' '}
              <span className="font-mono text-[#1e2926]">BHE/BHN</span>), lalu alirkan data rendah latensi ke grafik dan CNC.
            </p>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-[11px] shrink-0">
            <span
              className={`px-2.5 py-1 rounded-lg border font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}
            >
              {statusBadge.text}
            </span>
            <span className="text-[#52605c] whitespace-nowrap hidden xl:inline">
              {tcpProxyAvailable === false
                ? '· FDSNWS HTTPS'
                : tcpProxyAvailable === true
                ? tcpProxyPlatform === 'vercel-nodejs'
                  ? '· TCP Vercel (240s)'
                  : '· Proxy TCP aktif'
                : ''}
            </span>
            <button
              type="button"
              onClick={handleResetClick}
              disabled={!canReset}
              aria-label="Reset semua data SeedLink Realtime"
              className="px-2.5 py-1 rounded-lg border border-[#c2cdc9] bg-[#f6f8f7] hover:bg-[#fbecec] hover:border-[#e5baba] hover:text-[#b91c1c] text-[#52605c] text-[11px] font-medium flex items-center gap-1.5 transition-colors disabled:opacity-45 disabled:hover:bg-[#f6f8f7] disabled:hover:border-[#c2cdc9] disabled:hover:text-[#52605c] disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset SeedLink
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label
              htmlFor="seedlink-server-preset"
              className="block text-[11px] font-medium text-[#52605c] mb-1.5"
            >
              Server Seismik Publik
            </label>
            <div className="relative">
              <Server className="w-3.5 h-3.5 text-[#6c7a75] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="seedlink-server-preset"
                value={selectedPresetId}
                disabled={isStreaming}
                onChange={(e) => {
                  onPresetChange(e.target.value);
                  setActiveNetChip('ALL');
                }}
                className="w-full h-10 pl-9 pr-3 bg-white border border-[#c2cdc9] rounded-lg text-xs text-[#1e2926] focus:outline-none focus:border-[#1f5e4b] disabled:bg-[#eef2f0] disabled:text-[#6c7a75]"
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
              className="block text-[11px] font-medium text-[#52605c] mb-1.5"
            >
              Mode Koneksi
            </label>
            <select
              id="seedlink-transport-mode"
              value={transportMode}
              disabled={isStreaming}
              onChange={(e) => onTransportModeChange(e.target.value as RealtimeTransportMode)}
              className="w-full h-10 px-3 bg-white border border-[#c2cdc9] rounded-lg text-xs text-[#1e2926] focus:outline-none focus:border-[#1f5e4b] disabled:bg-[#eef2f0] disabled:text-[#6c7a75]"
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
              className="block text-[11px] font-medium text-[#52605c] mb-1.5"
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
              className="w-full h-10 px-3 bg-white border border-[#c2cdc9] rounded-lg text-xs font-mono text-[#1e2926] placeholder:text-[#6c7a75] focus:outline-none focus:border-[#1f5e4b] disabled:bg-[#eef2f0] disabled:text-[#6c7a75]"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              onClick={onLoadCatalog}
              disabled={catalogLoading || isStreaming}
              className="w-full h-10 px-4 bg-[#1f5c8a] hover:bg-[#18496e] disabled:bg-[#e4eae7] disabled:text-[#6c7a75] text-white text-xs font-medium rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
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

        <div className="mt-3 pt-3 border-t border-[#eef2f0] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#52605c]">
              Profil Latensi:
            </span>
            <div
              role="group"
              aria-label="Profil Latensi Playout Realtime"
              className="inline-flex items-center gap-1 bg-[#eef2f0] p-1 rounded-lg border border-[#dce2e0]"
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
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                      active
                        ? 'bg-[#1f5e4b] text-white'
                        : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/70'
                    }`}
                  >
                    {prof.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-[11px] text-[#6c7a75] font-mono flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              TCP: {activePreset.seedlinkHost}:{activePreset.seedlinkPort}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-full">
              {activePreset.fdsnwsBaseUrl}
            </span>
          </p>
        </div>
      </section>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Live Single-Station Catalog */}
        <section className="lg:col-span-5 bg-white border border-[#dce2e0] rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1e2926]">
                Katalog Stasiun (Pilih 1)
              </h3>
              <p className="text-[11px] text-[#52605c]">
                {catalog.length > 0 ? (
                  <>
                    Menampilkan <span className="font-mono tabular-nums text-[#1e2926] font-medium">{filteredStations.length}</span> dari{' '}
                    <span className="font-mono tabular-nums text-[#1e2926] font-medium">{catalog.length}</span> stasiun
                    {catalogSource && (
                      <span className="ml-1.5 text-[#1f5c8a]">
                        · {catalogSource === 'tcp-proxy' ? 'SeedLink TCP' : 'FDSNWS HTTPS'}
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
            <Search className="w-3.5 h-3.5 text-[#6c7a75] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Cari kode atau lokasi stasiun"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode (UGM, JAGI) atau lokasi..."
              className="w-full h-9 pl-9 pr-3 bg-[#f6f8f7] border border-[#c2cdc9] rounded-lg text-xs text-[#1e2926] placeholder:text-[#6c7a75] focus:outline-none focus:border-[#1f5e4b]"
            />
          </div>

          {availableNetworks.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button
                type="button"
                onClick={() => setActiveNetChip('ALL')}
                className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                  activeNetChip === 'ALL'
                    ? 'bg-[#1f5c8a] text-white border-[#1f5c8a]'
                    : 'bg-[#f6f8f7] text-[#52605c] border-[#dce2e0] hover:text-[#1e2926]'
                }`}
              >
                Semua
              </button>
              {availableNetworks.slice(0, 8).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => setActiveNetChip(net)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                    activeNetChip === net
                      ? 'bg-[#1f5c8a] text-white border-[#1f5c8a]'
                      : 'bg-[#f6f8f7] text-[#52605c] border-[#dce2e0] hover:text-[#1e2926]'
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
              className="rounded-lg border border-[#e5baba] bg-[#fbecec] p-3.5 text-xs text-[#b91c1c] space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Gagal memuat katalog server</p>
                  <p className="text-[11px] mt-0.5">{catalogError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLoadCatalog}
                className="px-3 py-1.5 bg-[#b91c1c] hover:bg-[#991b1b] text-white rounded-md text-[11px] font-medium transition-colors cursor-pointer"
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
                  className="h-14 rounded-lg bg-[#f6f8f7] border border-[#dce2e0] animate-pulse"
                />
              ))}
            </div>
          )}

          {/* Empty state */}
          {!catalogLoading && !catalogError && catalog.length === 0 && (
            <div className="rounded-lg border border-dashed border-[#c2cdc9] bg-[#f6f8f7] p-6 text-center space-y-2">
              <Server className="w-6 h-6 text-[#6c7a75] mx-auto" />
              <p className="text-xs font-semibold text-[#1e2926]">Katalog belum dimuat</p>
              <p className="text-[11px] text-[#52605c]">
                Aplikasi mengambil data langsung dari server tanpa daftar stasiun palsu. Klik{' '}
                <strong className="text-[#1e2926]">Muat Katalog Server</strong> di atas.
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
                        ? 'bg-[#ebf3f0] border-[#1f5e4b] text-[#1e2926]'
                        : 'bg-[#f6f8f7] border-[#dce2e0] hover:border-[#b8d0c7] text-[#52605c]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="seedlink-single-station"
                      checked={isSelected}
                      onChange={() => onSelectStation(st.id)}
                      className="mt-1 accent-[#1f5e4b] w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#1e2926] truncate">
                          {st.id}
                        </span>
                        {st.pair && (
                          <span
                            className={`text-[10px] font-mono shrink-0 ${
                              st.pair.isPrimaryBh ? 'text-[#1f5e4b]' : 'text-[#a66804]'
                            }`}
                          >
                            {st.pair.xChannel}/{st.pair.yChannel}
                          </span>
                        )}
                      </div>
                      {st.siteName && st.siteName !== st.id && (
                        <p className="text-[11px] text-[#52605c] truncate mt-0.5">{st.siteName}</p>
                      )}
                      <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums text-[#6c7a75] mt-0.5">
                        {st.pair && <span>{st.pair.samplingRate} Hz</span>}
                        {st.latitude !== null && st.longitude !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {st.latitude.toFixed(2)}, {st.longitude.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })}
            </fieldset>
          )}

          {!catalogError && catalog.length > 0 && filteredStations.length === 0 && (
            <p className="text-xs text-[#52605c] py-6 text-center">
              Tidak ada stasiun cocok dengan pencarian "{searchQuery}".
            </p>
          )}
        </section>

        {/* Right Column: Selected Station Detail, Low-Latency Playout & Stream Controls */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-[#dce2e0] rounded-xl p-4 sm:p-5 space-y-4">
            {!selectedStation ? (
              <div className="py-10 text-center space-y-2">
                <Waves className="w-8 h-8 text-[#6c7a75] mx-auto" />
                <p className="text-sm font-semibold text-[#1e2926]">Belum ada stasiun dipilih</p>
                <p className="text-xs text-[#52605c] max-w-md mx-auto leading-relaxed">
                  Pilih tepat 1 stasiun dari kolom katalog di sebelah kiri. Kanal horizontal{' '}
                  <span className="font-mono text-[#1e2926]">BHE</span> (X) dan{' '}
                  <span className="font-mono text-[#1e2926]">BHN</span> (Y) akan dipetakan otomatis.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xl font-bold text-[#1e2926]">
                        {selectedStation.id}
                      </span>
                      {selectedStation.pair && (
                        <span
                          className={`text-[11px] font-mono ${
                            selectedStation.pair.isPrimaryBh
                              ? 'text-[#1f5e4b]'
                              : 'text-[#a66804]'
                          }`}
                        >
                          · {selectedStation.pair.pairLabel}
                        </span>
                      )}
                    </div>
                    {selectedStation.siteName && selectedStation.siteName !== selectedStation.id && (
                      <p className="text-xs text-[#52605c] mt-1">{selectedStation.siteName}</p>
                    )}
                    {selectedStation.latitude !== null && selectedStation.longitude !== null && (
                      <p className="text-[11px] font-mono tabular-nums text-[#6c7a75] mt-0.5">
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
                        className="h-10 px-4 bg-[#1f5e4b] hover:bg-[#174839] disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-white" />
                        Mulai Realtime
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onStopStream}
                        className="h-10 px-4 bg-[#b91c1c] hover:bg-[#991b1b] text-white text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5 fill-white" />
                        Hentikan
                      </button>
                    )}
                  </div>
                </div>

                {/* Auto-selected Horizontal Channel Info */}
                {selectedStation.pair && (
                  <div
                    className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
                      selectedStation.pair.isPrimaryBh
                        ? 'bg-[#ebf3f0] border-[#b8d0c7] text-[#1e2926]'
                        : 'bg-[#fef8e6] border-[#f2d98c] text-[#a66804]'
                    }`}
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        selectedStation.pair.isPrimaryBh ? 'text-[#1f5e4b]' : 'text-[#d99200]'
                      }`}
                    />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Auto Channel Mapping (2-Axis Horizontal)
                      </p>
                      <p className="text-[11px] text-[#52605c]">{selectedStation.pair.note}</p>
                      <div className="flex flex-wrap gap-3 font-mono text-[11px] pt-0.5">
                        <span className="text-[#c62828] font-semibold">
                          Axis X: {selectedStation.network}.{selectedStation.station}.
                          {selectedStation.pair.location}.{selectedStation.pair.xChannel}
                        </span>
                        <span className="text-[#1f5c8a] font-semibold">
                          Axis Y: {selectedStation.network}.{selectedStation.station}.
                          {selectedStation.pair.location}.{selectedStation.pair.yChannel}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Low-latency playout + 30s history telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
                    <span className="block text-[11px] text-[#52605c]">
                      Playout Latency
                    </span>
                    <span className="block font-mono tabular-nums text-base font-semibold text-[#1f5e4b] mt-0.5">
                      {(telemetry.playoutLatencySec ?? 0).toFixed(1)}
                      <span className="text-[11px] text-[#6c7a75] font-normal ml-1">s</span>
                    </span>
                  </div>
                  <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
                    <span className="block text-[11px] text-[#52605c]">
                      Queue Status
                    </span>
                    <span
                      className={`block font-mono text-xs font-semibold mt-1.5 ${
                        telemetry.playoutStatus === 'locked'
                          ? 'text-[#1f5e4b]'
                          : telemetry.playoutStatus === 'filling'
                          ? 'text-[#1f5c8a]'
                          : telemetry.playoutStatus === 'underrun'
                          ? 'text-[#a66804]'
                          : 'text-[#52605c]'
                      }`}
                    >
                      {telemetry.playoutStatus === 'locked'
                        ? '● Locked 60 FPS'
                        : telemetry.playoutStatus === 'filling'
                        ? '◌ Buffering'
                        : telemetry.playoutStatus === 'underrun'
                        ? '▲ Waiting'
                        : '○ Ready'}
                    </span>
                  </div>
                  <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
                    <span className="block text-[11px] text-[#52605c]">
                      Paket / Sesi
                    </span>
                    <span className="block font-mono tabular-nums text-base font-semibold text-[#1f5c8a] mt-0.5">
                      {telemetry.packetCount}
                      {(telemetry.tcpSessionCount ?? 0) > 0 && (
                        <span className="text-[11px] text-[#6c7a75] font-normal ml-1">
                          (#{telemetry.tcpSessionCount})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
                    <span className="block text-[11px] text-[#52605c]">
                      {isSerialConnected ? 'GRBL RX Buffer' : 'Sumber Aktif'}
                    </span>
                    <span className="block font-mono tabular-nums text-xs font-semibold text-[#1e2926] mt-1.5 truncate">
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
                  <div className="flex items-center justify-between text-[11px] gap-2">
                    <span className="text-[#52605c] truncate">
                      {telemetry.statusMessage || 'Siap memulai aliran realtime.'}
                    </span>
                    <span className="font-mono tabular-nums text-[#1e2926] font-medium shrink-0">
                      {fillPercent}%
                    </span>
                  </div>
                  <div className="h-2 bg-[#eef2f0] border border-[#dce2e0] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1f5e4b] transition-all duration-300"
                      style={{ width: `${fillPercent}%` }}
                    />
                  </div>
                  <p className="text-[10px] font-mono tabular-nums text-[#6c7a75]">
                    Sampel terakhir: {formattedLastUtc}
                  </p>
                </div>

                {/* Live dual-axis waveform preview */}
                <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-[#1e2926] font-medium">
                      <Activity className="w-3.5 h-3.5 text-[#1f5e4b]" />
                      Waveform Preview (30s Window)
                    </span>
                    <div className="flex items-center gap-3 font-mono text-[10px] font-semibold">
                      <span className="text-[#c62828]">
                        — X ({selectedStation.pair?.xChannel || 'BHE'})
                      </span>
                      <span className="text-[#1f5c8a]">
                        — Y ({selectedStation.pair?.yChannel || 'BHN'})
                      </span>
                    </div>
                  </div>
                  {sparkX || sparkY ? (
                    <div className="space-y-1.5">
                      <svg
                        viewBox="0 0 420 64"
                        className="w-full h-14 bg-white rounded border border-[#f2c4c4]"
                        role="img"
                        aria-label="Waveform preview Axis X"
                      >
                        {sparkX && (
                          <path
                            d={sparkX}
                            fill="none"
                            stroke="#c62828"
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                      <svg
                        viewBox="0 0 420 64"
                        className="w-full h-14 bg-white rounded border border-[#b8d2e5]"
                        role="img"
                        aria-label="Waveform preview Axis Y"
                      >
                        {sparkY && (
                          <path
                            d={sparkY}
                            fill="none"
                            stroke="#1f5c8a"
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                    </div>
                  ) : (
                    <div className="h-24 flex items-center justify-center text-[11px] text-[#6c7a75] border border-dashed border-[#c2cdc9] bg-white rounded">
                      Waveform akan tampil otomatis saat paket data masuk.
                    </div>
                  )}
                </div>

                {/* Error callout if streaming fails */}
                {telemetry.errorMessage && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#e5baba] bg-[#fbecec] p-3 text-xs text-[#b91c1c] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{telemetry.errorMessage}</span>
                  </div>
                )}

                {/* Optional GRBL hardware forwarding & quick nav */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#eef2f0]">
                  <label className="flex items-center gap-2 text-xs text-[#1e2926] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sendToGrbl}
                      disabled={!isSerialConnected}
                      onChange={(e) => onToggleSendToGrbl(e.target.checked)}
                      className="w-4 h-4 accent-[#1f5e4b] disabled:opacity-40"
                    />
                    <Usb className="w-3.5 h-3.5 text-[#52605c]" />
                    <span className={!isSerialConnected ? 'text-[#6c7a75]' : ''}>
                      Kirim gerak realtime ke GRBL (aman ±{safeLimit} mm)
                    </span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenCharts}
                      className="px-3 py-2 bg-white hover:bg-[#eef2f0] border border-[#c2cdc9] rounded-lg text-[11px] font-medium text-[#1e2926] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Grafik & FFT →
                    </button>
                    <button
                      type="button"
                      onClick={onOpenSimulator}
                      className="px-3 py-2 bg-[#1f5e4b] hover:bg-[#174839] rounded-lg text-[11px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Simulasi CNC →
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
