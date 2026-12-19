import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  AlertTriangle,
  CheckCircle2,
  Radio,
} from 'lucide-react';
import { LiveMachineStatus, MechanicalParams, ProcessingResult } from '../types';
import {
  buildTrailPoints,
  parseGCodeToSegments,
  sampleSimulationAtTime,
  SimulationState,
} from '../utils/cncSimulation';
import { drawIsometricCncMachine } from '../utils/cncIsometricRenderer';
import { PlayoutQueueState, samplePlayoutAtPerfTime } from '../utils/realtimeMotion';
import { JogControlPad } from './JogControlPad';

export interface ManualJogPosition {
  seq: number;
  x: number;
  y: number;
  feedrate: number;
  line: string;
}

interface CncSimulatorPanelProps {
  result: ProcessingResult | null;
  mechParams: MechanicalParams;
  isSerialConnected: boolean;
  liveMachineStatus: LiveMachineStatus | null;
  externalStreamLine?: string | null;
  loadedFileName?: string | null;
  manualPosition?: ManualJogPosition | null;
  isRealtimeStreaming?: boolean;
  realtimeLabel?: string | null;
  realtimeQueueRef?: React.MutableRefObject<PlayoutQueueState | null>;
  onJog: (dx: number, dy: number, feedrate: number) => void;
  onGoOrigin: () => void;
}

const SPEEDS = [0.5, 1, 2] as const;

