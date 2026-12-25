import React, { useId } from "react";

interface RobotIcon3DProps {
  size?: number;
  className?: string;
}

/** Glossy 3D friendly robot face icon (inline vector, sharp at any DPI, zero extra bundle weight) */
export default function RobotIcon3D({ size = 26, className = "" }: RobotIcon3DProps) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <defs>
        {/* 3D Ceramic/Pearl Shell Gradient */}
        <radialGradient id={`${uid}-shell`} cx="35%" cy="25%" r="75%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="48%" stopColor="#e2ecff" />
          <stop offset="85%" stopColor="#b5c9f0" />
          <stop offset="100%" stopColor="#89a3d6" />
        </radialGradient>

        {/* Metallic Ear/Antenna Gradient */}
        <linearGradient id={`${uid}-metal`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="50%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>

        {/* Dark Glossy Glass Visor */}
        <linearGradient id={`${uid}-visor`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="55%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#020617" />
        </linearGradient>

        {/* Visor Specular Reflection */}
        <linearGradient id={`${uid}-gloss`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        {/* Glowing Cyan Eyes */}
        <radialGradient id={`${uid}-eye`} cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#e0faff" />
          <stop offset="50%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0284c7" />
        </radialGradient>

        {/* Glowing Antenna Orb */}
        <radialGradient id={`${uid}-orb`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="55%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#2563eb" />
        </radialGradient>

        {/* Soft 3D Drop Shadow */}
        <filter id={`${uid}-sh`} x="-15%" y="-10%" width="130%" height="130%">
          <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#0f172a" floodOpacity="0.32" />
        </filter>
      </defs>

      {/* Antenna Stem & Glowing 3D Orb */}
      <rect x="30" y="9" width="4" height="9" rx="2" fill={`url(#${uid}-metal)`} />
      <circle cx="32" cy="8" r="5" fill={`url(#${uid}-orb)`} filter={`url(#${uid}-sh)`} />
      <ellipse cx="30.5" cy="6.5" rx="1.6" ry="1" fill="#ffffff" opacity="0.85" />

      {/* Left & Right 3D Ear Pods */}
      <rect x="4" y="27" width="8" height="16" rx="4" fill={`url(#${uid}-metal)`} filter={`url(#${uid}-sh)`} />
      <rect x="5.5" y="29" width="2" height="10" rx="1" fill="#ffffff" opacity="0.4" />
      <rect x="52" y="27" width="8" height="16" rx="4" fill={`url(#${uid}-metal)`} filter={`url(#${uid}-sh)`} />
      <rect x="53.5" y="29" width="2" height="10" rx="1" fill="#ffffff" opacity="0.3" />

      {/* Main 3D Head Shell */}
      <rect
        x="10"
        y="16"
        width="44"
        height="40"
        rx="16"
        fill={`url(#${uid}-shell)`}
        stroke="#ffffff"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        filter={`url(#${uid}-sh)`}
      />

      {/* Top Head Specular Highlight */}
      <ellipse cx="32" cy="21" rx="14" ry="3.2" fill="#ffffff" opacity="0.65" />

      {/* Dark Glass Face Visor */}
      <rect
        x="15"
        y="24"
        width="34"
        height="22"
        rx="10"
        fill={`url(#${uid}-visor)`}
        stroke="#60a5fa"
        strokeOpacity="0.45"
        strokeWidth="1.1"
      />

      {/* Visor Top Glass Gloss */}
      <path
        d="M18 30C18 27 21 25.5 25 25.5H39C43 25.5 46 27 46 30C42 32.5 22 32.5 18 30Z"
        fill={`url(#${uid}-gloss)`}
      />

      {/* Friendly Glowing 3D Eyes */}
      <circle cx="25" cy="34.5" r="4.3" fill={`url(#${uid}-eye)`} />
      <circle cx="23.6" cy="33" r="1.4" fill="#ffffff" />
      <circle cx="39" cy="34.5" r="4.3" fill={`url(#${uid}-eye)`} />
      <circle cx="37.6" cy="33" r="1.4" fill="#ffffff" />

      {/* Cute Glowing Smile */}
      <path
        d="M27.5 41.2C29 43 35 43 36.5 41.2"
        stroke="#7dd3fc"
        strokeWidth="2.1"
        strokeLinecap="round"
      />

      {/* Subtle Chin Accent */}
      <rect x="26" y="49.5" width="12" height="2.6" rx="1.3" fill="#64748b" opacity="0.35" />
    </svg>
  );
}
