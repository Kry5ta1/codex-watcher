import { useId } from "react";

export default function PacificSky({ phase, animate }) {
  const uid = useId();
  const sky = `${uid}-sky`;
  const glow = `${uid}-glow`;
  const night = phase === "night";
  const moon = night || phase === "evening";
  // Equal-radius intersecting arcs keep the crescent round and upright.
  const crescent = "M35.9 6.2A9 9 0 1 0 35.9 23.8A9 9 0 0 1 35.9 6.2Z";
  const ready = Boolean(phase);
  return (
    <span className="pacificSky" aria-hidden="true">
      <svg key={phase ?? "pending"} className="pacificSkyScene" data-phase={phase} data-animate={animate ? true : undefined}
        viewBox="0 0 68 34" focusable="false">
        <defs>
          <linearGradient id={sky} x2="0%" y2="100%">
            <stop stopColor="var(--sky-top)" />
            <stop offset="1" stopColor="var(--sky-bottom)" />
          </linearGradient>
          <radialGradient id={glow}>
            <stop stopColor="var(--sky-light)" stopOpacity={moon ? ".38" : ".56"} />
            <stop offset="1" stopColor="var(--sky-light)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d="M0 0h68v34H0z" fill={`url(#${sky})`} />
        {ready && <>
          {night && <path d="M13 6v6m-3-3h6m37-5v6m-3-3h6M45 12v4m-2-2h4M23 15h.1M58 16h.1"
            fill="none" stroke="var(--sky-light)" strokeLinecap="round" opacity=".7" />}
          <g className="pacificSkyOrb">
            <circle cx="34" cy="13" r="16" fill={`url(#${glow})`} />
            {moon ? <path d={crescent} fill="var(--sky-light)" />
              : <circle cx="34" cy="13" r="6.3" fill="var(--sky-light)" />}
            {phase === "day" && <path d="M34 2v2m0 18v2M23 13h2m18 0h2M26 5l1.5 1.5m13 13L42 21m0-16-1.5 1.5m-13 13L26 21"
              stroke="var(--sky-light)" strokeLinecap="round" fill="none" />}
          </g>
        </>}
        <path d="M0 24 11 20 24 26 40 24 54 19 68 23V34H0Z" fill="var(--sky-ridge)" />
        <path d="M0 29q16-6 34-1t34-2v8H0Z" fill="var(--sky-land)" />
        <path d="M28 28h11m-8 3h6" stroke="var(--sky-light)" strokeLinecap="round" opacity=".65" />
      </svg>
    </span>
  );
}
