import { toQR } from 'toqr';

/// The blank margin a QR code needs around it, in modules.
const quiet = 4;

/// A QR code for [text] as one SVG path on a [size] × [size] grid, margin
/// included. Draw it dark on white: many phones cannot read it the other way
/// round.
export function qrPath(text: string): { size: number; path: string } {
  const cells = toQR(text);
  const n = Math.sqrt(cells.length);
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!cells[y * n + x]) continue;
      // One rectangle per run of dark modules.
      let run = 1;
      while (x + run < n && cells[y * n + x + run]) run++;
      path += `M${x + quiet} ${y + quiet}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size: n + quiet * 2, path };
}
