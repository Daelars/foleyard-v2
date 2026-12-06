import { Button, Icon, resolveColor, type ColorValue, type IconName } from 'dotlight';

export function Swatch({ color, size = 9 }: { color: ColorValue; size?: number }) {
  const hex = resolveColor(color);
  return (
    <span
      className="swatch"
      style={{ width: size, height: size, background: hex, boxShadow: `0 0 7px ${hex}` }}
      aria-hidden
    />
  );
}

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="metric">
      <span className="metric__label">{label}</span>
      <span className="metric__value">{value}</span>
    </span>
  );
}

export interface MetaProps {
  icon: IconName;
  value: string;
  sub?: string;
  title?: string;
}

export function Meta({ icon, value, sub, title }: MetaProps) {
  return (
    <div className="bench-meta__item" title={title}>
      <span className="bench-meta__icon">
        <Icon name={icon} size={13} />
      </span>
      <span className="bench-meta__text">
        <span className="bench-meta__value">{value}</span>
        {sub !== undefined && <span className="bench-meta__sub">{sub}</span>}
      </span>
    </div>
  );
}

export function CopyButton({ onClick, copied }: { onClick: () => void; copied: boolean }) {
  return (
    <Button size="sm" variant="soft" onClick={onClick}>
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}
