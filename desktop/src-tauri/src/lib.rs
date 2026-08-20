mod network;
mod connection_manager;
mod clipboard_sync;
mod transfer_optimizer;

use network::{SystemInfo, TransferHistoryItem};
use connection_manager::{CONNECTION_MANAGER, DeviceIdentity};
use clipboard_sync::CLIPBOARD_MANAGER;
use transfer_optimizer::TRANSFER_OPTIMIZER;
use std::sync::{Arc, Mutex};
use std::thread;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ConnectedDevice {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub tcp_port: u16,
    pub platform: String,
}

// Keep mDNS daemon alive for the entire process lifetime
lazy_static::lazy_static! {
    static ref MDNS_DAEMON: Arc<Mutex<Option<mdns_sd::ServiceDaemon>>> =
        Arc::new(Mutex::new(None));
}

#[tauri::command]
fn start_link_server() -> Result<SystemInfo, String> {
    network::init_db()?;

    let device_id = format!(
        "win_pc_{}",
        uuid::Uuid::new_v4().to_string().chars().take(8).collect::<String>()
    );

    // Store daemon in global so it is never dropped
    let daemon = network::start_mdns_broadcaster(&device_id, "WindowsPC", 50321)?;
    *MDNS_DAEMON.lock().unwrap() = Some(daemon);

    thread::spawn(|| { network::run_control_server(50321); });
    thread::spawn(|| { network::run_tcp_receiver_server(50322); });

    Ok(SystemInfo {
        ip: network::get_local_ip(),
        port: 50321,
        device_name: "WindowsPC".to_string(),
        device_id,
    })
}

#[tauri::command]
fn get_system_info() -> SystemInfo {
    SystemInfo {
        ip: network::get_local_ip(),
        port: 50321,
        device_name: "WindowsPC".to_string(),
        device_id: "windows_desktop_device".to_string(),
    }
}

#[tauri::command]
fn get_transfer_history() -> Vec<TransferHistoryItem> {
    network::read_transfer_history()
}

#[tauri::command]
fn clear_transfer_history() -> Result<(), String> {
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
async fn send_file(
    file_path: String,
    device_ip: String,
    device_tcp_port: Option<u16>,
) -> Result<String, String> {
    let port = device_tcp_port.unwrap_or(50322);
    let path = std::path::PathBuf::from(&file_path);

    if !path.exists() {
        return Err(format!("الملف غير موجود: {}", file_path));
    }

    let result = network::send_file_to_android(device_ip, port, path).await;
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
    CLIPBOARD_MANAGER.set_enabled(enabled);
}

#[tauri::command]
fn get_clipboard_auto_sync() -> bool {
    CLIPBOARD_MANAGER.is_auto_sync()
}

#[tauri::command]
fn set_clipboard_auto_sync(auto: bool) {
    CLIPBOARD_MANAGER.set_auto_sync(auto);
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

// ─── Transfer Optimization Commands ──────────────────────────────────────────

#[tauri::command]
fn get_transfer_queue_length() -> usize {
    TRANSFER_OPTIMIZER.queue_length()
}

#[tauri::command]
fn get_active_transfer_count() -> usize {
    TRANSFER_OPTIMIZER.active_count()
}

#[tauri::command]
fn set_max_concurrent_transfers(max: u32) {
    TRANSFER_OPTIMIZER.set_max_concurrent(max);
}


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            start_link_server,
            get_system_info,
            get_transfer_history,
            clear_transfer_history,
            get_connected_devices,
            send_file,
            get_clipboard_sync_enabled,
            set_clipboard_sync_enabled,
            get_clipboard_auto_sync,
            set_clipboard_auto_sync,
            get_all_devices,
            trust_device,
            untrust_device,
            block_device,
            unblock_device,
            remove_device,
            get_transfer_queue_length,
            get_active_transfer_count,
            set_max_concurrent_transfers,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
