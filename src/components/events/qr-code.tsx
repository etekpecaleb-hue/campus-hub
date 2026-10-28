import { useMemo } from 'react';
import Svg, { Rect } from 'react-native-svg';

const N = 25;
const QUIET = 2;

/** FNV-1a — a stable seed per ticket code. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function modules(value: string) {
  const grid = Array.from({ length: N }, () => Array<boolean>(N).fill(false));
  const fixed = Array.from({ length: N }, () => Array<boolean>(N).fill(false));
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
        fixed[rr][cc] = true;
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const ring = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rr][cc] = inside && (ring || core);
      }
    }
  };
  finder(0, 0);
  finder(0, N - 7);
  finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) {
    grid[6][i] = grid[i][6] = i % 2 === 0;
    fixed[6][i] = fixed[i][6] = true;
  }
  const a = N - 9;
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      fixed[a + r][a + c] = true;
      grid[a + r][a + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
    }
  }
  const next = random(hash(value));
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!fixed[r][c]) grid[r][c] = next() < 0.5;
  return grid;
}

/**
 * QR-style code drawn from the ticket code. Prototype only: production tickets carry a QR the
 * server signs, so screenshots can be revoked and transfers invalidate the old code.
 */
export function QrCode({ value, size = 200, color = '#0D0C1D', background = '#FFFFFF' }: { value: string; size?: number; color?: string; background?: string }) {
  // One rect per horizontal run keeps the SVG small (about 150 nodes instead of 600).
  const runs = useMemo(() => {
    const out: { r: number; c: number; len: number }[] = [];
    modules(value).forEach((row, r) => {
      let c = 0;
      while (c < N) {
        if (!row[c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < N && row[c]) c++;
        out.push({ r, c: start, len: c - start });
      }
    });
    return out;
  }, [value]);
  const box = N + QUIET * 2;

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
      <Rect width={box} height={box} fill={background} />
      {runs.map(({ r, c, len }) => (
        // A hair taller than one module so rows don't show anti-aliasing seams.
        <Rect key={`${r}-${c}`} x={c + QUIET} y={r + QUIET} width={len} height={1.04} fill={color} />
      ))}
    </Svg>
  );
}
