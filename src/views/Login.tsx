import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import "../styles/auth.css";
import { completeInvitation, register, signIn, startSession, type Session } from "../services/auth";
import { googleConfigured, preloadGoogleScript, signInWithGoogle } from "../services/google";
import { cloudConfigured } from "../services/supabase";
import { Button, Field, TextInput } from "../components/ui";
import { LogoMark } from "../components/Logo";
import { IconActivity, IconCalendar, IconMonitor, type IconProps } from "../components/icons";

const features: { icon: (p: IconProps) => ReactNode; title: string; desc: string }[] = [
  { icon: IconCalendar, title: "Plan & staff", desc: "Events, schedules, tasks and crew in one place" },
  { icon: IconActivity, title: "Run live", desc: "Broadcast show control and cue rundowns" },
  { icon: IconMonitor, title: "Displays & outputs", desc: "Route screens, preview captures and run tests" },
];

type Mode = "signin" | "register" | "invitation";

function GoogleMark() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.5 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1C3.4 21.3 7.4 24 12 24z" />
      <path fill="#FBBC05" d="M5.4 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.6.4-2.4V6.5H1.4C.5 8.3 0 10.1 0 12s.5 3.7 1.4 5.5l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.4 0 3.4 2.7 1.4 6.5l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
    </svg>
  );
}

