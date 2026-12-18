import React, { useRef } from 'react';
import { Upload, Play, FileText, Download, Layers, Info, AlertCircle } from 'lucide-react';
import { ComponentMapping, SeedChannel, SignalParams } from '../types';
import { encodeMiniSEED } from '../utils/mseedParser';

interface DataPanelProps {
  onLoadSynthetic: (mode: '3c' | '1c') => void;
  onFileUpload: (file: File) => void;
  signalParams: SignalParams;
  setSignalParams: React.Dispatch<React.SetStateAction<SignalParams>>;
  loadedFileName: string | null;
  dataPointsCount: number;
  channels: SeedChannel[];
  mapping: ComponentMapping;
  onMappingChange: (next: ComponentMapping) => void;
  uploadError: string | null;
}

export const DataPanel: React.FC<DataPanelProps> = ({
  onLoadSynthetic,
  onFileUpload,
  signalParams,
  setSignalParams,
  loadedFileName,
  dataPointsCount,
  channels,
  mapping,
  onMappingChange,
  uploadError,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onFileUpload(e.target.files[0]);
      e.target.value = '';
    }
  };

  const handleDownloadMiniSEED = () => {
    if (channels.length === 0) return;
    const bytes = encodeMiniSEED(channels);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = loadedFileName?.endsWith('.mseed')
      ? loadedFileName
      : `IA_BBJI_${channels.length}C.mseed`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Sumber Data Sinyal Gempa MiniSEED"
      className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
          <Upload className="w-5 h-5 text-emerald-400" />
          Sumber Data Sinyal Gempa (MiniSEED)
        </h2>
        <span className="text-xs px-2.5 py-1 rounded-md bg-slate-800 text-slate-300 border border-slate-700 truncate max-w-xs sm:max-w-md">
          {loadedFileName ? `Aktif: ${loadedFileName}` : 'Belum ada file'}
        </span>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        {/* Upload MiniSEED Box */}
        <div className="flex flex-col">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".mseed,.seed"
            className="hidden"
            aria-label="Pilih file MiniSEED"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-full border-2 border-dashed border-slate-700 hover:border-emerald-500/60 rounded-xl p-5 text-center cursor-pointer transition-all bg-slate-800/40 hover:bg-slate-800/80 group flex flex-col items-center justify-center gap-2"
          >
            <div className="p-3 bg-slate-800 rounded-full group-hover:bg-emerald-500/10 text-slate-400 group-hover:text-emerald-400 transition-colors">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-200">
                Upload File MiniSEED (.mseed)
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                Mendukung rekaman 1 atau 3 komponen (Steim-1, Steim-2, Int32/Int16/Float)
              </p>
            </div>
          </button>
        </div>

        {/* Realistic Simulation Box */}
        <div className="border border-slate-700/80 rounded-xl p-5 bg-gradient-to-br from-slate-800/80 to-slate-900/80 flex flex-col justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-emerald-400 mb-1 flex items-center gap-1.5">
              <Play className="w-4 h-4 fill-emerald-400 text-emerald-400" />
              Simulasi Data Gempa Asli (Format MiniSEED)
            </h3>
            <p className="text-xs text-slate-400">
              Model gelombang seismik nyata stasiun IA.BBJI.00 (fase P, fase S, gelombang permukaan dispersif 1.4–3.2 Hz, dan peluruhan coda).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onLoadSynthetic('3c')}
              className="flex-1 min-w-[160px] py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-medium rounded-xl text-xs transition-colors shadow-lg shadow-emerald-900/30 flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Load Simulasi Gempa (3 Komponen)
            </button>
            <button
              type="button"
              onClick={() => onLoadSynthetic('1c')}
              className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              1 Komponen
            </button>
            <button
              type="button"
              onClick={handleDownloadMiniSEED}
              disabled={channels.length === 0}
              className="py-2.5 px-3 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 font-medium rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh .mseed
            </button>
          </div>
        </div>
      </div>

      {/* Component Detection & Optimal CNC Axis Mapping */}
      {channels.length > 0 && (
        <div className="mb-5 p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-400" />
              Komponen MiniSEED Terdeteksi ({channels.length} Kanal):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {channels.map((ch) => (
                <span
                  key={ch.id}
                  className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300"
                >
                  {ch.id} ({ch.samplingRate} Hz)
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="map-x-channel" className="block text-[11px] text-slate-400 mb-1">
                Pemetaan Sumbu X Mesin CNC (Horizontal)
              </label>
              <select
                id="map-x-channel"
                value={mapping.xChannelId}
                onChange={(e) =>
                  onMappingChange({
                    ...mapping,
                    xChannelId: e.target.value,
                  })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.id} — {ch.channel} ({ch.samples.length} sampel)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="map-y-channel" className="block text-[11px] text-slate-400 mb-1">
                Pemetaan Sumbu Y Mesin CNC (Horizontal)
              </label>
              <select
                id="map-y-channel"
                value={mapping.yChannelId}
                onChange={(e) =>
                  onMappingChange({
                    ...mapping,
                    yChannelId: e.target.value,
                  })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              >
                <option value="NONE">Diam / 0 mm (Mode Sumbu X Tunggal)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.id} — {ch.channel} ({ch.samples.length} sampel)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-emerald-300/90 bg-emerald-500/5 border border-emerald-500/20 rounded-lg px-3 py-2">
            <Info className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
            <span>{mapping.recommendationNote}</span>
          </div>
        </div>
      )}

      {/* Unit Selection */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-800">
        <div>
          <label htmlFor="unit-select" className="block text-xs font-medium text-slate-400 mb-1.5">
            Satuan Input Sinyal
          </label>
          <select
            id="unit-select"
            value={signalParams.unit}
            onChange={(e) => setSignalParams((prev) => ({ ...prev, unit: e.target.value as 'counts' | 'ms' }))}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="counts">Counts (Tanpa Kalibrasi)</option>
            <option value="ms">Kecepatan (m/s)</option>
          </select>
        </div>

        <div>
          <label htmlFor="sampling-rate-input" className="block text-xs font-medium text-slate-400 mb-1.5">
            Sampling Rate (Hz)
          </label>
          <input
            id="sampling-rate-input"
            type="number"
            value={signalParams.samplingRate}
            onChange={(e) => setSignalParams((prev) => ({ ...prev, samplingRate: Number(e.target.value) || 100 }))}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
            min={1}
            max={2000}
          />
        </div>

        <div className="flex items-end">
          <div className="w-full bg-slate-800/60 border border-slate-700/60 rounded-xl px-4 py-2 flex items-center justify-between text-xs text-slate-300">
            <span>Total Titik Data:</span>
            <span className="font-bold text-emerald-400 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" />
              {dataPointsCount} Sampel
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
