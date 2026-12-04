import React, { useEffect, useRef } from 'react';
import type { ControlMetrics } from '../utils/responsiveLayout';

export interface ControlLayoutProps {
  metrics: ControlMetrics;
  /** External refs allow 60 FPS zero-re-render keyboard press-state sync via data-pressed */
  brakeBtnRef: React.RefObject<HTMLButtonElement | null>;
  gasBtnRef: React.RefObject<HTMLButtonElement | null>;
  /** Called whenever touch/pointer active state changes for either side (true/false) */
  onControlChange: (side: 'brake' | 'gas', active: boolean) => void;
  /** Optional audio unlock trigger on first pointer interaction */
  onPointerInteract?: () => void;
}

/**
 * Dedicated responsive mobile control layout for Gas (bottom-right) and Brake (bottom-left).
 *
 * Key guarantees:
 * - Strictly LTR-anchored and absolutely positioned relative to CSS safe-area insets
 *   (`--safe-left`, `--safe-right`, `--safe-bottom`) for Android notches & gesture bars.
 * - Expanded invisible touch hitboxes (`touchWidth x touchHeight`) surround compact,
 *   sleek visual pedal caps (`visualWidth x visualHeight`) tucked cleanly into the
 *   bottom corners so Jamshid, the motorcycle chassis, and the road ahead stay 100% clear.
 * - Independent per-side Pointer ID tracking supports simultaneous two-thumb multi-touch
 *   with zero conflict in both landscape and portrait orientations.
 */
