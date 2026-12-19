import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import { Sliders, BarChart3, Cpu, Usb, Radio } from 'lucide-react';
import { Header } from './components/Header';
import { DataPanel } from './components/DataPanel';
import { MechanicalPanel } from './components/MechanicalPanel';
import { CncSimulatorPanel, ManualJogPosition } from './components/CncSimulatorPanel';
import {
  RealtimeStreamTelemetry,
  SeedlinkRealtimePanel,
} from './components/SeedlinkRealtimePanel';

const ChartsPanel = lazy(() =>
  import('./components/ChartsPanel').then((mod) => ({ default: mod.ChartsPanel }))
);
import { GCodePanel } from './components/GCodePanel';
import { SerialControlPanel } from './components/SerialControlPanel';
import {
  ComponentMapping,
  LiveMachineStatus,
  MechanicalParams,
  ProcessingResult,
  SeedChannel,
  SignalParams,
} from './types';
import {
  buildEarthquakeDataFromChannels,
  decodeMiniSEEDRecordsWithTime,
  EarthquakeData,
  generateRealisticEarthquake,
  parseUploadedMiniSEED,
} from './utils/mseedParser';
import { processEarthquakeSignal } from './utils/signalProcessing';
import { clampJogTarget } from './utils/cncSimulation';
import {
  appendRecordsToBuffer,
  buildEarthquakeDataFromBuffer,
  buildFdsnwsCatalogUrl,
  buildFdsnwsDataselectUrl,
  createSlidingBuffer,
  decodeBase64ToUint8,
  getBufferFillSeconds,
  parseFdsnwsStationText,
  RealtimeRingBufferState,
  RealtimeStation,
  RealtimeTransportMode,
  SEEDLINK_SERVER_PRESETS,
} from './utils/seedlink';
import {
  CausalSeismicState,
  createCausalSeismicState,
  createPlayoutQueue,
  enqueueMotionSamples,
  LATENCY_PROFILES,
  LatencyProfileId,
  MotionSample,
  PlayoutQueueState,
  stepCausalSeismicPair,
} from './utils/realtimeMotion';

type WorkspaceTab = 'data' | 'charts' | 'simulator' | 'serial' | 'realtime';

const TABS: Array<{ id: WorkspaceTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'data', label: '1. Data & Parameter', shortLabel: 'Data', icon: <Sliders className="w-4 h-4 shrink-0" /> },
  { id: 'charts', label: '2. Grafik & FFT', shortLabel: 'Grafik', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { id: 'simulator', label: '3. Simulasi CNC', shortLabel: 'CNC', icon: <Cpu className="w-4 h-4 shrink-0" /> },
  { id: 'serial', label: '4. Kontrol GRBL & G-Code', shortLabel: 'GRBL', icon: <Usb className="w-4 h-4 shrink-0" /> },
  { id: 'realtime', label: '5. SeedLink Realtime', shortLabel: 'Live', icon: <Radio className="w-4 h-4 shrink-0" /> },
];

