/// A signature drawn with a finger: strokes on a 600 × 200 canvas, kept as an
/// SVG path of only "M" and "L" with whole numbers ("M12 40L15 44"). The
/// database accepts nothing else, so a stored signature can never carry
/// markup.
export const signatureWidth = 600;
export const signatureHeight = 200;

export type SignaturePoint = readonly [number, number];

/// The database refuses a path over 30,000 characters.
const maxLength = 28_000;

const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));

/// A touch at [x], [y] on a pad drawn [width] wide, on the canvas.
export function signaturePoint(x: number, y: number, width: number): SignaturePoint {
  const scale = width > 0 ? signatureWidth / width : 1;
  return [clamp(x * scale, signatureWidth), clamp(y * scale, signatureHeight)];
}

/// Whether [next] is far enough from [last] to be worth keeping.
export function movedEnough(last: SignaturePoint, next: SignaturePoint): boolean {
  return Math.abs(last[0] - next[0]) + Math.abs(last[1] - next[1]) >= 3;
}

/// The path for [strokes], or null for none. A tap is a dot. Whatever would
/// not fit is left off.
export function signaturePath(strokes: readonly (readonly SignaturePoint[])[]): string | null {
  let out = '';
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const points = stroke.length === 1 ? [stroke[0], stroke[0]] : stroke;
    for (let i = 0; i < points.length; i++) {
      const part = `${i === 0 ? 'M' : 'L'}${points[i][0]} ${points[i][1]}`;
      if (out.length + part.length > maxLength) return out;
      out += part;
    }
  }
  return out === '' ? null : out;
}
