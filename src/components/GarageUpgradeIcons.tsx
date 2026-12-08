import React from 'react';

/**
 * Bespoke comic-ink metallic vector icons tailored to the Tehran Garage art direction:
 * - Double Exhaust & Boost (`exhaust`)
 * - Gearbox & Drive Chain (`gearbox`)
 * - Suzuki 1000 locked sportbike silhouette (`suzuki1000`)
 * - Silver Upgrade Token emblem (`token`)
 * - Compact stat bar & bottom dock icons
 */

export const ExhaustUpgradeIcon: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 88 88" fill="none" aria-hidden="true" className={className}>
    <defs>
      <linearGradient id="exhPipeGrad" x1="12" y1="16" x2="74" y2="70" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F1F5F9" />
        <stop offset="48%" stopColor="#94A3B8" />
        <stop offset="100%" stopColor="#475569" />
      </linearGradient>
      <linearGradient id="exhTipGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FBBF24" />
        <stop offset="100%" stopColor="#EA580C" />
      </linearGradient>
    </defs>
    {/* Upper silencer pipe */}
    <path
      d="M22 18 L57 44 C61 47 68 46 74 51 L70 59 C62 55 55 56 49 52 L16 28 Z"
      fill="url(#exhPipeGrad)"
      stroke="#14171D"
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
    <ellipse cx="19" cy="23" rx="6.5" ry="9" transform="rotate(-53 19 23)" fill="#1E293B" stroke="#14171D" strokeWidth="3" />
    <ellipse cx="19" cy="23" rx="3.2" ry="4.5" transform="rotate(-53 19 23)" fill="#090D12" />
    <path d="M27 25 L48 41" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="2.4" strokeLinecap="round" />
    {/* Lower silencer pipe */}
    <path
      d="M15 41 L51 64 C56 67 64 66 72 70 L68 78 C59 74 52 75 45 71 L10 50 Z"
      fill="url(#exhPipeGrad)"
      stroke="#14171D"
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
    <ellipse cx="13" cy="45.5" rx="6.2" ry="8.8" transform="rotate(-56 13 45.5)" fill="#1E293B" stroke="#14171D" strokeWidth="3" />
    <ellipse cx="13" cy="45.5" rx="3" ry="4.3" transform="rotate(-56 13 45.5)" fill="#090D12" />
    <path d="M21 48 L43 62" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="2.2" strokeLinecap="round" />
    {/* Heat-colored clamp rings */}
    <path d="M48 36 L42 45" stroke="url(#exhTipGrad)" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M43 58 L37 67" stroke="url(#exhTipGrad)" strokeWidth="4.5" strokeLinecap="round" />
    {/* Exhaust boost sparks */}
    <path d="M74 44 L80 41 M77 52 L83 53 M73 65 L80 63" stroke="#FBBF24" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);

export const GearboxUpgradeIcon: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 88 88" fill="none" aria-hidden="true" className={className}>
    <defs>
      <linearGradient id="gearSteel" x1="16" y1="16" x2="72" y2="72" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E2E8F0" />
        <stop offset="55%" stopColor="#94A3B8" />
        <stop offset="100%" stopColor="#475569" />
      </linearGradient>
    </defs>
    {/* Drive chain loop */}
    <path
      d="M27 36 L54 18 A13 13 0 0 1 70 36 L44 69 A18 18 0 0 1 20 42 Z"
      fill="none"
      stroke="#14171D"
      strokeWidth="9.5"
      strokeLinejoin="round"
    />
    <path
      d="M27 36 L54 18 A13 13 0 0 1 70 36 L44 69 A18 18 0 0 1 20 42 Z"
      fill="none"
      stroke="#CBD5E1"
      strokeWidth="4.5"
      strokeDasharray="4.5 3.5"
      strokeLinecap="round"
    />
    {/* Large rear sprocket */}
    <circle cx="31" cy="54" r="18" fill="url(#gearSteel)" stroke="#14171D" strokeWidth="3.2" />
    <circle cx="31" cy="54" r="11" fill="#334155" stroke="#14171D" strokeWidth="2.2" />
    <circle cx="31" cy="54" r="5" fill="#F59E0B" stroke="#14171D" strokeWidth="2.2" />
    {/* Lightening holes */}
    <circle cx="31" cy="40" r="2.1" fill="#14171D" />
    <circle cx="31" cy="68" r="2.1" fill="#14171D" />
    <circle cx="17" cy="54" r="2.1" fill="#14171D" />
    <circle cx="45" cy="54" r="2.1" fill="#14171D" />
    {/* Small front drive gear */}
    <circle cx="62" cy="29" r="11.5" fill="url(#gearSteel)" stroke="#14171D" strokeWidth="3" />
    <circle cx="62" cy="29" r="5.5" fill="#1E293B" stroke="#14171D" strokeWidth="2" />
    <circle cx="62" cy="29" r="2.2" fill="#FBBF24" />
  </svg>
);

