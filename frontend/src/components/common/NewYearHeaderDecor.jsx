import toast from 'react-hot-toast';

const SNOWFLAKES = [
  { left: '4%', size: 4, delay: '0s', duration: '6.5s', opacity: 0.55 },
  { left: '11%', size: 6, delay: '1.2s', duration: '8s', opacity: 0.45 },
  { left: '19%', size: 3, delay: '2.4s', duration: '5.8s', opacity: 0.6 },
  { left: '27%', size: 5, delay: '0.6s', duration: '7.2s', opacity: 0.4 },
  { left: '35%', size: 4, delay: '3.1s', duration: '6.8s', opacity: 0.55 },
  { left: '44%', size: 6, delay: '1.8s', duration: '7.6s', opacity: 0.4 },
  { left: '52%', size: 3, delay: '0.3s', duration: '6.1s', opacity: 0.65 },
  { left: '61%', size: 5, delay: '2.7s', duration: '7.4s', opacity: 0.45 },
  { left: '69%', size: 4, delay: '1.0s', duration: '6.3s', opacity: 0.5 },
  { left: '77%', size: 6, delay: '3.5s', duration: '8.2s', opacity: 0.4 },
  { left: '84%', size: 3, delay: '0.9s', duration: '5.9s', opacity: 0.6 },
  { left: '91%', size: 5, delay: '2.1s', duration: '7.0s', opacity: 0.5 },
  { left: '96%', size: 4, delay: '1.5s', duration: '6.4s', opacity: 0.45 },
];

const LIGHTS = [
  { left: '8%', color: '#fbbf24', delay: '0s' },
  { left: '18%', color: '#34d399', delay: '0.4s' },
  { left: '28%', color: '#f87171', delay: '0.8s' },
  { left: '38%', color: '#60a5fa', delay: '1.2s' },
  { left: '48%', color: '#fbbf24', delay: '0.3s' },
  { left: '58%', color: '#f87171', delay: '0.9s' },
  { left: '68%', color: '#34d399', delay: '1.4s' },
  { left: '78%', color: '#60a5fa', delay: '0.6s' },
  { left: '88%', color: '#fbbf24', delay: '1.1s' },
];

const TREES = [
  {
    className: 'hidden md:block left-[26%]',
    scale: 0.85,
    delay: '0s',
    duration: '4.4s',
    stringY: 7,
  },
  {
    className: 'hidden sm:block left-[50%]',
    scale: 1,
    delay: '1.2s',
    duration: '3.8s',
    stringY: 11,
  },
  {
    className: 'right-[170px] sm:right-[235px] md:right-[265px]',
    scale: 0.92,
    delay: '0.5s',
    duration: '4.8s',
    stringY: 9,
  },
];

function HangingTree({ className, scale, delay, duration, stringY, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Yangi yilingiz bilan!"
      style={{ animationDelay: delay, animationDuration: duration }}
      className={`ny-swing absolute top-0 z-20 cursor-pointer focus:outline-none group ${className}`}
      aria-label="Yangi yil archasi"
    >
      <svg
        width={Math.round(38 * scale)}
        height={Math.round(60 * scale)}
        viewBox="0 0 38 60"
        fill="none"
        className="drop-shadow-[0_4px_8px_rgba(0,0,0,0.4)] transition-transform group-hover:scale-105"
      >
        <line x1="19" y1="0" x2="19" y2={stringY} stroke="#fbbf24" strokeWidth="1.2" />
        <circle cx="19" cy={stringY} r="1.5" fill="#fbbf24" />
        <path
          d="M19 10.5L20.4 13.4L23.6 13.8L21.3 16L21.8 19.2L19 17.7L16.2 19.2L16.7 16L14.4 13.8L17.6 13.4L19 10.5Z"
          fill="#fde047"
        />
        <path d="M19 17L27.5 29H10.5L19 17Z" fill="#15803d" stroke="#86efac" strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M19 24L30.5 38H7.5L19 24Z" fill="#16a34a" stroke="#86efac" strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M19 32L33.5 48H4.5L19 32Z" fill="#15803d" stroke="#86efac" strokeWidth="0.6" strokeLinejoin="round" />
        <rect x="16.5" y="48" width="5" height="5" rx="1" fill="#b45309" />
        <rect x="15.5" y="52.5" width="7" height="2" rx="1" fill="#fbbf24" />
        <circle cx="17" cy="25.5" r="1.6" fill="#ef4444" />
        <circle cx="22.5" cy="27" r="1.4" fill="#fbbf24" />
        <circle cx="14.5" cy="34" r="1.7" fill="#38bdf8" />
        <circle cx="21" cy="33" r="1.6" fill="#fbbf24" />
        <circle cx="25" cy="36" r="1.4" fill="#ef4444" />
        <circle cx="12.5" cy="43.5" r="1.8" fill="#fbbf24" />
        <circle cx="19" cy="41.5" r="1.7" fill="#ef4444" />
        <circle cx="25.5" cy="44" r="1.7" fill="#38bdf8" />
      </svg>
    </button>
  );
}

