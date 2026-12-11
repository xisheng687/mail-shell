import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'ms-btn',
        variant === 'primary' && 'ms-btn-primary',
        variant === 'ghost' && 'ms-btn-ghost',
        variant === 'danger' && 'ms-btn-danger',
        size === 'sm' && 'ms-btn-sm',
        className,
      )}
      {...rest}
    />
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  pill?: boolean;
}

export function Input({ pill, className, ...rest }: InputProps) {
  return <input className={cx('ms-input', pill && 'ms-pill-control', className)} {...rest} />;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  pill?: boolean;
}

export function Select({ pill, className, ...rest }: SelectProps) {
  return <select className={cx('ms-select', pill && 'ms-pill-control', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('ms-textarea', className)} {...rest} />;
}

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('ms-panel', className)} {...rest} />;
}

export function SubPanel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('ms-subpanel', className)} {...rest} />;
}

export interface SelectableCardProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
}

export function SelectableCard({
  selected = false,
  type = 'button',
  className,
  ...rest
}: SelectableCardProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cx('ms-select-card text-left cursor-pointer', className)}
      {...rest}
    />
  );
}

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

export interface SegmentedControlProps<T extends string = string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'md' | 'sm';
  role?: 'group' | 'tablist';
  ariaLabel?: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = 'md',
  role = 'group',
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      className={cx('ms-seg', size === 'sm' && 'ms-seg-sm', className)}
      role={role}
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role={role === 'tablist' ? 'tab' : undefined}
            aria-pressed={role === 'group' ? active : undefined}
            aria-selected={role === 'tablist' ? active : undefined}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'purple';
}

export function Badge({ tone = 'neutral', className, ...rest }: BadgeProps) {
  return (
    <span
      className={cx(
        'ms-pill',
        tone === 'info' && 'ms-pill-acc',
        tone === 'success' && 'ms-pill-good',
        tone === 'warning' && 'ms-pill-warn',
        tone === 'danger' && 'ms-pill-crit',
        tone === 'purple' && 'ms-pill-purple',
        className,
      )}
      {...rest}
    />
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, actions, className }: PageHeaderProps) {
  return (
    <div className={cx('flex flex-wrap items-center justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold text-[var(--ms-text-primary)] m-0 leading-6">
          {title}
        </h2>
        {subtitle && (
          <p className="text-[12px] text-[var(--ms-text-muted)] m-0 mt-0.5">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
