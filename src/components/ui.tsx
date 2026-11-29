import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import type { EventStatus } from "../data";
import { IconArrowUpRight, IconSearch, IconX } from "./icons";

/* ---------- Button ---------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
}

export function Button({ variant = "secondary", size = "md", className = "", children, ...rest }: ButtonProps) {
  return (
    <button className={`btn btn--${variant} ${size === "md" ? "" : `btn--${size}`} ${className}`} {...rest}>
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}

export function IconButton({ label, className = "", children, ...rest }: IconButtonProps) {
  return (
    <button className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

/* ---------- Stat card ---------- */

export function StatCard({
  label,
  value,
  delta,
  positive = true,
  hint,
}: {
  label: string;
  value: string;
  delta?: string;
  positive?: boolean;
  hint?: string;
}) {
  return (
    <Card className="stat-card">
      <p className="stat-card__label">{label}</p>
      <div className="stat-card__row">
        <span className="stat-card__value">{value}</span>
        {delta && (
          <span className={`stat-card__delta ${positive ? "" : "stat-card__delta--down"}`}>
            <IconArrowUpRight size={12} />
            {delta}
          </span>
        )}
      </div>
      {hint && <p className="stat-card__hint">{hint}</p>}
    </Card>
  );
}

/* ---------- Badge ---------- */

const statusLabel: Record<EventStatus, string> = {
  live: "Live",
  upcoming: "Upcoming",
  draft: "Draft",
  completed: "Completed",
};

export function StatusBadge({ status }: { status: EventStatus }) {
  return (
    <span className={`badge badge--${status}`}>
      {status === "live" && <span className="badge__dot badge__dot--pulse" />}
      {statusLabel[status]}
    </span>
  );
}

export function Tag({ tone = "neutral", children }: { tone?: "neutral" | "high" | "medium" | "low"; children: ReactNode }) {
  return <span className={`tag tag--${tone}`}>{children}</span>;
}

/* ---------- Card ---------- */

export function Card({ className = "", interactive = false, children }: { className?: string; interactive?: boolean; children: ReactNode }) {
  return <section className={`card ${interactive ? "card--interactive" : ""} ${className}`}>{children}</section>;
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <header className="card__header">
      <div>
        <h3 className="card__title">{title}</h3>
        {subtitle && <p className="card__subtitle">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

/* ---------- Page header ---------- */

/**
 * Standard page masthead: an uppercase section eyebrow, the title, an
 * optional subtitle and a right-aligned action cluster. Every top-level
 * view uses it so the hierarchy stays identical across the app.
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  meta,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="page__header">
      <div>
        {eyebrow && <p className="page__eyebrow">{eyebrow}</p>}
        <h1 className="page__title">{title}</h1>
        {subtitle && <p className="page__subtitle">{subtitle}</p>}
        {meta && <div className="page__meta">{meta}</div>}
      </div>
      {actions && <div className="page__actions">{actions}</div>}
    </header>
  );
}

/* ---------- Inputs ---------- */

export function SearchInput({
  value,
  onChange,
  placeholder,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`search-input ${className}`}>
      <IconSearch size={16} />
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
      />
      {value && (
        <button className="search-input__clear" aria-label="Clear search" onClick={() => onChange("")}>
          <IconX size={13} />
        </button>
      )}
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="text-input" {...props} />;
}

export function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="select">
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ---------- Filter chips ---------- */

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="chip-group" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          className={`chip ${value === o.value ? "chip--active" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="chip__count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Misc ---------- */

export function ProgressBar({ value, tone = "accent" }: { value: number; tone?: "accent" | "success" }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)}>
      <div
        className={`progress__fill progress__fill--${tone}`}
        style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }}
      />
    </div>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const ini = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return <span className={`avatar avatar--${size}`}>{ini}</span>;
}

export function EmptyState({ icon, title, hint, action }: { icon: ReactNode; title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">{icon}</div>
      <p className="empty-state__title">{title}</p>
      <p className="empty-state__hint">{hint}</p>
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

/* ---------- Dialogs ---------- */

/** Modal shell matching the Create event dialog. Closes on Escape or backdrop click. */
export function Modal({
  title,
  subtitle,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal ${wide ? "modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal__header">
          <div>
            <h2 className="modal__title">{title}</h2>
            {subtitle && <p className="modal__subtitle">{subtitle}</p>}
          </div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div className="modal__form">
        <p className="modal__hint-text">{message}</p>
      </div>
      <footer className="modal__footer modal__footer--end">
        <div className="modal__footer-actions">
          <Button variant="ghost" type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" type="button" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </footer>
    </Modal>
  );
}
