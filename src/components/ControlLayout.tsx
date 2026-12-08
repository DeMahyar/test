import React, { useEffect, useRef } from 'react';
import type { UiSpriteBundle } from '../assets/uiSpriteLoader';
import type { ControlMetrics } from '../utils/responsiveLayout';

export interface ControlLayoutProps {
  metrics: ControlMetrics;
  uiSprites: UiSpriteBundle;
  /** External refs allow 60 FPS zero-re-render keyboard press-state sync via data-pressed */
  brakeBtnRef: React.RefObject<HTMLButtonElement | null>;
  gasBtnRef: React.RefObject<HTMLButtonElement | null>;
  /** Called whenever touch/pointer active state changes for either side (true/false) */
  onControlChange: (side: 'brake' | 'gas', active: boolean) => void;
  /** Optional audio unlock trigger on first pointer interaction */
  onPointerInteract?: () => void;
}

/**
 * Dedicated responsive mobile control layout rendering the user's custom 2-state
 * zero-shift Brake (bottom-left) and Gas (bottom-right) pedal sprites.
 *
 * Key guarantees:
 * - Strictly LTR-anchored and absolutely positioned relative to CSS safe-area insets
 *   (`--safe-left`, `--safe-right`, `--safe-bottom`) for Android notches & gesture bars.
 * - Expanded invisible touch hitboxes surround compact custom pedal sprites tucked cleanly
 *   into the bottom corners so Jamshid, the motorcycle chassis, and the road stay 100% clear.
 * - Independent per-side Pointer ID tracking supports simultaneous two-thumb multi-touch
 *   with zero conflict in both landscape and portrait orientations.
 */
export const ControlLayout: React.FC<ControlLayoutProps> = ({
  metrics,
  uiSprites,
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
        // Synthetic events in tests may not have an active pointer to capture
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

  // Preserve exact native sprite aspect ratios while keeping compact responsive footprint
  const brakeAspect = uiSprites.brakeNormal
    ? uiSprites.brakeNormal.width / uiSprites.brakeNormal.height
    : 1051 / 594;
  const gasAspect = uiSprites.gasNormal
    ? uiSprites.gasNormal.width / uiSprites.gasNormal.height
    : 627 / 1183;

  const brakeVisW = metrics.visualWidth;
  const brakeVisH = Math.round(brakeVisW / brakeAspect);
  const gasVisH = metrics.gasVisualHeight;
  const gasVisW = Math.round(gasVisH * gasAspect);

  // Invisible touch-zone padding so visual sprites land at exact safe-area edgeInsetX/Bottom
  const brakeOuterPadX = Math.min(metrics.edgeInsetX, Math.round(Math.max(0, metrics.touchWidth - brakeVisW) * 0.35));
  const brakeOuterPadBottom = Math.min(metrics.edgeInsetBottom, Math.round(Math.max(0, metrics.touchHeight - brakeVisH) * 0.35));

  const gasOuterPadX = Math.min(metrics.edgeInsetX, Math.round(Math.max(0, metrics.gasTouchWidth - gasVisW) * 0.35));
  const gasOuterPadBottom = Math.min(metrics.edgeInsetBottom, Math.round(Math.max(0, metrics.gasTouchHeight - gasVisH) * 0.35));

  return (
    <div
      dir="ltr"
      data-testid="control-layout"
      className="pointer-events-none absolute inset-0 z-20"
    >
      {/* BOTTOM-LEFT: Custom 2-State Brake Pedal Sprite inside Expanded Safe-Area Touch Zone */}
      <button
        ref={brakeBtnRef}
        type="button"
        data-testid="pedal-brake"
        data-pressed="false"
        aria-label="ترمز"
        {...bindSide('brake')}
        style={{
          left: `calc(var(--safe-left) + ${metrics.edgeInsetX - brakeOuterPadX}px)`,
          bottom: `calc(var(--safe-bottom) + ${metrics.edgeInsetBottom - brakeOuterPadBottom}px)`,
          width: `${Math.max(metrics.touchWidth, brakeVisW + 16)}px`,
          height: `${Math.max(metrics.touchHeight, brakeVisH + 16)}px`,
          paddingLeft: `${brakeOuterPadX}px`,
          paddingBottom: `${brakeOuterPadBottom}px`,
        }}
        className="pedal-sprite-btn pointer-events-auto absolute flex items-end justify-start bg-transparent border-0 cursor-pointer focus:outline-none"
      >
        <span
          data-testid="pedal-brake-visual"
          style={{
            width: `${brakeVisW}px`,
            height: `${brakeVisH}px`,
          }}
          className="relative block shrink-0 pointer-events-none"
        >
          {uiSprites.brakeNormal && uiSprites.brakePressed ? (
            <>
              <img
                src={uiSprites.brakeNormal.url}
                alt=""
                draggable={false}
                className="pedal-img-normal absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.48)]"
              />
              <img
                src={uiSprites.brakePressed.url}
                alt=""
                draggable={false}
                className="pedal-img-pressed absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.48)]"
              />
            </>
          ) : (
            <span className="w-full h-full rounded-xl tehran-frosted-card flex items-center justify-center text-sm font-black text-[#FFF7E6]">
              ترمز
            </span>
          )}
        </span>
      </button>

      {/* BOTTOM-RIGHT: Custom 2-State Gas Pedal Sprite inside Expanded Safe-Area Touch Zone */}
      <button
        ref={gasBtnRef}
        type="button"
        data-testid="pedal-gas"
        data-pressed="false"
        aria-label="گاز"
        {...bindSide('gas')}
        style={{
          right: `calc(var(--safe-right) + ${metrics.edgeInsetX - gasOuterPadX}px)`,
          bottom: `calc(var(--safe-bottom) + ${metrics.edgeInsetBottom - gasOuterPadBottom}px)`,
          width: `${Math.max(metrics.gasTouchWidth, gasVisW + 16)}px`,
          height: `${Math.max(metrics.gasTouchHeight, gasVisH + 16)}px`,
          paddingRight: `${gasOuterPadX}px`,
          paddingBottom: `${gasOuterPadBottom}px`,
        }}
        className="pedal-sprite-btn pointer-events-auto absolute flex items-end justify-end bg-transparent border-0 cursor-pointer focus:outline-none"
      >
        <span
          data-testid="pedal-gas-visual"
          style={{
            width: `${gasVisW}px`,
            height: `${gasVisH}px`,
          }}
          className="relative block shrink-0 pointer-events-none"
        >
          {uiSprites.gasNormal && uiSprites.gasPressed ? (
            <>
              <img
                src={uiSprites.gasNormal.url}
                alt=""
                draggable={false}
                className="pedal-img-normal absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.48)]"
              />
              <img
                src={uiSprites.gasPressed.url}
                alt=""
                draggable={false}
                className="pedal-img-pressed absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.48)]"
              />
            </>
          ) : (
            <span className="w-full h-full rounded-xl tehran-frosted-card flex items-center justify-center text-sm font-black text-[#FFF7E6]">
              گاز
            </span>
          )}
        </span>
      </button>
    </div>
  );
};
