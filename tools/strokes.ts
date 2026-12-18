// Dev tool (npm run dev → /tools/strokes.html?font=naskh&from=0&to=6): every letter form with its skeleton,
// a 0..1 grid over the body box, and the hinted strokes (numbered, with arrows) routed onto the skeleton.
import '../src/engine/fonts';
import { FONTS, fontFamily, type FontId } from '../src/engine/fonts';
import { LETTERS, letterForms } from '../src/data/letters';
import { hintsFor } from '../src/data/strokes';
import { traceWord, rowHeight, rowBase, pointAt, polyLength } from '../src/engine/trace';

const q = new URLSearchParams(location.search);
const font = fontFamily((q.get('font') ?? 'naskh') as FontId);
const from = +(q.get('from') ?? 0), to = +(q.get('to') ?? 27);
const SIZE = +(q.get('size') ?? 110);
const COLORS = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd', '#ff7f0e'];

(async () => {
  await document.fonts.load(`${SIZE}px ${font}`, 'ابجد');
  await Promise.all(FONTS.map((f) => document.fonts.load(`20px ${f.family}`, 'ب')));
  const out = document.getElementById('out')!;
  const H = rowHeight(SIZE), B = rowBase(SIZE);
  for (let li = from; li <= to; li++) {
    const row = document.createElement('div');
    row.className = 'row';
    for (const f of letterForms(LETTERS[li])) {
      const t = traceWord(f.text, font, SIZE, H, B, true);
      const box = t.box!;
      const x0 = Math.max(0, box.x0 - 30), x1 = box.x1 + 30, y0 = Math.max(0, box.y0 - 30), y1 = Math.min(H, box.y1 + 30);
      const K = 1.6;
      const c = document.createElement('canvas');
      c.width = (x1 - x0) * K; c.height = (y1 - y0) * K;
      const o = c.getContext('2d')!;
      o.scale(K, K); o.translate(-x0, -y0);
      // glyph ghost
      o.font = `${SIZE}px ${font}`; o.direction = 'rtl'; o.textAlign = 'right'; o.fillStyle = '#eee';
      o.fillText(f.text, t.right, B);
      // grid over body box
      const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
      for (let k = 0; k <= 10; k++) {
        o.strokeStyle = k % 5 === 0 ? '#9cc' : '#e4eef0'; o.lineWidth = 0.6;
        o.beginPath(); o.moveTo(box.x0 + (bw * k) / 10, box.y0); o.lineTo(box.x0 + (bw * k) / 10, box.y1); o.stroke();
        o.beginPath(); o.moveTo(box.x0, box.y0 + (bh * k) / 10); o.lineTo(box.x1, box.y0 + (bh * k) / 10); o.stroke();
      }
      o.fillStyle = '#7aa'; o.font = '7px sans-serif'; o.direction = 'ltr'; o.textAlign = 'left';
      for (let k = 0; k <= 10; k += 2) { o.fillText((k / 10).toFixed(1), box.x0 + (bw * k) / 10 - 4, box.y1 + 9); o.fillText((k / 10).toFixed(1), box.x0 - 14, box.y0 + (bh * k) / 10 + 2); }
      // skeleton
      o.fillStyle = '#999';
      for (const [x, y] of t.skeleton!) o.fillRect(x - 0.35, y - 0.35, 0.7, 0.7);
      // strokes
      t.strokes.forEach((s, i) => {
        const col = t.guided ? COLORS[i % COLORS.length] : '#bbb';
        o.strokeStyle = col; o.lineWidth = 2.2; o.lineCap = 'round'; o.lineJoin = 'round';
        o.beginPath(); s.pts.forEach(([x, y], k) => (k ? o.lineTo(x, y) : o.moveTo(x, y))); o.stroke();
        if (!t.guided) return;
        const L = polyLength(s.pts);
        for (let a = 14; a < L - 4; a += 16) {
          const p = pointAt(s.pts, a);
          o.save(); o.translate(p.x, p.y); o.rotate(p.angle); o.fillStyle = col;
          o.beginPath(); o.moveTo(3, 0); o.lineTo(-3, -3); o.lineTo(-3, 3); o.closePath(); o.fill(); o.restore();
        }
        const [sx, sy] = s.pts[0];
        o.fillStyle = col; o.beginPath(); o.arc(sx, sy, 6, 0, 7); o.fill();
        o.fillStyle = '#fff'; o.font = 'bold 8px sans-serif'; o.textAlign = 'center'; o.fillText(String(i + 1), sx, sy + 3); o.textAlign = 'left';
      });
      for (const d of t.dots) { o.strokeStyle = '#555'; o.lineWidth = 1; o.beginPath(); o.arc(d.cx, d.cy, d.r, 0, 7); o.stroke(); }
      const cell = document.createElement('div');
      cell.className = 'cell' + (hintsFor(f.text) && !t.guided ? ' bad' : '');
      const label = document.createElement('b');
      label.textContent = `${li} ${LETTERS[li].en} ${f.key}`;
      const cov = document.createElement('i');
      cov.textContent = hintsFor(f.text) ? `cov ${(t.coverage * 100).toFixed(0)}%${t.guided ? '' : ' FAIL'}` : 'auto';
      cell.append(c, label, cov);
      row.appendChild(cell);
    }
    out.appendChild(row);
  }
  document.body.dataset.ready = '1';
})();
