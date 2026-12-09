import React from 'react';

interface AnalogGaugeProps {
  label: string;
  needleRef: React.RefObject<SVGGElement | null>;
}

/**
 * Stylized Hill Climb Racing analog gauge dial (RPM / BOOST) with crisp white rim,
 * tick marks, redline arc, and a direct SVG ref needle updated at 60 FPS without React re-renders.
 * Sweep angle: -125 deg (min) to +125 deg (max).
 */
export const AnalogGauge: React.FC<AnalogGaugeProps> = ({ label, needleRef }) => {
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const deg = -125 + i * 25;
    const rad = ((deg - 90) * Math.PI) / 180;
    const isMajor = i % 2 === 0;
    const rOuter = 43;
    const rInner = isMajor ? 34 : 37;
    return {
      x1: 54 + Math.cos(rad) * rInner,
      y1: 54 + Math.sin(rad) * rInner,
      x2: 54 + Math.cos(rad) * rOuter,
      y2: 54 + Math.sin(rad) * rOuter,
      isRed: i >= 8,
    };
  });

  return (
    <div className="relative w-[96px] h-[88px] sm:w-[116px] sm:h-[104px] select-none pointer-events-none">
      <svg viewBox="0 0 108 98" className="w-full h-full drop-shadow-[0_3px_4px_rgba(0,0,0,0.55)]">
        {/* Outer dark ink bezel & crisp white ring */}
        <circle cx="54" cy="54" r="49" fill="#171C24" stroke="#0B0F15" strokeWidth="3.5" />
        <circle cx="54" cy="54" r="45.5" fill="#232B36" stroke="#F8FAFC" strokeWidth="3" />

        {/* Subtle inner metallic gradient face */}
        <circle cx="54" cy="54" r="41" fill="#1E2530" />

        {/* Redline zone arc on upper-right quadrant (+50° to +125°) */}
        <path
          d="M 85.4 27.6 A 41 41 0 0 1 87.6 77.5"
          fill="none"
          stroke="#EF4444"
          strokeWidth="6"
          strokeLinecap="butt"
          opacity="0.88"
        />

        {/* Tick marks */}
        {ticks.map((t, idx) => (
          <line
            key={idx}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={t.isRed ? '#FCA5A5' : '#F8FAFC'}
            strokeWidth={idx % 2 === 0 ? 2.4 : 1.5}
            strokeLinecap="round"
          />
        ))}

        {/* Bottom label matching screenshot ("RPM" / "BOOST") */}
        <text
          x="54"
          y="84"
          textAnchor="middle"
          fill="#F8FAFC"
          stroke="#11161E"
          strokeWidth="3"
          paintOrder="stroke fill"
          style={{
            fontFamily: '"Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif',
            fontWeight: 800,
            fontSize: '15px',
            letterSpacing: '0.06em',
          }}
        >
          {label}
        </text>

        {/* Animated Needle (rotated via DOM ref around pivot 54,54) */}
        <g ref={needleRef} transform="rotate(-120 54 54)">
          <polygon
            points="51.2,54 54,15 56.8,54"
            fill="#F8FAFC"
            stroke="#11161E"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <polygon points="52.6,34 54,16 55.4,34" fill="#EF4444" />
        </g>

        {/* Center cap */}
        <circle cx="54" cy="54" r="6.5" fill="#E2E8F0" stroke="#11161E" strokeWidth="2.2" />
        <circle cx="54" cy="54" r="2.5" fill="#334155" />
      </svg>
    </div>
  );
};
