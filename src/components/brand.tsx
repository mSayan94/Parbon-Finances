import logo from './parbon-logo.svg';

// The Parbon emblem is a single-colour shape, so it is painted as a mask and takes its colour from the theme.
export function Mark() {
  const url = `url(${logo.src})`;
  return <span className="mark" aria-hidden="true" style={{ maskImage: url, WebkitMaskImage: url }} />;
}

export function Brand({ refined = false }: { refined?: boolean }) {
  return (
    <div className="brand">
      <div className={refined ? 'brand-logo' : 'brand-logo plain'}>
        <Mark />
      </div>
      <span>
        {refined ? (
          <>
            Parbon <em>Sanskritik Samitee</em>
          </>
        ) : (
          'Parbon'
        )}
      </span>
    </div>
  );
}

// Decorative guilloché linework, independent of all financial values.
export function Filigree() {
  return (
    <svg className="filigree" viewBox="0 0 800 300" preserveAspectRatio="none" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="ribbon" x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="#39dfd2" stopOpacity="0" />
          <stop offset=".62" stopColor="#55fada" />
          <stop offset="1" stopColor="#cdfef6" stopOpacity=".42" />
        </linearGradient>
      </defs>
      <g stroke="url(#ribbon)" strokeWidth=".85">
        {Array.from({ length: 56 }, (_, index) => index).map((i) => (
          <path
            key={i}
            opacity={+(0.16 + 0.2 * Math.sin((i / 55) * Math.PI)).toFixed(3)}
            d={`M0 ${178 + i * 3} C240 ${275 - i * 5},345 ${-110 + i * 6.8},550 ${64 + i * 1.14} S770 ${112 - i * 6},850 ${-66 + i * 4}`}
          />
        ))}
      </g>
    </svg>
  );
}
