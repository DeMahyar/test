import React from 'react';
import { computeSpringDamperMetrics } from '../physics/ik';
import {
  DEFAULT_PHYSICS_CONFIG,
  PHYSICS_PRESETS,
  TRACKS,
  type OverlayOptions,
  type PhysicsConfig,
  type PresetId,
  type TrackId,
} from '../physics/types';

interface TuningPanelProps {
  config: PhysicsConfig;
  activePreset: PresetId | null;
  trackId: TrackId;
  overlays: OverlayOptions;
  onChangeConfig: (next: PhysicsConfig) => void;
  onSelectPreset: (presetId: PresetId) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onToggleOverlay: (key: keyof OverlayOptions) => void;
}

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  precision?: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  precision = 2,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2 text-xs">
      <label htmlFor={id} className="text-slate-300 font-medium">
        {label}
      </label>
      <span className="font-mono text-slate-100 tabular-nums">
        {value.toFixed(precision)}
        {unit ? <span className="ml-0.5 text-slate-400">{unit}</span> : null}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="eng-slider"
    />
  </div>
);

export const TuningPanel: React.FC<TuningPanelProps> = ({
  config,
  activePreset,
  trackId,
  overlays,
  onChangeConfig,
  onSelectPreset,
  onSelectTrack,
  onToggleOverlay,
}) => {
  const setField = <K extends keyof PhysicsConfig>(key: K, val: PhysicsConfig[K]) => {
    onChangeConfig({ ...config, [key]: val });
  };

  const frontMetrics = computeSpringDamperMetrics(14.5, config.frontForkFreq, config.frontForkDamping);
  const rearMetrics = computeSpringDamperMetrics(
    15.0,
    config.rearShockFreq * 2.85,
    config.rearShockDamping
  );

  const overlayButtons: Array<{ key: keyof OverlayOptions; label: string }> = [
    { key: 'showJoints', label: 'Joints' },
    { key: 'showForces', label: 'Forces' },
    { key: 'showCom', label: 'CoM' },
    { key: 'showIk', label: 'IK Bones' },
    { key: 'slowMotion', label: '0.25× Slow' },
  ];

  return (
    <div className="space-y-6 pb-8">
      {/* Track Selector */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Test Course</h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {TRACKS.find((t) => t.id === trackId)?.lengthM ?? 0} m
          </span>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {TRACKS.map((track) => {
            const selected = track.id === trackId;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track.id)}
                className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#152236] border-sky-400/70 text-slate-100'
                    : 'bg-[#0C131F] border-[#1B273A] text-slate-300 hover:border-[#2B3D58] hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{track.name}</span>
                  {selected && (
                    <span className="text-[11px] font-medium text-sky-400">Active</span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{track.subtitle}</p>
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[#1A2538]" />

      {/* Diagnostic Overlays */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-100">Viewport Diagnostics</h2>
        <div className="grid grid-cols-3 gap-1.5">
          {overlayButtons.map(({ key, label }) => {
            const active = overlays[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleOverlay(key)}
                className={`px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                    : 'bg-[#0C131F] border-[#1B273A] text-slate-400 hover:text-slate-200 hover:border-[#2A3B55]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[#1A2538]" />

      {/* Bike Geometry Presets */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Chassis Presets</h2>
          <button
            type="button"
            onClick={() => onChangeConfig({ ...DEFAULT_PHYSICS_CONFIG })}
            className="text-xs text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
          >
            Restore Defaults
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(PHYSICS_PRESETS) as PresetId[]).map((id) => {
            const preset = PHYSICS_PRESETS[id];
            const isSelected = activePreset === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectPreset(id)}
                className={`px-3 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#152236] border-sky-400/70 text-slate-100'
                    : 'bg-[#0C131F] border-[#1B273A] text-slate-300 hover:border-[#2A3B55]'
                }`}
              >
                <div className="text-xs font-semibold">{preset.label}</div>
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[#1A2538]" />

      {/* 1. Chassis & Center of Gravity */}
      <section className="space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-100">01. Main Frame &amp; Center of Gravity</h3>
        <SliderRow
          id="chassis-mass"
          label="Chassis Mass"
          value={config.chassisMass}
          min={45}
          max={120}
          step={1}
          unit=" kg"
          precision={0}
          onChange={(v) => setField('chassisMass', v)}
        />
        <SliderRow
          id="com-x"
          label="CoM Offset X (Fore / Aft)"
          value={config.comOffsetX}
          min={-0.2}
          max={0.22}
          step={0.01}
          unit=" m"
          precision={2}
          onChange={(v) => setField('comOffsetX', v)}
        />
        <SliderRow
          id="com-y"
          label="CoM Offset Y (Height)"
          value={config.comOffsetY}
          min={-0.25}
          max={0.12}
          step={0.01}
          unit=" m"
          precision={2}
          onChange={(v) => setField('comOffsetY', v)}
        />
      </section>

      <hr className="border-[#1A2538]" />

      {/* 2. Front Telescopic Fork */}
      <section className="space-y-3.5">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-slate-100">02. Front Telescopic Fork</h3>
          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
            k = {(frontMetrics.stiffnessK / 1000).toFixed(1)} kN/m · c = {frontMetrics.dampingC.toFixed(0)} N·s/m · {frontMetrics.regime}
          </p>
        </div>
        <SliderRow
          id="front-freq"
          label="Spring Frequency"
          value={config.frontForkFreq}
          min={2.2}
          max={8.0}
          step={0.1}
          unit=" Hz"
          precision={1}
          onChange={(v) => setField('frontForkFreq', v)}
        />
        <SliderRow
          id="front-damp"
          label="Damping Ratio (ζ)"
          value={config.frontForkDamping}
          min={0.15}
          max={1.2}
          step={0.01}
          unit=""
          precision={2}
          onChange={(v) => setField('frontForkDamping', v)}
        />
        <SliderRow
          id="front-travel"
          label="Fork Travel Limit"
          value={config.frontForkTravel}
          min={0.16}
          max={0.36}
          step={0.01}
          unit=" m"
          precision={2}
          onChange={(v) => setField('frontForkTravel', v)}
        />
        <SliderRow
          id="fork-rake"
          label="Steering Rake Angle"
          value={config.forkRakeDeg}
          min={22}
          max={32}
          step={1}
          unit="°"
          precision={0}
          onChange={(v) => setField('forkRakeDeg', v)}
        />
      </section>

      <hr className="border-[#1A2538]" />

      {/* 3. Rear Swingarm & Monoshock */}
      <section className="space-y-3.5">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-slate-100">03. Rear Swingarm &amp; Monoshock</h3>
          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
            Lever k = {(rearMetrics.stiffnessK / 1000).toFixed(1)} kN/m · 2.85:1 ratio · {rearMetrics.regime}
          </p>
        </div>
        <SliderRow
          id="rear-freq"
          label="Shock Wheel Frequency"
          value={config.rearShockFreq}
          min={2.4}
          max={8.0}
          step={0.1}
          unit=" Hz"
          precision={1}
          onChange={(v) => setField('rearShockFreq', v)}
        />
        <SliderRow
          id="rear-damp"
          label="Shock Damping (ζ)"
          value={config.rearShockDamping}
          min={0.15}
          max={1.2}
          step={0.01}
          unit=""
          precision={2}
          onChange={(v) => setField('rearShockDamping', v)}
        />
        <SliderRow
          id="swing-limit"
          label="Swingarm Arc Limit"
          value={config.rearSwingarmLimitDeg}
          min={18}
          max={34}
          step={1}
          unit="°"
          precision={0}
          onChange={(v) => setField('rearSwingarmLimitDeg', v)}
        />
      </section>

      <hr className="border-[#1A2538]" />

      {/* 4. Wheels & Traction */}
      <section className="space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-100">04. Tires &amp; Drive Motor</h3>
        <SliderRow
          id="wheel-friction"
          label="Tire Friction (μ)"
          value={config.wheelFriction}
          min={0.8}
          max={2.6}
          step={0.05}
          unit=""
          precision={2}
          onChange={(v) => setField('wheelFriction', v)}
        />
        <SliderRow
          id="motor-torque"
          label="Rear Motor Torque"
          value={config.rearMotorTorque}
          min={180}
          max={520}
          step={10}
          unit=" N·m"
          precision={0}
          onChange={(v) => setField('rearMotorTorque', v)}
        />
        <SliderRow
          id="max-wheel-speed"
          label="Top Wheel Speed"
          value={config.maxWheelSpeed}
          min={25}
          max={65}
          step={1}
          unit=" rad/s"
          precision={0}
          onChange={(v) => setField('maxWheelSpeed', v)}
        />
      </section>

      <hr className="border-[#1A2538]" />

      {/* 5. Rider Ragdoll & Weight Shift */}
      <section className="space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-100">05. Rider Seat Spring &amp; Balance</h3>
        <SliderRow
          id="rider-mass"
          label="Rider Total Mass"
          value={config.riderTotalMass}
          min={55}
          max={95}
          step={1}
          unit=" kg"
          precision={0}
          onChange={(v) => setField('riderTotalMass', v)}
        />
        <SliderRow
          id="seat-freq"
          label="Seat Spring Frequency"
          value={config.seatSpringFreq}
          min={2.0}
          max={7.0}
          step={0.1}
          unit=" Hz"
          precision={1}
          onChange={(v) => setField('seatSpringFreq', v)}
        />
        <SliderRow
          id="seat-damp"
          label="Seat Damping (ζ)"
          value={config.seatSpringDamping}
          min={0.2}
          max={1.0}
          step={0.01}
          unit=""
          precision={2}
          onChange={(v) => setField('seatSpringDamping', v)}
        />
        <SliderRow
          id="lean-torque"
          label="Weight-Shift Torque"
          value={config.leanTorque}
          min={90}
          max={260}
          step={5}
          unit=" N·m"
          precision={0}
          onChange={(v) => setField('leanTorque', v)}
        />
      </section>
    </div>
  );
};
