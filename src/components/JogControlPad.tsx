import React, { useState } from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Crosshair, Move } from 'lucide-react';

interface JogControlPadProps {
  onJog: (dx: number, dy: number, feedrate: number) => void;
  onGoOrigin: () => void;
  isConnected: boolean;
  disabled?: boolean;
  disabledNote?: string;
  maxFeedrate: number;
}

const STEP_OPTIONS = [0.1, 1, 5, 10] as const;

export const JogControlPad: React.FC<JogControlPadProps> = ({
  onJog,
  onGoOrigin,
  isConnected,
  disabled = false,
  disabledNote,
  maxFeedrate,
}) => {
  const [stepMm, setStepMm] = useState<number>(5);
  const jogFeed = Math.min(1200, maxFeedrate);

  return (
    <div
      className={`bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-4 space-y-3 transition-opacity ${
        disabled ? 'opacity-70' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1e2926]">
          <Move className="w-4 h-4 text-[#1f5e4b]" />
          <span>Kontrol Jog Manual CNC</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#52605c]">
          {disabled && disabledNote
            ? disabledNote
            : isConnected
            ? `GRBL $J F${jogFeed}`
            : `Virtual F${jogFeed}`}
        </span>
      </div>

      {/* Step size selector */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[#52605c]">Langkah:</span>
        <div className="flex items-center gap-1 bg-[#eef2f0] p-1 rounded-lg border border-[#dce2e0]">
          {STEP_OPTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => setStepMm(s)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums font-medium transition-colors ${
                stepMm === s
                  ? 'bg-[#1f5e4b] text-white'
                  : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/70'
              } disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`}
            >
              {s}mm
            </button>
          ))}
        </div>
      </div>

      {/* Directional X+ / X- / Y+ / Y- Pad */}
      <div className="grid grid-cols-3 gap-2 max-w-[236px] mx-auto pt-1">
        <div />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(0, stepMm, jogFeed)}
          aria-label={`Jog Y+ (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-lg bg-[#eaf2f8]/60 hover:bg-[#eaf2f8] border border-[#b8d2e5] hover:border-[#1f5c8a] text-[#1f5c8a] font-semibold text-xs flex flex-col items-center justify-center gap-0.5 transition-colors min-h-[48px] disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
        >
          <ArrowUp className={`w-4 h-4 ${disabled ? 'text-[#6c7a75]' : 'text-[#1f5c8a]'}`} />
          <span>Y+</span>
        </button>
        <div />

        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(-stepMm, 0, jogFeed)}
          aria-label={`Jog X- (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-lg bg-[#fdeeee]/60 hover:bg-[#fdeeee] border border-[#f2c4c4] hover:border-[#c62828] text-[#c62828] font-semibold text-xs flex items-center justify-center gap-1 transition-colors min-h-[48px] disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
        >
          <ArrowLeft className={`w-4 h-4 ${disabled ? 'text-[#6c7a75]' : 'text-[#c62828]'}`} />
          <span>X-</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onGoOrigin}
          aria-label="Origin (X0 Y0)"
          className="py-2.5 px-2 rounded-lg bg-[#fef8e6] hover:bg-[#fcf0c9] border border-[#f2d98c] text-[#a66804] font-semibold text-[11px] flex flex-col items-center justify-center gap-0.5 transition-colors min-h-[48px] disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
        >
          <Crosshair className={`w-4 h-4 ${disabled ? 'text-[#6c7a75]' : 'text-[#d99200]'}`} />
          <span>X0 Y0</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(stepMm, 0, jogFeed)}
          aria-label={`Jog X+ (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-lg bg-[#fdeeee]/60 hover:bg-[#fdeeee] border border-[#f2c4c4] hover:border-[#c62828] text-[#c62828] font-semibold text-xs flex items-center justify-center gap-1 transition-colors min-h-[48px] disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
        >
          <span>X+</span>
          <ArrowRight className={`w-4 h-4 ${disabled ? 'text-[#6c7a75]' : 'text-[#c62828]'}`} />
        </button>

        <div />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onJog(0, -stepMm, jogFeed)}
          aria-label={`Jog Y- (${stepMm} mm)`}
          className="py-2.5 px-3 rounded-lg bg-[#eaf2f8]/60 hover:bg-[#eaf2f8] border border-[#b8d2e5] hover:border-[#1f5c8a] text-[#1f5c8a] font-semibold text-xs flex flex-col items-center justify-center gap-0.5 transition-colors min-h-[48px] disabled:bg-[#eef2f0] disabled:text-[#6c7a75] disabled:border-[#dce2e0] disabled:cursor-not-allowed cursor-pointer"
        >
          <span>Y-</span>
          <ArrowDown className={`w-4 h-4 ${disabled ? 'text-[#6c7a75]' : 'text-[#1f5c8a]'}`} />
        </button>
        <div />
      </div>
    </div>
  );
};
