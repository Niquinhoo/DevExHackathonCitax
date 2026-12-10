import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base(size = 16): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
}

export function IconVault({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <circle cx="8" cy="8" r="2.1" />
      <path d="M8 5.9v-.8M8 10.9v-.8M10.1 8h.8M5.1 8h.8" />
    </svg>
  );
}

export function IconHome({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M2.5 7.2 8 2.5l5.5 4.7V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V7.2Z" />
      <path d="M6.2 14v-4h3.6v4" />
    </svg>
  );
}

export function IconSend({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M3.5 12.5 12.5 3.5" />
      <path d="M6 3.5h6.5V10" />
    </svg>
  );
}

export function IconArrowDown({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M8 3v9.5" />
      <path d="m4.5 9 3.5 3.5L11.5 9" />
    </svg>
  );
}

export function IconShield({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M8 1.8 13 3.8v3.9c0 3.1-2.1 5.5-5 6.5-2.9-1-5-3.4-5-6.5V3.8L8 1.8Z" />
      <path d="m5.8 8.1 1.5 1.5 3-3.2" />
    </svg>
  );
}

export function IconWallet({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
      <path d="M10.5 7.5H14v2h-3.5a1 1 0 0 1 0-2Z" />
    </svg>
  );
}

export function IconPullRequest({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <circle cx="4.5" cy="3.8" r="1.5" />
      <circle cx="4.5" cy="12.2" r="1.5" />
      <circle cx="11.5" cy="12.2" r="1.5" />
      <path d="M4.5 5.3v5.4M8.5 3.8h1.5a1.5 1.5 0 0 1 1.5 1.5v5.4M9.8 2.5 8.5 3.8l1.3 1.3" />
    </svg>
  );
}

export function IconStream({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M2.5 11.5 6 8l2.5 2.5L13.5 5" />
      <path d="M10.5 5h3v3" />
    </svg>
  );
}

export function IconAudit({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <circle cx="7.2" cy="7.2" r="4.5" />
      <path d="m10.7 10.7 2.8 2.8" />
      <path d="m5.5 7.2 1.2 1.2 2.4-2.5" />
    </svg>
  );
}

export function IconBell({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M4 6.5a4 4 0 0 1 8 0c0 2.8 1.2 4 1.5 4.5H2.5c.3-.5 1.5-1.7 1.5-4.5Z" />
      <path d="M6.5 13a1.6 1.6 0 0 0 3 0" />
    </svg>
  );
}

export function IconDownload({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M8 2.5v7.5M5 7.5 8 10.5l3-3" />
      <path d="M2.5 12.5h11" />
    </svg>
  );
}

export function IconChevronDown({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

export function IconChevronRight({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

export function IconPlus({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

export function IconCheck({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="m3.2 8.4 3.1 3.1 6.5-6.8" />
    </svg>
  );
}

export function IconX({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

export function IconExternal({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5" />
      <path d="M11.5 9v3a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V6A1.5 1.5 0 0 1 4 4.5h3" />
    </svg>
  );
}

export function IconCopy({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
      <path d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" />
    </svg>
  );
}

export function IconKey({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <circle cx="5.5" cy="8" r="2.7" />
      <path d="M8.2 8h5.3M11.5 8v2.2M13.5 8v1.6" />
    </svg>
  );
}

export function IconRefresh({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <path d="M13 8a5 5 0 1 1-1.4-3.5L13 6" />
      <path d="M13 2.8V6H9.8" />
    </svg>
  );
}
