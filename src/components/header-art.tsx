'use client';

/** Your 706 x 238 shape. The two lower corners now curve smoothly into the screen's edges (the left wall moved from x=12 to x=0, the right wall from
 *  x=696 to x=706, same radii), so there is no step beside the hero card. Everything else is exactly as supplied. */
const SHAPE = 'M 12 60 A 35 35 0 0 1 47 25 L 101 25 A 36 36 0 0 1 137 61 L 137 63 A 36 36 0 0 0 173 99 L 209 99 A 31 31 0 0 1 240 130 L 240 131 A 27 27 0 0 0 267 158 L 319 158 A 35 35 0 0 0 354 123 L 354 75 A 38 38 0 0 1 392 37 L 430 37 A 38 38 0 0 1 468 75 L 468 78 A 36 36 0 0 0 504 114 L 565 114 A 17 17 0 0 1 582 131 L 582 132 A 14 14 0 0 0 596 146 L 669 146 A 37 37 0 0 1 706 183 L 706 238 L 0 238 L 0 191 A 27 27 0 0 1 27 164 L 101 164 A 24 24 0 0 0 125 140 L 125 137 A 23 23 0 0 0 102 114 L 48 114 A 36 36 0 0 1 12 78 Z';
const oat = { fill: 'var(--oat)' };

function Piece({ mirror, seam }: { mirror?: boolean; seam?: boolean }) {
  return (
    <svg viewBox="0 0 706 238" className="block h-auto w-full" style={mirror ? { transform: 'scaleX(-1)' } : undefined} xmlns="http://www.w3.org/2000/svg">
      <path style={oat} d={SHAPE} />
      <rect style={oat} x="571" y="37" width="125" height="63" rx="31.5" />
      {seam && <rect style={oat} x="640" y="146" width="66" height="92" />}
    </svg>
  );
}

/** The strip that carries the espresso header into the oatmeal hero.
 *  Phone (up to 706 px): your shape alone, edge to edge. Wider: your shape and its mirror image side by side (each scaled to half the width up to
 *  1412 px); beyond that the two keep full size at the edges and a matching run of the same rounded block and stadium pill sits centred between them
 *  on a flat oat band, so no shape is ever cut or stretched. Colours are theme variables. */
export function HeaderArt() {
  return (
    <div aria-hidden data-header-art className="-mt-px w-full shrink-0 select-none bg-espresso leading-none">
      <div className="min-[707px]:hidden"><Piece /></div>
      <div className="hidden min-[707px]:grid" style={{ gridTemplateColumns: 'minmax(0, 706px) minmax(0, 1fr) minmax(0, 706px)' }}>
        <Piece seam />
        <div className="relative min-w-0">
          <span className="absolute -inset-x-px bottom-0 block" style={{ background: 'var(--oat)', height: '38.66%' }} />
          <svg viewBox="0 0 354 238" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 h-full w-full" xmlns="http://www.w3.org/2000/svg">
            <rect style={oat} x="48" y="96" width="258" height="100" rx="38" /><rect style={oat} x="132" y="30" width="90" height="46" rx="23" />
          </svg>
        </div>
        <Piece mirror seam />
      </div>
    </div>
  );
}
