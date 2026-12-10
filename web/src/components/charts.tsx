/** Tiny SVG line charts (no chart library). */
export function Sparkline({ points, width = 80, height = 28, className }: { points: number[]; width?: number; height?: number; className?: string }) {
  if (points.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const up = points[points.length - 1] >= points[0];
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * width).toFixed(1)},${(height - 2 - ((p - min) / span) * (height - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={width} height={height} className={className}>
      <path d={d} fill="none" stroke={up ? '#16a34a' : '#dc2626'} strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}

/** Area chart that fills its container's width. */
export function AreaChart({ points, height = 180 }: { points: number[]; height?: number }) {
  const W = 600;
  const validPoints = points.filter(Number.isFinite);
  if (validPoints.length < 2) return <div style={{ height }} className="rounded-xl bg-surface" />;
  const min = Math.min(...validPoints);
  const max = Math.max(...validPoints);
  const span = max - min || 1;
  const up = validPoints[validPoints.length - 1] >= validPoints[0];
  const color = up ? '#16a34a' : '#dc2626';
  const xy = validPoints.map((p, i) => [(i / (validPoints.length - 1)) * W, height - 6 - ((p - min) / span) * (height - 12)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
      <defs>
        <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.18" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W},${height} L0,${height} Z`} fill="url(#fill)" />
      <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r={4} fill={color} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
