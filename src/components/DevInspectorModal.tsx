import React, { useState } from 'react';
import { X } from 'lucide-react';
import { CodeExportPanel } from './CodeExportPanel';
import { JointArchitecturePanel } from './JointArchitecturePanel';
import { TuningPanel } from './TuningPanel';
import type {
  JointId,
  OverlayOptions,
  PhysicsConfig,
  PresetId,
  TrackId,
} from '../physics/types';

interface DevInspectorModalProps {
  open: boolean;
  config: PhysicsConfig;
  activePreset: PresetId | null;
  trackId: TrackId;
  overlays: OverlayOptions;
  highlightedJoint: JointId | null;
  onClose: () => void;
  onChangeConfig: (next: PhysicsConfig) => void;
  onSelectPreset: (presetId: PresetId) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onToggleOverlay: (key: keyof OverlayOptions) => void;
  onHighlightJoint: (jointId: JointId | null) => void;
}

type DevTab = 'tune' | 'joints' | 'code';

/**
 * Collapsible Dev / Physics Inspector drawer-modal preserving TuningPanel,
 * JointArchitecturePanel, and CodeExportPanel, hidden by default and accessible
 * only from the Pause menu wrench icon or pressing F9.
 */
export const DevInspectorModal: React.FC<DevInspectorModalProps> = ({
  open,
  config,
  activePreset,
  trackId,
  overlays,
  highlightedJoint,
  onClose,
  onChangeConfig,
  onSelectPreset,
  onSelectTrack,
  onToggleOverlay,
  onHighlightJoint,
}) => {
  const [tab, setTab] = useState<DevTab>('tune');

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Developer Physics Inspector"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-[460px] bg-[#0F1724] border-l border-[#233249] flex flex-col shadow-2xl"
    >
      <div className="h-13 shrink-0 px-4 flex items-center justify-between gap-3 border-b border-[#1E2B3E] bg-[#0B121D]">
        <div className="flex items-center gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab('tune');
              onHighlightJoint(null);
            }}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'tune'
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Live Tuning
          </button>
          <button
            type="button"
            onClick={() => setTab('joints')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'joints'
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Joint Setup
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('code');
              onHighlightJoint(null);
            }}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'code'
                ? 'border-sky-400 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            C# &amp; GDScript
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Physics Inspector"
          className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-300 hover:text-white hover:bg-[#1B283C] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div
        className={`flex-1 min-h-0 px-5 pt-4 ${
          tab === 'code' ? 'flex flex-col overflow-hidden' : 'overflow-y-auto eng-scroll'
        }`}
      >
        {tab === 'tune' && (
          <TuningPanel
            config={config}
            activePreset={activePreset}
            trackId={trackId}
            overlays={overlays}
            onChangeConfig={onChangeConfig}
            onSelectPreset={onSelectPreset}
            onSelectTrack={onSelectTrack}
            onToggleOverlay={onToggleOverlay}
          />
        )}

        {tab === 'joints' && (
          <JointArchitecturePanel
            config={config}
            highlightedJoint={highlightedJoint}
            onHighlightJoint={onHighlightJoint}
          />
        )}

        {tab === 'code' && <CodeExportPanel config={config} />}
      </div>
    </div>
  );
};
