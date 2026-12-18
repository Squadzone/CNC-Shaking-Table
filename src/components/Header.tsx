import React from 'react';
import { Activity, Cpu, ShieldAlert } from 'lucide-react';

interface HeaderProps {
  isConnected?: boolean;
  safeLimit?: number;
}

export const Header: React.FC<HeaderProps> = ({ isConnected = false, safeLimit = 60 }) => {
  return (
    <header className="bg-slate-900/95 border-b border-slate-800 text-white px-3 py-2 sm:px-6 sm:py-3 sticky top-0 z-50 shadow-md backdrop-blur-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 sm:p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-400 shrink-0">
            <Activity className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-bold tracking-tight text-slate-100 flex items-center gap-1.5 sm:gap-2 truncate">
              <span className="truncate">MiniSEED to CNC GRBL</span>
              <span className="text-[10px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 shrink-0">
                GRBL 1.1
              </span>
            </h1>
            <p className="hidden sm:block text-[11px] text-slate-400 truncate">
              Konversi Sinyal Seismik MiniSEED (.mseed) Menjadi G-Code Meja Getar 2-Sumbu (X-Y)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-300 shrink-0">
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-slate-800/80 border border-slate-700/60 rounded-lg">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            <span>NEMA 23 / SFU1204</span>
          </div>
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-slate-800/80 border border-slate-700/60 rounded-lg">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span>±{safeLimit}mm</span>
          </div>
          <span
            className={`px-2 py-1 rounded-lg border text-[10px] sm:text-xs font-medium flex items-center gap-1.5 ${
              isConnected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isConnected ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="hidden xs:inline">{isConnected ? 'CNC Aktif' : 'Simulasi'}</span>
          </span>
        </div>
      </div>
    </header>
  );
};
