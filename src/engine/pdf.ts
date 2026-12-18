import { drawPage } from './render';
import type { Page } from './worksheet';

const DPI = 300;

/** Renders pages at print resolution and wraps them in a minimal PDF (one full-page JPEG per page). */
export async function pagesToPdf(pages: Page[], pt: [number, number]): Promise<Blob> {
  await document.fonts.ready;
  const k = DPI / 96;
  const jpegs: { data: Uint8Array; w: number; h: number }[] = [];
  for (const page of pages) {
    const c = document.createElement('canvas');
    c.width = Math.round(page.w * k);
    c.height = Math.round(page.h * k);
    const ctx = c.getContext('2d')!;
    ctx.scale(k, k);
    drawPage(ctx, page);
    const b: Blob = await new Promise((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error('canvas export failed'))), 'image/jpeg', 0.9));
    jpegs.push({ data: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height });
    c.width = c.height = 0; // release memory early on phones
  }
  return buildPdf(jpegs, pt);
}

function buildPdf(imgs: { data: Uint8Array; w: number; h: number }[], [pw, ph]: [number, number]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offs: number[] = [];
  let len = 0;
  const put = (x: string | Uint8Array) => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(b);
    len += b.length;
  };
  const obj = (n: number, head: string, stream?: string | Uint8Array) => {
    offs[n] = len;
    put(`${n} 0 obj\n${head}`);
    if (stream !== undefined) { put('\nstream\n'); put(stream); put('\nendstream'); }
    put('\nendobj\n');
  };
  const n = imgs.length;
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${imgs.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] >>`);
  imgs.forEach((im, i) => {
    const io = 3 + i * 3, co = io + 1, po = io + 2;
    const cmd = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(io, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>`, im.data);
    obj(co, `<< /Length ${cmd.length} >>`, cmd);
    obj(po, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${io} 0 R >> >> /Contents ${co} 0 R >>`);
  });
  const total = 3 + n * 3, xref = len;
  put(`xref\n0 ${total}\n0000000000 65535 f \n` + offs.slice(1, total).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