function Reindeer({ x, y, bodyColor, headColor, rudolph = false }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <ellipse cx="14" cy="14" rx="7" ry="3.5" fill={bodyColor} />
      <path d="M19 13L22 7L24 8L21 14Z" fill={bodyColor} />
      <circle cx="23.5" cy="8" r="2.2" fill={headColor} />
      {rudolph && <circle cx="26" cy="8.2" r="1.4" fill="#ef4444" />}
      <path d="M22.5 6L21 2M22 4L20 3.5M23.5 6L25 2.5" stroke="#fde68a" strokeWidth="0.9" strokeLinecap="round" />
      <path d="M9 16L4 21M12 17L10 22M17 17L21 21M19 16L24 19" stroke="#92400e" strokeWidth="1.3" strokeLinecap="round" />
    </g>
  );
}

function FlyingSanta() {
  return (
    <div className="ny-santa-fly absolute top-3.5 left-0 z-[5] pointer-events-none select-none" aria-hidden="true">
      <svg width="204" height="36" viewBox="0 0 204 36" fill="none" className="drop-shadow-[0_2px_6px_rgba(251,191,36,0.28)]">
        {/* Chana (Sleigh) */}
        <path d="M8 29C12 31 28 31 35 28L38 25" stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M13 28V25M29 28V25" stroke="#fbbf24" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M10 18L13 25H32L35 20C32 20 29 22 25 22H16L10 18Z" fill="#dc2626" stroke="#fbbf24" strokeWidth="0.9" strokeLinejoin="round" />
        {/* Sovg'a qopi */}
        <circle cx="16" cy="18" r="3.5" fill="#15803d" />
        <circle cx="19.5" cy="19" r="2.8" fill="#fbbf24" />
        {/* Santa */}
        <circle cx="25" cy="16" r="3.8" fill="#dc2626" />
        <circle cx="25.5" cy="12" r="2.5" fill="#fde68a" />
        {/* Santa soqoli */}
        <path d="M24 13C24 15 27.5 15 28 13.5" fill="#ffffff" />
        {/* Santa qalpog'i */}
        <path d="M23 11L25.5 7.5L28 11H23Z" fill="#ef4444" />
        <circle cx="22.5" cy="8.5" r="1.2" fill="#ffffff" />
        {/* Jilov ipi (4 ta kiyikka cho'zilgan) */}
        <path d="M28 16Q60 22 95 18T178 14" stroke="#fde047" strokeWidth="0.8" strokeDasharray="2 1" opacity="0.85" />
        {/* 4 ta kiyik */}
        <Reindeer x={56} y={7} bodyColor="#92400e" headColor="#b45309" />
        <Reindeer x={90} y={5} bodyColor="#b45309" headColor="#d97706" />
        <Reindeer x={124} y={6} bodyColor="#92400e" headColor="#b45309" />
        <Reindeer x={158} y={4} bodyColor="#d97706" headColor="#f59e0b" rudolph />
      </svg>
    </div>
  );
}

export default function NewYearHeaderDecor() {
  const celebrate = () => {
    toast('Yangi yilingiz bilan! Bayramona kayfiyat hamroh bo‘lsin!', {
      icon: '🎄',
      duration: 3000,
    });
  };

  return (
    <>
      <div className="pointer-events-none absolute inset-0 overflow-hidden select-none" aria-hidden="true">
        <svg className="absolute top-0 left-0 w-full h-3 opacity-70" preserveAspectRatio="none" viewBox="0 0 1200 12">
          <path
            d="M0,1 Q150,10 300,2 T600,2 T900,2 T1200,2"
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth="1"
          />
        </svg>
        {LIGHTS.map((l, i) => (
          <span
            key={i}
            className="ny-twinkle absolute top-[2px] w-1.5 h-2 rounded-full"
            style={{
              left: l.left,
              backgroundColor: l.color,
              boxShadow: `0 0 6px ${l.color}`,
              animationDelay: l.delay,
            }}
          />
        ))}
        {SNOWFLAKES.map((f, i) => (
          <span
            key={i}
            className="ny-snow absolute -top-2 rounded-full bg-white"
            style={{
              left: f.left,
              width: `${f.size}px`,
              height: `${f.size}px`,
              opacity: f.opacity,
              animationDelay: f.delay,
              animationDuration: f.duration,
              boxShadow: '0 0 4px rgba(255,255,255,0.8)',
            }}
          />
        ))}
        <FlyingSanta />
      </div>

      {TREES.map((t, i) => (
        <HangingTree key={i} {...t} onClick={celebrate} />
      ))}
    </>
  );
}
