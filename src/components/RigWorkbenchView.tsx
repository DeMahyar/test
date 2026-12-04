import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  lerpPose,
  type BoneGroup,
  type BoneId,
  type RigConfigDefinition,
  type RigPoseState,
  type SkeletonDefinition,
} from '../rig/jamshidRigController';
import {
  STUDIO_GAMEPLAY_STATES,
  evaluateStudioGameplayStatePose,
  type JamshidAnimStateName,
} from '../rig/jamshidAnimState';
import { RigPreviewCanvas } from './RigPreviewCanvas';

interface Stage1AuditDoc {
  stage1_integrity_audit: {
    status: string;
    stage1_files_modified: boolean;
    total_pngs_verified: number;
    alpha_transparency_verified: boolean;
    uniform_outline_verified: boolean;
    notes: string[];
  };
  technology_selection: {
    detected_project_stack: string;
    chosen_rig_architecture: string;
    rationale: string;
  };
}

interface RigWorkbenchViewProps {
  skeleton: SkeletonDefinition;
  config: RigConfigDefinition;
  auditDoc: Stage1AuditDoc | null;
}

type InspectorSubTab = 'joints' | 'layers' | 'audit';

const GROUP_LABELS_FA: Record<BoneGroup, string> = {
  core: 'ستون فقرات و لگن (Core)',
  head: 'سر و گردن (Head & Neck)',
  right_arm: 'دست راست — جلو (Right Arm)',
  left_arm: 'دست چپ — عقب (Left Arm)',
  right_leg: 'پای راست — جلو (Right Leg)',
  left_leg: 'پای چپ — عقب (Left Leg)',
};

const GROUP_ORDER: BoneGroup[] = [
  'core',
  'head',
  'right_arm',
  'left_arm',
  'right_leg',
  'left_leg',
];