export const ControlLayout: React.FC<ControlLayoutProps> = ({
  metrics,
  brakeBtnRef,
  gasBtnRef,
  onControlChange,
  onPointerInteract,
}) => {
  const activePointersRef = useRef<{ brake: Set<number>; gas: Set<number> }>({
    brake: new Set<number>(),
    gas: new Set<number>(),
  });

  useEffect(() => {
    const clearAllPointers = () => {
      if (activePointersRef.current.brake.size > 0) {
        activePointersRef.current.brake.clear();
        onControlChange('brake', false);
      }
      if (activePointersRef.current.gas.size > 0) {
        activePointersRef.current.gas.clear();
        onControlChange('gas', false);
      }
    };
    window.addEventListener('blur', clearAllPointers);
    return () => window.removeEventListener('blur', clearAllPointers);
  }, [onControlChange]);

  const bindSide = (side: 'brake' | 'gas') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic test events may not have an active pointer to capture
      }
      onPointerInteract?.();
      const set = activePointersRef.current[side];
      const wasActive = set.size > 0;
      set.add(e.pointerId);
      if (!wasActive) {
        onControlChange(side, true);
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const set = activePointersRef.current[side];
      set.delete(e.pointerId);
      if (set.size === 0) {
        onControlChange(side, false);
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      const set = activePointersRef.current[side];
      set.delete(e.pointerId);
      if (set.size === 0) {
        onControlChange(side, false);
      }
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      const set = activePointersRef.current[side];
      if (set.has(e.pointerId)) {
        set.delete(e.pointerId);
        if (set.size === 0) {
          onControlChange(side, false);
        }
      }
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
  });

  // Compute invisible touch-zone overhang so the visual cap lands at exact safe-area edgeInsetX/Bottom
  const extraX = Math.max(0, metrics.touchWidth - metrics.visualWidth);
  const extraY = Math.max(0, metrics.touchHeight - metrics.visualHeight);
  const outerPadX = Math.min(metrics.edgeInsetX, Math.round(extraX * 0.35));
  const outerPadBottom = Math.min(metrics.edgeInsetBottom, Math.round(extraY * 0.38));

  const touchOffsetX = metrics.edgeInsetX - outerPadX;
  const touchOffsetBottom = metrics.edgeInsetBottom - outerPadBottom;

  return (
    <div
      dir="ltr"
      data-testid="control-layout"
      className="pointer-events-none absolute inset-0 z-20"
    >
      {/* BOTTOM-LEFT: Brake Control (safe-area anchored, expanded touch area) */}
      <button
        ref={brakeBtnRef}
        type="button"
        data-testid="pedal-brake"
        data-pressed="false"
        aria-label="ترمز"
        {...bindSide('brake')}
        style={{
          left: `calc(var(--safe-left) + ${touchOffsetX}px)`,
          bottom: `calc(var(--safe-bottom) + ${touchOffsetBottom}px)`,
          width: `${metrics.touchWidth}px`,
          height: `${metrics.touchHeight}px`,
          paddingLeft: `${outerPadX}px`,
          paddingBottom: `${outerPadBottom}px`,
        }}
        className="control-touch-zone pointer-events-auto absolute flex items-end justify-start bg-transparent border-0 cursor-pointer focus:outline-none group"
      >
        <span
          data-testid="pedal-brake-visual"
          style={{
            width: `${metrics.visualWidth}px`,
            height: `${metrics.visualHeight}px`,
            borderRadius: `${metrics.borderRadius}px`,
          }}
          className="control-visual-cap relative flex items-center justify-center gap-2 overflow-hidden bg-[#171311]/78 backdrop-blur-md border border-[#F5ECDA]/26 shadow-[0_6px_18px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,247,230,0.14)] group-data-[pressed=true]:bg-[#7F1D1D]/88 group-data-[pressed=true]:border-[#FCA5A5]/85 group-data-[pressed=true]:shadow-[0_2px_10px_rgba(220,38,38,0.45)]"
        >
          {/* Crisp pressed halo overlay */}
          <span
            aria-hidden="true"
            className="control-press-ring pointer-events-none absolute inset-0 opacity-0 bg-gradient-to-t from-red-500/35 to-transparent transition-opacity duration-75"
          />
          {/* Top accent bar */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-0 h-[2.5px] rounded-b-full bg-red-400/80 group-data-[pressed=true]:bg-red-200"
          />
          {/* Left-pointing brake chevron icon */}
          <svg
            width={metrics.iconSize}
            height={metrics.iconSize}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="relative z-10 shrink-0 text-red-400 group-data-[pressed=true]:text-red-100 transition-colors"
          >
            <path
              d="M15.5 6.5L10 12L15.5 17.5"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M8.5 7V17"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </svg>
          <span
            dir="rtl"
            style={{ fontSize: `${metrics.labelFontSize}px` }}
            className="relative z-10 font-black text-[#FFF7E6] tracking-tight leading-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
          >
            ترمز
          </span>
        </span>
      </button>

      {/* BOTTOM-RIGHT: Gas Control (safe-area anchored, expanded touch area) */}
      <button
        ref={gasBtnRef}
        type="button"
        data-testid="pedal-gas"
        data-pressed="false"
        aria-label="گاز"
        {...bindSide('gas')}
        style={{
          right: `calc(var(--safe-right) + ${touchOffsetX}px)`,
          bottom: `calc(var(--safe-bottom) + ${touchOffsetBottom}px)`,
          width: `${metrics.touchWidth}px`,
          height: `${metrics.touchHeight}px`,
          paddingRight: `${outerPadX}px`,
          paddingBottom: `${outerPadBottom}px`,
        }}
        className="control-touch-zone pointer-events-auto absolute flex items-end justify-end bg-transparent border-0 cursor-pointer focus:outline-none group"
      >
        <span
          data-testid="pedal-gas-visual"
          style={{
            width: `${metrics.visualWidth}px`,
            height: `${metrics.visualHeight}px`,
            borderRadius: `${metrics.borderRadius}px`,
          }}
          className="control-visual-cap relative flex items-center justify-center gap-2 overflow-hidden bg-[#171311]/78 backdrop-blur-md border border-[#F5ECDA]/26 shadow-[0_6px_18px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,247,230,0.14)] group-data-[pressed=true]:bg-[#9A6312]/90 group-data-[pressed=true]:border-[#FDE68A]/90 group-data-[pressed=true]:shadow-[0_2px_12px_rgba(232,169,56,0.48)]"
        >
          {/* Crisp pressed halo overlay */}
          <span
            aria-hidden="true"
            className="control-press-ring pointer-events-none absolute inset-0 opacity-0 bg-gradient-to-t from-amber-400/35 to-transparent transition-opacity duration-75"
          />
          {/* Top accent bar */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-0 h-[2.5px] rounded-b-full bg-[#F5B841]/90 group-data-[pressed=true]:bg-[#FEF3C7]"
          />
          <span
            dir="rtl"
            style={{ fontSize: `${metrics.labelFontSize}px` }}
            className="relative z-10 font-black text-[#FFF7E6] tracking-tight leading-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
          >
            گاز
          </span>
          {/* Right-pointing throttle double chevron icon */}
          <svg
            width={metrics.iconSize}
            height={metrics.iconSize}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="relative z-10 shrink-0 text-[#F5B841] group-data-[pressed=true]:text-[#FEF3C7] transition-colors"
          >
            <path
              d="M7.5 6.5L13 12L7.5 17.5"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M13.5 6.5L19 12L13.5 17.5"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>
    </div>
  );
};
