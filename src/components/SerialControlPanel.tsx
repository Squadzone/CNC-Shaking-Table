import React, { useState, useEffect, useRef } from 'react';
import { Usb, Play, Square, RotateCcw, Terminal, Send } from 'lucide-react';
import { ProcessingResult, MechanicalParams, LiveMachineStatus } from '../types';
import { parseGrblStatusReport } from '../utils/cncSimulation';
import {
  canEnqueueGrblLine,
  createGrblPlannerTracker,
  GrblPlannerTracker,
  markGrblLineSent,
  markGrblOkReceived,
  PlayoutQueueState,
  pullNextRealtimeGCodeLine,
} from '../utils/realtimeMotion';
import { JogControlPad } from './JogControlPad';

interface SerialControlPanelProps {
  result: ProcessingResult | null;
  mechParams: MechanicalParams;
  isActive?: boolean;
  onConnectionChange?: (connected: boolean) => void;
  onStreamLine?: (line: string) => void;
  onLiveMachineStatus?: (status: LiveMachineStatus | null) => void;
  externalCommandTrigger?: { seq: number; cmd: string } | null;
  realtimeQueueRef?: React.MutableRefObject<PlayoutQueueState | null>;
  isRealtimeStreaming?: boolean;
  sendRealtimeToGrbl?: boolean;
  onGrblRxBytesChange?: (bytesInFlight: number) => void;
  onJog?: (dx: number, dy: number, feedrate: number) => void;
  onGoOrigin?: () => void;
}

