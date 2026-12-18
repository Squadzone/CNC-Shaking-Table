import React from 'react';
import { FileCode, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ProcessingResult } from '../types';

interface GCodePanelProps {
  result: ProcessingResult | null;
  maxFeedrate: number;
}

export const GCodePanel: React.FC<GCodePanelProps> = ({ result, maxFeedrate }) => {
  if (!result || result.gcodeLines.length === 0) {
    return null;
  }

  const handleDownload = () => {
    const blob = new Blob([result.gcodeLines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shaking_table_earthquake_${Date.now()}.gcode`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <FileCode className="w-5 h-5 text-emerald-400" />
            Preview & Download G-Code GRBL 1.1
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Total {result.gcodeLines.length} baris G-Code digenerasi untuk eksekusi meja getar.
          </p>
        </div>

        <button
          onClick={handleDownload}
          className="py-2 px-4 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-medium rounded-xl text-xs transition-colors shadow-lg shadow-blue-900/30 flex items-center gap-2"
        >
          <Download className="w-4 h-4" />
          Download .gcode
        </button>
      </div>

      {/* Warning Alert if clamped */}
      {result.clampedCount > 0 ? (
        <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-3 text-amber-300 text-xs">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Peringatan Feedrate Terpotong (Clamped)</p>
            <p className="mt-0.5 text-amber-300/80">
              Terdapat {result.clampedCount} baris G-Code yang kecepatan perpindahannya melebihi batas ({maxFeedrate} mm/menit) dan telah dibatasi. Aktifkan Auto-Scale Anti-Stall atau turunkan Faktor Skala pada Tab Parameter.
            </p>
          </div>
        </div>
      ) : (
        <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-3 text-emerald-300 text-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>
            Semua kecepatan perpindahan G-Code aman tanpa stall (puncak {result.peakRequiredFeedrate} mm/min · {result.peakMotorRpm} RPM · {result.peakStepRateKhz} kHz).
          </span>
        </div>
      )}

      {/* Code Viewer Box */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 h-64 overflow-y-auto font-mono text-xs text-slate-300 space-y-1">
        {result.gcodeLines.map((line, idx) => (
          <div key={idx} className="flex items-center gap-3 hover:bg-slate-900/80 px-2 py-0.5 rounded">
            <span className="text-slate-600 select-none w-10 text-right">{idx + 1}</span>
            <span className={line.startsWith(';') ? 'text-slate-500 italic' : line.startsWith('G1') ? 'text-emerald-400' : 'text-blue-400'}>
              {line}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
