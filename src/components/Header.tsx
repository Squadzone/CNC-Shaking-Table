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
      <header className="bg-white border-b border-[#dce2e0] text-[#1e2926] px-3 py-2 sm:px-6 sm:py-3 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4 min-h-[34px] sm:min-h-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="p-1.5 sm:p-2 bg-[#ebf3f0] border border-[#b8d0c7] rounded-lg text-[#1f5e4b] shrink-0">
              <Activity className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-semibold tracking-tight text-[#1e2926] flex items-center gap-2 truncate">
                <span className="truncate">MiniSEED to CNC GRBL</span>
                <span className="text-[11px] font-normal text-[#52605c] hidden sm:inline shrink-0">
                  · GRBL 1.1
                </span>
              </h1>
              <p className="hidden sm:block text-[11px] text-[#52605c] truncate">
                Konversi Sinyal Seismik MiniSEED (.mseed) Menjadi G-Code Shake Table 2-Axis (X-Y)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 text-[11px] text-[#52605c] shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 font-mono tabular-nums">
              <Cpu className="w-3.5 h-3.5 text-[#1f5e4b]" />
              <span>NEMA 23 / SFU1204</span>
            </div>
            <div className="hidden md:flex items-center gap-1.5 font-mono tabular-nums text-[#a66804] bg-[#fef8e6] border border-[#f2d98c] px-2 py-1 rounded-md">
              <ShieldAlert className="w-3.5 h-3.5 text-[#d99200]" />
              <span>±{safeLimit}mm</span>
            </div>
            <button
              type="button"
              onClick={() => setIsDesignOpen(true)}
              aria-label="Design — Lihat referensi desain mekanik CNC shake table"
              className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-[#f2d98c] bg-[#fef8e6] hover:bg-[#fcf0c9] text-[#a66804] text-[11px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <AlertCircle className="w-3.5 h-3.5 text-[#d99200] shrink-0" />
              <span>Design</span>
            </button>
            <span
              className={`px-2 sm:px-2.5 py-1.5 rounded-lg border text-[11px] sm:text-xs font-medium flex items-center gap-1 whitespace-nowrap shrink-0 ${
                isConnected
                  ? 'bg-[#ebf3f0] text-[#1f5e4b] border-[#b8d0c7]'
                  : 'bg-[#f6f8f7] text-[#52605c] border-[#dce2e0]'
              }`}
            >
              <span className="sm:hidden">{isConnected ? '● CNC' : '○ Sim'}</span>
              <span className="hidden sm:inline">{isConnected ? '● CNC Aktif' : '○ Simulasi'}</span>
            </span>
          </div>
        </div>
      </header>

      {isDesignOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cnc-design-modal-title"
          className="fixed inset-0 z-[100] bg-[#1e2926]/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
          onClick={() => setIsDesignOpen(false)}
        >
          <div
            className="bg-white border border-[#c2cdc9] rounded-xl max-w-4xl w-full overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#dce2e0] bg-[#f6f8f7]">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-[#d99200] shrink-0" />
                <h2
                  id="cnc-design-modal-title"
                  className="text-sm sm:text-base font-semibold text-[#1e2926] truncate"
                >
                  Referensi Desain Mekanik Shake Table CNC 2-Axis
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsDesignOpen(false)}
                aria-label="Tutup preview design"
                className="p-1.5 rounded-lg bg-[#eef2f0] hover:bg-[#e4eae7] text-[#52605c] hover:text-[#1e2926] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 bg-white max-h-[80vh] overflow-y-auto space-y-4">
              <img
                src={DESIGN_IMAGE_SRC}
                alt="Referensi desain mekanik shake table CNC 2-axis dengan motor NEMA 23, direct jaw coupler, ballscrew, dan linear rail"
                className="w-full max-h-[42vh] object-contain rounded-lg border border-[#dce2e0] bg-[#f6f8f7]"
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <section className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5">
                  <h3 className="font-semibold text-[#1f5e4b] mb-1.5">1. Spesifikasi Utama Mesin</h3>
                  <ul className="space-y-1 text-[#52605c] list-disc list-inside leading-relaxed">
                    <li>2-axis horizontal (X-Y), <span className="text-[#1e2926] font-medium">direct drive</span> (tanpa belt).</li>
                    <li>Area kerja <span className="text-[#1e2926] font-medium">150 × 150 mm</span> (safe travel ±60 mm, margin 15 mm).</li>
                    <li>Ballscrew <span className="text-[#1e2926] font-medium">SFU1205</span> (pitch 5 mm/putaran).</li>
                    <li>GRBL 1.1: <span className="font-mono text-[#1e2926]">1/8</span> = 320 steps/mm (<span className="font-mono">$100/$101=320</span>), <span className="font-mono">1/16</span> = 640 steps/mm.</li>
                    <li>Feedrate aman: <span className="text-[#1e2926] font-medium">3000–4500 mm/min</span> (pada 1/8 microstep).</li>
                  </ul>
                </section>

                <section className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5">
                  <h3 className="font-semibold text-[#1f5c8a] mb-1.5">2. Daftar Komponen Mekanik</h3>
                  <ul className="space-y-1 text-[#52605c] list-disc list-inside leading-relaxed">
                    <li>Stepper <span className="text-[#1e2926] font-medium">NEMA 23 2.0 Nm</span> (2 pcs) + L-Shape Bracket (2 pcs).</li>
                    <li>Flexible Jaw / Spider Coupler (2 pcs, sesuai as motor & ballscrew).</li>
                    <li>Ballscrew <span className="text-[#1e2926] font-medium">SFU1205</span> + ball nut & end-machining BK10/BF10 (250–300 mm, 2 set).</li>
                    <li>Rumah ball nut <span className="text-[#1e2926] font-medium">DSG12H</span> (2 pcs), bearing <span className="text-[#1e2926] font-medium">BK10</span> (2 pcs) & <span className="text-[#1e2926] font-medium">BF10</span> (2 pcs).</li>
                    <li>Linear rail <span className="text-[#1e2926] font-medium">MGN15</span> (250–300 mm, 4 batang) + blok <span className="text-[#1e2926] font-medium">MGN15H</span> (4–8 pcs) + 4 kaki karet.</li>
                  </ul>
                </section>

                <section className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5">
                  <h3 className="font-semibold text-[#a66804] mb-1.5">3. Struktur Pelat Aluminium</h3>
                  <ul className="space-y-1 text-[#52605c] list-disc list-inside leading-relaxed">
                    <li>Base Plate: tebal <span className="text-[#1e2926] font-medium">10–12 mm</span> (±300 × 300 mm).</li>
                    <li>Y-Carriage Plate: tebal <span className="text-[#1e2926] font-medium">10 mm</span> (±280 × 160 mm).</li>
                    <li>Top Plate (Shake Table): tebal <span className="text-[#1e2926] font-medium">8–10 mm</span> (150 × 150 mm), tap M5/M6.</li>
                    <li>Spacer Strip (Riser): pelat bawah 4 rel MGN15 agar tinggi blok sejajar rumah nut DSG12H.</li>
                  </ul>
                </section>

                <section className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5">
                  <h3 className="font-semibold text-[#c62828] mb-1.5">4. Komponen Elektronik Pendukung</h3>
                  <ul className="space-y-1 text-[#52605c] list-disc list-inside leading-relaxed">
                    <li>Controller: Board <span className="text-[#1e2926] font-medium">GRBL 1.1</span> (Arduino Uno + CNC Shield V3).</li>
                    <li>External Driver: <span className="text-[#1e2926] font-medium">TB6600</span> atau <span className="text-[#1e2926] font-medium">DM542</span> (2 pcs).</li>
                    <li>Power Supply: Switching <span className="text-[#1e2926] font-medium">24V 10A</span> (atau 36V).</li>
                    <li>Control: Web App via <span className="text-[#1e2926] font-medium">Web Serial API</span> (Chrome Desktop / Android USB OTG).</li>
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
