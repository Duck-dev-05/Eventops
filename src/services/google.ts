/**
 * Google sign-in for EventOps.
 * Uses Google Identity Services (token client). The user approves in a Google popup,
 * then the app reads the basic profile (name, email) from Google's userinfo endpoint.
 * Requires VITE_GOOGLE_CLIENT_ID (a Web OAuth client ID with this app's origin allowed).
 */

import type { Session } from "./auth";
import { isTauri } from "@tauri-apps/api/core";
import { cloudConfigured, openGoogleAuth, supabase } from "./supabase";

const GIS_SRC = "https://accounts.google.com/gsi/client";
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

interface TokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string }) => void;
  }): { requestAccessToken(opts?: { prompt?: string }): void };
}

declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth2 } };
  }
}

export const googleConfigured = Boolean(CLIENT_ID);

let loading: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      reject(new Error("Could not load Google sign-in. Check your connection."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

function requestAccessToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID!,
      scope: "openid email profile",
      callback: (r) => (r.access_token ? resolve(r.access_token) : reject(new Error("Google sign-in was cancelled."))),
      error_callback: () => reject(new Error("Google sign-in was cancelled.")),
    });
    client.requestAccessToken({ prompt: "select_account" });
  });
}

/** Loads the Google script ahead of the click so the popup opens from the user's click. */
export function preloadGoogleScript() {
  if (CLIENT_ID) loadGoogleScript().catch(() => undefined);
}

/** Opens the Google popup and returns the signed-in profile as a session. */
export async function signInWithGoogle(): Promise<Session | null> {
  if (cloudConfigured && supabase) {
    // Desktop: the deep link by default. Set VITE_AUTH_SUCCESS_URL to a hosted success page that forwards the session to the app.
    const successUrl = import.meta.env.VITE_AUTH_SUCCESS_URL as string | undefined;
    const redirectTo = isTauri() ? (successUrl || "eventops://login-callback") : window.location.origin;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) throw error;
    if (!data.url) throw new Error("Google sign-in could not be started.");
    await openGoogleAuth(data.url);
    return null;
  }
  if (!CLIENT_ID) {
    throw new Error("Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID and restart the app.");
  }
  await loadGoogleScript();
  const token = await requestAccessToken();
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Could not read your Google profile.");
  const profile = (await res.json()) as { name?: string; email?: string; picture?: string };
  if (!profile.email) throw new Error("Google did not return an email address.");
  return {
    name: profile.name ?? profile.email,
    email: profile.email.toLowerCase(),
    picture: profile.picture,
  };
}