export const CncSimulatorPanel: React.FC<CncSimulatorPanelProps> = ({
  result,
  mechParams,
  isSerialConnected,
  liveMachineStatus,
  externalStreamLine,
  loadedFileName,
  manualPosition,
  isRealtimeStreaming = false,
  realtimeLabel = null,
  realtimeQueueRef,
  onJog,
  onGoOrigin,
}) => {
  const safeLimit = Math.max(10, mechParams.tableSize / 2 - mechParams.safetyMargin);

  const { segments, totalDurationSec } = useMemo(() => {
    if (!result || result.gcodeLines.length === 0) {
      return { segments: [], totalDurationSec: 0 };
    }
    return parseGCodeToSegments(result.gcodeLines, mechParams.maxFeedrate);
  }, [result, mechParams.maxFeedrate]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [showTrail, setShowTrail] = useState(true);
  const [viewMode, setViewMode] = useState<'iso' | 'top'>('iso');
  const [visualZoom, setVisualZoom] = useState<number>(4);
  const [simState, setSimState] = useState<SimulationState>(() =>
    sampleSimulationAtTime([], 0, 0, safeLimit)
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const elapsedRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const speedRef = useRef<number>(1);
  const showTrailRef = useRef<boolean>(true);
  const viewModeRef = useRef<'iso' | 'top'>('iso');
  const visualZoomRef = useRef<number>(4);
  const lastFrameTimeRef = useRef<number | null>(null);
  const lastUiSyncRef = useRef<number>(0);
  const liveTrailRef = useRef<Array<{ x: number; y: number }>>([]);
  const simStateRef = useRef<SimulationState>(simState);

  useEffect(() => {
    simStateRef.current = simState;
  }, [simState]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    showTrailRef.current = showTrail;
  }, [showTrail]);

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  useEffect(() => {
    visualZoomRef.current = visualZoom;
  }, [visualZoom]);

  // Reset simulation when static MiniSEED data / G-code changes;
  // during realtime streaming, leave the 60 FPS playout loop running uninterrupted.
  useEffect(() => {
    if (isRealtimeStreaming) {
      return;
    }

    elapsedRef.current = 0;
    liveTrailRef.current = [];
    setIsPlaying(false);
    isPlayingRef.current = false;
    const initial = sampleSimulationAtTime(segments, totalDurationSec, 0, safeLimit);
    setSimState(initial);
    simStateRef.current = initial;
  }, [segments, totalDurationSec, safeLimit, isRealtimeStreaming]);

  // Draw CNC Shaking Table onto canvas
  const drawMachine = (
    canvas: HTMLCanvasElement,
    state: SimulationState,
    trail: Array<{ x: number; y: number }>
  ) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (cssWidth === 0 || cssHeight === 0) return;

    if (
      canvas.width !== Math.round(cssWidth * dpr) ||
      canvas.height !== Math.round(cssHeight * dpr)
    ) {
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const w = cssWidth;
    const h = cssHeight;

    if (viewModeRef.current === 'iso') {
      drawIsometricCncMachine(
        ctx,
        w,
        h,
        state,
        showTrailRef.current ? trail : [],
        mechParams,
        safeLimit,
        visualZoomRef.current
      );
      ctx.restore();
      return;
    }

    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, w, h);

    // Extra padding for external M-X / M-Y stepper motors
    const padding = 58;
    const available = Math.max(80, Math.min(w, h) - padding * 2);
    const tableMm = Math.max(60, mechParams.tableSize);
    const pxPerMm = available / tableMm;

    const cx = w / 2;
    const cy = h / 2;
    const halfTablePx = (tableMm / 2) * pxPerMm;
    const safePx = safeLimit * pxPerMm;

    const toPxX = (mmX: number) => cx + mmX * pxPerMm;
    const toPxY = (mmY: number) => cy - mmY * pxPerMm;

    // 1. Outer CNC Aluminum Frame
    const framePad = 14;
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(
      cx - halfTablePx - framePad,
      cy - halfTablePx - framePad,
      halfTablePx * 2 + framePad * 2,
      halfTablePx * 2 + framePad * 2,
      10
    );
    ctx.fill();
    ctx.stroke();

    // Work area surface
    ctx.fillStyle = '#090d16';
    ctx.fillRect(cx - halfTablePx, cy - halfTablePx, halfTablePx * 2, halfTablePx * 2);

    // 2. Coordinate Grid (every 15 mm)
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    const stepMm = 15;
    for (
      let mm = -Math.floor(tableMm / 2 / stepMm) * stepMm;
      mm <= tableMm / 2;
      mm += stepMm
    ) {
      const gx = toPxX(mm);
      const gy = toPxY(mm);

      ctx.beginPath();
      ctx.moveTo(gx, cy - halfTablePx);
      ctx.lineTo(gx, cy + halfTablePx);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - halfTablePx, gy);
      ctx.lineTo(cx + halfTablePx, gy);
      ctx.stroke();
    }

    // Center axes crosshair
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - halfTablePx);
    ctx.lineTo(cx, cy + halfTablePx);
    ctx.moveTo(cx - halfTablePx, cy);
    ctx.lineTo(cx + halfTablePx, cy);
    ctx.stroke();

    // 3. Safe Travel Boundary (±safeLimit mm)
    ctx.save();
    ctx.strokeStyle = state.isSafe ? 'rgba(245, 158, 11, 0.7)' : '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(cx - safePx, cy - safePx, safePx * 2, safePx * 2);
    ctx.restore();

    ctx.fillStyle = state.isSafe ? 'rgba(245, 158, 11, 0.85)' : '#f87171';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Batas Aman ±${safeLimit}mm`, cx - safePx + 4, cy - safePx + 12);

    // 4. Fixed Y-axis side guide rails
    const railOffset = halfTablePx + 6;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - railOffset, cy - halfTablePx);
    ctx.lineTo(cx - railOffset, cy + halfTablePx);
    ctx.moveTo(cx + railOffset, cy - halfTablePx);
    ctx.lineTo(cx + railOffset, cy + halfTablePx);
    ctx.stroke();

    const posX = toPxX(state.x);
    const posY = toPxY(state.y);

    // 5. Moving Y-Gantry Bridge
    ctx.fillStyle = 'rgba(51, 65, 85, 0.55)';
    ctx.fillRect(cx - halfTablePx - 4, posY - 7, halfTablePx * 2 + 8, 14);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - halfTablePx - 4, posY - 7, halfTablePx * 2 + 8, 14);

    // Ballscrew thread line along X gantry
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx - halfTablePx, posY);
    ctx.lineTo(cx + halfTablePx, posY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 6. Seismic Orbit Trail
    if (showTrailRef.current && trail.length > 1) {
      ctx.save();
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < trail.length; i++) {
        const alpha = (i / trail.length) * 0.85;
        ctx.strokeStyle = `rgba(16, 185, 129, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(toPxX(trail[i - 1].x), toPxY(trail[i - 1].y));
        ctx.lineTo(toPxX(trail[i].x), toPxY(trail[i].y));
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Moving Shaking Table Platen
    const platenHalf = Math.max(18, Math.min(34, safePx * 0.36));
    ctx.save();
    ctx.translate(posX, posY);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.roundRect(-platenHalf + 3, -platenHalf + 4, platenHalf * 2, platenHalf * 2, 6);
    ctx.fill();

    const grad = ctx.createLinearGradient(-platenHalf, -platenHalf, platenHalf, platenHalf);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.strokeStyle = state.isSafe ? '#10b981' : '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-platenHalf, -platenHalf, platenHalf * 2, platenHalf * 2, 6);
    ctx.fill();
    ctx.stroke();

    const boltOff = platenHalf - 6;
    ctx.fillStyle = '#0f172a';
    for (const [bx, by] of [
      [-boltOff, -boltOff],
      [boltOff, -boltOff],
      [-boltOff, boltOff],
      [boltOff, boltOff],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const blockSize = platenHalf * 0.65;
    ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    if (Math.hypot(posX - cx, posY - cy) > 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(posX, posY);
      ctx.stroke();
      ctx.restore();
    }

    // 8. NEMA 23 Stepper Motor Indicators
    const beltRatio = (mechParams.motorBeltScrewT || 40) / (mechParams.motorBeltMotorT || 16);
    const pitch = Math.max(1, mechParams.ballscrewPitch || 4);
    const angleX = (state.x / pitch) * beltRatio * Math.PI * 2;
    const angleY = (state.y / pitch) * beltRatio * Math.PI * 2;

    const drawStepper = (
      mx: number,
      my: number,
      angle: number,
      label: string,
      color: string,
      labelPosition: 'top' | 'bottom'
    ) => {
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-13, -13, 26, 26, 4);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(angle);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(7.5, 0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, mx, labelPosition === 'top' ? my - 18 : my + 24);
      ctx.textAlign = 'left';
    };

    drawStepper(cx + halfTablePx + framePad + 20, cy, angleX, 'M-X', '#10b981', 'bottom');
    drawStepper(cx, cy - halfTablePx - framePad - 20, angleY, 'M-Y', '#3b82f6', 'top');

    ctx.restore();
  };

  // Sync with real GRBL machine status when connected to physical CNC
  useEffect(() => {
    if (!isSerialConnected || !liveMachineStatus) return;

    // Pause local virtual playback so physical machine drives the canvas
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
    }

    const x = liveMachineStatus.x;
    const y = liveMachineStatus.y;
    const last = liveTrailRef.current[liveTrailRef.current.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 0.05) {
      liveTrailRef.current = [...liveTrailRef.current.slice(-179), { x, y }];
    }

    const isSafe = Math.abs(x) <= safeLimit + 0.05 && Math.abs(y) <= safeLimit + 0.05;
    const match = liveMachineStatus.activeLine
      ? segments.find((s) => s.rawLine === liveMachineStatus.activeLine.trim())
      : undefined;

    const liveState: SimulationState = {
      x,
      y,
      feedrate: liveMachineStatus.feedrate,
      lineIndex: match ? match.lineIndex : simStateRef.current.lineIndex,
      rawLine: liveMachineStatus.activeLine || simStateRef.current.rawLine,
      elapsedSec: match ? match.endTimeSec : simStateRef.current.elapsedSec,
      totalDurationSec,
      progress: totalDurationSec > 0 && match ? match.endTimeSec / totalDurationSec : 0,
      isSafe,
    };

    if (canvasRef.current) {
      drawMachine(canvasRef.current, liveState, showTrailRef.current ? liveTrailRef.current : []);
    }
    setSimState(liveState);
  }, [isSerialConnected, liveMachineStatus, safeLimit, segments, totalDurationSec]);

  // Sync with streamed G-Code lines (works for both offline stream simulation & pre-poll hardware stream)
  useEffect(() => {
    if (!externalStreamLine || segments.length === 0) return;
    if (isSerialConnected && liveMachineStatus?.source === 'grbl-status') return;

    const match = segments.find((s) => s.rawLine === externalStreamLine.trim());
    if (match) {
      elapsedRef.current = match.endTimeSec;
      const nextState = sampleSimulationAtTime(segments, totalDurationSec, match.endTimeSec, safeLimit);
      const trail = showTrailRef.current ? buildTrailPoints(segments, match.endTimeSec, 180) : [];
      if (canvasRef.current) {
        drawMachine(canvasRef.current, nextState, trail);
      }
      setSimState(nextState);
    }
  }, [externalStreamLine, segments, totalDurationSec, safeLimit, isSerialConnected, liveMachineStatus]);

  // Sync with manual X+/X-/Y+/Y- Jog moves when disconnected
  useEffect(() => {
    if (!manualPosition || isSerialConnected) return;
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
    }
    const { x, y, feedrate, line } = manualPosition;
    const last = liveTrailRef.current[liveTrailRef.current.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 0.01) {
      liveTrailRef.current = [...liveTrailRef.current.slice(-179), { x, y }];
    }
    const nextState: SimulationState = {
      ...simStateRef.current,
      x,
      y,
      feedrate,
      rawLine: line,
      isSafe: Math.abs(x) <= safeLimit + 0.05 && Math.abs(y) <= safeLimit + 0.05,
    };
    simStateRef.current = nextState;
    if (canvasRef.current) {
      drawMachine(
        canvasRef.current,
        nextState,
        showTrailRef.current ? liveTrailRef.current : []
      );
    }
    setSimState(nextState);
  }, [manualPosition, isSerialConnected, safeLimit]);

  const drawCurrentFrame = () => {
    const currentState = sampleSimulationAtTime(
      segments,
      totalDurationSec,
      elapsedRef.current,
      safeLimit
    );
    const trail = showTrailRef.current
      ? buildTrailPoints(segments, elapsedRef.current, 180)
      : [];
    if (canvasRef.current) {
      drawMachine(canvasRef.current, currentState, trail);
    }
    return currentState;
  };

  // Virtual animation loop (60 FPS smooth playhead during realtime streaming,
  // or timeline playback for static MiniSEED files when not connected to live hardware)
  useEffect(() => {
    if (isSerialConnected && liveMachineStatus) return;

    let rafId = 0;

    if (isRealtimeStreaming && realtimeQueueRef) {
      liveTrailRef.current = [];
      const renderRealtimeFrame = (timestamp: number) => {
        const queue = realtimeQueueRef.current;
        if (queue) {
          const frame = samplePlayoutAtPerfTime(queue, timestamp, mechParams.maxFeedrate);
          const last = liveTrailRef.current[liveTrailRef.current.length - 1];
          if (!last || Math.hypot(frame.x - last.x, frame.y - last.y) > 0.02) {
            liveTrailRef.current = [...liveTrailRef.current.slice(-219), { x: frame.x, y: frame.y }];
          }
          const rtState: SimulationState = {
            x: frame.x,
            y: frame.y,
            feedrate: Math.round(frame.feedrate),
            lineIndex: 0,
            rawLine: `LIVE G1 X${frame.x.toFixed(3)} Y${frame.y.toFixed(3)} F${Math.round(frame.feedrate)}`,
            elapsedSec: frame.fillSec,
            totalDurationSec: queue.maxQueueSec,
            progress: Math.min(1, frame.fillSec / Math.max(1, queue.targetDelaySec)),
            isSafe: Math.abs(frame.x) <= safeLimit + 0.05 && Math.abs(frame.y) <= safeLimit + 0.05,
          };
          simStateRef.current = rtState;
          if (canvasRef.current) {
            drawMachine(
              canvasRef.current,
              rtState,
              showTrailRef.current ? liveTrailRef.current : []
            );
          }
          if (timestamp - lastUiSyncRef.current > 70) {
            lastUiSyncRef.current = timestamp;
            setSimState(rtState);
          }
        }
        rafId = requestAnimationFrame(renderRealtimeFrame);
      };
      rafId = requestAnimationFrame(renderRealtimeFrame);
      return () => cancelAnimationFrame(rafId);
    }

    const renderFrame = (timestamp: number) => {
      if (isPlayingRef.current && totalDurationSec > 0) {
        if (lastFrameTimeRef.current !== null) {
          const deltaSec = Math.min(0.1, (timestamp - lastFrameTimeRef.current) / 1000);
          elapsedRef.current += deltaSec * speedRef.current;

          if (elapsedRef.current >= totalDurationSec) {
            elapsedRef.current = totalDurationSec;
            isPlayingRef.current = false;
            setIsPlaying(false);
          }
        }
        lastFrameTimeRef.current = timestamp;
      } else {
        lastFrameTimeRef.current = null;
      }

      const currentState = drawCurrentFrame();

      if (!isPlayingRef.current || timestamp - lastUiSyncRef.current > 60) {
        lastUiSyncRef.current = timestamp;
        setSimState(currentState);
      }

      if (isPlayingRef.current) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    isRealtimeStreaming,
    realtimeQueueRef,
    segments,
    totalDurationSec,
    safeLimit,
    showTrail,
    viewMode,
    visualZoom,
    mechParams,
    isSerialConnected,
    liveMachineStatus,
  ]);

  // Re-render immediately when switching view mode or visual zoom while paused/connected
  useEffect(() => {
    if (!canvasRef.current) return;
    if (isSerialConnected && liveMachineStatus) {
      drawMachine(
        canvasRef.current,
        simStateRef.current,
        showTrailRef.current ? liveTrailRef.current : []
      );
    } else if (manualPosition && !isPlayingRef.current && elapsedRef.current === 0) {
      drawMachine(
        canvasRef.current,
        simStateRef.current,
        showTrailRef.current ? liveTrailRef.current : []
      );
    } else {
      drawCurrentFrame();
    }
  }, [viewMode, visualZoom, showTrail]);

  // Keep canvas square and crisp across viewport resizes (desktop <-> mobile)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (isSerialConnected && liveMachineStatus) {
        drawMachine(
          canvas,
          simStateRef.current,
          showTrailRef.current ? liveTrailRef.current : []
        );
      } else {
        drawCurrentFrame();
      }
    });

    observer.observe(canvas);
    return () => observer.disconnect();
  }, [segments, totalDurationSec, safeLimit, mechParams, viewMode, visualZoom, isSerialConnected, liveMachineStatus]);

  const handleTogglePlay = () => {
    if (totalDurationSec <= 0 || isSerialConnected) return;
    if (elapsedRef.current >= totalDurationSec) {
      elapsedRef.current = 0;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReset = () => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    elapsedRef.current = 0;
    liveTrailRef.current = [];
    setSimState(drawCurrentFrame());
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isSerialConnected) return;
    const pct = Number(e.target.value);
    const nextElapsed = (pct / 100) * totalDurationSec;
    elapsedRef.current = nextElapsed;
    setSimState(drawCurrentFrame());
  };

  const progressPct =
    totalDurationSec > 0 ? Math.round((simState.elapsedSec / totalDurationSec) * 100) : 0;

  return (
    <section
      aria-label="Simulasi Gerakan Mesin CNC 2-Sumbu"
      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md"
      data-sim-playing={isPlaying ? 'true' : 'false'}
      data-sim-x={simState.x.toFixed(2)}
      data-sim-y={simState.y.toFixed(2)}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Cpu className="w-5 h-5 text-emerald-400" />
            Simulasi & Monitor Gerakan Mesin CNC 2-Sumbu
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Mengikuti rekaman MiniSEED aktif ({loadedFileName || 'Simulasi'}) secara virtual, atau sinkron real-time dengan mesin CNC GRBL 1.1 saat terhubung.
          </p>
        </div>

        <span
          className={`text-xs px-3 py-1 rounded-full border font-medium flex items-center gap-1.5 shrink-0 ${
            isRealtimeStreaming
              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
              : isSerialConnected
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
          }`}
        >
          {isRealtimeStreaming ? (
            <>
              <Radio className="w-3.5 h-3.5 text-cyan-300 animate-pulse" />
              ● Live {realtimeLabel || 'SeedLink'} (Buffer 30 dtk)
            </>
          ) : isSerialConnected ? (
            <>
              <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              Sinkron CNC Asli ({liveMachineStatus?.state || 'GRBL 1.1'})
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Mode Simulasi Virtual (CNC Tidak Terhubung)
            </>
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Canvas Viewport */}
        <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div
              role="group"
              aria-label="Mode Tampilan Mesin CNC"
              className="inline-flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl"
            >
              <button
                type="button"
                onClick={() => setViewMode('iso')}
                aria-pressed={viewMode === 'iso'}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'iso'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Isometrik 3D
              </button>
              <button
                type="button"
                onClick={() => setViewMode('top')}
                aria-pressed={viewMode === 'top'}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'top'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tampak Atas 2D
              </button>
            </div>

            {viewMode === 'iso' && (
              <div
                role="group"
                aria-label="Skala Gerak Visual"
                className="inline-flex items-center gap-1 text-[11px] text-slate-400"
              >
                <span className="hidden sm:inline mr-1">Perbesar Gerak:</span>
                {([1, 4, 8] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setVisualZoom(z)}
                    aria-pressed={visualZoom === z}
                    className={`px-2 py-1 rounded-lg font-mono text-[11px] border transition-colors cursor-pointer ${
                      visualZoom === z
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {z}×
                  </button>
                ))}
              </div>
            )}
          </div>

          <canvas
            ref={canvasRef}
            data-testid="cnc-simulator-canvas"
            className="w-full h-80 sm:h-96 block rounded-xl border border-slate-900"
          />
        </div>

        {/* DRO & Simulation Controls */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Digital Readout (DRO) */}
          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Digital Readout (DRO)
              </span>
              <span
                className={`text-xs flex items-center gap-1 font-medium ${
                  simState.isSafe ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {simState.isSafe ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Zona Aman
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" /> Melebihi Batas!
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
                <div className="text-[11px] text-slate-400">Posisi Sumbu X</div>
                <div className="text-xl font-mono font-bold text-emerald-400 mt-0.5">
                  {simState.x >= 0 ? '+' : ''}
                  {simState.x.toFixed(2)} <span className="text-xs font-normal text-slate-400">mm</span>
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
                <div className="text-[11px] text-slate-400">Posisi Sumbu Y</div>
                <div className="text-xl font-mono font-bold text-blue-400 mt-0.5">
                  {simState.y >= 0 ? '+' : ''}
                  {simState.y.toFixed(2)} <span className="text-xs font-normal text-slate-400">mm</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                <span className="text-slate-400 flex items-center gap-1">
                  <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  Feedrate
                </span>
                <span className="font-mono font-semibold text-slate-200">
                  {Math.round(simState.feedrate)} mm/m
                </span>
              </div>
              <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                <span className="text-slate-400">Waktu</span>
                <span className="font-mono font-semibold text-slate-200">
                  {simState.elapsedSec.toFixed(1)} / {totalDurationSec.toFixed(1)}s
                </span>
              </div>
            </div>

            <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-300 truncate">
              <span className="text-slate-500 mr-2">G-Code:</span>
              {simState.rawLine}
            </div>
          </div>

          {/* Playback Controls */}
          <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={segments.length === 0 || isSerialConnected}
                className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white transition-colors flex items-center justify-center gap-2 shadow-lg ${
                  segments.length === 0 || isSerialConnected
                    ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                    : isPlaying
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-900/30'
                    : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-900/30'
                }`}
              >
                {isSerialConnected ? (
                  <>
                    <Radio className="w-4 h-4 animate-pulse" />
                    Mengikuti Mesin CNC Asli
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-white" />
                    Jeda Simulasi
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-white" />
                    Mulai Simulasi
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset Posisi Simulasi ke Nol"
                className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-medium text-slate-200 transition-colors flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset (0,0)
              </button>

              <button
                type="button"
                onClick={() => setShowTrail((prev) => !prev)}
                aria-label="Tampilkan atau sembunyikan jejak gerakan"
                className={`py-2.5 px-3 border rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  showTrail
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {showTrail ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                Jejak
              </button>
            </div>

            {/* Speed & Timeline Scrubber */}
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Kecepatan Animasi:</span>
                <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-700/70">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={isSerialConnected}
                      onClick={() => setSpeed(s)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        speed === s
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <label htmlFor="sim-timeline-scrubber">Timeline Simulasi</label>
                  <span className="font-mono text-emerald-400">{progressPct}%</span>
                </div>
                <input
                  id="sim-timeline-scrubber"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={progressPct}
                  onChange={handleScrub}
                  disabled={totalDurationSec <= 0 || isSerialConnected}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Manual CNC X+ / X- / Y+ / Y- Jog Pad */}
          <JogControlPad
            onJog={onJog}
            onGoOrigin={onGoOrigin}
            isConnected={isSerialConnected}
            maxFeedrate={mechParams.maxFeedrate}
          />
        </div>
      </div>
    </section>
  );
};