const INITIAL_TELEMETRY: RealtimeStreamTelemetry = {
  status: 'idle',
  activeTransport: null,
  statusMessage: 'Siap memulai aliran realtime rendah latensi.',
  packetCount: 0,
  bufferFillSec: 0,
  windowSeconds: 30,
  lastSampleTimeMs: null,
  sampleRate: 0,
  errorMessage: null,
  previewX: [],
  previewY: [],
  playoutStatus: 'idle',
  playoutLatencySec: 0,
  queueFillSec: 0,
  tcpSessionCount: 0,
  grblRxBytes: 0,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('data');

  const [mechParams, setMechParams] = useState<MechanicalParams>({
    ballscrewPitch: 4,
    motorBeltMotorT: 16,
    motorBeltScrewT: 40,
    microstep: 8,
    maxFeedrate: 1800,
    safetyMargin: 15,
    tableSize: 150,
    maxSafeRpm: 850,
    acceleration: 250,
    junctionDeviation: 0.03,
    antiStallScale: true,
    optimizeBufferSegments: true,
  });

  const [signalParams, setSignalParams] = useState<SignalParams>({
    samplingRate: 100,
    highPassCutoff: 0.3,
    manualScale: 1.0,
    unit: 'counts',
  });

  const [channels, setChannels] = useState<SeedChannel[]>([]);
  const [mapping, setMapping] = useState<ComponentMapping>({
    xChannelId: '',
    yChannelId: 'NONE',
    recommendationNote: '',
  });
  const [rawEarthquakeData, setRawEarthquakeData] = useState<EarthquakeData | null>(null);
  const [processingResult, setProcessingResult] = useState<ProcessingResult | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSerialConnected, setIsSerialConnected] = useState<boolean>(false);
  const [liveMachineStatus, setLiveMachineStatus] = useState<LiveMachineStatus | null>(null);
  const [externalStreamLine, setExternalStreamLine] = useState<string | null>(null);

  const [manualPosition, setManualPosition] = useState<ManualJogPosition | null>(null);
  const [commandTrigger, setCommandTrigger] = useState<{ seq: number; cmd: string } | null>(null);
  const cmdSeqRef = useRef<number>(1);
  const virtualPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // SeedLink Realtime dual-mode state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(SEEDLINK_SERVER_PRESETS[0].id);
  const [transportMode, setTransportMode] = useState<RealtimeTransportMode>('auto');
  const [latencyProfileId, setLatencyProfileId] = useState<LatencyProfileId>('fast');
  const [tcpProxyAvailable, setTcpProxyAvailable] = useState<boolean | null>(null);
  const [tcpProxyPlatform, setTcpProxyPlatform] = useState<string | null>(null);
  const [networkFilter, setNetworkFilter] = useState<string>(
    SEEDLINK_SERVER_PRESETS[0].defaultNetworks.join(',')
  );
  const [catalog, setCatalog] = useState<RealtimeStation[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSource, setCatalogSource] = useState<'fdsnws-https' | 'tcp-proxy' | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [sendToGrbl, setSendToGrbl] = useState<boolean>(false);
  const [grblRxBytes, setGrblRxBytes] = useState<number>(0);
  const [telemetry, setTelemetry] = useState<RealtimeStreamTelemetry>(INITIAL_TELEMETRY);

  // Decoupled fast-path refs (never trigger heavy React/FFT work at 60 Hz)
  const ringBufferRef = useRef<RealtimeRingBufferState>(createSlidingBuffer(30));
  const causalStateRef = useRef<CausalSeismicState | null>(null);
  const playoutQueueRef = useRef<PlayoutQueueState | null>(null);
  const lastCausalTimeMsRef = useRef<number>(0);
  const tcpSessionCountRef = useRef<number>(0);

  const eventSourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastSlowCommitRef = useRef<number>(0);
  const isRealtimeActiveRef = useRef<boolean>(false);

  const activePreset =
    SEEDLINK_SERVER_PRESETS.find((p) => p.id === selectedPresetId) || SEEDLINK_SERVER_PRESETS[0];
  const activeLatencyProfile =
    LATENCY_PROFILES.find((p) => p.id === latencyProfileId) || LATENCY_PROFILES[1];

  const isRealtimeStreaming =
    telemetry.status === 'streaming' || telemetry.status === 'connecting';

  useEffect(() => {
    isRealtimeActiveRef.current = isRealtimeStreaming;
  }, [isRealtimeStreaming]);

  // Keep telemetry RX bytes indicator live when connected
  useEffect(() => {
    setTelemetry((prev) => (prev.grblRxBytes === grblRxBytes ? prev : { ...prev, grblRxBytes }));
  }, [grblRxBytes]);

  // Probe whether backend SeedLink TCP proxy exists (Vercel Node.js or Express local)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/seedlink/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return { available: false, platform: null as string | null };
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return { available: false, platform: null as string | null };
        const data = await res.json();
        return {
          available: Boolean(data?.available),
          platform: typeof data?.platform === 'string' ? data.platform : null,
        };
      })
      .catch(() => ({ available: false, platform: null as string | null }))
      .then(({ available, platform }) => {
        if (!cancelled) {
          setTcpProxyAvailable(available);
          setTcpProxyPlatform(platform);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stopRealtimeStream = useCallback((silent = false) => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    isRealtimeActiveRef.current = false;
    if (!silent) {
      setTelemetry((prev) => ({
        ...prev,
        status: 'idle',
        playoutStatus: 'idle',
        statusMessage: 'Aliran realtime dihentikan.',
      }));
    }
  }, []);

  useEffect(() => {
    return () => {
      stopRealtimeStream(true);
    };
  }, [stopRealtimeStream]);

  // Light UI telemetry sync (~4 Hz) so Live tab displays current playout latency & queue state
  useEffect(() => {
    if (!isRealtimeStreaming) return;
    const id = window.setInterval(() => {
      const q = playoutQueueRef.current;
      if (!q) return;
      setTelemetry((prev) => ({
        ...prev,
        playoutStatus: q.status,
        playoutLatencySec: q.latestLatencySec,
        queueFillSec: q.fillSec,
        tcpSessionCount: tcpSessionCountRef.current,
      }));
    }, 250);
    return () => window.clearInterval(id);
  }, [isRealtimeStreaming]);

  const applyEarthquakeData = useCallback((eq: EarthquakeData, fileName: string) => {
    setChannels(eq.channels);
    setMapping(eq.mapping);
    setRawEarthquakeData(eq);
    setLoadedFileName(fileName);
    setUploadError(null);
    setSignalParams((prev) => ({ ...prev, samplingRate: eq.samplingRate }));
  }, []);

  // Load realistic 3-component synthetic MiniSEED sample by default on mount
  useEffect(() => {
    const realistic = generateRealisticEarthquake('3c', 24, 100);
    applyEarthquakeData(realistic, 'Sample MiniSEED');
  }, [applyEarthquakeData]);

  // Recalculate batch signal processing (Charts, FFT, G-Code export)
  const processData = useCallback(() => {
    if (!rawEarthquakeData || rawEarthquakeData.time.length === 0) return;
    const result = processEarthquakeSignal(rawEarthquakeData, signalParams, mechParams);
    setProcessingResult(result);
  }, [rawEarthquakeData, signalParams, mechParams]);

  useEffect(() => {
    processData();
  }, [processData]);

  const safeLimit = Math.max(10, mechParams.tableSize / 2 - mechParams.safetyMargin);

  // Sync live causal processor bounds if user adjusts safeLimit / manualScale / cutoff while streaming
  useEffect(() => {
    const cs = causalStateRef.current;
    if (!cs) return;
    cs.safeLimit = Math.max(5, safeLimit);
    cs.maxFeedrate = Math.max(100, mechParams.maxFeedrate);
    cs.manualScale = signalParams.manualScale;
    cs.unit = signalParams.unit;
  }, [safeLimit, mechParams.maxFeedrate, signalParams.manualScale, signalParams.unit]);

  const handleLoadSynthetic = (mode: '3c' | '1c') => {
    stopRealtimeStream(true);
    playoutQueueRef.current = null;
    causalStateRef.current = null;
    setTelemetry(INITIAL_TELEMETRY);
    const realistic = generateRealisticEarthquake(mode, 24, 100);
    const label = mode === '3c' ? 'Sample MiniSEED' : 'Sample MiniSEED (1C)';
    applyEarthquakeData(realistic, label);
  };

  const handleFileUpload = async (file: File) => {
    try {
      stopRealtimeStream(true);
      playoutQueueRef.current = null;
      causalStateRef.current = null;
      setTelemetry(INITIAL_TELEMETRY);
      const parsed = await parseUploadedMiniSEED(file);
      applyEarthquakeData(parsed, file.name);
    } catch (e: any) {
      console.error('MiniSEED upload error:', e);
      setUploadError(
        `Gagal membaca file "${file.name}": ${e?.message || 'Format MiniSEED tidak valid'}. Pastikan file merupakan MiniSEED (.mseed) standar.`
      );
    }
  };

  const handleMappingChange = (nextMapping: ComponentMapping) => {
    if (channels.length === 0) return;
    const updatedEq = buildEarthquakeDataFromChannels(channels, nextMapping);
    setMapping(nextMapping);
    setRawEarthquakeData(updatedEq);
    setSignalParams((prev) => ({ ...prev, samplingRate: updatedEq.samplingRate }));
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = SEEDLINK_SERVER_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setNetworkFilter(preset.defaultNetworks.join(','));
    }
    setCatalog([]);
    setCatalogSource(null);
    setCatalogError(null);
    setSelectedStationId(null);
  };

  const handleLoadCatalog = async () => {
    const nets = networkFilter
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    setCatalogLoading(true);
    setCatalogError(null);
    setCatalog([]);
    setSelectedStationId(null);

    const tryTcpProxy =
      transportMode === 'tcp-proxy' ||
      (transportMode === 'auto' && tcpProxyAvailable === true);

    const loadViaFdsnws = async () => {
      const url = buildFdsnwsCatalogUrl(activePreset.fdsnwsBaseUrl, nets);
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) {
        throw new Error(`FDSNWS mengembalikan status ${res.status} untuk jaringan ${nets.join(',') || 'GE'}.`);
      }
      const text = await res.text();
      const parsed = parseFdsnwsStationText(text);
      if (parsed.length === 0) {
        throw new Error(
          `Tidak ditemukan stasiun dengan pasangan kanal horizontal aktif pada jaringan ${nets.join(',') || 'GE'}.`
        );
      }
      setCatalog(parsed);
      setCatalogSource('fdsnws-https');
      setSelectedStationId(parsed[0].id);
    };

    try {
      if (tryTcpProxy) {
        try {
          const params = new URLSearchParams({
            host: activePreset.seedlinkHost,
            port: String(activePreset.seedlinkPort),
          });
          if (nets.length > 0) params.set('network', nets.join(','));
          const res = await fetch(`/api/seedlink/catalog?${params.toString()}`, {
            signal: AbortSignal.timeout(10000),
          });
          if (!res.ok) {
            const errBody = await res.json().catch(() => null);
            throw new Error(errBody?.error || `Proxy SeedLink gagal (${res.status})`);
          }
          const data = await res.json();
          const list = Array.isArray(data?.stations) ? (data.stations as RealtimeStation[]) : [];
          if (list.length === 0) {
            throw new Error('Katalog SeedLink TCP kosong untuk filter jaringan tersebut.');
          }
          setCatalog(list);
          setCatalogSource('tcp-proxy');
          setSelectedStationId(list[0].id);
          return;
        } catch (tcpErr: any) {
          if (transportMode === 'tcp-proxy') {
            throw tcpErr;
          }
          await loadViaFdsnws();
          return;
        }
      }

      await loadViaFdsnws();
    } catch (err: any) {
      setCatalogError(
        err?.message ||
          `Tidak dapat menghubungi server ${activePreset.name}. Periksa koneksi internet atau coba jaringan lain (mis. GE).`
      );
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleSelectStation = (stationId: string) => {
    if (stationId === selectedStationId) return;
    if (isRealtimeActiveRef.current) {
      stopRealtimeStream(true);
      setTelemetry({
        ...INITIAL_TELEMETRY,
        statusMessage: `Stasiun diganti ke ${stationId}. Klik Mulai Realtime untuk melanjutkan.`,
      });
    }
    setSelectedStationId(stationId);
  };

  /**
   * FAST PATH: Feed newly arrived synchronized X/Y samples immediately into
   * the causal per-sample DSP and adaptive jitter queue (zero 30s batch wait).
   * SLOW PATH: Update 30s history Charts/FFT gently every ~1.5s.
   */
  const ingestRealtimeRecords = useCallback(
    (station: RealtimeStation, recs: ReturnType<typeof decodeMiniSEEDRecordsWithTime>, statusOverride?: string) => {
      if (!station.pair || recs.length === 0) return;

      const { xChannel, yChannel } = station.pair;
      const nextBuf = appendRecordsToBuffer(ringBufferRef.current, recs);
      ringBufferRef.current = nextBuf;

      // Ensure causal DSP & playout queue are initialized
      if (!causalStateRef.current) {
        causalStateRef.current = createCausalSeismicState({
          samplingRate: recs[0].samplingRate || station.pair.samplingRate || 20,
          highPassCutoff: signalParams.highPassCutoff,
          safeLimit,
          maxFeedrate: mechParams.maxFeedrate,
          unit: signalParams.unit,
          manualScale: signalParams.manualScale,
        });
      }
      if (!playoutQueueRef.current) {
        playoutQueueRef.current = createPlayoutQueue(
          activeLatencyProfile.targetDelaySec,
          activeLatencyProfile.maxQueueSec,
          station.pair.samplingRate || 20
        );
      }

      // Extract newly arrived timestamped samples strictly newer than lastCausalTimeMsRef
      const xList = nextBuf.channels[xChannel.toUpperCase()]?.samples || [];
      const yList = nextBuf.channels[yChannel.toUpperCase()]?.samples || [];
      const yMap = new Map<number, number>();
      for (const pt of yList) yMap.set(pt.timeMs, pt.value);

      const incomingMotion: MotionSample[] = [];
      let newestProcessed = lastCausalTimeMsRef.current;
      const causalState = causalStateRef.current;

      for (const xPt of xList) {
        if (xPt.timeMs <= lastCausalTimeMsRef.current) continue;
        const yVal = yMap.get(xPt.timeMs) ?? 0;
        const disp = stepCausalSeismicPair(causalState, xPt.value, yVal);
        incomingMotion.push({
          timeMs: xPt.timeMs,
          xMm: disp.xMm,
          yMm: disp.yMm,
        });
        if (xPt.timeMs > newestProcessed) newestProcessed = xPt.timeMs;
      }

      if (incomingMotion.length > 0) {
        lastCausalTimeMsRef.current = newestProcessed;
        playoutQueueRef.current = enqueueMotionSamples(playoutQueueRef.current, incomingMotion);
      }

      // Update lightweight packet/sparkline preview without triggering full FFT every packet
      const now = performance.now();
      const fillSec = getBufferFillSeconds(nextBuf, xChannel);
      const q = playoutQueueRef.current;

      setTelemetry((prev) => ({
        ...prev,
        status: 'streaming',
        packetCount: nextBuf.packetCount,
        bufferFillSec: fillSec,
        lastSampleTimeMs: nextBuf.lastSampleTimeMs,
        sampleRate: station.pair?.samplingRate || 20,
        errorMessage: null,
        playoutStatus: q?.status || 'filling',
        playoutLatencySec: q?.latestLatencySec || 0,
        queueFillSec: q?.fillSec || 0,
        tcpSessionCount: tcpSessionCountRef.current,
        previewX: xList.slice(-300).map((p) => p.value),
        previewY: yList.slice(-300).map((p) => p.value),
        statusMessage:
          statusOverride ||
          `Live ${station.id} (${xChannel}/${yChannel}) — antrean ${(q?.fillSec ?? 0).toFixed(1)} dtk · latensi ${(q?.latestLatencySec ?? 0).toFixed(1)} dtk`,
      }));

      // SLOW PATH: commit 30s history to Charts & FFT only every ~1.5s
      if (now - lastSlowCommitRef.current >= 1500) {
        lastSlowCommitRef.current = now;
        const eq = buildEarthquakeDataFromBuffer(nextBuf, station, xChannel, yChannel);
        if (eq && eq.time.length >= 16) {
          applyEarthquakeData(eq, `LIVE_${station.network}_${station.station}_${xChannel}_${yChannel}`);
        }
      }
    },
    [
      activeLatencyProfile.maxQueueSec,
      activeLatencyProfile.targetDelaySec,
      applyEarthquakeData,
      mechParams.maxFeedrate,
      safeLimit,
      signalParams.highPassCutoff,
      signalParams.manualScale,
      signalParams.unit,
    ]
  );

  const startFdsnwsPolling = useCallback(
    (station: RealtimeStation, fallbackNote?: string) => {
      if (!station.pair) return;
      const { xChannel, yChannel, location } = station.pair;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const lagStepsSec = [15, 120, 600, 1800, 3600];
      let lagIdx = 0;
      let lockedLagSec: number | null = null;
      let stepOffsetSec = 0;

      const formatLag = (sec: number) =>
        sec >= 3600 ? `${Math.round(sec / 3600)} jam` : sec >= 60 ? `${Math.round(sec / 60)} mnt` : `${sec} dtk`;

      setTelemetry((prev) => ({
        ...prev,
        status: 'connecting',
        activeTransport: 'fdsnws-https',
        errorMessage: null,
        statusMessage:
          fallbackNote ||
          `Menghubungkan FDSNWS HTTPS ke ${station.id} (${xChannel}/${yChannel})...`,
      }));

      const fetchWindow = async () => {
        if (controller.signal.aborted) return;
        const activeLag = lockedLagSec ?? lagStepsSec[lagIdx];
        const end = new Date(Date.now() - (activeLag - stepOffsetSec) * 1000);
        const start = new Date(end.getTime() - 24 * 1000);
        const url = buildFdsnwsDataselectUrl(
          activePreset.fdsnwsBaseUrl,
          station.network,
          station.station,
          location,
          [xChannel, yChannel],
          start.toISOString().split('.')[0],
          end.toISOString().split('.')[0]
        );

        try {
          const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
          if (res.status === 204 || res.status === 404) {
            if (lockedLagSec === null && lagIdx < lagStepsSec.length - 1) {
              lagIdx += 1;
              setTelemetry((prev) => ({
                ...prev,
                status: 'connecting',
                activeTransport: 'fdsnws-https',
                statusMessage: `Mengecek arsip terbaru ${station.id} (jeda ${formatLag(lagStepsSec[lagIdx])})...`,
              }));
              return;
            }
            setTelemetry((prev) => ({
              ...prev,
              status: 'streaming',
              activeTransport: 'fdsnws-https',
              statusMessage: `Menunggu paket data terbaru dari ${station.id}...`,
            }));
            return;
          }
          if (!res.ok) {
            throw new Error(`FDSNWS dataselect status ${res.status}`);
          }
          const arrayBuf = await res.arrayBuffer();
          const bytes = new Uint8Array(arrayBuf);
          const recs = decodeMiniSEEDRecordsWithTime(bytes);
          if (recs.length > 0) {
            if (lockedLagSec === null) {
              lockedLagSec = activeLag;
            } else {
              stepOffsetSec = Math.min(lockedLagSec - 15, stepOffsetSec + 4);
            }
            ingestRealtimeRecords(
              station,
              recs,
              lockedLagSec > 60
                ? `Streaming FDSNWS ${station.id} (${xChannel}/${yChannel}) · jeda arsip ~${formatLag(lockedLagSec)}`
                : undefined
            );
          }
        } catch (err: any) {
          if (controller.signal.aborted) return;
          setTelemetry((prev) => ({
            ...prev,
            status: 'error',
            activeTransport: 'fdsnws-https',
            errorMessage: `Gagal mengambil segmen realtime FDSNWS: ${err?.message || 'Koneksi terputus'}.`,
            statusMessage: 'Pengambilan FDSNWS terhenti karena error.',
          }));
        }
      };

      fetchWindow();
      pollTimerRef.current = window.setInterval(fetchWindow, 4000);
    },
    [activePreset.fdsnwsBaseUrl, ingestRealtimeRecords]
  );

  const openTcpSseSession = useCallback(
    (station: RealtimeStation, resumeUtc?: string) => {
      if (!station.pair) return;
      const { xChannel, yChannel, location } = station.pair;
      tcpSessionCountRef.current += 1;
      const sessionNum = tcpSessionCountRef.current;

      const params = new URLSearchParams({
        host: activePreset.seedlinkHost,
        port: String(activePreset.seedlinkPort),
        net: station.network,
        sta: station.station,
        loc: location,
        cha: `${xChannel},${yChannel}`,
        lookbackSec: String(activeLatencyProfile.seedlinkLookbackSec),
      });
      if (resumeUtc) {
        params.set('since', resumeUtc);
      }

      if (!resumeUtc) {
        setTelemetry((prev) => ({
          ...INITIAL_TELEMETRY,
          status: 'connecting',
          activeTransport: 'tcp-proxy',
          sampleRate: station.pair!.samplingRate,
          tcpSessionCount: sessionNum,
          grblRxBytes: prev.grblRxBytes,
          statusMessage: `Menghubungkan SeedLink TCP #${sessionNum} ke ${activePreset.seedlinkHost}:${activePreset.seedlinkPort}...`,
        }));
      }

      const es = new EventSource(`/api/seedlink/stream?${params.toString()}`);
      eventSourceRef.current = es;
      let receivedAnyPacket = sessionNum > 1;

      es.addEventListener('status', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          setTelemetry((prev) => ({
            ...prev,
            tcpSessionCount: sessionNum,
            statusMessage: data.message || prev.statusMessage,
          }));
        } catch {
          // ignore
        }
      });

      es.addEventListener('ready', () => {
        setTelemetry((prev) => ({
          ...prev,
          status: 'streaming',
          activeTransport: 'tcp-proxy',
          tcpSessionCount: sessionNum,
          statusMessage: `SeedLink TCP #${sessionNum} aktif (${station.id} ${xChannel}/${yChannel})`,
        }));
      });

      es.addEventListener('packet', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          if (!data?.mseedBase64) return;
          const bytes = decodeBase64ToUint8(data.mseedBase64);
          const recs = decodeMiniSEEDRecordsWithTime(bytes);
          if (recs.length > 0) {
            receivedAnyPacket = true;
            ingestRealtimeRecords(station, recs);
          }
        } catch {
          // skip corrupted packet
        }
      });

      // Planned Vercel maxDuration rotation — transparently reconnect with zero gap!
      es.addEventListener('reconnect', (e) => {
        let nextSince = new Date().toISOString();
        try {
          const data = JSON.parse((e as MessageEvent).data);
          if (typeof data?.resumeUtc === 'string') nextSince = data.resumeUtc;
        } catch {
          // fallback now
        }
        es.close();
        eventSourceRef.current = null;
        if (isRealtimeActiveRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            openTcpSseSession(station, nextSince);
          }, 150);
        }
      });

      es.addEventListener('stream-error', (e) => {
        let message = 'Koneksi SeedLink TCP terputus.';
        try {
          const data = JSON.parse((e as MessageEvent).data);
          if (data?.message) message = data.message;
        } catch {
          // ignore
        }
        es.close();
        eventSourceRef.current = null;
        if (transportMode === 'auto' && !receivedAnyPacket) {
          startFdsnwsPolling(
            station,
            'SeedLink TCP tidak dapat dijangkau, beralih ke FDSNWS HTTPS...'
          );
        } else {
          setTelemetry((prev) => ({
            ...prev,
            status: 'error',
            errorMessage: message,
            statusMessage: 'Aliran SeedLink TCP berhenti.',
          }));
        }
      });

      es.addEventListener('stream-end', () => {
        es.close();
        eventSourceRef.current = null;
        setTelemetry((prev) => ({
          ...prev,
          status: 'idle',
          statusMessage: 'Koneksi SeedLink ditutup oleh server.',
        }));
      });

      es.onerror = () => {
        es.close();
        eventSourceRef.current = null;
        if (transportMode === 'auto' && !receivedAnyPacket) {
          startFdsnwsPolling(
            station,
            'SeedLink TCP gagal, otomatis beralih ke FDSNWS HTTPS...'
          );
        } else if (isRealtimeActiveRef.current) {
          // Brief reconnect attempt if TCP drops mid-session
          const fallbackSince = ringBufferRef.current.lastSampleTimeMs
            ? new Date(ringBufferRef.current.lastSampleTimeMs).toISOString()
            : undefined;
          reconnectTimerRef.current = window.setTimeout(() => {
            openTcpSseSession(station, fallbackSince);
          }, 1200);
        }
      };
    },
    [
      activeLatencyProfile.seedlinkLookbackSec,
      activePreset.seedlinkHost,
      activePreset.seedlinkPort,
      ingestRealtimeRecords,
      startFdsnwsPolling,
      transportMode,
    ]
  );

  const handleStartStream = () => {
    const station = catalog.find((s) => s.id === selectedStationId);
    if (!station || !station.pair) return;

    stopRealtimeStream(true);
    ringBufferRef.current = createSlidingBuffer(30);
    causalStateRef.current = createCausalSeismicState({
      samplingRate: station.pair.samplingRate || 20,
      highPassCutoff: signalParams.highPassCutoff,
      safeLimit,
      maxFeedrate: mechParams.maxFeedrate,
      unit: signalParams.unit,
      manualScale: signalParams.manualScale,
    });
    playoutQueueRef.current = createPlayoutQueue(
      activeLatencyProfile.targetDelaySec,
      activeLatencyProfile.maxQueueSec,
      station.pair.samplingRate || 20
    );
    lastCausalTimeMsRef.current = 0;
    lastSlowCommitRef.current = 0;
    tcpSessionCountRef.current = 0;

    const useTcpProxy =
      transportMode === 'tcp-proxy' ||
      (transportMode === 'auto' && tcpProxyAvailable === true);

    if (!useTcpProxy) {
      startFdsnwsPolling(station);
      return;
    }

    openTcpSseSession(station);
  };

  const handleResetSeedlink = useCallback(() => {
    stopRealtimeStream(true);
    ringBufferRef.current = createSlidingBuffer(30);
    causalStateRef.current = null;
    playoutQueueRef.current = null;
    lastCausalTimeMsRef.current = 0;
    lastSlowCommitRef.current = 0;
    tcpSessionCountRef.current = 0;

    setCatalog([]);
    setCatalogSource(null);
    setCatalogError(null);
    setSelectedStationId(null);
    setSendToGrbl(false);
    setGrblRxBytes(0);
    setNetworkFilter(activePreset.defaultNetworks.join(','));
    setTelemetry({
      ...INITIAL_TELEMETRY,
      statusMessage: 'SeedLink direset. Data kembali ke Sample MiniSEED.',
    });

    const realistic = generateRealisticEarthquake('3c', 24, 100);
    applyEarthquakeData(realistic, 'Sample MiniSEED');
  }, [activePreset.defaultNetworks, applyEarthquakeData, stopRealtimeStream]);

  const handleJog = useCallback(
    (dx: number, dy: number, feedrate: number) => {
      const curX = isSerialConnected && liveMachineStatus ? liveMachineStatus.x : virtualPosRef.current.x;
      const curY = isSerialConnected && liveMachineStatus ? liveMachineStatus.y : virtualPosRef.current.y;
      const { nextX, nextY, clampedDx, clampedDy } = clampJogTarget(curX, curY, dx, dy, safeLimit);

      if (clampedDx === 0 && clampedDy === 0) return;

      const jogCmd = `$J=G91 X${clampedDx.toFixed(3)} Y${clampedDy.toFixed(3)} F${Math.round(feedrate)}`;
      const nextSeq = cmdSeqRef.current++;

      if (!isSerialConnected) {
        virtualPosRef.current = { x: nextX, y: nextY };
        setManualPosition({
          seq: nextSeq,
          x: nextX,
          y: nextY,
          feedrate,
          line: jogCmd,
        });
      }

      setCommandTrigger({ seq: nextSeq, cmd: jogCmd });
    },
    [isSerialConnected, liveMachineStatus, safeLimit]
  );

  const handleGoOrigin = useCallback(() => {
    const cmd = 'G0 X0.000 Y0.000';
    const nextSeq = cmdSeqRef.current++;

    if (!isSerialConnected) {
      virtualPosRef.current = { x: 0, y: 0 };
      setManualPosition({
        seq: nextSeq,
        x: 0,
        y: 0,
        feedrate: mechParams.maxFeedrate,
        line: cmd,
      });
    }

    setCommandTrigger({ seq: nextSeq, cmd });
  }, [isSerialConnected, mechParams.maxFeedrate]);

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-[#1e2926] flex flex-col selection:bg-[#1f5e4b] selection:text-white">
      <Header isConnected={isSerialConnected} safeLimit={safeLimit} />

      {/* Tablet & Desktop Sticky Top Tab Navigation */}
      <nav
        aria-label="Navigasi Utama Aplikasi"
        className="hidden sm:block bg-white/95 border-b border-[#dce2e0] px-4 md:px-6 py-2 sticky top-[57px] sm:top-[61px] z-40 backdrop-blur-sm"
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Langkah Kerja"
            className="flex items-center gap-1 bg-[#eef2f0] p-1 rounded-lg border border-[#dce2e0]"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const isLiveBadge = tab.id === 'realtime' && isRealtimeStreaming;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1f5e4b] text-white'
                      : isLiveBadge
                      ? 'text-[#1f5c8a] bg-[#eaf2f8] hover:bg-[#d8e8f4]'
                      : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/80'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden lg:inline">{tab.label}</span>
                  <span className="lg:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Live Summary Strip */}
          {processingResult && (
            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#52605c] shrink-0">
              {isRealtimeStreaming && (
                <span className="text-[#1f5c8a] font-semibold whitespace-nowrap">
                  ● LIVE {selectedStationId || ''}
                </span>
              )}
              <span className="hidden xl:inline truncate max-w-[160px] text-[#1e2926]">
                {loadedFileName}
              </span>
              <span aria-hidden="true" className="hidden xl:inline text-[#c2cdc9]">·</span>
              <span className="text-[#c62828] font-semibold whitespace-nowrap">
                X±{processingResult.maxDispX}mm
              </span>
              <span aria-hidden="true" className="text-[#c2cdc9]">/</span>
              <span className="text-[#1f5c8a] font-semibold whitespace-nowrap">
                Y±{processingResult.maxDispY}mm
              </span>
            </div>
          )}
        </div>
      </nav>

      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 pb-20 sm:pb-6">
        {/* Mobile Non-Sticky Compact Telemetry Strip */}
        {processingResult && (
          <div className="sm:hidden flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-lg bg-white border border-[#dce2e0] text-[11px] font-mono tabular-nums">
            <span className="truncate text-[#52605c]">
              {isRealtimeStreaming ? (
                <span className="text-[#1f5c8a] font-semibold">● LIVE {selectedStationId || ''}</span>
              ) : (
                loadedFileName
              )}
            </span>
            <div className="flex items-center gap-1.5 shrink-0 font-semibold">
              <span className="text-[#c62828]">X±{processingResult.maxDispX}</span>
              <span className="text-[#c2cdc9]">/</span>
              <span className="text-[#1f5c8a]">Y±{processingResult.maxDispY}</span>
            </div>
          </div>
        )}

        {/* Tab 1: Data & Mechanical Parameters */}
        <div className={activeTab === 'data' ? 'space-y-5' : 'hidden'}>
          <DataPanel
            onLoadSynthetic={handleLoadSynthetic}
            onFileUpload={handleFileUpload}
            signalParams={signalParams}
            setSignalParams={setSignalParams}
            loadedFileName={loadedFileName}
            dataPointsCount={rawEarthquakeData?.time.length || 0}
            channels={channels}
            mapping={mapping}
            onMappingChange={handleMappingChange}
            uploadError={uploadError}
          />
          <MechanicalPanel
            mechParams={mechParams}
            setMechParams={setMechParams}
            signalParams={signalParams}
            setSignalParams={setSignalParams}
            result={processingResult}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('realtime')}
              className="py-2.5 px-4 bg-[#1f5c8a] hover:bg-[#18496e] rounded-lg text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Mode SeedLink Realtime →
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('charts')}
              className="py-2.5 px-4 bg-white hover:bg-[#eef2f0] border border-[#c2cdc9] rounded-lg text-xs font-medium text-[#1e2926] transition-colors cursor-pointer"
            >
              Lihat Grafik & FFT →
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className="py-2.5 px-4 bg-[#1f5e4b] hover:bg-[#174839] rounded-lg text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Buka Simulasi CNC →
            </button>
          </div>
        </div>

        {/* Tab 2: Graphs & FFT Spectrum */}
        {activeTab === 'charts' && (
          <div className="space-y-5">
            <Suspense
              fallback={
                <div className="bg-white border border-[#dce2e0] rounded-xl p-8 text-center text-xs text-[#52605c]">
                  Memuat grafik sinyal dan spektrum FFT...
                </div>
              }
            >
              <ChartsPanel
                result={processingResult}
                safeLimit={safeLimit}
              />
            </Suspense>
          </div>
        )}

        {/* Tab 3: CNC Simulator (Jog moved exclusively to GRBL tab) */}
        <div className={activeTab === 'simulator' ? 'space-y-5' : 'hidden'}>
          <CncSimulatorPanel
            result={processingResult}
            mechParams={mechParams}
            isSerialConnected={isSerialConnected}
            liveMachineStatus={liveMachineStatus}
            externalStreamLine={externalStreamLine}
            loadedFileName={loadedFileName}
            manualPosition={manualPosition}
            isRealtimeStreaming={isRealtimeStreaming}
            realtimeLabel={selectedStationId}
            realtimeQueueRef={playoutQueueRef}
          />
        </div>

        {/* Tab 4: GRBL 1.1 Serial Control & G-Code */}
        <div className={activeTab === 'serial' ? 'space-y-5' : 'hidden'}>
          <SerialControlPanel
            result={processingResult}
            mechParams={mechParams}
            isActive={activeTab === 'serial'}
            onConnectionChange={setIsSerialConnected}
            onStreamLine={setExternalStreamLine}
            onLiveMachineStatus={setLiveMachineStatus}
            externalCommandTrigger={commandTrigger}
            realtimeQueueRef={playoutQueueRef}
            isRealtimeStreaming={isRealtimeStreaming}
            sendRealtimeToGrbl={sendToGrbl}
            onGrblRxBytesChange={setGrblRxBytes}
            onJog={handleJog}
            onGoOrigin={handleGoOrigin}
          />
          <GCodePanel
            result={processingResult}
            maxFeedrate={mechParams.maxFeedrate}
          />
        </div>

        {/* Tab 5: SeedLink Realtime (Vercel Node.js TCP + Express + FDSNWS Fallback) */}
        <div className={activeTab === 'realtime' ? 'space-y-5' : 'hidden'}>
          <SeedlinkRealtimePanel
            selectedPresetId={selectedPresetId}
            onPresetChange={handlePresetChange}
            transportMode={transportMode}
            onTransportModeChange={setTransportMode}
            tcpProxyAvailable={tcpProxyAvailable}
            tcpProxyPlatform={tcpProxyPlatform}
            latencyProfileId={latencyProfileId}
            onLatencyProfileChange={setLatencyProfileId}
            networkFilter={networkFilter}
            onNetworkFilterChange={setNetworkFilter}
            catalog={catalog}
            catalogLoading={catalogLoading}
            catalogError={catalogError}
            catalogSource={catalogSource}
            onLoadCatalog={handleLoadCatalog}
            selectedStationId={selectedStationId}
            onSelectStation={handleSelectStation}
            telemetry={telemetry}
            onStartStream={handleStartStream}
            onStopStream={() => stopRealtimeStream(false)}
            onResetAll={handleResetSeedlink}
            isSerialConnected={isSerialConnected}
            sendToGrbl={sendToGrbl}
            onToggleSendToGrbl={setSendToGrbl}
            safeLimit={safeLimit}
            onOpenCharts={() => setActiveTab('charts')}
            onOpenSimulator={() => setActiveTab('simulator')}
          />
        </div>
      </main>

      <footer className="border-t border-[#dce2e0] bg-white py-4 px-4 pb-20 sm:pb-4 text-center text-[11px] text-[#52605c] space-y-1">
        <p>MiniSEED to CNC GRBL Shaking Table — 2-Axis Shake Table Control (GRBL 1.1)</p>
        <p className="text-[#1e2926] font-medium">Created by Yanuar Harry © 2026</p>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar (< 640px) */}
      <nav
        aria-label="Navigasi Bawah HP"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-[#dce2e0] pb-[env(safe-area-inset-bottom)]"
      >
        <div role="tablist" aria-label="Menu Utama HP" className="grid grid-cols-5 h-[58px]">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const isLiveBadge = tab.id === 'realtime' && isRealtimeStreaming;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[#1f5e4b] font-semibold'
                    : isLiveBadge
                    ? 'text-[#1f5c8a] font-semibold'
                    : 'text-[#52605c]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-[2px] rounded-b bg-[#1f5e4b]"
                  />
                )}
                {!isActive && isLiveBadge && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-[2px] rounded-b bg-[#1f5c8a]"
                  />
                )}
                {tab.icon}
                <span>{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
