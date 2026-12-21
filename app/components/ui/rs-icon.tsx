"use client";

import type { ReactElement, ReactNode, SVGProps } from "react";
import { RsbuildIcon, type RsbuildIconName } from "@/app/components/rsbuild-icons";

const RSBUILD_NAMES = new Set<string>([
  "control-tower", "finance", "reconciliation", "logistics", "guardian", "audit",
  "approval", "document", "import", "matching", "alert", "analytics", "users",
  "integration", "delivery", "search"
]);

type StrokeIcon = (props: SVGProps<SVGSVGElement>) => ReactElement;

function stroke(paths: ReactNode): StrokeIcon {
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {paths}
      </svg>
    );
  }
  return Icon;
}

/** Traços no mesmo espírito do Lucide, sem emoji. Os 16 SVGs de marca continuam no RSBUILD Icon System. */
const STROKE_ICONS: Record<string, StrokeIcon> = {
  sun: stroke(<>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </>),
  moon: stroke(<path d="M21 14.5A8.5 8.5 0 1 1 9.5 3 7 7 0 0 0 21 14.5z" />),
  plus: stroke(<path d="M12 5v14M5 12h14" />),
  download: stroke(<><path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M5 21h14" /></>),
  refresh: stroke(<><path d="M21 12a9 9 0 1 1-2.6-6.3L21 8" /><path d="M21 3v5h-5" /></>),
  lock: stroke(<><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>),
  building: stroke(<><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 21v-4h6v4M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01" /></>),
  "arrow-right": stroke(<><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>),
  "chevron-down": stroke(<path d="m6 9 6 6 6-6" />),
  info: stroke(<><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 8h.01" /></>),
  check: stroke(<path d="m5 12 5 5L20 7" />),
  x: stroke(<path d="M6 6l12 12M18 6 6 18" />),
  "trending-down": stroke(<><path d="m3 7 6 6 4-4 8 8" /><path d="M14 17h7v-7" /></>),
  "trending-up": stroke(<><path d="m3 17 6-6 4 4 8-8" /><path d="M14 7h7v7" /></>),
  equal: stroke(<><path d="M5 9h14" /><path d="M5 15h14" /></>),
  table: stroke(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></>),
  zap: stroke(<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />),
  warning: stroke(<><path d="M12 3 2 20h20L12 3z" /><path d="M12 9v5M12 17h.01" /></>),
  bell: stroke(<><path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9" /><path d="M10 21a2 2 0 0 0 4 0" /></>),
  megaphone: stroke(<><path d="m3 11 14-6v14L3 13v-2z" /><path d="M7 14v4a2 2 0 0 0 2 2h1" /></>),
  spark: stroke(<path d="M12 3v4M12 17v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M3 12h4M17 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8" />)
};

export type IconName = RsbuildIconName | keyof typeof STROKE_ICONS;

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  label?: string;
}

export function Icon({ name, size = 20, label, className, ...props }: IconProps) {
  if (RSBUILD_NAMES.has(name)) {
    return <RsbuildIcon name={name as RsbuildIconName} size={size} className={className} aria-label={label} aria-hidden={label ? undefined : true} />;
  }
  const Stroke = STROKE_ICONS[name];
  if (!Stroke) return null;
  return (
    <Stroke
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      {...props}
    />
  );
}
