import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const cloudConfigured = Boolean(url && publishableKey);
export const supabase: SupabaseClient | null = cloudConfigured
  ? createClient(url!, publishableKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        // Desktop uses the implicit flow (see README): the PKCE verifier lives in the
        // WebView, so a code returned through the system browser cannot be exchanged.
        flowType: isTauri() ? "implicit" : "pkce",
      },
    })
  : null;

export async function openGoogleAuth(url: string) {
  if (isTauri()) {
    console.info("[eventops] opening Google sign-in in system browser:", new URL(url).host);
    await invoke("open_external_url", { url });
    return;
  }
  window.location.assign(url);
}

const handledOAuthTokens = new Set<string>();
const handledOAuthCodes = new Set<string>();

export async function initializeCloudOAuth(onError: (error: unknown) => void, onSession: (session: { name: string; email: string; picture?: string; requiresPasswordSetup?: boolean } | null) => void): Promise<() => void> {
  if (!supabase) return () => undefined;
  let active = true;
  const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    onSession(user ? {
      name: String(user.user_metadata.full_name ?? user.user_metadata.name ?? user.email ?? "EventOps user"),
      email: user.email ?? "",
      picture: typeof user.user_metadata.avatar_url === "string" ? user.user_metadata.avatar_url : undefined,
      requiresPasswordSetup: user.user_metadata.eventops_invited === true,
    } : null);
  });
  const handleUrl = async (url: string) => {
    try {
      const parsed = new URL(url);
      const isAllowedCallback = isTauri()
        ? parsed.protocol === "eventops:" && parsed.hostname === "login-callback"
        : parsed.origin === window.location.origin;
      if (!isAllowedCallback) return;
      const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
      const oauthError = parsed.searchParams.get("error_description")
        ?? parsed.searchParams.get("error")
        ?? hash.get("error_description")
        ?? hash.get("error");
      if (oauthError) throw new Error(oauthError);
      const code = parsed.searchParams.get("code");
      if (code && !handledOAuthCodes.has(code)) {
        handledOAuthCodes.add(code);
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          handledOAuthCodes.delete(code);
          throw error;
        }
        if (!isTauri() && window.location.href === url) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      if (accessToken && refreshToken) {
        const tokenKey = `${accessToken.slice(0, 24)}:${refreshToken.slice(0, 24)}`;
        if (!handledOAuthTokens.has(tokenKey)) {
          handledOAuthTokens.add(tokenKey);
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) {
            handledOAuthTokens.delete(tokenKey);
            throw error;
          }
          if (!isTauri() && window.location.href === url) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }
      }
    } catch (error) {
      if (active) {
        onError(error);
        window.dispatchEvent(new CustomEvent("eventops:oauth-error", { detail: error instanceof Error ? error.message : String(error) }));
      }
    }
  };
  const unlistenDeepLink = isTauri() ? await onOpenUrl((urls) => { for (const url of urls) void handleUrl(url); }) : () => undefined;
  const unlistenSingleInstance = isTauri()
    ? await listen<string>("eventops:oauth-url", (event) => { void handleUrl(event.payload); })
    : () => undefined;
  const current = isTauri() ? await getCurrent() : [window.location.href];
  if (current) for (const url of current) await handleUrl(url);
  if (isTauri()) {
    const pendingUrl = await invoke<string | null>("take_pending_oauth_url");
    if (pendingUrl) await handleUrl(pendingUrl);
  }
  return () => {
    active = false;
    unlistenDeepLink();
    unlistenSingleInstance();
    authListener.subscription.unsubscribe();
  };
}

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error("Cloud database is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local, then restart EventOps.");
  }
  return supabase;
}
