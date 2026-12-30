mod clipboard_sync;
mod connection_manager;
mod error;
mod internet;
mod network;
mod packaged;
mod security;

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tokio_rustls::TlsAcceptor;

use clipboard_sync::CLIPBOARD_MANAGER;
use connection_manager::{DeviceIdentity, CONNECTION_MANAGER};
use error::{lock, AppError, AppResult};
use network::{SystemInfo, TransferHistoryItem};

pub(crate) const CONTROL_PORT: u16 = 50321;
pub(crate) const DATA_PORT: u16 = 50322;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ConnectedDevice {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub tcp_port: u16,
    pub platform: String,
}

/// Everything Android needs to pair securely, encoded into the QR code.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PairingPayload {
    pub version: u8,
    pub ip: String,
    pub control_port: u16,
    pub data_port: u16,
    pub device_id: String,
    pub device_name: String,
    /// Certificate fingerprint Android must pin — this is what makes a
    /// self-signed certificate safe here.
    pub tls_fingerprint: String,
    pub public_key: String,
    /// One-time code the phone must prove it read before we accept it.
    pub pairing_code: String,
}

lazy_static::lazy_static! {
    // Keep the mDNS daemon alive for the entire process lifetime.
    static ref MDNS_DAEMON: Arc<Mutex<Option<mdns_sd::ServiceDaemon>>> =
        Arc::new(Mutex::new(None));

    static ref DEVICE_ID: Arc<Mutex<String>> = Arc::new(Mutex::new(String::new()));

    static ref SERVERS_STARTED: Arc<Mutex<bool>> = Arc::new(Mutex::new(false));
}

fn device_name() -> String {
    hostname().unwrap_or_else(|| "WindowsPC".to_string())
}

fn hostname() -> Option<String> {
    std::env::var("COMPUTERNAME")
        .ok()
        .or_else(|| std::env::var("HOSTNAME").ok())
        .filter(|s| !s.is_empty())
}

