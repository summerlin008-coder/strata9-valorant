import React from 'react';

interface RadialRingProps {
  /** Percentage value in [0, 100] */
  pct: number;
  /** Outer SVG diameter in pixels */
  size?: number;
  /** Stroke thickness in pixels */
  strokeWidth?: number;
  /** Active arc stroke color */
  color?: string;
  /** Optional center text override (defaults to `${Math.round(pct)}%`) */
  label?: string;
  /** Hide center label (for ultra-compact 16px micro-rings) */
  hideLabel?: boolean;
}

export const RadialRing: React.FC<RadialRingProps> = ({
  pct,
  size = 34,
  strokeWidth = 3,
  color = '#00AEEF',
  label,
  hideLabel = false,
}) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      className="radial-ring-wrap"
      style={{ width: size, height: size }}
      aria-label={`${Math.round(clamped)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="radial-ring-svg">
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="rgba(148, 163, 184, 0.16)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${cx} ${cy})`}
          className="radial-ring-arc"
        />
      </svg>
      {!hideLabel && (
        <span
          className="radial-ring-label mono"
          style={{ fontSize: size <= 32 ? '8.5px' : '9.5px' }}
        >
          {label ?? `${Math.round(clamped)}%`}
        </span>
      )}
    </div>
  );
};
