import { useMemo } from 'react';
import Svg, { Rect } from 'react-native-svg';
import { toQR } from 'toqr';

/** Error correction M: a scratched or dim screen still scans. */
const LEVEL_M = 0 as Parameters<typeof toQR>[1];
const QUIET = 2;

/**
 * A real QR code (live mode): the ticket's signed pass, which a door phone checks offline. The
 * prototype keeps its look-alike `QrCode`. One rect per dark run keeps the SVG small.
 */
export function PassQr({ value, size = 200, color = '#0D0C1D', background = '#FFFFFF' }: { value: string; size?: number; color?: string; background?: string }) {
  const { n, runs } = useMemo(() => {
    const cells = toQR(value, LEVEL_M);
    const side = Math.round(Math.sqrt(cells.length));
    const out: { r: number; c: number; len: number }[] = [];
    for (let r = 0; r < side; r++) {
      let c = 0;
      while (c < side) {
        if (!cells[r * side + c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < side && cells[r * side + c]) c++;
        out.push({ r, c: start, len: c - start });
      }
    }
    return { n: side, runs: out };
  }, [value]);
  const box = n + QUIET * 2;

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`} accessibilityLabel="Ticket QR code">
      <Rect width={box} height={box} fill={background} />
      {runs.map(({ r, c, len }) => (
        // A hair taller than one module so rows don't show anti-aliasing seams.
        <Rect key={`${r}-${c}`} x={c + QUIET} y={r + QUIET} width={len} height={1.04} fill={color} />
      ))}
    </Svg>
  );
}
