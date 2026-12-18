import React, { useEffect, useState } from 'react';
import { Activity, AlertCircle, Cpu, ShieldAlert, X } from 'lucide-react';

interface HeaderProps {
  isConnected?: boolean;
  safeLimit?: number;
}

const DESIGN_IMAGE_SRC = '/assets/aistudio/1797600257984_d8a913a6.jpg';

export const Header: React.FC<HeaderProps> = ({ isConnected = false, safeLimit = 60 }) => {
  const [isDesignOpen, setIsDesignOpen] = useState(false);

  useEffect(() => {
    if (!isDesignOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDesignOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesignOpen]);

  return (
    <>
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

          <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] text-slate-300 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-slate-800/80 border border-slate-700/60 rounded-lg">
              <Cpu className="w-3.5 h-3.5 text-emerald-400" />
              <span>NEMA 23 / SFU1204</span>
            </div>
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-slate-800/80 border border-slate-700/60 rounded-lg">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              <span>±{safeLimit}mm</span>
            </div>
            <button
              type="button"
              onClick={() => setIsDesignOpen(true)}
              aria-label="Design — Lihat referensi desain mekanik CNC"
              className="px-2 sm:px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 active:bg-amber-500/30 text-amber-300 text-[10px] sm:text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Design</span>
            </button>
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

      {isDesignOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cnc-design-modal-title"
          className="fixed inset-0 z-[100] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setIsDesignOpen(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <h2
                  id="cnc-design-modal-title"
                  className="text-sm sm:text-base font-semibold text-slate-100 truncate"
                >
                  Referensi Desain Mekanik Meja Getar CNC 2-Sumbu
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsDesignOpen(false)}
                aria-label="Tutup pratinjau desain"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 sm:p-5 bg-slate-950/70 max-h-[80vh] overflow-y-auto space-y-4">
              <img
                src={DESIGN_IMAGE_SRC}
                alt="Referensi desain mekanik meja getar CNC 2-sumbu dengan motor NEMA 23, direct jaw coupler, ballscrew, dan rel linear"
                className="w-full max-h-[42vh] object-contain rounded-xl border border-slate-800 bg-slate-950"
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <section className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                  <h3 className="font-semibold text-emerald-400 mb-1.5">1. Spesifikasi Utama Mesin</h3>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside leading-relaxed">
                    <li>2-axis horizontal (X-Y), <span className="text-slate-100">direct drive</span> (tanpa belt).</li>
                    <li>Meja kerja <span className="text-slate-100">150 × 150 mm</span> (gerak aman ±60 mm, margin 15 mm).</li>
                    <li>Ballscrew <span className="text-slate-100">SFU1205</span> (pitch 5 mm/putaran).</li>
                    <li>GRBL 1.1: <span className="font-mono text-slate-200">1/8</span> = 320 steps/mm (<span className="font-mono">$100/$101=320</span>), <span className="font-mono">1/16</span> = 640 steps/mm.</li>
                    <li>Feedrate aman: <span className="text-slate-100">3000–4500 mm/menit</span> (pada 1/8 microstep).</li>
                  </ul>
                </section>

                <section className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                  <h3 className="font-semibold text-blue-400 mb-1.5">2. Daftar Komponen Mekanik</h3>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside leading-relaxed">
                    <li>Stepper <span className="text-slate-100">NEMA 23 2.0 Nm</span> (2 pcs) + Bracket L-Shape (2 pcs).</li>
                    <li>Flexible Jaw / Spider Coupler (2 pcs, sesuai as motor & ballscrew).</li>
                    <li>Ballscrew <span className="text-slate-100">SFU1205</span> + ball nut & end-machining BK10/BF10 (250–300 mm, 2 set).</li>
                    <li>Rumah ball nut <span className="text-slate-100">DSG12H</span> (2 pcs), bearing <span className="text-slate-100">BK10</span> (2 pcs) & <span className="text-slate-100">BF10</span> (2 pcs).</li>
                    <li>Rel linear <span className="text-slate-100">MGN15</span> (250–300 mm, 4 batang) + blok <span className="text-slate-100">MGN15H</span> (4–8 pcs) + 4 kaki karet.</li>
                  </ul>
                </section>

                <section className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                  <h3 className="font-semibold text-amber-400 mb-1.5">3. Struktur Pelat Aluminium</h3>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside leading-relaxed">
                    <li>Pelat Dasar (Base): tebal <span className="text-slate-100">10–12 mm</span> (±300 × 300 mm).</li>
                    <li>Pelat Tengah (Y-Carriage): tebal <span className="text-slate-100">10 mm</span> (±280 × 160 mm).</li>
                    <li>Pelat Atas (Meja Kerja): tebal <span className="text-slate-100">8–10 mm</span> (150 × 150 mm), tap M5/M6.</li>
                    <li>Spacer Strip (Riser): pelat bawah 4 rel MGN15 agar tinggi blok sejajar rumah nut DSG12H (ukur aktual dengan jangka sorong).</li>
                  </ul>
                </section>

                <section className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
                  <h3 className="font-semibold text-purple-400 mb-1.5">4. Komponen Elektronik Pendukung</h3>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside leading-relaxed">
                    <li>Controller: Board <span className="text-slate-100">GRBL 1.1</span> (Arduino Uno + CNC Shield V3).</li>
                    <li>Driver Eksternal: <span className="text-slate-100">TB6600</span> atau <span className="text-slate-100">DM542</span> (2 pcs).</li>
                    <li>Power Supply: Switching <span className="text-slate-100">24V 10A</span> (atau 36V).</li>
                    <li>Kontrol: Web App React/TypeScript via <span className="text-slate-100">Web Serial API</span> (Chrome USB / USB OTG) untuk MiniSEED ke G-Code.</li>
                  </ul>
                </section>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

