import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import { Sliders, BarChart3, Cpu, Usb } from 'lucide-react';
import { Header } from './components/Header';
import { DataPanel } from './components/DataPanel';
import { MechanicalPanel } from './components/MechanicalPanel';
import { CncSimulatorPanel, ManualJogPosition } from './components/CncSimulatorPanel';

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
  EarthquakeData,
  generateRealisticEarthquake,
  parseUploadedMiniSEED,
} from './utils/mseedParser';
import { processEarthquakeSignal } from './utils/signalProcessing';
import { clampJogTarget } from './utils/cncSimulation';

type WorkspaceTab = 'data' | 'charts' | 'simulator' | 'serial';

const TABS: Array<{ id: WorkspaceTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'data', label: '1. Data & Parameter', shortLabel: 'Data', icon: <Sliders className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> },
  { id: 'charts', label: '2. Grafik & FFT', shortLabel: 'Grafik', icon: <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> },
  { id: 'simulator', label: '3. Simulasi & Jog CNC', shortLabel: 'CNC', icon: <Cpu className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> },
  { id: 'serial', label: '4. Kontrol GRBL & G-Code', shortLabel: 'GRBL', icon: <Usb className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> },
];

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

  const applyEarthquakeData = useCallback((eq: EarthquakeData, fileName: string) => {
    setChannels(eq.channels);
    setMapping(eq.mapping);
    setRawEarthquakeData(eq);
    setLoadedFileName(fileName);
    setUploadError(null);
    setSignalParams((prev) => ({ ...prev, samplingRate: eq.samplingRate }));
  }, []);

  // Load realistic 3-component MiniSEED earthquake by default on mount
  useEffect(() => {
    const realistic = generateRealisticEarthquake('3c', 24, 100);
    applyEarthquakeData(realistic, 'IA_BBJI_00_3Komponen_Gempa.mseed');
  }, [applyEarthquakeData]);

  // Recalculate signal processing when data or params change
  const processData = useCallback(() => {
    if (!rawEarthquakeData || rawEarthquakeData.time.length === 0) return;
    const result = processEarthquakeSignal(rawEarthquakeData, signalParams, mechParams);
    setProcessingResult(result);
  }, [rawEarthquakeData, signalParams, mechParams]);

  useEffect(() => {
    processData();
  }, [processData]);

  const handleLoadSynthetic = (mode: '3c' | '1c') => {
    const realistic = generateRealisticEarthquake(mode, 24, 100);
    const label =
      mode === '3c'
        ? 'IA_BBJI_00_3Komponen_Gempa.mseed'
        : 'IA_BBJI_00_1Komponen_BHE.mseed';
    applyEarthquakeData(realistic, label);
  };

  const handleFileUpload = async (file: File) => {
    try {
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

  const safeLimit = Math.max(10, mechParams.tableSize / 2 - mechParams.safetyMargin);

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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-emerald-500 selection:text-white">
      <Header isConnected={isSerialConnected} safeLimit={safeLimit} />

      {/* Workspace Navigation Bar */}
      <nav
        aria-label="Navigasi Utama Aplikasi"
        className="bg-slate-900/70 border-b border-slate-800/80 px-3 sm:px-6 py-2 sticky top-[49px] sm:top-[61px] z-40 backdrop-blur-md"
      >
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Langkah Kerja"
            className="grid grid-cols-4 sm:flex items-center gap-1 sm:gap-1.5 bg-slate-950/80 p-1 rounded-xl border border-slate-800"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-medium transition-all flex items-center justify-center sm:justify-start gap-1.5 ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950/50'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="md:hidden truncate">{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Live Summary Strip */}
          {processingResult && (
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400">
              <span className="truncate max-w-[200px] text-slate-300 font-mono">
                {loadedFileName}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-emerald-400 font-mono">
                X±{processingResult.maxDispX}mm
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-blue-400 font-mono">
                Y±{processingResult.maxDispY}mm
              </span>
            </div>
          )}
        </div>
      </nav>

      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6">
        {/* Tab 1: Data & Mechanical Parameters */}
        <div className={activeTab === 'data' ? 'space-y-6' : 'hidden'}>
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
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('charts')}
              className="py-2.5 px-4 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-medium text-slate-200 transition-colors"
            >
              Lihat Grafik & Spektrum →
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 rounded-xl text-xs font-medium text-white transition-colors shadow-lg shadow-emerald-900/30"
            >
              Buka Simulasi & Jog CNC →
            </button>
          </div>
        </div>

        {/* Tab 2: Graphs & FFT Spectrum */}
        {activeTab === 'charts' && (
          <div className="space-y-6">
            <Suspense
              fallback={
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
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

        {/* Tab 3: CNC Simulator & Manual Jog (X+ X- Y+ Y-) */}
        <div className={activeTab === 'simulator' ? 'space-y-6' : 'hidden'}>
          <CncSimulatorPanel
            result={processingResult}
            mechParams={mechParams}
            isSerialConnected={isSerialConnected}
            liveMachineStatus={liveMachineStatus}
            externalStreamLine={externalStreamLine}
            loadedFileName={loadedFileName}
            manualPosition={manualPosition}
            onJog={handleJog}
            onGoOrigin={handleGoOrigin}
          />
        </div>

        {/* Tab 4: GRBL 1.1 Serial Control & G-Code */}
        <div className={activeTab === 'serial' ? 'space-y-6' : 'hidden'}>
          <SerialControlPanel
            result={processingResult}
            mechParams={mechParams}
            isActive={activeTab === 'serial'}
            onConnectionChange={setIsSerialConnected}
            onStreamLine={setExternalStreamLine}
            onLiveMachineStatus={setLiveMachineStatus}
            externalCommandTrigger={commandTrigger}
            onJog={handleJog}
            onGoOrigin={handleGoOrigin}
          />
          <GCodePanel
            result={processingResult}
            maxFeedrate={mechParams.maxFeedrate}
          />
        </div>
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-4 px-4 text-center text-[11px] text-slate-500 space-y-1">
        <p>MiniSEED to CNC GRBL Shaking Table — Kontrol Meja Getar Gempa 2-Sumbu berbasis GRBL 1.1</p>
        <p className="text-slate-400 font-medium">Created by Yanuar Harry © 2026</p>
      </footer>
    </div>
  );
}
