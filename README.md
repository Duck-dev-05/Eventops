# EventOps

EventOps is a Tauri 2 + React desktop app for event preparation and live show control.

## Supabase cloud setup

The consolidated project status, remaining-work checklist, verification results, and apply-later database instructions are in [docs/README.md](docs/README.md).

Cloud mode is opt-in. Without both Vite variables below, EventOps continues to use its existing local SQLite database inside Tauri and its existing device-local account flow.

1. Create a Supabase project.
2. When ready, follow the [Project guide](docs/README.md). For a new project, run the complete setup file [`supabase/eventops_complete_setup.sql`](supabase/eventops_complete_setup.sql) in the Supabase SQL Editor as project owner. This step is not performed by the app build.
3. Copy the project URL and **publishable** key (or legacy `anon` key) from Supabase Project Settings → API Keys.
4. Create `.env.local` in the repository root:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

5. Restart `npm run dev` (Vite reads environment variables at startup) or rebuild the Tauri app. Enable email/password in Supabase Auth. For email confirmation or password reset, configure an SMTP provider in Supabase Auth settings.
6. For Google login, create a Google OAuth Web client in Google Cloud Console. In Supabase → Authentication → Providers → Google, enable Google and enter that OAuth client ID and client secret. Set the Google authorized redirect URI to `https://jwjzeppblhjuxbwmlock.supabase.co/auth/v1/callback` (or the callback URL shown by your Supabase project). In Supabase → Authentication → URL Configuration → Redirect URLs, add `eventops://login-callback` and, for Vite browser development, `http://localhost:1420`. Do not put the Google client secret in EventOps or any `VITE_` variable. Add the Google Web client ID (public, not the secret) to `.env.local` as `VITE_GOOGLE_CLIENT_ID=...` and restart; without it the Google button reports that sign-in is not configured. To show a browser "Login successful" page, host `public/auth-success.html` (for example on a static host), add its URL to Supabase Redirect URLs, and set `VITE_AUTH_SUCCESS_URL=<that URL>` in `.env.local`. It forwards the session to `eventops://login-callback`. Without it, sign-in returns straight to the app.
7. Rebuild and reinstall the packaged desktop app after enabling deep links (`npm run tauri -- build`). The desktop flow opens the system browser and returns to the app using `eventops://login-callback`. The desktop callback uses Supabase's implicit token response because the system browser and app WebView do not share the PKCE verifier storage; browser development returns to the app origin.
8. Create an account from the EventOps sign-in screen. New events created in cloud mode are owned by that Supabase user.

### Windows installer builds in GitHub Actions

The Windows installer workflow needs the public cloud settings at build time; configuration in your local `.env.local` is not included in GitHub Actions. In the repository, open **Settings → Secrets and variables → Actions → Variables** and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` using the values from your Supabase project. These are public client settings bundled into the application; never use a Supabase secret/service-role key here. The installer workflow intentionally fails if either variable is missing, rather than producing a local-only installer with Google login disabled. After setting them, push a commit to run the installer build, download the `EventOps-Windows` artifact, install it, and confirm the sign-in screen says **Secure cloud workspace**. Google OAuth must also be enabled in Supabase with the provider callback and `eventops://login-callback` redirect configured as described above.

For an existing Supabase project, first take a backup and review the single canonical setup file, [`supabase/eventops_complete_setup.sql`](supabase/eventops_complete_setup.sql), against the project before applying it in the SQL Editor. It is safe to rerun for the EventOps objects it owns, but it may update EventOps policies and functions; verify in staging first. Applying SQL is a separate deployment step; building the app does not update Supabase. If the browser reports `403` or `42501` for `rest/v1/events`, the setup can restore the required `authenticated` table grants and recreate EventOps policies without disabling RLS. If the request then succeeds but the event list is empty, the signed-in account has no event memberships yet. Create an event with that account or restore its membership using the project owner's SQL Editor.

The Supabase URL and publishable key are public client configuration and are bundled into the desktop app. **Never put a Supabase secret/service-role key, Google OAuth client secret, database password, SMTP password, or Gmail App Password in a `VITE_` variable or the desktop app.** PostgreSQL RLS is enabled by the setup. Event rows and event-scoped tables are visible only to event members; modifications require an owner/admin/member role. Team invitation SQL is included in the same setup file; the protected Edge Function and email template are separate server-side files and still require deployment/configuration.

## Current cloud-mode scope

Supabase Auth, database metadata, and private Storage binaries are wired for Media Center and Event Files. New uploads/replacements sync automatically; Media Center and audience playback fetch and cache cloud files on demand. Event files are shared with authorized event members and update live across clients. To transfer files that were already stored locally, sign in with the same account and use **Sync local files** in the relevant view (Media Center or Event Files). The private `eventops-media` bucket has a 100 MB per-file limit, with user-scoped access for Media Center and event-member access for Event Files. The existing SQLite database and local file library are **not** automatically migrated to Supabase. Back up and migrate existing data deliberately before switching a populated installation to cloud mode.

This initial mode uses Supabase as the primary store when configured; it does not yet provide offline synchronization or a SQLite cache in cloud mode. A signed-in user without event memberships sees an empty event workspace. Event creation assigns ownership to the current Supabase user.

## Local workspace backup and restore

In the installed desktop app with Supabase **not configured**, open **Settings → Local backup & restore** to download or verify a complete local workspace ZIP. It contains a SQLite snapshot, Media Center and Event Files binaries, and Event Files folder metadata. Backups are versioned and SHA-256 checksummed, capped at 512 MB, and exclude login sessions and credentials. Store backup files securely and separately from the PC; they may contain sensitive event documents.

Before restoring, EventOps verifies archive paths and checksums and validates the database schema, integrity and references. Restore replaces the current local workspace and therefore requires a separate pre-restore recovery download. Local backup/restore is disabled when Supabase is configured: it does not back up, restore, or overwrite cloud data. This workflow is not a substitute for tested Supabase database and Storage recovery.

## Development

### Windows 7 compatibility (best effort)

The frontend build targets Chromium 109, the final Edge/WebView generation available for Windows 7, and applies a simpler fallback presentation when modern CSS color mixing is unavailable. This is a frontend compatibility measure only; it does **not** make the current native desktop build Windows 7-compatible. The native project currently uses Tauri 2.12, Rust 2024 edition, and plugins that require Tauri 2.12, so producing a Windows 7 desktop installer would require a separately tested rollback of Tauri, its plugins, Rust edition/toolchain, and related dependencies. Windows 7 and its WebView2 runtime are out of support, so any such build would be unsupported and would need testing on a real Windows 7 device. Do not use it for sensitive data unless you accept the security risks of an unpatched operating system and browser runtime.

```sh
npm install
npm run dev
npm run build
npm test
```

To test the native desktop app during development, run:

```sh
npm run tauri dev
```

With `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set in the root `.env.local`, the Tauri app uses the configured Supabase cloud database and private file storage for cloud-enabled features; without them, it uses the local SQLite database. Restart the dev command after changing `.env.local`.

To build the packaged desktop app, run:

```sh
npm run tauri build
```

The frontend build runs automatically as part of the Tauri build.
