import React from 'react';
import { Lock } from 'lucide-react';
import { BAKED_MANIFEST, type PlayableBikeId } from '../assets/assetManager';
import {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  RIDER2_BLUEPRINT_GEOM,
  computeCalibratedRiderHipLocal,
} from '../assets/customSpriteProcessor';
import type { ShowcaseBikeId } from '../physics/bikes';
import { SuzukiPreviewSvg } from './GarageUpgradeIcons';
import { APP_STRINGS } from '../i18n/strings';

interface BikeShowcaseStageProps {
  bikeId: ShowcaseBikeId;
  isOwned: boolean;
}

const STAGE_W = 1000;
const STAGE_H = 685;
const STAGE_CX = 500;
const LIFT_DECK_Y = 588;

function computePlayableStageLayout(bikeId: PlayableBikeId) {
  const isBeast = bikeId === 'desert_beast';
  const bikeGeom = isBeast ? BIKE2_BLUEPRINT_GEOM : BIKE_BLUEPRINT_GEOM;
  const riderGeom = isBeast ? RIDER2_BLUEPRINT_GEOM : RIDER_BLUEPRINT_GEOM;
  const manifestBike = BAKED_MANIFEST.moto.bikes[bikeId];
  const manifestBp = isBeast ? BAKED_MANIFEST.bike2Blueprint : BAKED_MANIFEST.bikeBlueprint;

  const targetWheelbasePx = isBeast ? 406 : 392;
  const wheelSpanPx = bikeGeom.frontAxleX - bikeGeom.rearAxleX;
  const scale = targetWheelbasePx / wheelSpanPx;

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

  const hip = computeCalibratedRiderHipLocal(bikeGeom, riderGeom);
  const rScale = scale * riderGeom.relativeScale;
  const hipStageX = bikeOriginX + hip.hipBikePxX * scale;
  const hipStageY = bikeOriginY + hip.hipBikePxY * scale;

  const pctX = (v: number) => `${(v / STAGE_W) * 100}%`;
  const pctY = (v: number) => `${(v / STAGE_H) * 100}%`;

  return {
    chassisUrl: manifestBike.bikeChassis.url,
    wheelUrl: manifestBike.wheel.url,
    riderUrl: BAKED_MANIFEST.moto.riderSeated.url,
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
    riderStyle: {
      left: pctX(hipStageX - riderGeom.hipPivotX * rScale),
      top: pctY(hipStageY - riderGeom.hipPivotY * rScale),
      width: pctX(riderGeom.nativeWidth * rScale),
      height: pctY(riderGeom.nativeHeight * rScale),
      transformOrigin: `${(riderGeom.hipPivotX / riderGeom.nativeWidth) * 100}% ${(riderGeom.hipPivotY / riderGeom.nativeHeight) * 100}%`,
      transform: `rotate(${riderGeom.restPitchRad}rad)`,
    },
  };
}

const STAGE_LAYOUTS: Record<PlayableBikeId, ReturnType<typeof computePlayableStageLayout>> = {
  cross125: computePlayableStageLayout('cross125'),
  desert_beast: computePlayableStageLayout('desert_beast'),
};

/**
 * Mechanical metal scissor-lift platform showcasing the selected motorcycle
 * with Jamshid seated naturally at exact calibrated seat/grip/footpeg contact.
 */