function InputIcon({ children }: { children: ReactNode }) {
  return (
    <svg className="auth__input-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Sign-in screen shown when the app starts, before the dashboard. Also hosts account creation. */
export function Login({ onSignedIn, invitationSetup = false }: { onSignedIn: (s: Session) => void; invitationSetup?: boolean }) {
  const [mode, setMode] = useState<Mode>(invitationSetup ? "invitation" : "signin");
  useEffect(() => { if (!cloudConfigured) preloadGoogleScript(); }, []);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googlePending, setGooglePending] = useState(false);

  useEffect(() => {
    const handleOAuthError = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setError(detail || "Google sign-in could not be completed. Please try again.");
      setGooglePending(false);
      setBusy(false);
    };
    window.addEventListener("eventops:oauth-error", handleOAuthError);
    return () => window.removeEventListener("eventops:oauth-error", handleOAuthError);
  }, []);

  useEffect(() => {
    if (!googlePending) return;
    const timeout = window.setTimeout(() => {
      setGooglePending(false);
      setBusy(false);
      setError("We haven't received the Google sign-in yet. If you finished in the browser, reopen EventOps; otherwise try again.");
    }, 180_000);
    return () => window.clearTimeout(timeout);
  }, [googlePending]);

  const registering = mode === "register";
  const settingUpInvitation = mode === "invitation";

  function switchMode(next: Mode) {
    setError(null);
    setPassword("");
    setConfirm("");
    setMode(next);
  }

  async function continueWithGoogle() {
    setError(null);
    setBusy(true);
    try {
      const session = await signInWithGoogle();
      if (session) {
        onSignedIn(startSession(session));
      } else if (cloudConfigured) {
        setGooglePending(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if ((registering || settingUpInvitation) && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      onSignedIn(settingUpInvitation
        ? await completeInvitation(password)
        : registering ? await register(name, email, password) : await signIn(email, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth__layout">
        <section className="auth__hero">
          <div className="auth__brand">
            <LogoMark size={38} />
            <span className="auth__name">EventOps</span>
          </div>

          <span className="auth__status">
            <span className="auth__status-dot" />
            {cloudConfigured ? "Secure cloud workspace" : "Local workspace ready"}
          </span>

          <div>
            <h2 className="auth__headline">
              Run every event from <span className="auth__headline-accent">one studio deck.</span>
            </h2>
            <p className="auth__lead">Plan, rehearse, cue, and monitor live production without switching tools.</p>
          </div>

          <ul className="auth__features">
            {features.map(({ icon: Icon, title, desc }) => (
              <li key={title}>
                <span className="auth__feature-icon">
                  <Icon size={17} />
                </span>
                <span>
                  <span className="auth__feature-title">{title}</span>
                  <span className="auth__feature-desc">{desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="auth__card-wrap">
          <form className="auth__card" onSubmit={submit}>
            {!settingUpInvitation && <div className="auth__mode-tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={!registering}
                className={`auth__mode-tab ${!registering ? "auth__mode-tab--active" : ""}`}
                onClick={() => switchMode("signin")}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={registering}
                className={`auth__mode-tab ${registering ? "auth__mode-tab--active" : ""}`}
                onClick={() => switchMode("register")}
              >
                Create account
              </button>
            </div>}

            <header>
              <h1 className="auth__title">{settingUpInvitation ? "Accept your invitation" : registering ? "Create your account" : "Welcome back"}</h1>
              <p className="auth__hint">
                {settingUpInvitation
                  ? "Choose a password to finish joining your event team."
                  : registering
                    ? cloudConfigured ? "Create your EventOps cloud account." : "Set up the account for this device."
                    : "Sign in to continue to your Studio OS dashboard."}
              </p>
            </header>

            {registering && !settingUpInvitation && (
              <Field label="Name">
                <div className="auth__input-wrap">
                  <InputIcon>
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21a8 8 0 0 1 16 0" />
                  </InputIcon>
                  <TextInput
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    placeholder="Your name"
                    required
                  />
                </div>
              </Field>
            )}

            {!settingUpInvitation && <Field label="Email">
              <div className="auth__input-wrap">
                <InputIcon>
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </InputIcon>
                <TextInput
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                />
              </div>
            </Field>}

            <Field label={settingUpInvitation ? "Choose password" : "Password"}>
              <div className="auth__input-wrap auth__input-wrap--password">
                <InputIcon>
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </InputIcon>
                <TextInput
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={registering || settingUpInvitation ? "new-password" : "current-password"}
                  placeholder={registering || settingUpInvitation ? "At least 8 characters" : "Enter your password"}
                  minLength={registering || settingUpInvitation ? 8 : undefined}
                  required
                />
                <button
                  type="button"
                  className="auth__toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <InputIcon>
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                  </InputIcon>
                </button>
              </div>
            </Field>

            {(registering || settingUpInvitation) && (
              <Field label="Confirm password">
                <div className="auth__input-wrap">
                  <InputIcon>
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </InputIcon>
                  <TextInput
                    type={showPassword ? "text" : "password"}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Repeat your password"
                    required
                  />
                </div>
              </Field>
            )}

            {error && <p className="auth__error" role="alert">{error}</p>}

            <Button variant="primary" type="submit" className="auth__submit" disabled={busy}>
              {busy
                ? settingUpInvitation ? "Finishing invitation…" : registering ? "Creating account…" : "Signing in…"
                : settingUpInvitation ? "Finish and join event" : registering ? "Create account" : "Sign in"}
            </Button>

            {!settingUpInvitation && <>
            <p className="auth__divider">or</p>

            <Button variant="secondary" type="button" className="auth__google" onClick={continueWithGoogle} disabled={busy || (!cloudConfigured && !googleConfigured)}>
              <GoogleMark />
              {googlePending ? "Waiting for Google sign-in…" : "Continue with Google"}
            </Button>
            {!cloudConfigured && !googleConfigured && <p className="auth__hint" role="status">Google sign-in isn’t configured in this build. Configure the cloud connection or Google client ID, then rebuild the app.</p>}
            {googlePending && (
              <div className="auth__oauth-pending" role="status" aria-live="polite">
                <span className="auth__spinner" aria-hidden="true" />
                <span>Finish signing in in your browser. EventOps will continue automatically when Google returns you here.</span>
                <button type="button" onClick={() => { setGooglePending(false); setBusy(false); }}>Cancel</button>
              </div>
            )}
            </>}
          </form>
        </div>

        <p className="auth__footer">EventOps Studio OS · {cloudConfigured ? "Supabase cloud" : "Local workspace"}</p>
      </div>
    </div>
  );
}
