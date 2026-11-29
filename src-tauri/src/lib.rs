mod db;
mod display;
mod team;

use std::sync::Mutex;
use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
#[cfg(all(any(windows, target_os = "linux"), not(debug_assertions)))]
use tauri_plugin_deep_link::DeepLinkExt;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[derive(Default)]
struct PendingOAuthUrl(Mutex<Option<String>>);

#[tauri::command]
fn take_pending_oauth_url(state: State<'_, PendingOAuthUrl>) -> Option<String> {
    state.0.lock().ok()?.take()
}

/// Opens an HTTP(S) URL in the user's default browser.
#[tauri::command]
fn open_external_url(_app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only HTTP(S) URLs can be opened externally.".into());
    }
    use tauri_plugin_opener::OpenerExt;
    _app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| format!("Could not open the browser: {error}"))
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().manage(PendingOAuthUrl::default());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        if let Some(url) = argv.iter().find(|arg| arg.starts_with("eventops://")) {
            if let Ok(mut pending) = app.state::<PendingOAuthUrl>().0.lock() {
                *pending = Some(url.clone());
            }
            let _ = app.emit("eventops:oauth-url", url.clone());
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
    }));

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // The development scheme is already registered to target/debug/eventops.exe.
            // Avoid rewriting the Windows registry on every dev launch; release builds
            // still register their protocol handler during setup.
            #[cfg(all(any(windows, target_os = "linux"), not(debug_assertions)))]
            if let Err(error) = app.deep_link().register_all() {
                eprintln!("[eventops] deep-link registration skipped: {error}");
            }
            let database = db::open(app.handle())
                .map_err(|error| format!("database could not be opened: {error}"))?;
            app.manage(database);
            // Main window is built here (not in tauri.conf.json) so window.open popups, such as Google sign-in, are allowed.
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("EventOps")
                .inner_size(1280.0, 820.0)
                .min_inner_size(960.0, 640.0)
                .on_new_window(|_, _| NewWindowResponse::Allow)
                // Let files dragged from Explorer reach the page as HTML drop events (the Files drop zone reads them).
                .disable_drag_drop_handler();
            // Dev builds keep their browser profile next to the dev database, so an
            // orphaned WebView2 process from an earlier run cannot lock the shared
            // per-machine profile ("the requested resource is in use").
            #[cfg(debug_assertions)]
            let window = window.data_directory(
                std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("..")
                    .join("data")
                    .join("webview"),
            );
            window
                .build()
                .map_err(|error| format!("main window could not be created: {error}"))?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            take_pending_oauth_url,
            open_external_url,
            display::detect_displays,
            display::capture_display,
            db::db_snapshot,
            db::create_local_backup,
            db::validate_local_backup,
            db::restore_local_backup,
            db::event_save,
            db::task_save,
            db::task_delete,
            db::schedule_save,
            db::schedule_swap,
            db::schedule_delete,
            db::activity_log,
            db::cue_status_set,
            db::cue_advance,
            db::cue_save,
            db::zone_save,
            db::incident_save,
            db::media_save,
            db::media_delete,
            team::team_member_save,
            team::crew_save,
            team::crew_remove,
            team::department_save,
            team::department_delete,
            team::role_save,
            team::role_delete,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
