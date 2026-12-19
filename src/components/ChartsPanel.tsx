import React, { useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend, ReferenceLine } from 'recharts';
import { BarChart3, Activity, Waves } from 'lucide-react';
import { ProcessingResult } from '../types';

interface ChartsPanelProps {
  result: ProcessingResult | null;
  safeLimit: number;
}

export const ChartsPanel: React.FC<ChartsPanelProps> = ({ result, safeLimit }) => {
  const [activeTab, setActiveTab] = useState<'displacement' | 'raw' | 'fft'>('displacement');

  if (!result || result.time.length === 0) {
    return (
      <div className="bg-white border border-[#dce2e0] rounded-xl p-8 text-center">
        <Activity className="w-9 h-9 text-[#6c7a75] mx-auto mb-3 animate-spin" />
        <p className="text-[#52605c] text-sm">Belum ada data sinyal untuk divisualisasikan. Silakan load simulasi atau upload file.</p>
      </div>
    );
  }

  // Downsample data for rendering charts smoothly (e.g. max 400 points)
  const step = Math.max(1, Math.floor(result.time.length / 400));
  const chartData = [];
  for (let i = 0; i < result.time.length; i += step) {
    chartData.push({
      time: result.time[i],
      rawX: result.rawX[i],
      rawY: result.rawY[i],
      dispX: result.dispX[i],
      dispY: result.dispY[i],
    });
  }

  // FFT data
  const fftData = [];
  for (let i = 0; i < result.fftFreqs.length; i++) {
    fftData.push({
      freq: result.fftFreqs[i],
      magX: result.fftMagX[i],
      magY: result.fftMagY[i],
    });
  }

  const tooltipStyle = {
    backgroundColor: '#ffffff',
    borderColor: '#c2cdc9',
    color: '#1e2926',
    borderRadius: '0.5rem',
    fontSize: '12px',
    boxShadow: '0 2px 8px rgba(30, 41, 38, 0.08)',
  };

  return (
    <div className="bg-white border border-[#dce2e0] rounded-xl p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-5 pb-3 border-b border-[#eef2f0]">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#1f5e4b]" />
            Visualisasi Grafik & FFT Spectrum
          </h2>
          <p className="text-xs text-[#52605c] mt-0.5 font-mono tabular-nums">
            Dominant Freq · X: <span className="text-[#c62828] font-semibold">{result.dominantFreqX} Hz</span> · Y: <span className="text-[#1f5c8a] font-semibold">{result.dominantFreqY} Hz</span>
          </p>
        </div>

        {/* Tab Buttons */}
        <div className="flex flex-wrap items-center gap-1 bg-[#eef2f0] p-1 rounded-lg border border-[#dce2e0]">
          <button
            type="button"
            onClick={() => setActiveTab('displacement')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'displacement'
                ? 'bg-[#1f5e4b] text-white'
                : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/70'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Posisi CNC (mm)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('raw')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'raw'
                ? 'bg-[#1f5e4b] text-white'
                : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/70'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            Raw Waveform
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('fft')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'fft'
                ? 'bg-[#1f5e4b] text-white'
                : 'text-[#52605c] hover:text-[#1e2926] hover:bg-white/70'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            FFT Spectrum
          </button>
        </div>
      </div>

      {/* Chart Containers */}
      <div className="h-72 sm:h-80 lg:h-96 w-full bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3 sm:p-4">
        {activeTab === 'displacement' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d5ddd9" />
              <XAxis dataKey="time" stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} unit="s" />
              <YAxis stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} domain={[-safeLimit * 1.2, safeLimit * 1.2]} unit="mm" />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(val: any) => [`${Number(val || 0).toFixed(2)} mm`]}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: '#52605c' }} />
              <ReferenceLine
                y={safeLimit}
                stroke="#d99200"
                strokeDasharray="5 4"
                strokeWidth={1.5}
                label={{ value: `Safe Limit +${safeLimit}mm`, position: 'insideTopRight', fill: '#a66804', fontSize: 10 }}
              />
              <ReferenceLine
                y={-safeLimit}
                stroke="#d99200"
                strokeDasharray="5 4"
                strokeWidth={1.5}
                label={{ value: `Safe Limit -${safeLimit}mm`, position: 'insideBottomRight', fill: '#a66804', fontSize: 10 }}
              />
              <Line type="monotone" dataKey="dispX" name="Axis X (mm)" stroke="#c62828" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="dispY" name="Axis Y (mm)" stroke="#1f5c8a" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}

        {activeTab === 'raw' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d5ddd9" />
              <XAxis dataKey="time" stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} unit="s" />
              <YAxis stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: '#52605c' }} />
              <Line type="monotone" dataKey="rawX" name="Raw Waveform X" stroke="#c62828" strokeWidth={1.6} dot={false} />
              <Line type="monotone" dataKey="rawY" name="Raw Waveform Y" stroke="#1f5c8a" strokeWidth={1.6} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}

        {activeTab === 'fft' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={fftData} margin={{ top: 10, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d5ddd9" />
              <XAxis dataKey="freq" stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} unit="Hz" domain={[0, 20]} />
              <YAxis stroke="#6c7a75" tick={{ fill: '#52605c', fontSize: 11 }} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: '#52605c' }} />
              <Line type="monotone" dataKey="magX" name="FFT Amplitude X" stroke="#c62828" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="magY" name="FFT Amplitude Y" stroke="#1f5c8a" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        <div className="bg-[#fdeeee]/60 border border-[#f2c4c4] rounded-lg p-3 text-center">
          <p className="text-xs text-[#52605c]">Peak Disp. X</p>
          <p className="text-base font-mono tabular-nums font-semibold text-[#c62828] mt-0.5">{result.maxDispX} mm</p>
        </div>
        <div className="bg-[#eaf2f8]/60 border border-[#b8d2e5] rounded-lg p-3 text-center">
          <p className="text-xs text-[#52605c]">Peak Disp. Y</p>
          <p className="text-base font-mono tabular-nums font-semibold text-[#1f5c8a] mt-0.5">{result.maxDispY} mm</p>
        </div>
        <div className="bg-[#fef8e6] border border-[#f2d98c] rounded-lg p-3 text-center">
          <p className="text-xs text-[#52605c]">Safe Limit</p>
          <p className="text-base font-mono tabular-nums font-semibold text-[#a66804] mt-0.5">±{safeLimit} mm</p>
        </div>
        <div className={`rounded-lg p-3 text-center border ${result.clampedCount > 0 ? 'bg-[#fef8e6] border-[#f2d98c]' : 'bg-[#f6f8f7] border-[#dce2e0]'}`}>
          <p className="text-xs text-[#52605c]">Clamped Feedrate</p>
          <p className={`text-base font-mono tabular-nums font-semibold mt-0.5 ${result.clampedCount > 0 ? 'text-[#a66804]' : 'text-[#1f5e4b]'}`}>
            {result.clampedCount} baris
          </p>
        </div>
      </div>
    </div>
  );
};
