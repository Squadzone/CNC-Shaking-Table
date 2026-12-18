import React, { useState } from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Crosshair, Move } from 'lucide-react';

interface JogControlPadProps {
  onJog: (dx: number, dy: number, feedrate: number) => void;
  onGoOrigin: () => void;
  isConnected: boolean;
  disabled?: boolean;
  maxFeedrate: number;
}

const STEP_OPTIONS = [0.1, 1, 5, 10] as const;

export const JogControlPad: React.FC<JogControlPadProps> = ({
  onJog,
  onGoOrigin,
  isConnected,
  disabled = false,
  maxFeedrate,
}) => {
  const [stepMm, setStepMm] = useState<number>(5);
  const jogFeed = Math.min(1200, maxFeedrate);

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Move className="w-4 h-4 text-emerald-400" />
          <span>Kontrol Jog Manual CNC</span>
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          {isConnected ? `GRBL $J F${jogFeed}` : `Virtual F${jogFeed}`}
        </span>
      </div>

      {/* Step size selector */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-400">Langkah:</span>
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          {STEP_OPTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStepMm(s)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                stepMm === s
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s}mm
            </button>
          ))}
        </div>
      </div>

      {/* Directional X+ / X- / Y+ / Y- Pad */}
      <div className="grid grid-cols-3 gap-2 max-w-[230px] mx-auto pt-1">
        <div />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(0, stepMm, jogFeed)}
          aria-label={`Jog Y+ (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-blue-600/30 active:bg-blue-600/50 border border-slate-700 hover:border-blue-500/50 text-slate-100 font-semibold text-xs flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-40"
        >
          <ArrowUp className="w-4 h-4 text-blue-400" />
          <span>Y+</span>
        </button>
        <div />

        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(-stepMm, 0, jogFeed)}
          aria-label={`Jog X- (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-emerald-600/30 active:bg-emerald-600/50 border border-slate-700 hover:border-emerald-500/50 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1 transition-colors disabled:opacity-40"
        >
          <ArrowLeft className="w-4 h-4 text-emerald-400" />
          <span>X-</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onGoOrigin}
          aria-label="Kembali ke Pusat (X0 Y0)"
          className="py-2.5 px-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 font-medium text-[11px] flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-40"
        >
          <Crosshair className="w-4 h-4 text-amber-400" />
          <span>X0 Y0</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(stepMm, 0, jogFeed)}
          aria-label={`Jog X+ (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-emerald-600/30 active:bg-emerald-600/50 border border-slate-700 hover:border-emerald-500/50 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1 transition-colors disabled:opacity-40"
        >
          <span>X+</span>
          <ArrowRight className="w-4 h-4 text-emerald-400" />
        </button>

        <div />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(0, -stepMm, jogFeed)}
          aria-label={`Jog Y- (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-blue-600/30 active:bg-blue-600/50 border border-slate-700 hover:border-blue-500/50 text-slate-100 font-semibold text-xs flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-40"
        >
          <span>Y-</span>
          <ArrowDown className="w-4 h-4 text-blue-400" />
        </button>
        <div />
      </div>
    </div>
  );
};