/// Stable per-install device id, persisted next to the security material.
fn load_or_create_device_id() -> AppResult<String> {
    let mut path = dirs::data_local_dir()
        .ok_or_else(|| AppError::Other("no local data directory".into()))?;
    path.push("Wasl");
    std::fs::create_dir_all(&path)?;
    path.push("device_id");

    if let Ok(existing) = std::fs::read_to_string(&path) {
        let trimmed = existing.trim().to_string();
        if !trimmed.is_empty() {
            return Ok(trimmed);
        }
    }

    let id = format!(
        "win_pc_{}",
        uuid::Uuid::new_v4().to_string().replace('-', "")[..12].to_string()
    );
    std::fs::write(&path, &id)?;
    Ok(id)
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

#[tauri::command]
fn start_link_server() -> Result<SystemInfo, AppError> {
    network::init_db()?;

    let device_id = load_or_create_device_id()?;
    *lock(&DEVICE_ID) = device_id.clone();

    // TLS identity is created on first run and reused afterwards, so the
    // fingerprint a paired phone pinned stays valid across restarts.
    let identity = security::load_or_create_tls_identity()?;
    network::set_tls_fingerprint(&identity.fingerprint);
    let server_config = security::build_server_config(&identity)?;
    let acceptor = TlsAcceptor::from(server_config);

    let info = SystemInfo {
        ip: network::get_local_ip(),
        port: CONTROL_PORT,
        device_name: device_name(),
        device_id: device_id.clone(),
        tls_fingerprint: identity.fingerprint.clone(),
        public_key: security::public_key_hex()?,
    };

    // Starting twice would fail to bind and kill the listener thread.
    let mut started = lock(&SERVERS_STARTED);
    if *started {
        return Ok(info);
    }

    // A phone pairing by typed code learns these alongside the pinned certificate.
    network::set_pairing_identity(&device_id, &device_name(), DATA_PORT);

    let daemon = network::start_mdns_broadcaster(&device_id, CONTROL_PORT)?;
    *lock(&MDNS_DAEMON) = Some(daemon);

    // Run both servers on Tauri's shared async runtime rather than spinning up a
    // dedicated Tokio runtime per listener thread.
    let control_acceptor = acceptor.clone();
    tauri::async_runtime::spawn(network::run_control_server(CONTROL_PORT, control_acceptor));
    tauri::async_runtime::spawn(network::run_tcp_receiver_server(DATA_PORT, acceptor));

    *started = true;
    Ok(info)
}

#[tauri::command]
fn get_system_info() -> Result<SystemInfo, AppError> {
    Ok(SystemInfo {
        ip: network::get_local_ip(),
        port: CONTROL_PORT,
        device_name: device_name(),
        device_id: lock(&DEVICE_ID).clone(),
        tls_fingerprint: network::tls_fingerprint(),
        public_key: security::public_key_hex().unwrap_or_default(),
    })
}

/// Payload for the pairing QR code — includes the fingerprint Android pins.
#[tauri::command]
fn get_pairing_payload() -> Result<PairingPayload, AppError> {
    Ok(PairingPayload {
        version: 2,
        ip: network::get_local_ip(),
        control_port: CONTROL_PORT,
        data_port: DATA_PORT,
        device_id: lock(&DEVICE_ID).clone(),
        device_name: device_name(),
        tls_fingerprint: network::tls_fingerprint(),
        public_key: security::public_key_hex()?,
        pairing_code: network::pairing_code()?,
    })
}

// ─── Transfer approval ────────────────────────────────────────────────────────

/// Accept an incoming file. Until this is called nothing is written to disk.
#[tauri::command]
fn approve_transfer(transfer_id: String) -> bool {
    network::resolve_approval(&transfer_id, true)
}

#[tauri::command]
fn deny_transfer(transfer_id: String) -> bool {
    network::resolve_approval(&transfer_id, false)
}

#[tauri::command]
fn get_pending_approvals() -> Vec<String> {
    network::pending_approval_ids()
}

/// Pause / resume / cancel an in-flight transfer. `action` is one of
/// "PAUSE", "RESUME", "CANCEL".
#[tauri::command]
fn control_transfer(transfer_id: String, action: String) {
    network::control_transfer(&transfer_id, &action);
}

// ─── History & devices ────────────────────────────────────────────────────────

#[tauri::command]
fn get_transfer_history() -> Vec<TransferHistoryItem> {
    network::read_transfer_history()
}

#[tauri::command]
fn clear_transfer_history() -> Result<(), AppError> {
    network::clear_transfer_history()
}

#[tauri::command]
fn get_connected_devices() -> Vec<ConnectedDevice> {
    network::get_connected_android_devices()
        .iter()
        .map(|d| ConnectedDevice {
            id: d.id.clone(),
            name: d.name.clone(),
            ip: d.ip.clone(),
            tcp_port: d.tcp_port,
            platform: "Android".to_string(),
        })
        .collect()
}

#[tauri::command]
async fn send_file(file_path: String, device_id: String) -> Result<String, String> {
    let path = std::path::PathBuf::from(&file_path);

    if !path.exists() {
        return Err(format!("الملف غير موجود: {file_path}"));
    }

    let result = network::send_file_to_android(device_id, path).await;
    if result.success {
        Ok(result.transfer_id)
    } else {
        Err(result.error.unwrap_or_else(|| "خطأ غير معروف".to_string()))
    }
}

// ─── Clipboard Commands ──────────────────────────────────────────────────────

#[tauri::command]
fn get_clipboard_sync_enabled() -> bool {
    CLIPBOARD_MANAGER.is_enabled()
}

#[tauri::command]
fn set_clipboard_sync_enabled(enabled: bool) {
    network::set_clipboard_enabled(enabled);
}

#[tauri::command]
fn get_clipboard_auto_sync() -> bool {
    CLIPBOARD_MANAGER.is_auto_sync()
}

#[tauri::command]
fn set_clipboard_auto_sync(auto: bool) {
    network::set_clipboard_auto_sync(auto);
}

/// Send the given text to every connected phone right away — the manual
/// counterpart to the auto-sync watcher.
#[tauri::command]
fn send_clipboard_to_phones(text: String) -> Result<(), String> {
    if !CLIPBOARD_MANAGER.is_enabled() {
        return Err("مزامنة الحافظة معطّلة".to_string());
    }
    if text.trim().is_empty() {
        return Err("لا يوجد نص لمشاركته".to_string());
    }
    if CLIPBOARD_MANAGER.validate_content(&text).is_err() {
        return Err("نوع المحتوى غير مدعوم".to_string());
    }
    network::broadcast_clipboard(&text);
    Ok(())
}

// ─── Device Management Commands ──────────────────────────────────────────────

#[tauri::command]
fn get_all_devices() -> Vec<DeviceIdentity> {
    CONNECTION_MANAGER.get_devices()
}

#[tauri::command]
fn trust_device(device_id: String) {
    CONNECTION_MANAGER.set_device_trusted(&device_id, true);
}

#[tauri::command]
fn untrust_device(device_id: String) {
    CONNECTION_MANAGER.set_device_trusted(&device_id, false);
}

#[tauri::command]
fn block_device(device_id: String) {
    CONNECTION_MANAGER.set_device_blocked(&device_id, true);
}

#[tauri::command]
fn unblock_device(device_id: String) {
    CONNECTION_MANAGER.set_device_blocked(&device_id, false);
}

#[tauri::command]
fn remove_device(device_id: String) {
    CONNECTION_MANAGER.remove_device(&device_id);
}

// ─── Autostart ────────────────────────────────────────────────────────────────

/// Whether Wasl launches with Windows. On by default after install, because the
/// desktop can only receive files while it is running.
// Off the main thread: a package's startup task is asked asynchronously.
#[tauri::command(async)]
fn get_autostart_enabled(app: tauri::AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    if packaged::is_packaged() {
        return packaged::startup_enabled();
    }
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command(async)]
fn set_autostart_enabled(app: tauri::AppHandle, enabled: bool) -> Result<(), AppError> {
    use tauri_plugin_autostart::ManagerExt;
    if packaged::is_packaged() {
        return packaged::set_startup(enabled).map_err(AppError::Other);
    }
    let manager = app.autolaunch();
    let result = if enabled { manager.enable() } else { manager.disable() };
    result.map_err(|e| AppError::Other(e.to_string()))
}

/// Whether Wasl was installed as a package, which Windows then keeps up to date.
#[tauri::command]
fn is_packaged() -> bool {
    packaged::is_packaged()
}

/// Turn autostart on once, the first time the app is ever launched. After that
/// the user's choice in Settings is respected — a disable is not re-enabled on
/// the next start. The marker lives next to the other per-install state.
fn enable_autostart_on_first_run(app: &tauri::AppHandle) {
    use tauri_plugin_autostart::ManagerExt;

    // The Store wants the user to choose this (policy 10.2.8).
    if packaged::is_packaged() {
        return;
    }

    let Some(mut marker) = dirs::data_local_dir() else { return };
    marker.push("Wasl");
    if std::fs::create_dir_all(&marker).is_err() {
        return;
    }
    marker.push("autostart_initialised");
    if marker.exists() {
        return;
    }

    let manager = app.autolaunch();
    if !manager.is_enabled().unwrap_or(false) {
        let _ = manager.enable();
    }
    let _ = std::fs::write(&marker, "1");
}

/// Tray menu + icon. A transfer app has to stay reachable, so closing the
/// window only hides it — quitting is an explicit choice from this menu.
fn build_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;

    let open = MenuItem::with_id(app, "open", "فتح وصل", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "إنهاء", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    TrayIconBuilder::with_id("wasl-tray")
        .icon(app.default_window_icon().cloned().ok_or_else(|| {
            tauri::Error::AssetNotFound("default window icon".into())
        })?)
        .tooltip("وصل — جاهز لاستقبال الملفات")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn show_main_window(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            // Give the network layer a handle so it can push events to the UI
            // instead of the UI polling every 1.5s.
            network::set_app_handle(app.handle().clone());
            // Before the UI can ask for them, so saved settings are what it sees.
            if let Err(e) = network::init_db() {
                eprintln!("[DB] init failed: {e}");
            }
            // Mirror the desktop clipboard to connected phones when auto-sync is on.
            network::spawn_clipboard_watcher(app.handle().clone());
            build_tray(app.handle())?;
            enable_autostart_on_first_run(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Hide instead of exiting: the receiver must keep listening.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            start_link_server,
            get_system_info,
            get_pairing_payload,
            approve_transfer,
            deny_transfer,
            get_pending_approvals,
            control_transfer,
            get_transfer_history,
            clear_transfer_history,
            get_connected_devices,
            send_file,
            get_clipboard_sync_enabled,
            set_clipboard_sync_enabled,
            get_clipboard_auto_sync,
            set_clipboard_auto_sync,
            send_clipboard_to_phones,
            get_all_devices,
            trust_device,
            untrust_device,
            block_device,
            unblock_device,
            remove_device,
            get_autostart_enabled,
            set_autostart_enabled,
            is_packaged,
            internet::open_internet,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
