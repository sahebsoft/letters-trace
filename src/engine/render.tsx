import type { ReactNode } from 'react';
import { strokePath } from './trace';
import type { Page, Prim } from './worksheet';

// Arabic text runs right to left, so its "start" is the right edge; LTR text (page numbers) is the usual way round.
const anchorRtl = { right: 'start', left: 'end', center: 'middle' } as const;
const anchorLtr = { right: 'end', left: 'start', center: 'middle' } as const;

function svgPrim(p: Prim, k: number): ReactNode {
  const paint = (q: { stroke?: string; fill?: string; w?: number; dash?: number[]; opacity?: number }) => ({
    stroke: q.stroke ?? 'none',
    fill: q.fill ?? 'none',
    strokeWidth: q.w,
    strokeDasharray: q.dash?.join(' '),
    opacity: q.opacity,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  });
  switch (p.t) {
    case 'g':
      return <g key={k} transform={`translate(${p.dx} ${p.dy})`}>{p.kids.map(svgPrim)}</g>;
    case 'line':
      return <line key={k} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} {...paint(p)} />;
    case 'path':
      return <path key={k} d={strokePath(p.pts)} className={p.trace ? 'trace' : undefined} {...paint(p)} />;
    case 'circle':
      return <circle key={k} cx={p.cx} cy={p.cy} r={p.r} {...paint(p)} />;
    case 'arrow':
      return (
        <path key={k} d={`M0 0L${-p.size} ${-p.size * 0.6}L${-p.size * 0.7} 0L${-p.size} ${p.size * 0.6}Z`}
          transform={`translate(${p.x} ${p.y}) rotate(${(p.angle * 180) / Math.PI})`} fill={p.fill} />
      );
    case 'text':
      return (
        <text key={k} x={p.x} y={p.y} direction={p.ltr ? 'ltr' : 'rtl'} textAnchor={(p.ltr ? anchorLtr : anchorRtl)[p.align]}
          style={{ fontFamily: p.font + ', serif', fontSize: p.size, fontWeight: p.weight }}
          className={p.stroke ? 'trace' : undefined} {...paint(p)}>
          {p.text}
        </text>
      );
  }
}

export function PageSvg({ page, className, label }: { page: Page; className?: string; label?: string }) {
  return (
    <svg viewBox={`0 0 ${page.w} ${page.h}`} className={className} role="img" aria-label={label}>
      <rect width={page.w} height={page.h} fill="#fff" />
      {page.prims.map(svgPrim)}
    </svg>
  );
}

function drawPrim(ctx: CanvasRenderingContext2D, p: Prim) {
  ctx.save();
  if (p.t === 'g') {
    ctx.translate(p.dx, p.dy);
    for (const k of p.kids) drawPrim(ctx, k);
    ctx.restore();
    return;
  }
  if (p.t === 'arrow') {
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.fillStyle = p.fill;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-p.size, -p.size * 0.6); ctx.lineTo(-p.size * 0.7, 0); ctx.lineTo(-p.size, p.size * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.globalAlpha = p.opacity ?? 1;
  ctx.lineWidth = p.w ?? 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(p.dash ?? []);
  if (p.stroke) ctx.strokeStyle = p.stroke;
  if (p.fill) ctx.fillStyle = p.fill;
  ctx.beginPath();
  if (p.t === 'line') {
    ctx.moveTo(p.x1, p.y1);
    ctx.lineTo(p.x2, p.y2);
  } else if (p.t === 'path') {
    p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  } else if (p.t === 'circle') {
    ctx.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
  } else if (p.t === 'text') {
    ctx.font = `${p.weight ?? 400} ${p.size}px ${p.font}, serif`;
    ctx.direction = p.ltr ? 'ltr' : 'rtl';
    ctx.textAlign = p.align;
    if (p.fill) ctx.fillText(p.text, p.x, p.y);
    if (p.stroke) ctx.strokeText(p.text, p.x, p.y);
    ctx.restore();
    return;
  }
  if (p.fill) ctx.fill();
  if (p.stroke) ctx.stroke();
  ctx.restore();
}

export function drawPage(ctx: CanvasRenderingContext2D, page: Page) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.w, page.h);
  for (const p of page.prims) drawPrim(ctx, p);
}
