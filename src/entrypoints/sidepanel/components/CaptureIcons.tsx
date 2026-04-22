import type { SVGProps } from 'react';
import type { CaptureLogIconKey } from '../../../lib/capture-log';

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

export function BackArrowIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M19 12H5" />
      <path d="m11 18-6-6 6-6" />
    </IconBase>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m8 6 9 6-9 6V6Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="7.5" y="7.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5.5" y="10" width="13" height="9" rx="2" fill="currentColor" opacity="0.2" stroke="currentColor" />
      <path d="M8.5 10V8.3A3.5 3.5 0 0 1 12 4.8a3.5 3.5 0 0 1 3.5 3.5V10" />
    </IconBase>
  );
}

export function HistoryEmptyIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 11A7.5 7.5 0 1 0 7 5.8" />
      <path d="M4.5 4.5v4h4" />
      <path d="M12 8.5V12l2.5 1.5" />
    </IconBase>
  );
}

function ClickActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6.5 4.5 4 12 1.8-4.3 4.2-1.8-10-5.9Z" />
    </IconBase>
  );
}

function InputActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4.5" y="6" width="15" height="12" rx="2.2" />
      <path d="M7.5 10h.01" />
      <path d="M10.5 10h.01" />
      <path d="M13.5 10h.01" />
      <path d="M16.5 10h.01" />
      <path d="M7.5 14h9" />
    </IconBase>
  );
}

function NavigateActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7 17 17 7" />
      <path d="M9 7h8v8" />
      <path d="M6 11v7h7" />
    </IconBase>
  );
}

function ScrollActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 5v14" />
      <path d="m8.5 8.5 3.5-3.5 3.5 3.5" />
      <path d="m8.5 15.5 3.5 3.5 3.5-3.5" />
    </IconBase>
  );
}

function SelectActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5" y="5.5" width="14" height="13" rx="2" />
      <path d="M8 9h6" />
      <path d="M8 12h8" />
      <path d="m9 15 1.5 1.5L15 12" />
    </IconBase>
  );
}

function CheckboxActionIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5.5" y="5.5" width="13" height="13" rx="2.2" />
      <path d="m8.7 12.3 2.2 2.2 4.5-5" />
    </IconBase>
  );
}

export function CaptureActionIcon({
  iconKey,
  ...props
}: IconProps & { iconKey: CaptureLogIconKey }) {
  switch (iconKey) {
    case 'input':
      return <InputActionIcon {...props} />;
    case 'navigate':
      return <NavigateActionIcon {...props} />;
    case 'scroll':
      return <ScrollActionIcon {...props} />;
    case 'select':
      return <SelectActionIcon {...props} />;
    case 'checkbox':
      return <CheckboxActionIcon {...props} />;
    case 'click':
    default:
      return <ClickActionIcon {...props} />;
  }
}
