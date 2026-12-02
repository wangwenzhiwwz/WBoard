import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * A bold "W" drawn as five connected nodes: thick rounded links in a
 * blue→indigo→violet gradient (the flow of ideas on a board), with a warm
 * coral→amber node at the peak as a spark of inspiration. Chunky and legible
 * down to favicon scale.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 36, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={`shrink-0 ${className}`}
      role="img"
      aria-label="WBoard"
    >
      <defs>
        <linearGradient id="wb-link" x1="40" y1="12" x2="8" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset="0.25" stopColor="#FA7E1E" />
          <stop offset="0.5" stopColor="#D62976" />
          <stop offset="0.75" stopColor="#962FBF" />
          <stop offset="1" stopColor="#4F5BD5" />
        </linearGradient>
        <linearGradient id="wb-node" x1="40" y1="12" x2="8" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset="0.25" stopColor="#FA7E1E" />
          <stop offset="0.5" stopColor="#D62976" />
          <stop offset="0.75" stopColor="#962FBF" />
          <stop offset="1" stopColor="#4F5BD5" />
        </linearGradient>
        <linearGradient id="wb-node-accent" x1="28" y1="26" x2="20" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset="1" stopColor="#FA7E1E" />
        </linearGradient>
      </defs>

      {/* Bold node-to-node links forming a W (borderless, open canvas) */}
      <path
        d="M7 13 L15.5 34 L24 19.5 L32.5 34 L41 13"
        fill="none"
        stroke="url(#wb-link)"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Filled nodes, with a warm accent at the central peak */}
      <circle cx="7" cy="13" r="4.8" fill="url(#wb-node)" />
      <circle cx="15.5" cy="34" r="4.8" fill="url(#wb-node)" />
      <circle cx="24" cy="19.5" r="5.2" fill="url(#wb-node-accent)" />
      <circle cx="32.5" cy="34" r="4.8" fill="url(#wb-node)" />
      <circle cx="41" cy="13" r="4.8" fill="url(#wb-node)" />
    </svg>
  );
};
