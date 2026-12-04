import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Bike, Eye, GitBranch, Compass, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  RAD_TO_DEG,
  clampJointAngle,
  resolveAttachments,
  solveForwardKinematics,
  type BoneId,
  type RigConfigDefinition,
  type RigPoseState,
  type SkeletonDefinition,
} from '../rig/jamshidRigController';
import {
  canvasToWorld,
  pickBoneAtWorldPoint,
  renderJamshidRigCanvas,
  type RigViewportTransform,
} from '../rig/rigCanvasRenderer';

interface RigPreviewCanvasProps {
  skeleton: SkeletonDefinition;
  config: RigConfigDefinition;
  pose: RigPoseState;
  images: Map<string, HTMLImageElement>;
  imagesReadyCount: number;
  selectedBoneId: BoneId;
  zOrderOverrides: Record<string, number>;
  hiddenSlots: Set<string>;
  activePoseLabel: string;
  showMotorcycleGuide: boolean;
  onToggleMotorcycleGuide: () => void;
  onSelectBone: (boneId: BoneId) => void;
  onUpdateBoneAngle: (boneId: BoneId, angleDeg: number) => void;
  onResetPose: () => void;
}

export function RigPreviewCanvas({
  skeleton,
  config,
  pose,
  images,
  imagesReadyCount,
  selectedBoneId,
  zOrderOverrides,
  hiddenSlots,
  activePoseLabel,
  showMotorcycleGuide,
  onToggleMotorcycleGuide,
  onSelectBone,
  onUpdateBoneAngle,
  onResetPose,
}: RigPreviewCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<RigViewportTransform>({ originX: 300, originY: 600, scale: 0.65 });
  const dragStateRef = useRef<{
    boneId: BoneId;
    startPointerAngleDeg: number;
    startBoneLocalAngle: number;
  } | null>(null);

  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showAngleLimits, setShowAngleLimits] = useState(true);
  const [xrayMode, setXrayMode] = useState(false);
  const [zoom, setZoom] = useState(95);
  const [hoveredBoneId, setHoveredBoneId] = useState<BoneId | null>(null);
  const [size, setSize] = useState({ width: 640, height: 680 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(400, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const worldBones = solveForwardKinematics(skeleton, pose);
    const resolvedAttachments = resolveAttachments(
      config,
      worldBones,
      zOrderOverrides,
      hiddenSlots
    );

    viewportRef.current = renderJamshidRigCanvas(
      ctx,
      size.width,
      size.height,
      skeleton,
      worldBones,
      resolvedAttachments,
      images,
      {
        showSkeleton,
        showAngleLimits,
        xrayMode,
        showMotorcycleGuide,
        selectedBoneId,
        hoveredBoneId,
        zoom,
      }
    );

    ctx.restore();
  }, [
    skeleton,
    config,
    pose,
    images,
    imagesReadyCount,
    selectedBoneId,
    hoveredBoneId,
    zOrderOverrides,
    hiddenSlots,
    showSkeleton,
    showAngleLimits,
    xrayMode,
    showMotorcycleGuide,
    zoom,
    size,
  ]);

  const getPointerWorld = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return canvasToWorld(e.clientX - rect.left, e.clientY - rect.top, viewportRef.current);
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const worldPt = getPointerWorld(e);
    const worldBones = solveForwardKinematics(skeleton, pose);
    const picked = pickBoneAtWorldPoint(worldPt, worldBones, 32 / Math.max(viewportRef.current.scale, 0.4));
    if (!picked) return;

    onSelectBone(picked);
    const boneTr = worldBones.get(picked);
    if (!boneTr) return;

    const startPointerAngleDeg =
      Math.atan2(worldPt.y - boneTr.worldPos.y, worldPt.x - boneTr.worldPos.x) * RAD_TO_DEG;

    dragStateRef.current = {
      boneId: picked,
      startPointerAngleDeg,
      startBoneLocalAngle: pose.angles[picked] ?? 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const worldPt = getPointerWorld(e);
    const worldBones = solveForwardKinematics(skeleton, pose);

    if (dragStateRef.current) {
      const { boneId, startPointerAngleDeg, startBoneLocalAngle } = dragStateRef.current;
      const boneTr = worldBones.get(boneId);
      const boneDef = skeleton.bones.find((b) => b.id === boneId);
      if (!boneTr || !boneDef) return;

      const curPointerAngleDeg =
        Math.atan2(worldPt.y - boneTr.worldPos.y, worldPt.x - boneTr.worldPos.x) * RAD_TO_DEG;
      let delta = curPointerAngleDeg - startPointerAngleDeg;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;

      const nextAngle = Math.round(clampJointAngle(startBoneLocalAngle + delta, boneDef.angleLimits));
      onUpdateBoneAngle(boneId, nextAngle);
      return;
    }

    const hovered = pickBoneAtWorldPoint(worldPt, worldBones, 30 / Math.max(viewportRef.current.scale, 0.4));
    setHoveredBoneId(hovered);
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const selectedBone = skeleton.bones.find((b) => b.id === selectedBoneId);

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-[#0b1018]">
      {/* Viewport Toolbar */}
      <div className="px-4 py-2.5 border-b border-slate-800 bg-[#111722] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-white truncate">{activePoseLabel}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap" dir="ltr">
            {imagesReadyCount}/19 PNGs · 17 Bones
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowSkeleton((v) => !v)}
            aria-pressed={showSkeleton}
            className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showSkeleton
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>نمایش اسکلت</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAngleLimits((v) => !v)}
            aria-pressed={showAngleLimits}
            className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showAngleLimits
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>محدوده زاویه</span>
          </button>

          <button
            type="button"
            onClick={onToggleMotorcycleGuide}
            aria-pressed={showMotorcycleGuide}
            className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showMotorcycleGuide
                ? 'border-red-500/60 bg-red-500/15 text-red-200'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bike className="w-3.5 h-3.5" />
            <span>راهنمای موتور</span>
          </button>

          <button
            type="button"
            onClick={() => setXrayMode((v) => !v)}
            aria-pressed={xrayMode}
            className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              xrayMode
                ? 'border-sky-500/50 bg-sky-500/10 text-sky-300'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>هم‌پوشانی X-Ray</span>
          </button>

          <button
            type="button"
            onClick={onResetPose}
            className="px-2.5 py-1 text-xs rounded-md border border-slate-700 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-500 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی</span>
          </button>
        </div>
      </div>

      {/* Interactive Canvas Stage */}
      <div
        ref={containerRef}
        data-testid="rig-preview-stage"
        data-active-pose={activePoseLabel}
        data-selected-bone={selectedBoneId}
        className="relative flex-1 min-h-[520px] overflow-hidden select-none"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            if (!dragStateRef.current) setHoveredBoneId(null);
          }}
          style={{ width: `${size.width}px`, height: `${size.height}px` }}
          className={`block ${hoveredBoneId ? 'cursor-grab' : 'cursor-default'}`}
        />

        {/* Selected Bone HUD Callout */}
        {selectedBone && (
          <div className="pointer-events-none absolute top-3 right-3 bg-[#111722]/90 border border-slate-800 rounded-md px-3 py-2 text-xs space-y-0.5">
            <div className="text-slate-400">مفصل انتخاب‌شده (کلیک و درگ روی مفاصل):</div>
            <div className="flex items-center gap-2 text-slate-100 font-medium">
              <span>{selectedBone.name_fa}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono text-amber-300" dir="ltr">
                {Math.round(pose.angles[selectedBone.id] ?? 0)}°
              </span>
              <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                [{selectedBone.angleLimits.min}°..{selectedBone.angleLimits.max}°]
              </span>
            </div>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-[#111722]/90 border border-slate-700/80 rounded-md px-1.5 py-1">
          <button
            type="button"
            aria-label="کاهش بزرگنمایی صحنه ریگ"
            onClick={() => setZoom((z) => Math.max(60, z - 10))}
            className="p-1 text-slate-300 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] text-slate-300 px-1 min-w-[38px] text-center">
            {zoom}%
          </span>
          <button
            type="button"
            aria-label="افزایش بزرگنمایی صحنه ریگ"
            onClick={() => setZoom((z) => Math.min(145, z + 10))}
            className="p-1 text-slate-300 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Ground Reference Caption */}
        <div className="pointer-events-none absolute bottom-3 right-3 text-[11px] text-slate-400 bg-[#111722]/85 border border-slate-800 rounded-md px-2.5 py-1 font-mono" dir="ltr">
          Ground Y=0 · Root ({Math.round(pose.rootOffset.x)}, {Math.round(pose.rootOffset.y)})
        </div>
      </div>
    </div>
  );
}
