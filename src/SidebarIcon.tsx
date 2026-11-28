import "./SidebarIcon.css";

// Artwork and motion adapted from AnimateIcons. See sidebar-icons-notices.txt.
const icons = {
  "shopping-bag": (
    <g className="bag">
      <path d="M3.32352 13.0113C3.6739 10.009 4.18586 7.75784 4.66063 6.15851C5.04994 4.84711 5.24459 4.19141 6.04283 3.5957C6.84107 3 7.65697 3 9.28876 3H14.7113C16.3431 3 17.159 3 17.9572 3.5957C18.7554 4.19141 18.9501 4.84711 19.3394 6.15851C19.8142 7.75784 20.3261 10.009 20.6765 13.0113C21.0895 16.5497 21.2959 18.3189 20.1027 19.6594C18.9095 21 16.9758 21 13.1084 21H10.8916C7.02422 21 5.09052 21 3.89731 19.6594C2.70411 18.3189 2.91058 16.5497 3.32352 13.0113Z" />
      <path className="bag-handle" d="M9 7C9 8.65685 10.3431 10 12 10C13.6569 10 15 8.65685 15 7" />
    </g>
  ),
  coins: (
    <>
      <g className="coin coin-back">
        <path d="M13.744 17.736a6 6 0 1 1-7.48-7.48" />
        <path d="m6.134 14.768.866-.5 2 3.464" />
      </g>
      <g className="coin coin-front">
        <path d="M15 6h1v4" />
        <circle cx="16" cy="8" r="6" />
      </g>
    </>
  ),
  file: (
    <g className="file">
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
    </g>
  ),
  package: (
    <g className="package">
      <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
      <path d="M12 22V12" />
      <polyline points="3.29 7 12 12 20.71 7" />
      <path d="m7.5 4.27 9 5.15" />
    </g>
  ),
  chart: (
    <>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path className="bar" d="M8 17v-3" />
      <path className="bar" d="M13 17V9" />
      <path className="bar" d="M18 17V5" />
    </>
  ),
  book: (
    <>
      <path d="M12 5v16" />
      <path className="book" d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z" />
    </>
  ),
  "coffee-beans": (
    <>
      <path
        className="bean bean-back"
        d="M13 5.64868C10.158 2.80666 6.20842 2.1484 4.17841 4.17841M4.17841 4.17841C2.1484 6.20842 2.80666 10.158 5.64868 13M4.17841 4.17841C4.42346 5.40363 5.72249 8.07432 8.95707 8.95647"
      />
      <path
        className="bean bean-front"
        d="M9.21114 19.7889C11.2975 21.8753 15.3568 21.1987 18.2778 18.2778C21.1987 15.3568 21.8753 11.2975 19.7889 9.21114M9.21114 19.7889C7.12475 17.7025 7.80129 13.6432 10.7222 10.7222C13.6432 7.80129 17.7025 7.12475 19.7889 9.21114M9.21114 19.7889C10.7222 19.2852 13.5829 18.8717 14.8781 14.1225C15.7847 10.7981 18.5296 9.46299 19.7889 9.21114"
      />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <path className="user-head side-head" d="M16 3.128a4 4 0 0 1 0 7.744" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <circle className="user-head" cx="9" cy="7" r="4" />
    </>
  ),
  "cloud-sync": (
    <>
      <path d="M20.996 15.251A4.5 4.5 0 0 0 17.495 8h-1.79a7 7 0 1 0-12.709 5.607" />
      <g className="sync-arrows">
        <path d="m17 18-1.535 1.605a5 5 0 0 1-8-1.5" />
        <path d="M17 22v-4h-4" />
        <path d="M7 10v4h4" />
        <path d="m7 14 1.535-1.605a5 5 0 0 1 8 1.5" />
      </g>
    </>
  ),
  "door-open": (
    <>
      <path d="M11 20H2" />
      <g className="door">
        <path d="M11 4.562v16.157a1 1 0 0 0 1.242.97L19 20V5.562a2 2 0 0 0-1.515-1.94l-4-1A2 2 0 0 0 11 4.561z" />
        <path d="M14 12h.01" />
      </g>
      <path d="M11 4H8a2 2 0 0 0-2 2v14" />
      <path d="M22 20h-3" />
    </>
  ),
};

export function SidebarIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      className="sidebar-icon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
