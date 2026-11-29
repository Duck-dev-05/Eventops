/** Authentication uses Supabase when configured; otherwise it keeps the existing single-device local account. */
import { cloudConfigured, supabase } from "./supabase";

export interface Account {
  name: string;
  email: string;
  salt: string;
  hash: string;
}

export interface Session {
  name: string;
  email: string;
  picture?: string;
  requiresPasswordSetup?: boolean;
}

const ACCOUNT_KEY = "eventops.account";
const SESSION_KEY = "eventops.session";

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function cloudProfile(user: { email?: string; user_metadata: Record<string, unknown> }): Session {
  return {
    name: String(user.user_metadata.full_name ?? user.user_metadata.name ?? user.email ?? "EventOps user"),
    email: user.email ?? "",
    picture: typeof user.user_metadata.avatar_url === "string" ? user.user_metadata.avatar_url : undefined,
    requiresPasswordSetup: user.user_metadata.eventops_invited === true,
  };
}

export function getAccount(): Account | null {
  const raw = localStorage.getItem(ACCOUNT_KEY);
  return raw ? (JSON.parse(raw) as Account) : null;
}

export function getSession(): Session | null {
  if (cloudConfigured) return null;
  const raw = localStorage.getItem(SESSION_KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export async function getCloudSession(): Promise<Session | null> {
  if (!cloudConfigured || !supabase) return getSession();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ? cloudProfile(data.session.user) : null;
}

export async function completeCloudOAuth(url: string): Promise<Session | null> {
  if (!supabase) return null;
  const parsed = new URL(url);
  const oauthError = parsed.searchParams.get("error_description") ?? parsed.searchParams.get("error");
  if (oauthError) throw new Error(oauthError);
  if (parsed.searchParams.has("code")) {
    const { error } = await supabase.auth.exchangeCodeForSession(url);
    if (error) throw error;
  }
  return getCloudSession();
}

export async function completeInvitation(password: string): Promise<Session> {
  if (!supabase || !cloudConfigured) throw new Error("Invitation acceptance requires the EventOps cloud workspace.");
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const { data, error } = await supabase.auth.updateUser({
    password,
    data: { eventops_invited: false },
  });
  if (error) throw error;
  if (!data.user) throw new Error("Could not finish setting up your EventOps account.");
  return cloudProfile(data.user);
}

export async function signIn(email: string, password: string): Promise<Session> {
  if (cloudConfigured && supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) throw error;
    if (!data.user) throw new Error("Sign-in completed without a user profile.");
    return cloudProfile(data.user);
  }
  const account = getAccount();
  if (!account) throw new Error("No account is set up on this device.");
  if (account.email !== email.trim().toLowerCase()) throw new Error("Email or password is incorrect.");
  const hash = await hashPassword(password, account.salt);
  if (hash !== account.hash) throw new Error("Email or password is incorrect.");
  const session = { name: account.name, email: account.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** Creates the first Supabase account in cloud mode, or the existing local account otherwise. */
export async function register(name: string, email: string, password: string): Promise<Session> {
  if (cloudConfigured && supabase) {
    if (password.length < 8) throw new Error("Password must be at least 8 characters.");
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { data: { full_name: name.trim() } },
    });
    if (error) throw error;
    if (!data.user) throw new Error("Account could not be created.");
    if (!data.session) throw new Error("Check your email to confirm your account, then sign in.");
    return cloudProfile(data.user);
  }
  if (getAccount()) throw new Error("An account already exists on this device.");
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const account: Account = {
    name: name.trim(),
    email: email.trim().toLowerCase(),
    salt,
    hash: await hashPassword(password, salt),
  };
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  const session = { name: account.name, email: account.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

/** Google Identity Services only authenticates local mode; cloud mode requires Supabase OAuth setup. */
export function startSession(session: Session): Session {
  if (!cloudConfigured) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY);
  if (cloudConfigured && supabase) void supabase.auth.signOut();
}
