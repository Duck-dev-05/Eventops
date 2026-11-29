import { useEffect, useRef, useState } from "react";
import { type Session } from "../services/auth";
import { IconChevronDown, IconLogout, IconSettings } from "./icons";

function initials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function ProfileAvatar({ session, className = "avatar" }: { session: Session; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (session.picture && !failed) {
    return (
      <img
        className={`${className} avatar--photo`}
        src={session.picture}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return <span className={className}>{initials(session.name)}</span>;
}

export function ProfileMenu({
  session,
  onOpenSettings,
  onSignOut,
}: {
  session: Session;
  collapsed?: boolean;
  onOpenSettings: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="profile" ref={rootRef}>
      <button
        type="button"
        className="profile__trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={session.name}
      >
        <ProfileAvatar session={session} className="avatar" />
        <span className="profile__summary">
          <span className="profile__name">{session.name}</span>
        </span>
        <IconChevronDown size={13} style={{ color: "var(--text-tertiary)" }} />
      </button>

      {open && (
        <div className="profile__menu" role="menu">
          <div className="profile__header">
            <ProfileAvatar session={session} className="avatar avatar--lg" />
            <div className="profile__summary">
              <span className="profile__name">{session.name}</span>
              <span className="profile__mail">{session.email}</span>
            </div>
          </div>
          <button
            type="button"
            className="profile__item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
          >
            <IconSettings size={15} />
            Settings
          </button>
          <button
            type="button"
            className="profile__item profile__item--danger"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
          >
            <IconLogout size={15} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
