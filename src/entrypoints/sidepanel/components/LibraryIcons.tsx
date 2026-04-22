import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </IconBase>
  );
}

export function FilterIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 6h16l-6.5 7.2v5.1l-3 1.7v-6.8L4 6Z" />
    </IconBase>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.5 8.5A2.5 2.5 0 0 1 6 6h3.2l1.7 2H18a2.5 2.5 0 0 1 2.5 2.5V16A2.5 2.5 0 0 1 18 18.5H6A2.5 2.5 0 0 1 3.5 16V8.5Z" />
    </IconBase>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 11A7.5 7.5 0 1 0 7 5.8" />
      <path d="M4.5 4.5v4h4" />
      <path d="M12 8.5V12l2.5 1.5" />
    </IconBase>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 19.5 8 18l9-9a2.1 2.1 0 0 0-3-3l-9 9-1.5 3.5Z" />
      <path d="m13 7 4 4" />
    </IconBase>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4" y="5" width="16" height="4" rx="1.5" />
      <path d="M6 9h12v8.5A2.5 2.5 0 0 1 15.5 20h-7A2.5 2.5 0 0 1 6 17.5V9Z" />
      <path d="M10 13h4" />
    </IconBase>
  );
}

export function StorageIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 9.5h14" />
      <path d="M6 6.5h12A2.5 2.5 0 0 1 20.5 9v6A2.5 2.5 0 0 1 18 17.5H6A2.5 2.5 0 0 1 3.5 15V9A2.5 2.5 0 0 1 6 6.5Z" />
      <path d="M8.5 13.5h.01" />
      <path d="M11.5 13.5h4" />
    </IconBase>
  );
}

export function PlusCircleIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8.5v7" />
      <path d="M8.5 12h7" />
    </IconBase>
  );
}

export function SettingsCogIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 4V6.1" />
      <path d="M12 17.9V20" />
      <path d="M4 12h2.1" />
      <path d="M17.9 12H20" />
      <path d="m6.4 6.4 1.45 1.45" />
      <path d="m16.15 16.15 1.45 1.45" />
      <path d="m17.6 6.4-1.45 1.45" />
      <path d="m7.85 16.15-1.45 1.45" />
    </IconBase>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 7h15" />
      <path d="M9 7V4.9A.9.9 0 0 1 9.9 4h4.2a.9.9 0 0 1 .9.9V7" />
      <path d="m6.2 7 .9 11.1a1.8 1.8 0 0 0 1.8 1.6h6.2a1.8 1.8 0 0 0 1.8-1.6L17.8 7" />
      <path d="M10 10.2v5.8" />
      <path d="M14 10.2v5.8" />
    </IconBase>
  );
}
