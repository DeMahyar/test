import React from 'react';
import { Lock } from 'lucide-react';
import { BAKED_MANIFEST, type PlayableBikeId } from '../assets/assetManager';
import {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
} from '../assets/customSpriteProcessor';
import type { ShowcaseBikeId } from '../physics/bikes';
import { APP_STRINGS } from '../i18n/strings';
import { SuzukiPreviewSvg } from './GarageUpgradeIcons';

interface BikeShowcaseStageProps {
  bikeId: ShowcaseBikeId;
  isOwned: boolean;
  onClick?: () => void;
}

const STAGE_W = 1000;
const STAGE_H = 500;
const STAGE_CX = 500;
const LIFT_DECK_Y = 418;

/**
 * Normalizes both playable motorcycles to the exact same tire-to-tire footprint
 * standing flush on the steel scissor-lift deck without any rider overlay.
 */
const TARGET_OVERALL_WIDTH_PX = 490;

function computeBikeOnlyStageLayout(bikeId: PlayableBikeId) {
  const isBeast = bikeId === 'desert_beast';
  const bikeGeom = isBeast ? BIKE2_BLUEPRINT_GEOM : BIKE_BLUEPRINT_GEOM;
  const manifestBike = BAKED_MANIFEST.moto.bikes[bikeId];
  const manifestBp = isBeast ? BAKED_MANIFEST.bike2Blueprint : BAKED_MANIFEST.bikeBlueprint;

  const wheelSpanPx = bikeGeom.frontAxleX - bikeGeom.rearAxleX;
  const overallSpanPx = wheelSpanPx + bikeGeom.wheelRadiusPx * 2;
  const scale = TARGET_OVERALL_WIDTH_PX / overallSpanPx;

  const wheelBottomNativeY = bikeGeom.rearAxleY + bikeGeom.wheelRadiusPx;
  const bikeOriginX = STAGE_CX - ((bikeGeom.rearAxleX + bikeGeom.frontAxleX) * 0.5) * scale;
  const bikeOriginY = LIFT_DECK_Y - wheelBottomNativeY * scale;

  const wheelDisplaySize =
    ((bikeGeom.wheelRadiusPx * scale) / manifestBp.wheelRadiusPx) *
    (manifestBp.wheelCenterPx * 2);

  const rearAxleX = bikeOriginX + bikeGeom.rearAxleX * scale;
  const rearAxleY = bikeOriginY + bikeGeom.rearAxleY * scale;
  const frontAxleX = bikeOriginX + bikeGeom.frontAxleX * scale;
  const frontAxleY = bikeOriginY + bikeGeom.frontAxleY * scale;

  const pctX = (v: number) => `${(v / STAGE_W) * 100}%`;
  const pctY = (v: number) => `${(v / STAGE_H) * 100}%`;

  return {
    chassisUrl: manifestBike.bikeChassis.url,
    wheelUrl: manifestBike.wheel.url,
    chassisStyle: {
      left: pctX(bikeOriginX),
      top: pctY(bikeOriginY),
      width: pctX(bikeGeom.nativeWidth * scale),
      height: pctY(bikeGeom.nativeHeight * scale),
    },
    rearWheelStyle: {
      left: pctX(rearAxleX - wheelDisplaySize * 0.5),
      top: pctY(rearAxleY - wheelDisplaySize * 0.5),
      width: pctX(wheelDisplaySize),
      height: pctY(wheelDisplaySize),
    },
    frontWheelStyle: {
      left: pctX(frontAxleX - wheelDisplaySize * 0.5),
      top: pctY(frontAxleY - wheelDisplaySize * 0.5),
      width: pctX(wheelDisplaySize),
      height: pctY(wheelDisplaySize),
    },
    rearTireShadowCx: rearAxleX,
    frontTireShadowCx: frontAxleX,
    tireShadowRx: bikeGeom.wheelRadiusPx * scale * 0.72,
  };
}

const STAGE_LAYOUTS: Record<
  PlayableBikeId,
  ReturnType<typeof computeBikeOnlyStageLayout>
> = {
  cross125: computeBikeOnlyStageLayout('cross125'),
  suzuki1000: computeBikeOnlyStageLayout('cross125'),
  desert_beast: computeBikeOnlyStageLayout('desert_beast'),
};

/**
 * Mechanical steel scissor-lift showcase platform displaying the active motorcycle
 * with Jamshid seated cleanly at his calibrated seat anchor (or the locked Suzuki 1000 preview).
 */
