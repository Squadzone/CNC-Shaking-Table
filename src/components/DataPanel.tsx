import React, { useRef } from 'react';
import { Upload, Play, FileText, Layers, Info, AlertCircle } from 'lucide-react';
import { ComponentMapping, SeedChannel, SignalParams } from '../types';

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

  return (
    <section
      aria-label="Sumber Data Sinyal Gempa MiniSEED"
      className="bg-white border border-[#dce2e0] rounded-xl p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 pb-3 border-b border-[#eef2f0]">
        <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
          <Upload className="w-5 h-5 text-[#1f5e4b] shrink-0" />
          Sumber Data Sinyal Gempa (MiniSEED)
        </h2>
        <span className="text-xs font-mono text-[#52605c] truncate max-w-xs sm:max-w-md">
          {loadedFileName ? `Aktif: ${loadedFileName}` : 'Belum ada file'}
        </span>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="mb-4 p-3 rounded-lg bg-[#fbecec] border border-[#e5baba] text-[#a63a3a] text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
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
            className="h-full border border-dashed border-[#c2cdc9] hover:border-[#1f5e4b] rounded-lg p-5 text-center cursor-pointer transition-colors bg-[#f6f8f7] hover:bg-[#ebf3f0]/60 group flex flex-col items-center justify-center gap-2"
          >
            <div className="p-2.5 bg-white border border-[#dce2e0] rounded-lg text-[#52605c] group-hover:text-[#1f5e4b] group-hover:border-[#b8d0c7] transition-colors">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#1e2926]">
                Upload File MiniSEED (.mseed)
              </p>
              <p className="text-xs text-[#52605c] mt-0.5">
                Mendukung rekaman 1 atau 3 komponen (Steim-1, Steim-2, Int32/Int16/Float)
              </p>
            </div>
          </button>
        </div>

        {/* Sample MiniSEED Box */}
        <div className="border border-[#dce2e0] rounded-lg p-5 bg-[#f6f8f7] flex flex-col justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1f5e4b] mb-1 flex items-center gap-1.5">
              <Play className="w-4 h-4 fill-[#1f5e4b] text-[#1f5e4b]" />
              Sample MiniSEED (Synthetic Waveform)
            </h3>
            <p className="text-xs text-[#52605c] leading-relaxed">
              Contoh waveform seismik sintetis 100 Hz (P-Wave, S-Wave, Surface Wave dispersif 1.4–3.2 Hz, dan Coda).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onLoadSynthetic('3c')}
              className="flex-1 min-w-[160px] py-2.5 px-3 bg-[#1f5e4b] hover:bg-[#174839] text-white font-medium rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              Sample MiniSEED (3 Komponen)
            </button>
            <button
              type="button"
              onClick={() => onLoadSynthetic('1c')}
              className="py-2.5 px-3 bg-white hover:bg-[#eef2f0] border border-[#c2cdc9] text-[#1e2926] font-medium rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              1 Komponen
            </button>
          </div>
        </div>
      </div>

      {/* Component Detection & Optimal CNC Axis Mapping */}
      {channels.length > 0 && (
        <div className="mb-5 p-4 rounded-lg bg-[#f6f8f7] border border-[#dce2e0] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#1e2926] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[#1f5e4b]" />
              Komponen MiniSEED Terdeteksi ({channels.length} Kanal)
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#52605c] tabular-nums">
              {channels.map((ch, idx) => (
                <React.Fragment key={ch.id}>
                  {idx > 0 && <span aria-hidden="true" className="text-[#c2cdc9]">·</span>}
                  <span>
                    {ch.id} ({ch.samplingRate} Hz)
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="map-x-channel" className="flex items-center gap-1.5 text-[11px] font-semibold text-[#c62828] mb-1">
                <span className="inline-block w-2 h-2 rounded-sm bg-[#c62828]" aria-hidden="true" />
                Channel Mapping — Sumbu X (Horizontal)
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
                className="w-full bg-white border border-[#f2c4c4] rounded-lg px-3 py-2 text-xs text-[#1e2926] focus:outline-none focus:border-[#c62828]"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.id} — {ch.channel} ({ch.samples.length} sample)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="map-y-channel" className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1f5c8a] mb-1">
                <span className="inline-block w-2 h-2 rounded-sm bg-[#1f5c8a]" aria-hidden="true" />
                Channel Mapping — Sumbu Y (Horizontal)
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
                className="w-full bg-white border border-[#b8d2e5] rounded-lg px-3 py-2 text-xs text-[#1e2926] focus:outline-none focus:border-[#1f5c8a]"
              >
                <option value="NONE">Diam / 0 mm (Mode Sumbu X Tunggal)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.id} — {ch.channel} ({ch.samples.length} sample)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#1f5e4b] bg-[#ebf3f0] border border-[#b8d0c7] rounded-lg px-3 py-2">
            <Info className="w-3.5 h-3.5 text-[#1f5e4b] shrink-0 mt-0.5" />
            <span>{mapping.recommendationNote}</span>
          </div>
        </div>
      )}

      {/* Unit Selection */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#eef2f0]">
        <div>
          <label htmlFor="unit-select" className="block text-xs font-medium text-[#52605c] mb-1.5">
            Satuan Input Sinyal
          </label>
          <select
            id="unit-select"
            value={signalParams.unit}
            onChange={(e) => setSignalParams((prev) => ({ ...prev, unit: e.target.value as 'counts' | 'ms' }))}
            className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-2 text-sm text-[#1e2926] focus:outline-none focus:border-[#1f5e4b]"
          >
            <option value="counts">Counts (Tanpa Kalibrasi)</option>
            <option value="ms">Kecepatan (m/s)</option>
          </select>
        </div>

        <div>
          <label htmlFor="sampling-rate-input" className="block text-xs font-medium text-[#52605c] mb-1.5">
            Sampling Rate (Hz)
          </label>
          <input
            id="sampling-rate-input"
            type="number"
            value={signalParams.samplingRate}
            onChange={(e) => setSignalParams((prev) => ({ ...prev, samplingRate: Number(e.target.value) || 100 }))}
            className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#1e2926] focus:outline-none focus:border-[#1f5e4b]"
            min={1}
            max={2000}
          />
        </div>

        <div className="flex items-end">
          <div className="w-full bg-[#eef2f0] border border-[#dce2e0] rounded-lg px-4 py-2 flex items-center justify-between text-xs text-[#52605c]">
            <span>Total Titik Data</span>
            <span className="font-semibold font-mono tabular-nums text-[#1f5e4b] flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" />
              {dataPointsCount} Sampel
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