export const SuzukiPreviewSvg: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg viewBox="0 0 240 135" fill="none" aria-hidden="true" className={className}>
    {/* Rear Wheel */}
    <circle cx="52" cy="94" r="29" fill="#181C24" stroke="#0B0E14" strokeWidth="5" />
    <circle cx="52" cy="94" r="19" fill="#2A303C" stroke="#EAB308" strokeWidth="3" />
    <circle cx="52" cy="94" r="7" fill="#64748B" />
    {/* Front Wheel */}
    <circle cx="186" cy="94" r="29" fill="#181C24" stroke="#0B0E14" strokeWidth="5" />
    <circle cx="186" cy="94" r="19" fill="#2A303C" stroke="#EAB308" strokeWidth="3" />
    <circle cx="186" cy="94" r="7" fill="#64748B" />
    {/* Swingarm & Engine Core */}
    <path d="M52 94 L106 86 L146 86 L154 64 L102 58 Z" fill="#1E242E" stroke="#0B0E14" strokeWidth="3.5" strokeLinejoin="round" />
    {/* Exhaust */}
    <path d="M40 76 L92 84 L90 93 L38 86 Z" fill="#94A3B8" stroke="#0B0E14" strokeWidth="3" strokeLinejoin="round" />
    {/* Front Forks */}
    <path d="M156 38 L186 94" stroke="#F59E0B" strokeWidth="7" strokeLinecap="round" />
    <path d="M156 38 L186 94" stroke="#0B0E14" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 0" opacity="0.25" />
    {/* Yellow/Black Sportbike Fairing & Tail */}
    <path
      d="M28 52 L84 54 L104 42 C122 33 145 34 162 43 L194 49 L186 64 L148 80 L110 74 L92 60 L44 62 Z"
      fill="#FACC15"
      stroke="#0B0E14"
      strokeWidth="3.8"
      strokeLinejoin="round"
    />
    {/* Accent stripe & windscreen */}
    <path d="M126 42 L164 47 L172 56 L130 58 Z" fill="#181C24" />
    <path d="M150 38 C158 28 172 28 182 40 L166 44 Z" fill="#38BDF8" fillOpacity="0.65" stroke="#0B0E14" strokeWidth="2.8" />
    {/* Seat */}
    <path d="M68 51 C82 47 98 47 110 52 L106 58 L70 57 Z" fill="#11141B" stroke="#0B0E14" strokeWidth="2.5" />
  </svg>
);

export const UpgradeTokenIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
    <circle cx="16" cy="16" r="13.5" fill="#94A3B8" stroke="#181412" strokeWidth="2.4" />
    <circle cx="16" cy="16" r="10.2" fill="#CBD5E1" stroke="#475569" strokeWidth="1.4" />
    <path
      d="M16 7.5 L18.3 12.6 L23.8 13.2 L19.6 16.9 L20.8 22.3 L16 19.5 L11.2 22.3 L12.4 16.9 L8.2 13.2 L13.7 12.6 Z"
      fill="#334155"
      stroke="#0F172A"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  </svg>
);

export const MotorcycleDockIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 32 24" fill="none" aria-hidden="true" className={className}>
    <circle cx="7" cy="17.5" r="4.5" stroke="currentColor" strokeWidth="2.6" />
    <circle cx="25" cy="17.5" r="4.5" stroke="currentColor" strokeWidth="2.6" />
    <path
      d="M7 17.5 L13.5 16.5 L19 10.5 L25 17.5 M13.5 16.5 L10 10.5 H16.5 L21 7 H24.5"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const StatSpeedIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <path d="M4.5 16.5 A8.5 8.5 0 1 1 19.5 16.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M12 14 L16.2 9.2" stroke="#F5B841" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="12" cy="14" r="1.8" fill="currentColor" />
  </svg>
);

export const StatTorqueIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <path d="M4 9 H11 M2 13 H9 M5 17 H10" stroke="#F5B841" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M13 6 L21 12 L13 18 V14 H10 V10 H13 V6 Z" fill="currentColor" />
  </svg>
);

export const StatShockIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <path
      d="M17 4 L15 6 L18 9 L11 10 L15 14 L8 15 L12 19 L7 20"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="18" cy="5" r="2" fill="#F5B841" />
    <circle cx="6" cy="19" r="2" fill="#F5B841" />
  </svg>
);

export const StatBalanceIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
    <circle cx="6" cy="16.5" r="3.2" stroke="currentColor" strokeWidth="2" />
    <circle cx="18" cy="16.5" r="3.2" stroke="currentColor" strokeWidth="2" />
    <path d="M6 16.5 L11.5 10.5 H16 L18 16.5 M11.5 10.5 L9 15.5 H14.5" stroke="#F5B841" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