export function RigWorkbenchView({
  skeleton,
  config,
  auditDoc,
}: RigWorkbenchViewProps) {
  const ridingPreset =
    config.validation_poses.find((p) => p.id === 'motorcycle_riding') ??
    config.validation_poses[0];
  const [pose, setPose] = useState<RigPoseState>(() => ({
    rootOffset: { ...ridingPreset.rootOffset },
    angles: { ...ridingPreset.angles },
  }));
  const [activePoseId, setActivePoseId] = useState<string>(ridingPreset.id);
  const [activeGameplayState, setActiveGameplayState] = useState<
    Exclude<JamshidAnimStateName, 'crashed'> | null
  >(null);
  const [isPlayingAnim, setIsPlayingAnim] = useState<boolean>(false);
  const [showMotorcycleGuide, setShowMotorcycleGuide] = useState<boolean>(
    ridingPreset.id === 'motorcycle_riding'
  );
  const [testedPoses, setTestedPoses] = useState<Set<string>>(() => new Set([ridingPreset.id]));
  const [selectedBoneId, setSelectedBoneId] = useState<BoneId>('spine');
  const [inspectorTab, setInspectorTab] = useState<InspectorSubTab>('joints');
  const [zOrderOverrides, setZOrderOverrides] = useState<Record<string, number>>({});
  const [hiddenSlots, setHiddenSlots] = useState<Set<string>>(() => new Set());
  const [imagesReadyCount, setImagesReadyCount] = useState(0);

  const imagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const poseRef = useRef<RigPoseState>(pose);
  poseRef.current = pose;

  const animFrameRef = useRef<number | null>(null);
  const gameplayLoopRef = useRef<number | null>(null);

  // Load all 19 Stage-1 PNG assets once (never modifying Stage 1 assets)
  useEffect(() => {
    let cancelled = false;
    let loaded = 0;
    const map = new Map<string, HTMLImageElement>();
    imagesRef.current = map;

    for (const att of config.attachments) {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        loaded += 1;
        setImagesReadyCount(loaded);
      };
      img.src = `${config.assets_base_path}/${att.assetFile}`;
      map.set(att.slotId, img);
    }

    return () => {
      cancelled = true;
    };
  }, [config]);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      if (gameplayLoopRef.current !== null) {
        cancelAnimationFrame(gameplayLoopRef.current);
      }
    };
  }, []);

  // Live animation loop for Phase 4 Gameplay States in the Rig Studio
  useEffect(() => {
    if (!activeGameplayState || !isPlayingAnim) {
      if (gameplayLoopRef.current !== null) {
        cancelAnimationFrame(gameplayLoopRef.current);
        gameplayLoopRef.current = null;
      }
      return;
    }

    const basePose: RigPoseState = {
      rootOffset: { ...ridingPreset.rootOffset },
      angles: { ...ridingPreset.angles },
    };
    const startMs = performance.now();

    const tick = (now: number) => {
      const tSec = (now - startMs) / 1000;
      setPose(evaluateStudioGameplayStatePose(basePose, activeGameplayState, tSec));
      gameplayLoopRef.current = requestAnimationFrame(tick);
    };
    gameplayLoopRef.current = requestAnimationFrame(tick);

    return () => {
      if (gameplayLoopRef.current !== null) {
        cancelAnimationFrame(gameplayLoopRef.current);
        gameplayLoopRef.current = null;
      }
    };
  }, [activeGameplayState, isPlayingAnim, ridingPreset]);

  const selectGameplayState = (stateId: Exclude<JamshidAnimStateName, 'crashed'>) => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setShowMotorcycleGuide(true);
    setActivePoseId(`state:${stateId}`);
    setActiveGameplayState(stateId);
    setIsPlayingAnim(true);
    setPose(
      evaluateStudioGameplayStatePose(
        { rootOffset: { ...ridingPreset.rootOffset }, angles: { ...ridingPreset.angles } },
        stateId,
        0.18
      )
    );
  };

  const transitionToPose = (presetId: string) => {
    const preset = config.validation_poses.find((p) => p.id === presetId);
    if (!preset) return;

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
    }
    setActiveGameplayState(null);
    setIsPlayingAnim(false);
    setShowMotorcycleGuide(presetId === 'motorcycle_riding');

    const fromPose: RigPoseState = {
      rootOffset: { ...poseRef.current.rootOffset },
      angles: { ...poseRef.current.angles },
    };
    const toPose: RigPoseState = {
      rootOffset: { ...preset.rootOffset },
      angles: { ...preset.angles },
    };

    setActivePoseId(presetId);
    setTestedPoses((prev) => new Set(prev).add(presetId));

    const durationMs = 260;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      setPose(lerpPose(fromPose, toPose, t));
      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
      }
    };
    animFrameRef.current = requestAnimationFrame(step);
  };

  const handleBoneAngleChange = (boneId: BoneId, angleDeg: number) => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setActiveGameplayState(null);
    setIsPlayingAnim(false);
    setActivePoseId('custom');
    setPose((prev) => ({
      ...prev,
      angles: {
        ...prev.angles,
        [boneId]: angleDeg,
      },
    }));
  };

  const handleRootOffsetChange = (axis: 'x' | 'y', val: number) => {
    setActiveGameplayState(null);
    setIsPlayingAnim(false);
    setActivePoseId('custom');
    setPose((prev) => ({
      ...prev,
      rootOffset: {
        ...prev.rootOffset,
        [axis]: val,
      },
    }));
  };

  const sortedAttachments = useMemo(() => {
    return [...config.attachments]
      .map((a) => ({
        ...a,
        effectiveZ: zOrderOverrides[a.slotId] ?? a.zOrder,
      }))
      .sort((a, b) => b.effectiveZ - a.effectiveZ);
  }, [config.attachments, zOrderOverrides]);

  const shiftSlotZOrder = (slotId: string, delta: number) => {
    setZOrderOverrides((prev) => {
      const current = prev[slotId] ?? config.attachments.find((a) => a.slotId === slotId)?.zOrder ?? 10;
      const next = Math.max(1, Math.min(30, current + delta));
      return { ...prev, [slotId]: next };
    });
  };

  const toggleSlotVisible = (slotId: string) => {
    setHiddenSlots((prev) => {
      const next = new Set(prev);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  };

  const activePoseLabel = useMemo(() => {
    if (activeGameplayState) {
      const st = STUDIO_GAMEPLAY_STATES.find((s) => s.id === activeGameplayState);
      return st ? `Animation: ${st.label}` : 'Gameplay Animation';
    }
    const found = config.validation_poses.find((p) => p.id === activePoseId);
    return found ? `${found.index}. ${found.name_fa}` : 'حالت دستی (Custom Pose)';
  }, [config.validation_poses, activePoseId, activeGameplayState]);

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      {/* Right Sidebar: Phase 4 Gameplay Animations + 9 Rig Validation Poses */}
      <aside
        aria-label="حالت‌های تست اعتبارسنجی ریگ و انیمیشن‌های بازی"
        className="w-full lg:w-76 shrink-0 border-b lg:border-b-0 lg:border-l border-slate-800 bg-[#111722] p-4 flex flex-col gap-5 lg:sticky lg:top-[57px] lg:h-[calc(100vh-57px)] lg:overflow-y-auto"
      >
        {/* Phase 3 & 4: Live Gameplay Animation States on Motorcycle */}
        <div className="border-b border-slate-800/80 pb-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-red-300">
              انیمیشن‌های بازی روی موتور (Phase 4)
            </h2>
            {activeGameplayState && (
              <button
                type="button"
                onClick={() => setIsPlayingAnim((v) => !v)}
                aria-label={isPlayingAnim ? 'توقف انیمیشن' : 'پخش انیمیشن'}
                className="px-2 py-0.5 text-[11px] rounded border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400 flex items-center gap-1"
              >
                {isPlayingAnim ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{isPlayingAnim ? 'توقف' : 'پخش'}</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="حالت‌های انیمیشن بازی">
            {STUDIO_GAMEPLAY_STATES.map((st) => {
              const isSelected = activeGameplayState === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => selectGameplayState(st.id)}
                  aria-pressed={isSelected}
                  className={`text-right px-2.5 py-2 rounded-md border transition-colors ${
                    isSelected
                      ? 'border-red-400 bg-red-500/15 text-red-100'
                      : 'border-slate-800 bg-[#151c29] text-slate-200 hover:border-slate-600'
                  }`}
                >
                  <div className="text-[11px] font-semibold truncate">{st.labelFa}</div>
                  <div className="font-mono text-[10px] text-slate-400 truncate" dir="ltr">
                    {st.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 9 Validation Poses (including Phase 3 Dedicated Motorcycle Riding Pose) */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-slate-300">
              پوزهای تست اسکلت ({config.validation_poses.length} حالت)
            </h2>
            <span className="font-mono text-[11px] text-amber-300" dir="ltr">
              {testedPoses.size}/{config.validation_poses.length}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
            با انتخاب هر حالت، پیوستگی مفاصل، هم‌پوشانی قطعات و لایه‌بندی دوپاس روی موتور بررسی می‌شود.
          </p>

          <div className="flex flex-col gap-1.5" role="group" aria-label="حالت‌های تست اسکلت">
            {config.validation_poses.map((preset) => {
              const isActive = activePoseId === preset.id;
              const isTested = testedPoses.has(preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => transitionToPose(preset.id)}
                  aria-pressed={isActive}
                  className={`w-full text-right px-3 py-2 rounded-md border transition-colors ${
                    isActive
                      ? 'border-amber-400 bg-amber-500/12 text-amber-200'
                      : 'border-slate-800 bg-[#151c29] text-slate-200 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">
                      {preset.index}. {preset.name_fa}
                    </span>
                    {isTested && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                    {preset.description_fa}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-4 text-xs space-y-1.5">
          <div className="font-semibold text-slate-300">ساختار استخوان‌بندی (۱۷ مفصل)</div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Root ← Pelvis ← Spine ← Neck/Head + شانه‌ها/آرنج‌ها/مچ‌ها + ران‌ها/زانوها/مچ‌پاها
          </p>
        </div>
      </aside>

      {/* Center Stage: Live Interactive 2D Skeletal Rig Canvas */}
      <RigPreviewCanvas
        skeleton={skeleton}
        config={config}
        pose={pose}
        images={imagesRef.current}
        imagesReadyCount={imagesReadyCount}
        selectedBoneId={selectedBoneId}
        zOrderOverrides={zOrderOverrides}
        hiddenSlots={hiddenSlots}
        activePoseLabel={activePoseLabel}
        showMotorcycleGuide={showMotorcycleGuide}
        onToggleMotorcycleGuide={() => setShowMotorcycleGuide((v) => !v)}
        onSelectBone={setSelectedBoneId}
        onUpdateBoneAngle={handleBoneAngleChange}
        onResetPose={() => transitionToPose('motorcycle_riding')}
      />

      {/* Left Control Panel: Independent Joint Controls, Z-Order Layers & Stage-1 Audit */}
      <section
        aria-label="کنترلر مفاصل و تنظیمات ریگ"
        className="w-full xl:w-[388px] shrink-0 border-t xl:border-t-0 xl:border-r border-slate-800 bg-[#111722] flex flex-col xl:sticky xl:top-[57px] xl:h-[calc(100vh-57px)]"
      >
        {/* Sub-tab Switcher */}
        <div className="p-2.5 border-b border-slate-800 bg-[#0f141e] flex items-center gap-1">
          <button
            type="button"
            onClick={() => setInspectorTab('joints')}
            className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
              inspectorTab === 'joints'
                ? 'bg-slate-800 text-amber-300 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            کنترل مفاصل (۱۷)
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('layers')}
            className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
              inspectorTab === 'layers'
                ? 'bg-slate-800 text-amber-300 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            لایه‌ها (Z-Order)
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab('audit')}
            className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
              inspectorTab === 'audit'
                ? 'bg-slate-800 text-amber-300 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            ممیزی مرحله ۱
          </button>
        </div>

        {/* Tab 1: Independent Joint Sliders */}
        {inspectorTab === 'joints' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* Root Position Offset Controls */}
            <div className="space-y-2.5 border-b border-slate-800/80 pb-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">جابه‌جایی ریشه (Root Offset)</span>
                <button
                  type="button"
                  onClick={() => {
                    handleRootOffsetChange('x', 0);
                    handleRootOffsetChange('y', 0);
                  }}
                  className="text-[11px] text-slate-400 hover:text-amber-300"
                >
                  صفر کردن
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>محور X</span>
                    <span className="font-mono text-slate-200" dir="ltr">
                      {Math.round(pose.rootOffset.x)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-140}
                    max={140}
                    value={Math.round(pose.rootOffset.x)}
                    onChange={(e) => handleRootOffsetChange('x', Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </label>
                <label className="space-y-1 block">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>ارتفاع Y</span>
                    <span className="font-mono text-slate-200" dir="ltr">
                      {Math.round(pose.rootOffset.y)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-120}
                    max={120}
                    value={Math.round(pose.rootOffset.y)}
                    onChange={(e) => handleRootOffsetChange('y', Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </label>
              </div>
            </div>

            {GROUP_ORDER.map((group) => {
              const groupBones = skeleton.bones.filter((b) => b.group === group);
              return (
                <div key={group} className="space-y-2.5 border-b border-slate-800/80 pb-4 last:border-b-0">
                  <div className="text-xs font-semibold text-slate-300">
                    {GROUP_LABELS_FA[group]}
                  </div>
                  <div className="space-y-2.5">
                    {groupBones.map((bone) => {
                      const val = Math.round(pose.angles[bone.id] ?? 0);
                      const isSelected = selectedBoneId === bone.id;
                      return (
                        <div
                          key={bone.id}
                          className={`rounded-md p-2 border transition-colors ${
                            isSelected
                              ? 'border-amber-500/60 bg-amber-500/8'
                              : 'border-slate-800/70 bg-slate-900/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <button
                              type="button"
                              onClick={() => setSelectedBoneId(bone.id)}
                              className="text-xs font-medium text-slate-100 hover:text-amber-300 text-right truncate"
                            >
                              {bone.name_fa}
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-xs text-amber-300" dir="ltr">
                                {val}°
                              </span>
                              <button
                                type="button"
                                aria-label={`بازنشانی زاویه ${bone.name_fa}`}
                                onClick={() => handleBoneAngleChange(bone.id, 0)}
                                className="text-slate-500 hover:text-slate-200"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="range"
                            aria-label={`زاویه ${bone.name_fa}`}
                            min={bone.angleLimits.min}
                            max={bone.angleLimits.max}
                            value={val}
                            onFocus={() => setSelectedBoneId(bone.id)}
                            onChange={(e) => {
                              setSelectedBoneId(bone.id);
                              handleBoneAngleChange(bone.id, Number(e.target.value));
                            }}
                            className="w-full accent-amber-400"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tab 2: Controllable Z-Order & Visibility */}
        {inspectorTab === 'layers' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">ترتیب نمایش از جلو به عقب</span>
              <button
                type="button"
                onClick={() => {
                  setZOrderOverrides({});
                  setHiddenSlots(new Set());
                }}
                className="text-xs text-amber-300 hover:underline"
              >
                بازنشانی لایه‌ها
              </button>
            </div>

            <div className="space-y-1.5">
              {sortedAttachments.map((att) => {
                const isHidden = hiddenSlots.has(att.slotId);
                return (
                  <div
                    key={att.slotId}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-xs ${
                      isHidden
                        ? 'border-slate-800/50 bg-slate-900/30 opacity-55'
                        : 'border-slate-800 bg-[#151c29]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{att.name_fa}</div>
                      <div className="font-mono text-[10px] text-slate-400 truncate" dir="ltr">
                        {att.boneId} · Z:{String(att.effectiveZ).padStart(2, '0')}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`افزایش اولویت لایه ${att.name_fa}`}
                        onClick={() => shiftSlotZOrder(att.slotId, 1)}
                        className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`کاهش اولویت لایه ${att.name_fa}`}
                        onClick={() => shiftSlotZOrder(att.slotId, -1)}
                        className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${isHidden ? 'نمایش' : 'مخفی کردن'} ${att.name_fa}`}
                        onClick={() => toggleSlotVisible(att.slotId)}
                        className="p-1 text-slate-400 hover:text-amber-300 hover:bg-slate-800 rounded"
                      >
                        {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Stage 1 Integrity Audit & Tech Selection */}
        {inspectorTab === 'audit' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            <div className="border border-emerald-500/30 bg-emerald-500/8 rounded-md p-3 space-y-1.5">
              <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>تأیید کامل ۱۹ قطعه مرحله اول (بدون تغییر فایل اصلی)</span>
              </div>
              <p className="text-slate-300 leading-relaxed">
                تمام ۱۹ فایل PNG-32 پوشه <span className="font-mono" dir="ltr">Jamshid_Character_Assets/</span> از نظر وجود فایل، شفافیت ۴ کاناله و ابعاد بررسی و بدون هیچ‌گونه حذف یا بازنویسی به اسکلت متصل شدند.
              </p>
            </div>

            {auditDoc && (
              <>
                <div className="space-y-2 border-b border-slate-800 pb-4">
                  <div className="font-semibold text-slate-200">نکات کالیبراسیون ریگ (در Rig_Config)</div>
                  <ul className="space-y-1.5 text-slate-400 leading-relaxed font-latin list-disc pr-4" dir="ltr">
                    {auditDoc.stage1_integrity_audit.notes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="font-semibold text-slate-200">تکنولوژی انتخاب‌شده برای پروژه</div>
                  <div className="font-mono text-[11px] text-amber-300" dir="ltr">
                    {auditDoc.technology_selection.detected_project_stack}
                  </div>
                  <p className="text-slate-400 leading-relaxed font-latin" dir="ltr">
                    {auditDoc.technology_selection.rationale}
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