export const BikeShowcaseStage: React.FC<BikeShowcaseStageProps> = ({
  bikeId,
  isOwned,
  onClick,
}) => {
  const isSuzuki = bikeId === 'suzuki1000';
  const layout = isSuzuki ? STAGE_LAYOUTS.cross125 : STAGE_LAYOUTS[bikeId];

  return (
    <div
      data-testid="bike-showcase-stage"
      data-showcase-bike={bikeId}
      aria-label={APP_STRINGS.garage.bikePreviewAria}
      onClick={onClick}
      className="group relative block w-full max-w-[260px] sm:max-w-[330px] lg:max-w-[375px] aspect-[1000/500] mx-auto select-none"
    >
      {/* Warm workshop overhead spotlight */}
      <div
        aria-hidden="true"
        className="absolute inset-x-[14%] top-[8%] bottom-[12%] rounded-full opacity-65"
        style={{
          background:
            bikeId === 'desert_beast'
              ? 'radial-gradient(ellipse at center, rgba(245, 184, 65, 0.30) 0%, rgba(249, 115, 22, 0.08) 54%, transparent 76%)'
              : isSuzuki
                ? 'radial-gradient(ellipse at center, rgba(250, 204, 21, 0.22) 0%, rgba(148, 163, 184, 0.06) 54%, transparent 76%)'
                : 'radial-gradient(ellipse at center, rgba(248, 250, 252, 0.18) 0%, rgba(245, 158, 11, 0.07) 54%, transparent 76%)',
        }}
      />

      {/* Industrial Hydraulic Scissor Lift Platform */}
      <svg
        viewBox="0 0 1000 500"
        fill="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full drop-shadow-[0_12px_20px_rgba(0,0,0,0.62)]"
      >
        <g transform="translate(0, -54)">
        <defs>
          <linearGradient id="liftDeckTop" x1="150" y1="458" x2="850" y2="484" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#64748B" />
            <stop offset="25%" stopColor="#94A3B8" />
            <stop offset="50%" stopColor="#CBD5E1" />
            <stop offset="78%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="liftDeckFront" x1="150" y1="484" x2="850" y2="504" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="50%" stopColor="#475569" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>
        </defs>

        <ellipse cx="500" cy="542" rx="355" ry="13" fill="rgba(0, 0, 0, 0.56)" />

        <path d="M295 498 L640 538" stroke="#1E293B" strokeWidth="14" strokeLinecap="round" />
        <path d="M705 498 L360 538" stroke="#334155" strokeWidth="14" strokeLinecap="round" />
        <path d="M295 498 L640 538" stroke="#64748B" strokeWidth="4" strokeLinecap="round" opacity="0.65" />
        <path d="M705 498 L360 538" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" opacity="0.6" />
        <circle cx="500" cy="518" r="8.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="3" />
        <rect x="275" y="532" width="450" height="11" rx="4" fill="#1E293B" stroke="#0B0F17" strokeWidth="3" />

        <polygon
          points="174,456 826,456 864,484 136,484"
          fill="url(#liftDeckTop)"
          stroke="#11161E"
          strokeWidth="4.5"
          strokeLinejoin="round"
        />
        <line x1="202" y1="466" x2="798" y2="466" stroke="#F8FAFC" strokeOpacity="0.32" strokeWidth="2.5" />
        <line x1="172" y1="475" x2="828" y2="475" stroke="#0F172A" strokeOpacity="0.35" strokeWidth="2" />

        <rect
          x="136"
          y="484"
          width="728"
          height="17"
          rx="4"
          fill="url(#liftDeckFront)"
          stroke="#11161E"
          strokeWidth="4.5"
        />
        <circle cx="168" cy="492.5" r="3" fill="#CBD5E1" />
        <circle cx="832" cy="492.5" r="3" fill="#CBD5E1" />
        <rect x="445" y="488.5" width="110" height="8" rx="3" fill="#E5A93B" opacity="0.9" />

        <ellipse cx={layout.rearTireShadowCx} cy="472" rx={layout.tireShadowRx} ry="7.5" fill="rgba(0, 0, 0, 0.46)" />
        <ellipse cx={layout.frontTireShadowCx} cy="472" rx={layout.tireShadowRx} ry="7.5" fill="rgba(0, 0, 0, 0.46)" />
        </g>
      </svg>

      {isSuzuki ? (
        <div className="absolute inset-x-[18%] top-[24%] bottom-[13%] flex items-center justify-center">
          <SuzukiPreviewSvg className="w-full h-full opacity-55 brightness-[0.6] saturate-[0.65] drop-shadow-[0_8px_14px_rgba(0,0,0,0.65)]" />
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-12 h-12 rounded-2xl bg-[#191512]/90 border-2 border-[#E5A93B]/80 flex items-center justify-center shadow-[0_8px_22px_rgba(0,0,0,0.65)]">
              <Lock className="w-6 h-6 text-[#F5B841]" />
            </div>
          </div>
        </div>
      ) : (
        /* Standalone Motorcycle Showcase (no rider overlay in Garage) */
        <div
          className={`absolute inset-0 transition-opacity duration-200 ${
            isOwned ? 'opacity-100' : 'opacity-92 saturate-[0.88]'
          }`}
        >
          <img
            src={layout.wheelUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.rearWheelStyle}
            className="absolute object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]"
          />
          <img
            src={layout.wheelUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.frontWheelStyle}
            className="absolute object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]"
          />
          <img
            src={layout.chassisUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.chassisStyle}
            className="absolute object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.5)]"
          />
        </div>
      )}
    </div>
  );
};
