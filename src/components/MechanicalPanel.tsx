import React from 'react';
import { Settings, Shield, Sliders, Gauge, Zap } from 'lucide-react';
import { MechanicalParams, ProcessingResult, SignalParams } from '../types';
import { computeMechanicalKinematics } from '../utils/signalProcessing';

interface MechanicalPanelProps {
  mechParams: MechanicalParams;
  setMechParams: React.Dispatch<React.SetStateAction<MechanicalParams>>;
  signalParams: SignalParams;
  setSignalParams: React.Dispatch<React.SetStateAction<SignalParams>>;
  result?: ProcessingResult | null;
}

export const MechanicalPanel: React.FC<MechanicalPanelProps> = ({
  mechParams,
  setMechParams,
  signalParams,
  setSignalParams,
  result,
}) => {
  const kinematics = computeMechanicalKinematics(mechParams);

  const handleMicrostepChange = (ms: number) => {
    const newMaxFeed = ms === 4 ? 2400 : 1800;
    setMechParams(prev => ({
      ...prev,
      microstep: ms,
      maxFeedrate: ms === 4 ? Math.max(prev.maxFeedrate, newMaxFeed) : Math.min(prev.maxFeedrate, 1800),
    }));
  };

  const handleBeltPresetChange = (value: string) => {
    if (value === '1:1') {
      setMechParams(prev => ({ ...prev, motorBeltMotorT: 20, motorBeltScrewT: 20 }));
    } else {
      setMechParams(prev => ({ ...prev, motorBeltMotorT: 16, motorBeltScrewT: 40 }));
    }
  };

  const applyOptimalAntiStallPreset = () => {
    setMechParams(prev => ({
      ...prev,
      microstep: 4,
      maxFeedrate: 2400,
      maxSafeRpm: 850,
      acceleration: 250,
      junctionDeviation: 0.03,
      antiStallScale: true,
      optimizeBufferSegments: true,
    }));
  };

  const beltKey = mechParams.motorBeltMotorT === mechParams.motorBeltScrewT ? '1:1' : '2.5:1';
  const isStepRateHigh = (result?.peakStepRateKhz ?? 0) > 26;
  const isRpmHigh = (result?.peakMotorRpm ?? 0) > (mechParams.maxSafeRpm ?? 850) + 10;

  return (
    <div className="bg-white border border-[#dce2e0] rounded-xl p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#eef2f0]">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#1e2926] flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#1f5e4b]" />
            Parameter Mekanik, Anti-Stall & Batas Aman CNC
          </h2>
          <p className="text-xs text-[#52605c] mt-0.5">
            Atur transmisi SFU1204, proteksi RPM motor NEMA 23, dan tuning akselerasi GRBL 1.1.
          </p>
        </div>
        <button
          type="button"
          onClick={applyOptimalAntiStallPreset}
          className="py-2 px-3.5 bg-[#ebf3f0] hover:bg-[#dcebe5] border border-[#b8d0c7] text-[#1f5e4b] rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 self-start sm:self-auto cursor-pointer whitespace-nowrap shrink-0"
        >
          <Zap className="w-3.5 h-3.5 text-[#1f5e4b]" />
          Preset Anti-Stall Optimal (1/4 Microstep)
        </button>
      </div>

      {/* Live Kinematics & Stall Safety Strip */}
      <div className="mb-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
          <div className="text-[11px] text-[#52605c]">Resolusi Transmisi</div>
          <div className="text-sm font-mono tabular-nums font-semibold text-[#1e2926] mt-0.5">
            {kinematics.stepsPerMm.toFixed(0)} steps/mm
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#6c7a75] mt-0.5">
            {kinematics.mmPerMotorRev.toFixed(2)} mm/putaran motor
          </div>
        </div>

        <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3">
          <div className="text-[11px] text-[#52605c]">Batas Feedrate Efektif</div>
          <div className="text-sm font-mono tabular-nums font-semibold text-[#1f5e4b] mt-0.5">
            {Math.round(kinematics.effectiveMaxFeedrate)} mm/min
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#6c7a75] mt-0.5">
            Maks {mechParams.maxSafeRpm ?? 850} RPM aman motor
          </div>
        </div>

        <div className={`rounded-lg p-3 border ${isRpmHigh ? 'bg-[#fef8e6] border-[#f2d98c]' : 'bg-[#f6f8f7] border-[#dce2e0]'}`}>
          <div className="text-[11px] text-[#52605c]">Peak Motor RPM</div>
          <div className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${isRpmHigh ? 'text-[#a66804]' : 'text-[#1f5c8a]'}`}>
            {result ? `${result.peakMotorRpm} RPM` : '—'}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#6c7a75] mt-0.5">
            {result ? `${result.peakRequiredFeedrate} mm/min peak` : 'Menunggu data'}
          </div>
        </div>

        <div className={`rounded-lg p-3 border ${isStepRateHigh ? 'bg-[#fef8e6] border-[#f2d98c]' : 'bg-[#f6f8f7] border-[#dce2e0]'}`}>
          <div className="text-[11px] text-[#52605c]">Step Pulse Load (2-Axis)</div>
          <div className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${isStepRateHigh ? 'text-[#a66804]' : 'text-[#1f5e4b]'}`}>
            {result ? `${result.peakStepRateKhz} kHz` : '—'}
          </div>
          <div className="text-[10px] text-[#6c7a75] mt-0.5">
            {isStepRateHigh ? '▲ Mendekati batas 30 kHz Uno' : 'Aman (batas Uno ~30 kHz)'}
          </div>
        </div>
      </div>

      {/* Anti-Stall Mode Switches */}
      <div className="mb-5 grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-start gap-3 bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5 cursor-pointer hover:border-[#b8d0c7] transition-colors">
          <input
            type="checkbox"
            checked={mechParams.antiStallScale ?? true}
            onChange={(e) => setMechParams(prev => ({ ...prev, antiStallScale: e.target.checked }))}
            className="mt-0.5 h-4 w-4 accent-[#1f5e4b]"
          />
          <div className="text-xs">
            <div className="font-semibold text-[#1e2926] flex items-center gap-2">
              Auto-Scale Anti-Stall (Jaga Gelombang Asli)
              {result && result.velocityScaleApplied < 1 && (
                <span className="text-[#1f5e4b] font-mono text-[11px]">
                  · ×{result.velocityScaleApplied}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#52605c] mt-0.5 leading-relaxed">
              Menyesuaikan amplitudo X-Y secara seragam agar kecepatan puncak tidak melebihi batas RPM aman motor, tanpa mengubah bentuk gelombang dan frekuensi gempa.
            </p>
          </div>
        </label>

        <label className="flex items-start gap-3 bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-3.5 cursor-pointer hover:border-[#b8d0c7] transition-colors">
          <input
            type="checkbox"
            checked={mechParams.optimizeBufferSegments ?? true}
            onChange={(e) => setMechParams(prev => ({ ...prev, optimizeBufferSegments: e.target.checked }))}
            className="mt-0.5 h-4 w-4 accent-[#1f5e4b]"
          />
          <div className="text-xs">
            <div className="font-semibold text-[#1e2926]">Optimasi Buffer Planner GRBL</div>
            <p className="text-[11px] text-[#52605c] mt-0.5 leading-relaxed">
              Menggabungkan segmen mikro &lt; 0.015 mm dengan durasi waktu akurat agar planner GRBL tidak tersendat saat gerak bolak-balik cepat.
            </p>
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Table & Safety Limits */}
        <div className="bg-[#f6f8f7] border border-[#f2d98c] rounded-lg p-4">
          <h3 className="text-xs font-semibold text-[#a66804] mb-3 flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-[#d99200]" />
            Dimensi & Safety Limit
          </h3>
          <div className="space-y-3">
            <div>
              <label htmlFor="table-size-input" className="block text-xs text-[#52605c] mb-1">Ukuran Shake Table (mm)</label>
              <input
                id="table-size-input"
                type="number"
                value={mechParams.tableSize}
                onChange={(e) => setMechParams(prev => ({ ...prev, tableSize: Number(e.target.value) || 150 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm font-mono tabular-nums text-[#1e2926]"
              />
            </div>
            <div>
              <label htmlFor="safety-margin-input" className="block text-xs text-[#52605c] mb-1">Safety Margin (mm)</label>
              <input
                id="safety-margin-input"
                type="number"
                value={mechParams.safetyMargin}
                onChange={(e) => setMechParams(prev => ({ ...prev, safetyMargin: Number(e.target.value) || 15 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm font-mono tabular-nums text-[#1e2926]"
              />
              <p className="text-[11px] font-mono tabular-nums text-[#a66804] mt-1 font-medium">
                Safe Travel: ±{mechParams.tableSize / 2 - mechParams.safetyMargin} mm dari (0,0)
              </p>
            </div>
            <div>
              <label htmlFor="hp-cutoff-input" className="block text-xs text-[#52605c] mb-1">High-Pass Cutoff (Hz)</label>
              <input
                id="hp-cutoff-input"
                type="number"
                value={signalParams.highPassCutoff}
                onChange={(e) => setSignalParams(prev => ({ ...prev, highPassCutoff: Number(e.target.value) || 0.3 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm font-mono tabular-nums text-[#1e2926]"
                step={0.05}
                min={0.05}
                max={2.0}
              />
            </div>
          </div>
        </div>

        {/* Mechanical Specs */}
        <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-4">
          <h3 className="text-xs font-semibold text-[#1f5c8a] mb-3 flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-[#1f5c8a]" />
            Transmisi & Driver
          </h3>
          <div className="space-y-3">
            <div>
              <label htmlFor="ballscrew-pitch-input" className="block text-xs text-[#52605c] mb-1">Ballscrew Pitch (mm/putaran)</label>
              <input
                id="ballscrew-pitch-input"
                type="number"
                value={mechParams.ballscrewPitch}
                onChange={(e) => setMechParams(prev => ({ ...prev, ballscrewPitch: Number(e.target.value) || 4 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm font-mono tabular-nums text-[#1e2926]"
              />
            </div>
            <div>
              <label htmlFor="belt-ratio-select" className="block text-xs text-[#52605c] mb-1">Rasio Puli Belt (Motor : Ballscrew)</label>
              <select
                id="belt-ratio-select"
                value={beltKey}
                onChange={(e) => handleBeltPresetChange(e.target.value)}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm text-[#1e2926]"
              >
                <option value="2.5:1">16T : 40T (Rasio 2.5:1, Standar)</option>
                <option value="1:1">20T : 20T (Rasio 1:1, Torsi Cepat)</option>
              </select>
            </div>
            <div>
              <label htmlFor="microstep-select" className="block text-xs text-[#52605c] mb-1">Driver Microstep</label>
              <select
                id="microstep-select"
                value={mechParams.microstep}
                onChange={(e) => handleMicrostepChange(Number(e.target.value))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm text-[#1e2926]"
              >
                <option value={8}>1/8 Microstep ({Math.round((200 * 8 * kinematics.beltRatio) / mechParams.ballscrewPitch)} steps/mm)</option>
                <option value={4}>1/4 Microstep ({Math.round((200 * 4 * kinematics.beltRatio) / mechParams.ballscrewPitch)} steps/mm — Disarankan)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Feedrate, RPM Guard & GRBL Tuning */}
        <div className="bg-[#f6f8f7] border border-[#dce2e0] rounded-lg p-4">
          <h3 className="text-xs font-semibold text-[#1e2926] mb-3 flex items-center gap-1.5">
            <Gauge className="w-4 h-4 text-[#1f5e4b]" />
            Proteksi Stall & GRBL ($)
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="max-feedrate-input" className="block text-[11px] text-[#52605c] mb-1">Max Feed ($110/1)</label>
              <input
                id="max-feedrate-input"
                type="number"
                value={mechParams.maxFeedrate}
                onChange={(e) => setMechParams(prev => ({ ...prev, maxFeedrate: Number(e.target.value) || 1800 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums text-[#1e2926]"
                step={100}
                min={500}
                max={5000}
              />
            </div>
            <div>
              <label htmlFor="max-rpm-input" className="block text-[11px] text-[#52605c] mb-1">Batas RPM Aman</label>
              <input
                id="max-rpm-input"
                type="number"
                value={mechParams.maxSafeRpm ?? 850}
                onChange={(e) => setMechParams(prev => ({ ...prev, maxSafeRpm: Number(e.target.value) || 850 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums text-[#1e2926]"
                step={50}
                min={300}
                max={2000}
              />
            </div>
            <div>
              <label htmlFor="grbl-accel-input" className="block text-[11px] text-[#52605c] mb-1">Akselerasi ($120/1)</label>
              <input
                id="grbl-accel-input"
                type="number"
                value={mechParams.acceleration ?? 250}
                onChange={(e) => setMechParams(prev => ({ ...prev, acceleration: Number(e.target.value) || 250 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums text-[#1e2926]"
                step={25}
                min={50}
                max={1500}
              />
            </div>
            <div>
              <label htmlFor="grbl-jd-input" className="block text-[11px] text-[#52605c] mb-1">Junction ($11 mm)</label>
              <input
                id="grbl-jd-input"
                type="number"
                value={mechParams.junctionDeviation ?? 0.03}
                onChange={(e) => setMechParams(prev => ({ ...prev, junctionDeviation: Number(e.target.value) || 0.03 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums text-[#1e2926]"
                step={0.005}
                min={0.005}
                max={0.2}
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="manual-scale-input" className="block text-xs text-[#52605c] mb-1">Faktor Skala Manual (Opsional)</label>
              <input
                id="manual-scale-input"
                type="number"
                value={signalParams.manualScale}
                onChange={(e) => setSignalParams(prev => ({ ...prev, manualScale: Number(e.target.value) || 1.0 }))}
                className="w-full bg-white border border-[#c2cdc9] rounded-lg px-3 py-1.5 text-sm font-mono tabular-nums text-[#1e2926]"
                step={0.1}
                min={0.1}
                max={50}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