export const SerialControlPanel: React.FC<SerialControlPanelProps> = ({
  result,
  mechParams,
  isActive = true,
  onConnectionChange,
  onStreamLine,
  onLiveMachineStatus,
  externalCommandTrigger,
  realtimeQueueRef,
  isRealtimeStreaming = false,
  sendRealtimeToGrbl = false,
  onGrblRxBytesChange,
  onJog,
  onGoOrigin,
}) => {
  const [port, setPort] = useState<any | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [terminalLogs, setTerminalLogs] = useState<string[]>([]);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamProgress, setStreamProgress] = useState<number>(0);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [manualCommand, setManualCommand] = useState<string>('');

  const readerRef = useRef<any>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const textEncoderRef = useRef<TextEncoder>(new TextEncoder());
  const keepReadingRef = useRef<boolean>(false);
  const isStreamingRef = useRef<boolean>(false);
  const statusTimerRef = useRef<number | null>(null);
  const wcoRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastCoordsRef = useRef<{ x: number; y: number; feedrate: number; activeLine: string }>({
    x: 0,
    y: 0,
    feedrate: 0,
    activeLine: 'G0 X0.000 Y0.000',
  });
  const logsEndRef = useRef<HTMLDivElement>(null);
  const grblTrackerRef = useRef<GrblPlannerTracker>(createGrblPlannerTracker(128));
  const safeLimit = Math.max(5, mechParams.tableSize / 2 - mechParams.safetyMargin);

  const setConnectedState = (connected: boolean) => {
    setIsConnected(connected);
    onConnectionChange?.(connected);
    if (!connected) {
      onLiveMachineStatus?.(null);
    }
  };

  const setStreamingState = (streaming: boolean) => {
    isStreamingRef.current = streaming;
    setIsStreaming(streaming);
  };

  const addLog = (msg: string) => {
    setTerminalLogs(prev => [...prev.slice(-150), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  useEffect(() => {
    if (isActive) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [terminalLogs, isActive]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearInterval(statusTimerRef.current);
      }
    };
  }, []);

  const writeRawSerial = async (text: string) => {
    if (!writerRef.current) return;
    const encoded = textEncoderRef.current.encode(text);
    await writerRef.current.write(encoded);
  };

  // Connect Web Serial
  const connectSerial = async () => {
    if (!('serial' in navigator)) {
      addLog('Web Serial API tidak didukung di browser ini. Gunakan Google Chrome (Desktop atau Android Chrome + USB OTG), atau gunakan Mode Simulasi Virtual.');
      return;
    }

    try {
      const selectedPort = await (navigator as any).serial.requestPort();
      await selectedPort.open({ baudRate: 115200 });
      if (selectedPort.writable) {
        writerRef.current = selectedPort.writable.getWriter();
      }
      setPort(selectedPort);
      setConnectedState(true);
      addLog('Terhubung ke GRBL 1.1 pada baudrate 115200');

      keepReadingRef.current = true;
      readLoop(selectedPort);

      // Poll real-time GRBL status (?) every 120ms so CNC simulator follows real machine position
      if (statusTimerRef.current !== null) {
        window.clearInterval(statusTimerRef.current);
      }
      statusTimerRef.current = window.setInterval(() => {
        if (keepReadingRef.current && writerRef.current) {
          writeRawSerial('?').catch(() => {});
        }
      }, 120);
    } catch (err: any) {
      console.error('Serial connection error:', err);
      addLog(`Koneksi Gagal: ${err.message || err}`);
    }
  };

  const disconnectSerial = async () => {
    keepReadingRef.current = false;
    if (statusTimerRef.current !== null) {
      window.clearInterval(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    try {
      if (readerRef.current) {
        await readerRef.current.cancel();
        readerRef.current = null;
      }
      if (writerRef.current) {
        writerRef.current.releaseLock();
        writerRef.current = null;
      }
      if (port) {
        await port.close();
        setPort(null);
      }
    } catch (e) {
      console.error(e);
    }
    setConnectedState(false);
    setStreamingState(false);
    addLog('Koneksi Serial diputus.');
  };

  const readLoop = async (activePort: any) => {
    const textDecoder = new TextDecoderStream();
    activePort.readable.pipeTo(textDecoder.writable);
    const reader = textDecoder.readable.getReader();
    readerRef.current = reader;
    let buffer = '';

    try {
      while (keepReadingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            const status = parseGrblStatusReport(trimmed);
            if (status) {
              if (status.wcoX !== undefined && status.wcoY !== undefined) {
                wcoRef.current = { x: status.wcoX, y: status.wcoY };
              }
              if (status.x !== undefined && status.y !== undefined) {
                const wx = status.isMPos ? status.x - wcoRef.current.x : status.x;
                const wy = status.isMPos ? status.y - wcoRef.current.y : status.y;
                lastCoordsRef.current = {
                  ...lastCoordsRef.current,
                  x: wx,
                  y: wy,
                  feedrate: status.feedrate ?? lastCoordsRef.current.feedrate,
                };
              }
              onLiveMachineStatus?.({
                connected: true,
                state: status.state,
                x: lastCoordsRef.current.x,
                y: lastCoordsRef.current.y,
                feedrate: status.feedrate ?? lastCoordsRef.current.feedrate,
                activeLine: lastCoordsRef.current.activeLine,
                source: 'grbl-status',
              });
              continue;
            }

            addLog(`GRBL << ${trimmed}`);
            if (trimmed.includes('ok')) {
              grblTrackerRef.current = markGrblOkReceived(grblTrackerRef.current);
              onGrblRxBytesChange?.(grblTrackerRef.current.bytesInFlight);
              if (isStreamingRef.current) {
                handleNextStreamLine();
              }
            }
          }
        }
      }
    } catch (error) {
      console.error('Read error:', error);
    } finally {
      reader.releaseLock();
    }
  };

  const sendCommand = async (cmd: string) => {
    lastCoordsRef.current.activeLine = cmd;
    onStreamLine?.(cmd);

    if (!port || !writerRef.current) {
      // Simulate if not connected in browser for demo/testing
      addLog(`[SIMULASI] MENGIRIM: ${cmd}`);
      if (isStreamingRef.current) {
        setTimeout(() => {
          addLog('[SIMULASI] GRBL << ok');
          handleNextStreamLine();
        }, 15);
      }
      return;
    }

    try {
      const payload = cmd === '\x18' || cmd === '?' ? cmd : cmd + '\n';
      await writeRawSerial(payload);
      addLog(`KIRIM >> ${cmd === '\x18' ? '^X (Soft Reset)' : cmd}`);
    } catch (e: any) {
      addLog(`Error Kirim: ${e.message}`);
    }
  };

  // Execute external jog/command requests from Simulator tab
  useEffect(() => {
    if (!externalCommandTrigger?.cmd) return;
    sendCommand(externalCommandTrigger.cmd);
  }, [externalCommandTrigger]);

  // GRBL 1.1 character-counting 128-byte realtime look-ahead feeder (20-28 Hz)
  useEffect(() => {
    if (!isConnected || !port || !writerRef.current || !isRealtimeStreaming || !sendRealtimeToGrbl || !realtimeQueueRef) {
      grblTrackerRef.current = createGrblPlannerTracker(128);
      onGrblRxBytesChange?.(0);
      return;
    }

    const feederId = window.setInterval(() => {
      const queue = realtimeQueueRef.current;
      if (!queue || !writerRef.current || isStreamingRef.current) return;

      let sentAny = false;
      for (let i = 0; i < 4; i++) {
        // Peek using current tracker headroom before consuming next point
        if (grblTrackerRef.current.bytesInFlight >= 100) break;
        const next = pullNextRealtimeGCodeLine(queue, safeLimit, mechParams.maxFeedrate);
        if (!next) break;
        if (!canEnqueueGrblLine(grblTrackerRef.current, next.line)) break;

        grblTrackerRef.current = markGrblLineSent(grblTrackerRef.current, next.line);
        lastCoordsRef.current.activeLine = next.line;
        onStreamLine?.(next.line);
        writeRawSerial(next.line + '\n').catch(() => {});
        sentAny = true;
      }

      if (sentAny) {
        onGrblRxBytesChange?.(grblTrackerRef.current.bytesInFlight);
      }
    }, 35);

    return () => {
      window.clearInterval(feederId);
      onGrblRxBytesChange?.(0);
    };
  }, [
    isConnected,
    port,
    isRealtimeStreaming,
    sendRealtimeToGrbl,
    realtimeQueueRef,
    safeLimit,
    mechParams.maxFeedrate,
    onGrblRxBytesChange,
    onStreamLine,
  ]);

  // GRBL Quick Actions
  const handleSetZero = () => {
    sendCommand('G92 X0 Y0');
    addLog('Mengatur titik nol tengah: G92 X0 Y0');
  };

  const handleSendSettings = () => {
    const beltRatio = (mechParams.motorBeltScrewT || 40) / (mechParams.motorBeltMotorT || 16);
    const stepsPerMm = (200 * mechParams.microstep * beltRatio) / mechParams.ballscrewPitch;
    const maxRate = mechParams.maxFeedrate;
    const maxTravel = mechParams.tableSize;
    const accel = mechParams.acceleration ?? 250;
    const jd = (mechParams.junctionDeviation ?? 0.03).toFixed(3);

    sendCommand(`$100=${stepsPerMm.toFixed(1)}`); // X steps/mm
    sendCommand(`$101=${stepsPerMm.toFixed(1)}`); // Y steps/mm
    sendCommand(`$110=${maxRate}`); // X max rate
    sendCommand(`$111=${maxRate}`); // Y max rate
    sendCommand(`$120=${accel}`); // X acceleration (mm/s^2)
    sendCommand(`$121=${accel}`); // Y acceleration (mm/s^2)
    sendCommand(`$130=${maxTravel}`); // X max travel
    sendCommand(`$131=${maxTravel}`); // Y max travel
    sendCommand(`$11=${jd}`); // Junction deviation (mm)
    sendCommand('$1=255'); // Lock stepper holding torque between reversals
    addLog(
      `Mengirim parameter anti-stall GRBL: Steps/mm=${stepsPerMm.toFixed(1)}, MaxFeed=${maxRate}, Accel=${accel}, JD=${jd}, $1=255`
    );
  };

  const handleSoftReset = () => {
    setStreamingState(false);
    sendCommand('\x18'); // Ctrl+X soft reset
    addLog('Mengirim Soft Reset (Ctrl+X)');
  };

  // Streaming logic
  const streamQueueRef = useRef<string[]>([]);
  const streamIndexRef = useRef<number>(0);

  const startStreaming = () => {
    if (!result || result.gcodeLines.length === 0) {
      addLog('Tidak ada G-Code untuk distreaming.');
      return;
    }

    // Filter out comment lines and empty lines for streaming
    const cleanLines = result.gcodeLines.filter(l => l.trim() && !l.trim().startsWith(';'));
    streamQueueRef.current = cleanLines;
    streamIndexRef.current = 0;
    setCurrentIndex(0);
    setStreamingState(true);
    setStreamProgress(0);
    addLog(`Memulai streaming ${cleanLines.length} baris G-Code ke GRBL...`);

    // Send first line (or batch if connected to real hardware)
    if (port && port.writable) {
      sendNextBatch();
    } else {
      handleNextStreamLine();
    }
  };

  const sendNextBatch = () => {
    // Send first 3 lines to fill buffer, then wait for 'ok'
    for (let i = 0; i < 3 && streamIndexRef.current < streamQueueRef.current.length; i++) {
      const line = streamQueueRef.current[streamIndexRef.current];
      streamIndexRef.current++;
      sendCommand(line);
    }
  };

  const handleNextStreamLine = () => {
    if (!isStreamingRef.current) return;

    if (streamIndexRef.current < streamQueueRef.current.length) {
      const line = streamQueueRef.current[streamIndexRef.current];
      const idx = streamIndexRef.current;
      streamIndexRef.current++;
      setCurrentIndex(idx + 1);
      setStreamProgress(Math.round(((idx + 1) / streamQueueRef.current.length) * 100));
      sendCommand(line);
    } else {
      setStreamingState(false);
      setStreamProgress(100);
      addLog('Streaming G-Code Selesai!');
    }
  };

  const stopStreaming = () => {
    setStreamingState(false);
    addLog('Streaming dihentikan oleh pengguna.');
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCommand.trim()) return;
    sendCommand(manualCommand.trim());
    setManualCommand('');
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Usb className="w-5 h-5 text-emerald-400" />
            Kontrol Serial GRBL 1.1 (Web Serial)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Hubungkan mikrokontroler CNC (Arduino/ESP32) via USB / OTG untuk menggerakkan meja getar.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className={`text-xs px-2.5 py-1 rounded-full flex items-center gap-1.5 border ${
            isConnected ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-slate-800 text-slate-400 border-slate-700'
          }`}>
            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
            {isConnected ? 'Terhubung (115200)' : 'Terputus'}
          </span>

          {!isConnected ? (
            <button
              onClick={connectSerial}
              className="py-2 px-4 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-medium rounded-xl text-xs transition-colors shadow-lg shadow-emerald-900/30 flex items-center gap-2"
            >
              <Usb className="w-4 h-4" />
              Connect GRBL
            </button>
          ) : (
            <button
              onClick={disconnectSerial}
              className="py-2 px-4 bg-rose-600/80 hover:bg-rose-600 text-white font-medium rounded-xl text-xs transition-colors"
            >
              Disconnect
            </button>
          )}
        </div>
      </div>

      {/* Quick Action Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
        <button
          onClick={handleSetZero}
          className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-medium text-slate-200 transition-colors flex items-center justify-center gap-1.5"
        >
          <span>Set Zero (G92)</span>
        </button>

        <button
          onClick={handleSendSettings}
          className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-medium text-slate-200 transition-colors flex items-center justify-center gap-1.5"
        >
          <span>Kirim Setting $</span>
        </button>

        {!isStreaming ? (
          <button
            onClick={startStreaming}
            disabled={!result}
            className={`py-2.5 px-3 rounded-xl text-xs font-medium text-white transition-colors flex items-center justify-center gap-1.5 shadow-lg ${
              result ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-900/30' : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            Start Stream
          </button>
        ) : (
          <button
            onClick={stopStreaming}
            className="py-2.5 px-3 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 shadow-lg shadow-amber-900/30"
          >
            <Square className="w-3.5 h-3.5 fill-white" />
            Stop Stream
          </button>
        )}

        <button
          onClick={handleSoftReset}
          className="py-2.5 px-3 bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 rounded-xl text-xs font-medium text-rose-300 transition-colors flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Soft Reset (^X)
        </button>

        <button
          onClick={() => setTerminalLogs([])}
          className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-medium text-slate-400 transition-colors"
        >
          Clear Log
        </button>
      </div>

      {/* Progress Bar when streaming */}
      {isStreaming && (
        <div className="mb-4 bg-slate-800/80 border border-slate-700 rounded-xl p-3">
          <div className="flex justify-between text-xs text-slate-300 mb-1.5">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              Streaming G-Code (Baris {currentIndex} / {result?.gcodeLines.length})
            </span>
            <span className="font-bold text-emerald-400">{streamProgress}%</span>
          </div>
          <div className="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-700">
            <div className="bg-emerald-500 h-full transition-all duration-200" style={{ width: `${streamProgress}%` }} />
          </div>
        </div>
      )}

      {/* Jog Pad, Terminal Log & Manual Input */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {onJog && onGoOrigin && (
          <div className="lg:col-span-4">
            <JogControlPad
              onJog={onJog}
              onGoOrigin={onGoOrigin}
              isConnected={isConnected}
              maxFeedrate={mechParams.maxFeedrate}
            />
          </div>
        )}

        {/* Terminal output */}
        <div
          className={`${
            onJog ? 'lg:col-span-5' : 'lg:col-span-8'
          } bg-slate-950 border border-slate-800 rounded-xl p-3 h-56 overflow-y-auto font-mono text-xs text-slate-300 space-y-1`}
        >
          <div className="text-slate-500 italic mb-1">// Terminal Serial GRBL 1.1 Log:</div>
          {terminalLogs.length === 0 && <div className="text-slate-600">Belum ada aktivitas log...</div>}
          {terminalLogs.map((log, i) => (
            <div key={i} className={log.includes('<< ok') ? 'text-emerald-400' : log.includes('KIRIM') ? 'text-blue-400' : 'text-slate-300'}>
              {log}
            </div>
          ))}
          <div ref={logsEndRef} />
        </div>

        {/* Manual G-Code Sender */}
        <div
          className={`${
            onJog ? 'lg:col-span-3' : 'lg:col-span-4'
          } bg-slate-800/50 border border-slate-700/60 rounded-xl p-4 flex flex-col justify-between`}
        >
          <div>
            <h3 className="text-xs font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-emerald-400" />
              Kirim Perintah Manual
            </h3>
            <p className="text-[11px] text-slate-400 mb-3">
              Kirim perintah G/M-Code atau perintah real-time GRBL ($$, $H, ?, ~) secara langsung.
            </p>
          </div>
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              value={manualCommand}
              onChange={(e) => setManualCommand(e.target.value)}
              placeholder="Contoh: $X, G0 X0 Y0, ?"
              className="flex-1 min-w-0 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              aria-label="Kirim perintah manual"
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-medium transition-colors flex items-center justify-center shadow shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
