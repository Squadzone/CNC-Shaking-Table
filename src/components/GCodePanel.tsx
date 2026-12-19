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
    <div className="bg-white border border-[#dce2e0] rounded-xl p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4 pb-3 border-b border-[#eef2f0]">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
            <FileCode className="w-5 h-5 text-[#1f5e4b]" />
            Preview & Download G-Code GRBL 1.1
          </h2>
          <p className="text-xs text-[#52605c] mt-0.5 font-mono tabular-nums">
            Total {result.gcodeLines.length} baris G-Code digenerasi untuk eksekusi meja getar.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          className="py-2 px-4 bg-[#2e5b7a] hover:bg-[#244962] text-white font-medium rounded-lg text-xs transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Download .gcode
        </button>
      </div>

      {/* Warning Alert if clamped */}
      {result.clampedCount > 0 ? (
        <div className="mb-4 p-3 bg-[#fbf4e6] border border-[#e8d1a3] rounded-lg flex items-start gap-2.5 text-[#7a4e10] text-xs">
          <AlertTriangle className="w-4 h-4 text-[#9a6316] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Peringatan Feedrate Terpotong (Clamped)</p>
            <p className="mt-0.5 leading-relaxed">
              Terdapat {result.clampedCount} baris G-Code yang kecepatan perpindahannya melebihi batas ({maxFeedrate} mm/menit) dan telah dibatasi. Aktifkan Auto-Scale Anti-Stall atau turunkan Faktor Skala pada Tab Parameter.
            </p>
          </div>
        </div>
      ) : (
        <div className="mb-4 p-3 bg-[#ebf3f0] border border-[#b8d0c7] rounded-lg flex items-center gap-2.5 text-[#1f5e4b] text-xs">
          <CheckCircle2 className="w-4 h-4 text-[#1f5e4b] shrink-0" />
          <span>
            Semua kecepatan perpindahan G-Code aman tanpa stall (puncak {result.peakRequiredFeedrate} mm/min · {result.peakMotorRpm} RPM · {result.peakStepRateKhz} kHz).
          </span>
        </div>
      )}

      {/* Code Viewer Box */}
      <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5 h-64 overflow-y-auto font-mono tabular-nums text-xs text-[#1e2926] space-y-0.5">
        {result.gcodeLines.map((line, idx) => (
          <div key={idx} className="flex items-center gap-3 hover:bg-[#eef2f0] px-2 py-0.5 rounded">
            <span className="text-[#6c7a75] select-none w-10 text-right">{idx + 1}</span>
            <span className={line.startsWith(';') ? 'text-[#6c7a75] italic' : line.startsWith('G1') ? 'text-[#1f5e4b]' : 'text-[#2e5b7a]'}>
              {line}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
