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

    ctx.fillStyle = '#f3f6f5';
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
    ctx.fillStyle = '#e4eae7';
    ctx.strokeStyle = '#9aa8a3';
    ctx.lineWidth = 1.6;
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
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - halfTablePx, cy - halfTablePx, halfTablePx * 2, halfTablePx * 2);

    // 2. Coordinate Grid (every 15 mm)
    ctx.strokeStyle = '#e4eae7';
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

    // Center axes crosshair colored for X (red) and Y (steel blue)
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(198, 40, 40, 0.55)';
    ctx.beginPath();
    ctx.moveTo(cx - halfTablePx, cy);
    ctx.lineTo(cx + halfTablePx, cy);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(31, 92, 138, 0.55)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - halfTablePx);
    ctx.lineTo(cx, cy + halfTablePx);
    ctx.stroke();

    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#c62828';
    ctx.fillText('X+', cx + halfTablePx - 16, cy - 5);
    ctx.fillStyle = '#1f5c8a';
    ctx.fillText('Y+', cx + 5, cy - halfTablePx + 12);

    // 3. Safe Travel Boundary (±safeLimit mm)
    ctx.save();
    ctx.strokeStyle = state.isSafe ? 'rgba(217, 146, 0, 0.9)' : '#b91c1c';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(cx - safePx, cy - safePx, safePx * 2, safePx * 2);
    ctx.restore();

    ctx.fillStyle = state.isSafe ? '#a66804' : '#b91c1c';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Safe Limit ±${safeLimit}mm`, cx - safePx + 4, cy - safePx + 12);

    // 4. Fixed Y-axis side guide rails
    const railOffset = halfTablePx + 6;
    ctx.strokeStyle = '#8b9994';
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
    ctx.fillStyle = 'rgba(203, 214, 210, 0.58)';
    ctx.fillRect(cx - halfTablePx - 4, posY - 7, halfTablePx * 2 + 8, 14);
    ctx.strokeStyle = '#8b9994';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(cx - halfTablePx - 4, posY - 7, halfTablePx * 2 + 8, 14);

    // Ballscrew thread line along X gantry
    ctx.strokeStyle = '#52605c';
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
        const alpha = (i / trail.length) * 0.9;
        ctx.strokeStyle = `rgba(31, 94, 75, ${alpha.toFixed(2)})`;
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

    ctx.fillStyle = 'rgba(30, 41, 38, 0.14)';
    ctx.beginPath();
    ctx.roundRect(-platenHalf + 3, -platenHalf + 4, platenHalf * 2, platenHalf * 2, 6);
    ctx.fill();

    const grad = ctx.createLinearGradient(-platenHalf, -platenHalf, platenHalf, platenHalf);
    grad.addColorStop(0, '#eef2f0');
    grad.addColorStop(1, '#cfd8d5');
    ctx.fillStyle = grad;
    ctx.strokeStyle = state.isSafe ? '#1f5e4b' : '#a63a3a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-platenHalf, -platenHalf, platenHalf * 2, platenHalf * 2, 6);
    ctx.fill();
    ctx.stroke();

    const boltOff = platenHalf - 6;
    ctx.fillStyle = '#52605c';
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
    ctx.fillStyle = 'rgba(46, 91, 122, 0.14)';
    ctx.strokeStyle = '#2e5b7a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1f5e4b';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    if (Math.hypot(posX - cx, posY - cy) > 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(46, 91, 122, 0.78)';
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
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#8b9994';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-13, -13, 26, 26, 4);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(angle);
      ctx.strokeStyle = '#1e2926';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(7.5, 0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#52605c';
      ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, mx, labelPosition === 'top' ? my - 18 : my + 24);
      ctx.textAlign = 'left';
    };

    drawStepper(cx + halfTablePx + framePad + 20, cy, angleX, 'M-X', '#c62828', 'bottom');
    drawStepper(cx, cy - halfTablePx - framePad - 20, angleY, 'M-Y', '#1f5c8a', 'top');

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

  const isLockedForLive = isSerialConnected || isRealtimeStreaming;

  const handleTogglePlay = () => {
    if (totalDurationSec <= 0 || isLockedForLive) return;
    if (elapsedRef.current >= totalDurationSec) {
      elapsedRef.current = 0;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReset = () => {
    if (isLockedForLive) return;
    setIsPlaying(false);
    isPlayingRef.current = false;
    elapsedRef.current = 0;
    liveTrailRef.current = [];
    setSimState(drawCurrentFrame());
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isLockedForLive) return;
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
      className="bg-white border border-[#dce2e0] rounded-xl p-5 sm:p-6"
      data-sim-playing={isPlaying ? 'true' : 'false'}
      data-sim-locked={isLockedForLive ? 'true' : 'false'}
      data-sim-x={simState.x.toFixed(2)}
      data-sim-y={simState.y.toFixed(2)}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-5 pb-3 border-b border-[#eef2f0]">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
            <Cpu className="w-5 h-5 text-[#1f5e4b]" />
            Simulasi & Monitor Shake Table CNC 2-Axis
          </h2>
          <p className="text-xs text-[#52605c] mt-0.5">
            {isRealtimeStreaming
              ? `Mengikuti realtime stream ${realtimeLabel || 'SeedLink'}. Kontrol simulasi dinonaktifkan sementara.`
              : `Mengikuti data aktif (${loadedFileName || 'Sample MiniSEED'}) secara virtual, atau sinkron real-time dengan GRBL 1.1 saat terhubung.`}
          </p>
        </div>

        <span
          className={`text-xs px-3 py-1 rounded-lg border font-medium flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
            isRealtimeStreaming
              ? 'bg-[#eaf2f8] text-[#1f5c8a] border-[#b8d2e5]'
              : isSerialConnected
              ? 'bg-[#ebf3f0] text-[#1f5e4b] border-[#b8d0c7]'
              : 'bg-[#fef8e6] text-[#a66804] border-[#f2d98c]'
          }`}
        >
          {isRealtimeStreaming ? (
            <>
              <Radio className="w-3.5 h-3.5 text-[#1f5c8a]" />
              ● Live {realtimeLabel || 'SeedLink'}
            </>
          ) : isSerialConnected ? (
            <>
              <Radio className="w-3.5 h-3.5 text-[#1f5e4b]" />
              Sinkron GRBL ({liveMachineStatus?.state || '1.1'})
            </>
          ) : (
            <span>○ Virtual Simulation</span>
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Canvas Viewport */}
        <div className="lg:col-span-7 bg-[#f6f8f7] border border-[#dce2e0] rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div
              role="group"
              aria-label="Mode Tampilan Mesin CNC"
              className="inline-flex items-center gap-1 bg-[#eef2f0] border border-[#dce2e0] p-1 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setViewMode('iso')}
                aria-pressed={viewMode === 'iso'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'iso'
                    ? 'bg-[#1f5e4b] text-white'
                    : 'text-[#52605c] hover:text-[#1e2926]'
                }`}
              >
                Isometric 3D
              </button>
              <button
                type="button"
                onClick={() => setViewMode('top')}
                aria-pressed={viewMode === 'top'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'top'
                    ? 'bg-[#1f5e4b] text-white'
                    : 'text-[#52605c] hover:text-[#1e2926]'
                }`}
              >
                Top View 2D
              </button>
            </div>

            {viewMode === 'iso' && (
              <div
                role="group"
                aria-label="Visual Zoom"
                className="inline-flex items-center gap-1 text-[11px] text-[#52605c]"
              >
                <span className="hidden sm:inline mr-1">Visual Zoom:</span>
                {([1, 4, 8] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setVisualZoom(z)}
                    aria-pressed={visualZoom === z}
                    className={`px-2 py-1 rounded-md font-mono tabular-nums text-[11px] border transition-colors cursor-pointer ${
                      visualZoom === z
                        ? 'bg-[#fef8e6] border-[#f2d98c] text-[#a66804] font-semibold'
                        : 'bg-white border-[#dce2e0] text-[#52605c] hover:text-[#1e2926]'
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
            className="w-full h-72 sm:h-[400px] lg:h-[440px] block rounded-lg border border-[#dce2e0]"
          />
        </div>

        {/* DRO & Simulation Controls */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Digital Readout (DRO) */}
          <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#52605c]">
                Digital Readout (DRO)
              </span>
              <span
                className={`text-xs flex items-center gap-1 font-medium ${
                  simState.isSafe ? 'text-[#1f5e4b]' : 'text-[#b91c1c]'
                }`}
              >
                {simState.isSafe ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Safe Zone
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" /> Exceeds Limit!
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#fdeeee]/60 border border-[#f2c4c4] rounded-lg p-3">
                <div className="text-[11px] font-medium text-[#c62828] flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-sm bg-[#c62828]" aria-hidden="true" />
                  Axis X
                </div>
                <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-[#c62828] mt-0.5">
                  {simState.x >= 0 ? '+' : ''}
                  {simState.x.toFixed(2)} <span className="text-xs font-normal text-[#6c7a75]">mm</span>
                </div>
              </div>
              <div className="bg-[#eaf2f8]/60 border border-[#b8d2e5] rounded-lg p-3">
                <div className="text-[11px] font-medium text-[#1f5c8a] flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-sm bg-[#1f5c8a]" aria-hidden="true" />
                  Axis Y
                </div>
                <div className="text-xl sm:text-2xl font-mono tabular-nums font-bold text-[#1f5c8a] mt-0.5">
                  {simState.y >= 0 ? '+' : ''}
                  {simState.y.toFixed(2)} <span className="text-xs font-normal text-[#6c7a75]">mm</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-white border border-[#dce2e0] rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                <span className="text-[#52605c] flex items-center gap-1">
                  <Gauge className="w-3.5 h-3.5 text-[#d99200] shrink-0" />
                  Feedrate
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#1e2926]">
                  {Math.round(simState.feedrate)} mm/m
                </span>
              </div>
              <div className="bg-white border border-[#dce2e0] rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                <span className="text-[#52605c]">Time</span>
                <span className="font-mono tabular-nums font-semibold text-[#1e2926]">
                  {simState.elapsedSec.toFixed(1)} / {totalDurationSec.toFixed(1)}s
                </span>
              </div>
            </div>

            <div className="bg-white border border-[#dce2e0] rounded-lg px-3 py-2 font-mono tabular-nums text-[11px] text-[#1e2926] truncate">
              <span className="text-[#6c7a75] mr-2">G-Code:</span>
              {simState.rawLine}
            </div>
          </div>

          {/* Playback Controls */}
          <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={segments.length === 0 || isLockedForLive}
                className={`flex-1 py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 ${
                  segments.length === 0 || isLockedForLive
                    ? 'bg-[#e4eae7] text-[#6c7a75] border border-[#dce2e0] cursor-not-allowed'
                    : isPlaying
                    ? 'bg-[#d99200] hover:bg-[#a66804] text-white cursor-pointer'
                    : 'bg-[#1f5e4b] hover:bg-[#174839] text-white cursor-pointer'
                }`}
              >
                {isRealtimeStreaming ? (
                  <>
                    <Radio className="w-4 h-4" />
                    Mengikuti Data Realtime
                  </>
                ) : isSerialConnected ? (
                  <>
                    <Radio className="w-4 h-4" />
                    Mengikuti Mesin CNC
                  </>
                ) : isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-white" />
                    Pause Simulation
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-white" />
                    Start Simulation
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                disabled={isLockedForLive}
                aria-label="Reset Posisi Simulasi ke Nol"
                className="py-2.5 px-3 bg-white hover:bg-[#eef2f0] border border-[#c2cdc9] rounded-lg text-xs font-medium text-[#1e2926] transition-colors flex items-center gap-1.5 disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset (0,0)
              </button>

              <button
                type="button"
                onClick={() => setShowTrail((prev) => !prev)}
                aria-label="Tampilkan atau sembunyikan trail gerakan"
                aria-pressed={showTrail}
                className={`py-2.5 px-3 border rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                  showTrail
                    ? 'bg-[#ebf3f0] border-[#b8d0c7] text-[#1f5e4b]'
                    : 'bg-white border-[#c2cdc9] text-[#52605c] hover:text-[#1e2926]'
                }`}
              >
                {showTrail ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                Trail
              </button>
            </div>

            {/* Speed & Timeline Scrubber */}
            <div className={`space-y-3 ${isLockedForLive ? 'opacity-65' : ''}`}>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#52605c]">Animation Speed:</span>
                <div className="flex items-center gap-1 bg-[#eef2f0] p-1 rounded-lg border border-[#dce2e0]">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={isLockedForLive}
                      onClick={() => setSpeed(s)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums font-medium transition-colors ${
                        speed === s
                          ? 'bg-[#1f5e4b] text-white'
                          : 'text-[#52605c] hover:text-[#1e2926]'
                      } disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-[#52605c] mb-1">
                  <label htmlFor="sim-timeline-scrubber">Timeline</label>
                  <span className="font-mono tabular-nums text-[#1f5e4b]">{progressPct}%</span>
                </div>
                <input
                  id="sim-timeline-scrubber"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={progressPct}
                  onChange={handleScrub}
                  disabled={totalDurationSec <= 0 || isLockedForLive}
                  className="w-full accent-[#1f5e4b] cursor-pointer disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Info note directing physical Jog to GRBL tab */}
          <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg px-4 py-3 text-[11px] text-[#52605c] flex items-center justify-between gap-2">
            <span>
              <strong className="text-[#a66804]">Safe Limit:</strong>{' '}
              <span className="font-mono text-[#1e2926]">±{safeLimit} mm</span>
            </span>
            <span className="text-right">Kontrol Jog fisik tersedia di tab <strong className="text-[#1e2926]">GRBL</strong>.</span>
          </div>
        </div>
      </div>
    </section>
  );
};
