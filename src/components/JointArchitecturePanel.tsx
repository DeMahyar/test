import React, { useMemo, useState } from 'react';
import { Crosshair } from 'lucide-react';
import {
  buildJointSpecs,
  buildRigidBodySpecs,
  type EngineTarget,
} from '../physics/jointSpecs';
import type { JointId, PhysicsConfig } from '../physics/types';

interface JointArchitecturePanelProps {
  config: PhysicsConfig;
  highlightedJoint: JointId | null;
  onHighlightJoint: (jointId: JointId | null) => void;
}

export const JointArchitecturePanel: React.FC<JointArchitecturePanelProps> = ({
  config,
  highlightedJoint,
  onHighlightJoint,
}) => {
  const [engine, setEngine] = useState<EngineTarget>('unity');

  const joints = useMemo(() => buildJointSpecs(config), [config]);
  const bodies = useMemo(() => buildRigidBodySpecs(config), [config]);

  const subsystems = [
    'Chassis & Front Fork',
    'Rear Swingarm & Drive',
    'Rider Ragdoll & IK',
  ] as const;

  const totalMass = (
    config.chassisMass +
    7.5 +
    9.0 +
    9.5 +
    11.5 +
    config.riderTotalMass
  ).toFixed(1);

  return (
    <div className="space-y-6 pb-8">
      {/* Target Engine Segmented Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Joint Configuration Matrix</h2>
          <div
            className="inline-flex items-center p-0.5 bg-[#0A101A] border border-[#1E2B3E] rounded-md"
            role="group"
            aria-label="Physics engine mapping"
          >
            <button
              type="button"
              onClick={() => setEngine('unity')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === 'unity'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Unity Box2D
            </button>
            <button
              type="button"
              onClick={() => setEngine('godot')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                engine === 'godot'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Godot 4 2D
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Select any joint below to inspect its live anchor on the motorcycle canvas. Parameter values
          update automatically from your sliders in Live Tuning.
        </p>
      </div>

      {/* Grouped Joint Specifications */}
      {subsystems.map((subsystem, idx) => {
        const items = joints.filter((j) => j.subsystem === subsystem);
        return (
          <section key={subsystem} className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-200">
              0{idx + 1}. {subsystem}
            </h3>

            <div className="space-y-2">
              {items.map((joint) => {
                const isSelected = highlightedJoint === joint.id;
                const componentName =
                  engine === 'unity' ? joint.unityComponent : joint.godotNode;

                return (
                  <button
                    key={joint.id}
                    type="button"
                    onClick={() => onHighlightJoint(isSelected ? null : joint.id)}
                    onMouseEnter={() => onHighlightJoint(joint.id)}
                    onMouseLeave={() => {
                      if (!isSelected) onHighlightJoint(null);
                    }}
                    className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#162336] border-amber-400/70'
                        : 'bg-[#0C131F] border-[#1B273A] hover:border-[#2C405D]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-100">{joint.name}</div>
                        <div className="text-[11px] font-mono text-sky-300 mt-0.5">
                          {componentName}
                        </div>
                      </div>
                      <Crosshair
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          isSelected ? 'text-amber-400' : 'text-slate-500'
                        }`}
                      />
                    </div>

                    <div className="mt-2 text-[11px] text-slate-400">
                      {joint.bodyA} <span aria-hidden="true">↔</span> {joint.bodyB}
                    </div>

                    <dl className="mt-2.5 pt-2 border-t border-[#182334] space-y-1">
                      {joint.keyParameters.map((param) => (
                        <div
                          key={param.label}
                          className="flex items-baseline justify-between gap-2 text-[11px]"
                        >
                          <dt className="text-slate-400">{param.label}</dt>
                          <dd className="font-mono text-slate-200 tabular-nums text-right">
                            {param.value}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
                      {joint.setupNote}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      <hr className="border-[#1A2538]" />

      {/* Rigid Body Mass Budget & Colliders */}
      <section className="space-y-2.5">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Rigid Body Mass Budget</h3>
          <span className="text-xs font-mono text-slate-300 tabular-nums">
            Total {totalMass} kg
          </span>
        </div>

        <div className="divide-y divide-[#182334] border border-[#1B273A] rounded-md bg-[#0C131F]">
          {bodies.map((body) => (
            <div key={body.name} className="p-2.5 space-y-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-mono font-medium text-slate-100">{body.name}</span>
                <span className="text-xs font-mono text-emerald-400 tabular-nums">
                  {body.massKg}
                </span>
              </div>
              <div className="text-[11px] text-slate-300">{body.role}</div>
              <div className="text-[11px] text-slate-400">{body.collider} · {body.notes}</div>
            </div>
          ))}
        </div>
      </section>

      <hr className="border-[#1A2538]" />

      {/* Critical Box2D Implementation Notes */}
      <section className="space-y-2 text-xs text-slate-300 leading-relaxed">
        <h3 className="text-sm font-semibold text-slate-100">Box2D Stability Checklist</h3>
        <p className="text-slate-400">
          <strong className="text-slate-200">1. Negative Collision Group:</strong> Assign all bike
          and rider fixtures to <code className="font-mono text-sky-300">groupIndex = -1</code>{' '}
          (or a dedicated Physics2D Layer with self-collision disabled) so tires, forks, swingarm,
          and legs never snag each other.
        </p>
        <p className="text-slate-400">
          <strong className="text-slate-200">2. Reduced Mass &amp; Leverage Ratio:</strong> Box2D{' '}
          <code className="font-mono text-sky-300">SpringJoint2D</code> computes stiffness on
          reduced mass <code className="font-mono text-slate-200">m_eff = (m1·m2)/(m1+m2)</code>.
          Multiply the rear monoshock frequency by the 2.15× swingarm leverage ratio so rear wheel
          travel matches front fork sag.
        </p>
        <p className="text-slate-400">
          <strong className="text-slate-200">3. Solver Iterations:</strong> Set Fixed Timestep to{' '}
          <code className="font-mono text-sky-300">0.0166s (60 Hz)</code> with at least{' '}
          <code className="font-mono text-slate-200">10–12 velocity</code> and{' '}
          <code className="font-mono text-slate-200">6–8 position</code> iterations to keep stiff
          monoshock linkages rock-solid on big-air landings.
        </p>
      </section>
    </div>
  );
};
