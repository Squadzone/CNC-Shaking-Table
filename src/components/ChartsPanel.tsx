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
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-8 text-center shadow-xl">
        <Activity className="w-10 h-10 text-slate-600 mx-auto mb-3 animate-spin" />
        <p className="text-slate-400 text-sm">Belum ada data sinyal untuk divisualisasikan. Silakan load simulasi atau upload file.</p>
      </div>
    );
  }

  // Downsample data for rendering charts smoothly (e.g. max 500 points)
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

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-400" />
            Visualisasi Grafik & Analisis Spektrum
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Frekuensi Dominan: Sumbu X = <span className="text-emerald-400 font-bold">{result.dominantFreqX} Hz</span> | Sumbu Y = <span className="text-blue-400 font-bold">{result.dominantFreqY} Hz</span>
          </p>
        </div>

        {/* Tab Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60">
          <button
            onClick={() => setActiveTab('displacement')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'displacement' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Posisi CNC (mm)
          </button>
          <button
            onClick={() => setActiveTab('raw')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'raw' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            Sinyal Mentah
          </button>
          <button
            onClick={() => setActiveTab('fft')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
              activeTab === 'fft' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Spektrum FFT
          </button>
        </div>
      </div>

      {/* Chart Containers */}
      <div className="h-80 w-full bg-slate-950/60 border border-slate-800/80 rounded-xl p-4">
        {activeTab === 'displacement' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="time" stroke="#64748b" fontSize={11} unit="s" />
              <YAxis stroke="#64748b" fontSize={11} domain={[-safeLimit * 1.2, safeLimit * 1.2]} unit="mm" />
              <Tooltip 
                contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', fontSize: '12px' }}
                formatter={(val: any) => [`${Number(val || 0).toFixed(2)} mm`]}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <ReferenceLine y={safeLimit} stroke="#ef4444" strokeDasharray="4 4" label={{ value: 'Batas +60mm', fill: '#ef4444', fontSize: 10 }} />
              <ReferenceLine y={-safeLimit} stroke="#ef4444" strokeDasharray="4 4" label={{ value: 'Batas -60mm', fill: '#ef4444', fontSize: 10 }} />
              <Line type="monotone" dataKey="dispX" name="Posisi Sumbu X (mm)" stroke="#10b981" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="dispY" name="Posisi Sumbu Y (mm)" stroke="#3b82f6" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}

        {activeTab === 'raw' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="time" stroke="#64748b" fontSize={11} unit="s" />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip 
                contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', fontSize: '12px' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Line type="monotone" dataKey="rawX" name="Sinyal Mentah X" stroke="#10b981" strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="rawY" name="Sinyal Mentah Y" stroke="#3b82f6" strokeWidth={1.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}

        {activeTab === 'fft' && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={fftData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="freq" stroke="#64748b" fontSize={11} unit="Hz" domain={[0, 20]} />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip 
                contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', fontSize: '12px' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Line type="monotone" dataKey="magX" name="Amplitudo FFT X" stroke="#10b981" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="magY" name="Amplitudo FFT Y" stroke="#3b82f6" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center">
          <p className="text-xs text-slate-400">Maks. Geser X</p>
          <p className="text-base font-bold text-emerald-400 mt-0.5">{result.maxDispX} mm</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center">
          <p className="text-xs text-slate-400">Maks. Geser Y</p>
          <p className="text-base font-bold text-blue-400 mt-0.5">{result.maxDispY} mm</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center">
          <p className="text-xs text-slate-400">Batas Aman</p>
          <p className="text-base font-bold text-slate-200 mt-0.5">±{safeLimit} mm</p>
        </div>
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-center">
          <p className="text-xs text-slate-400">Baris Clamped Feed</p>
          <p className={`text-base font-bold mt-0.5 ${result.clampedCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {result.clampedCount} baris
          </p>
        </div>
      </div>
    </div>
  );
};