export const BikeShowcaseStage: React.FC<BikeShowcaseStageProps> = ({ bikeId, isOwned }) => {
  const isSuzuki = bikeId === 'suzuki1000';
  const layout = !isSuzuki ? STAGE_LAYOUTS[bikeId] : null;

  return (
    <div
      data-testid="bike-showcase-stage"
      data-showcase-bike={bikeId}
      aria-label={APP_STRINGS.garage.bikePreviewAria}
      className="relative w-full max-w-[490px] aspect-[1000/685] mx-auto select-none pointer-events-none"
    >
      {/* Subtle workshop warm spotlight behind the bike */}
      <div
        aria-hidden="true"
        className="absolute inset-x-[12%] top-[16%] bottom-[16%] rounded-full opacity-55"
        style={{
          background:
            bikeId === 'desert_beast'
              ? 'radial-gradient(ellipse at center, rgba(245, 184, 65, 0.26) 0%, rgba(249, 115, 22, 0.08) 52%, transparent 74%)'
              : 'radial-gradient(ellipse at center, rgba(248, 250, 252, 0.16) 0%, rgba(245, 158, 11, 0.06) 52%, transparent 74%)',
        }}
      />

      {/* Mechanical Steel Lifting Platform (Industrial Hydraulic Scissor Lift) */}
      <svg
        viewBox="0 0 1000 685"
        fill="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full drop-shadow-[0_12px_20px_rgba(0,0,0,0.65)]"
      >
        <defs>
          <linearGradient id="liftDeckTop" x1="150" y1="574" x2="850" y2="600" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#64748B" />
            <stop offset="25%" stopColor="#94A3B8" />
            <stop offset="50%" stopColor="#CBD5E1" />
            <stop offset="78%" stopColor="#64748B" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="liftDeckFront" x1="150" y1="598" x2="850" y2="620" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="50%" stopColor="#475569" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>
        </defs>

        {/* Floor shadow under scissor lift */}
        <ellipse cx="500" cy="664" rx="355" ry="15" fill="rgba(0, 0, 0, 0.56)" />

        {/* Hydraulic X-frame scissor legs */}
        <path d="M295 614 L640 660" stroke="#1E293B" strokeWidth="14" strokeLinecap="round" />
        <path d="M705 614 L360 660" stroke="#334155" strokeWidth="14" strokeLinecap="round" />
        <path d="M295 614 L640 660" stroke="#64748B" strokeWidth="4" strokeLinecap="round" opacity="0.65" />
        <path d="M705 614 L360 660" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" opacity="0.6" />
        {/* Center pivot bolt */}
        <circle cx="500" cy="638" r="9" fill="#0F172A" stroke="#94A3B8" strokeWidth="3" />
        {/* Hydraulic base rails */}
        <rect x="275" y="654" width="450" height="12" rx="4" fill="#1E293B" stroke="#0B0F17" strokeWidth="3" />

        {/* Upper brushed steel lift table */}
        <polygon
          points="178,572 822,572 862,602 138,602"
          fill="url(#liftDeckTop)"
          stroke="#11161E"
          strokeWidth="4.5"
          strokeLinejoin="round"
        />
        {/* Tread plate highlight lines */}
        <line x1="205" y1="582" x2="795" y2="582" stroke="#F8FAFC" strokeOpacity="0.32" strokeWidth="2.5" />
        <line x1="175" y1="592" x2="825" y2="592" stroke="#0F172A" strokeOpacity="0.35" strokeWidth="2" />

        {/* Front beveled steel fascia */}
        <rect
          x="138"
          y="602"
          width="724"
          height="18"
          rx="4"
          fill="url(#liftDeckFront)"
          stroke="#11161E"
          strokeWidth="4.5"
        />
        {/* Industrial warning rivets */}
        <circle cx="170" cy="611" r="3" fill="#CBD5E1" />
        <circle cx="830" cy="611" r="3" fill="#CBD5E1" />
        <rect x="445" y="607" width="110" height="8" rx="3" fill="#F59E0B" opacity="0.85" />

        {/* Tire contact shadows on steel deck */}
        <ellipse cx="305" cy="589" rx="68" ry="8" fill="rgba(0, 0, 0, 0.45)" />
        <ellipse cx="695" cy="589" rx="68" ry="8" fill="rgba(0, 0, 0, 0.45)" />
      </svg>

      {/* Motorcycle + Seated Jamshid Composite Layers */}
      {layout ? (
        <div
          className={`absolute inset-0 transition-opacity duration-200 ${
            isOwned ? 'opacity-100' : 'opacity-92 saturate-[0.88]'
          }`}
        >
          {/* Rear Wheel */}
          <img
            src={layout.wheelUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.rearWheelStyle}
            className="absolute object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]"
          />
          {/* Front Wheel */}
          <img
            src={layout.wheelUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.frontWheelStyle}
            className="absolute object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]"
          />
          {/* Motorcycle Chassis */}
          <img
            src={layout.chassisUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.chassisStyle}
            className="absolute object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.5)]"
          />
          {/* Seated Jamshid anchored flush at seat/handlebar/footpeg */}
          <img
            src={layout.riderUrl}
            alt=""
            draggable={false}
            decoding="async"
            style={layout.riderStyle}
            className="absolute object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]"
          />
        </div>
      ) : (
        /* Locked Suzuki 1000 Preview Slot */
        <div className="absolute inset-x-[15%] top-[24%] bottom-[13%] flex flex-col items-center justify-end">
          <div className="relative w-full h-full flex items-end justify-center">
            <SuzukiPreviewSvg className="w-[86%] h-auto opacity-72 brightness-75 drop-shadow-[0_8px_16px_rgba(0,0,0,0.65)]" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-[#14110F]/85 border border-[#F5ECDA]/30 flex items-center justify-center shadow-xl">
                <Lock className="w-7 h-7 text-[#F5B841]" />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
