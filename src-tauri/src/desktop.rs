use crate::{config, ssh, terminal};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{ipc::Channel, Manager};

use config::{ConfigStore, Host, HostInventory};
use terminal::{TerminalEvent, Terminals};
#[tauri::command]
async fn sftp_operation(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    action: String,
    path: String,
    local_path: Option<String>,
) -> Result<crate::sftp::SftpResult, String> {
    let host = config.host(&host_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::sftp::operation(&host, &action, &path, local_path.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn list_identities(config: tauri::State<'_, ConfigStore>) -> Result<Vec<config::Identity>, String> {
    config.identities()
}
#[tauri::command]
fn save_identity(
    config: tauri::State<'_, ConfigStore>,
    identity: config::Identity,
) -> Result<config::Identity, String> {
    config.save_identity(identity)
}
#[tauri::command]
fn set_host_tags(
    config: tauri::State<'_, ConfigStore>,
    id: String,
    tags: Vec<String>,
) -> Result<(), String> {
    config.set_tags(&id, tags)
}

#[tauri::command]
async fn read_project(
    config: tauri::State<'_, ConfigStore>,
    host_id: Option<String>,
    root: String,
    path: String,
    action: String,
    kind: Option<String>,
    distribution: Option<String>,
) -> Result<crate::files::ProjectFileResult, String> {
    let kind = kind.unwrap_or_else(|| "ssh".into());
    let host = if kind == "ssh" {
        Some(config.host(&host_id.ok_or("未关联 SSH 主机")?)?)
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
        "local" => crate::files::read_local(&root, &path, &action),
        "wsl" => crate::files::read_wsl(
            &distribution.ok_or("未选择 WSL 发行版")?,
            &root,
            &path,
            &action,
        ),
        "ssh" => crate::files::read_project(&host.unwrap(), &root, &path, &action),
        _ => Err("未知项目类型".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_environments(
    config: tauri::State<'_, ConfigStore>,
) -> crate::environment::EnvironmentInventory {
    crate::environment::inventory(&config.home)
}
#[tauri::command]
async fn sample_host(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
) -> Result<crate::environment::HostMetrics, String> {
    let host = config.host(&host_id)?;
    tauri::async_runtime::spawn_blocking(move || crate::environment::sample_host(&host))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn open_environment(
    terminals: tauri::State<'_, Terminals>,
    kind: String,
    directory: Option<String>,
    distribution: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cmd = match kind.as_str() {
            "local" => crate::environment::local_terminal(directory.as_deref())?,
            "wsl" => crate::environment::wsl_terminal(
                &distribution.ok_or("未选择 WSL 发行版")?,
                directory.as_deref(),
            )?,
            _ => return Err("未知终端环境".into()),
        };
        terminals.open(
            cmd,
            cols,
            rows,
            std::sync::Arc::new(move |event| on_event.send(event).is_ok()),
            None,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    platform: &'static str,
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: "Rovide",
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
    }
}

#[tauri::command]
async fn list_hosts(config: tauri::State<'_, ConfigStore>) -> Result<HostInventory, String> {
    config.inventory()
}
#[tauri::command]
async fn save_host(config: tauri::State<'_, ConfigStore>, host: Host) -> Result<Host, String> {
    config.save(host)
}
#[tauri::command]
async fn remove_host(config: tauri::State<'_, ConfigStore>, id: String) -> Result<(), String> {
    config.remove(&id)
}
#[tauri::command]
async fn resolve_host(
    config: tauri::State<'_, ConfigStore>,
    id: String,
) -> Result<ssh::ResolvedHost, String> {
    let host = config.host(&id)?;
    tauri::async_runtime::spawn_blocking(move || ssh::resolve(&host))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_keys(config: tauri::State<'_, ConfigStore>) -> Result<Vec<ssh::PublicKey>, String> {
    let config = ConfigStore::new(config.root.clone(), config.home.clone());
    tauri::async_runtime::spawn_blocking(move || ssh::list_keys(&config))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn connect_ssh(
    config: tauri::State<'_, ConfigStore>,
    terminals: tauri::State<'_, Terminals>,
    host_id: String,
    directory: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let host = config.host(&host_id)?;
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let marker = format!("rovide-{}", uuid::Uuid::new_v4());
        let cmd = ssh::terminal_command(&host, directory.as_deref(), &marker)?;
        terminals.open(
            cmd,
            cols,
            rows,
            std::sync::Arc::new(move |event| on_event.send(event).is_ok()),
            Some(marker),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn generate_key(
    config: tauri::State<'_, ConfigStore>,
    terminals: tauri::State<'_, Terminals>,
    name: String,
    algorithm: Option<String>,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let cmd = ssh::keygen_command_with_algorithm(
        &config,
        &name,
        algorithm.as_deref().unwrap_or("ed25519"),
    )?;
    terminals.open(
        cmd,
        100,
        28,
        std::sync::Arc::new(move |event| on_event.send(event).is_ok()),
        None,
    )
}
#[tauri::command]
async fn upload_key(
    config: tauri::State<'_, ConfigStore>,
    terminals: tauri::State<'_, Terminals>,
    host_id: String,
    private_path: String,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let host = config.host(&host_id)?;
    let key = ssh::public_key_from_path(&config, &PathBuf::from(private_path))?;
    terminals.open(
        ssh::upload_command(&host, &key)?,
        100,
        28,
        std::sync::Arc::new(move |event| on_event.send(event).is_ok()),
        None,
    )
}
#[tauri::command]
async fn terminal_write(
    terminals: tauri::State<'_, Terminals>,
    id: String,
    data: String,
) -> Result<(), String> {
    terminals.write(&id, &data)
}
#[tauri::command]
async fn terminal_resize(
    terminals: tauri::State<'_, Terminals>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminals.resize(&id, cols, rows)
}
#[tauri::command]
fn terminal_ack(terminals: tauri::State<'_, Terminals>, id: String, bytes: usize) {
    terminals.ack(&id, bytes);
}
#[tauri::command]
async fn terminal_close(terminals: tauri::State<'_, Terminals>, id: String) -> Result<(), String> {
    terminals.close(&id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Terminals::default())
        .setup(|app| {
            let home = app.path().home_dir()?;
            let root = app.path().app_config_dir()?;
            app.manage(ConfigStore::new(root, home));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            list_hosts,
            save_host,
            remove_host,
            resolve_host,
            list_keys,
            pick_private_key,
            register_private_key,
            create_vault_key,
            connect_ssh,
            generate_key,
            upload_key,
            terminal_write,
            terminal_resize,
            terminal_ack,
            terminal_close,
            read_project,
            list_environments,
            sample_host,
            open_environment,
            sftp_operation,
            list_identities,
            save_identity,
            set_host_tags
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Rovide")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Terminals>().close_all();
            }
        });
}

#[tauri::command]
async fn pick_private_key() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(crate::key_vault::pick_file)
        .await
        .map_err(|_| "文件选择器失败")?
}
#[tauri::command]
async fn register_private_key(
    config: tauri::State<'_, ConfigStore>,
    path: String,
    label: String,
    managed: bool,
) -> Result<ssh::PublicKey, String> {
    let config = ConfigStore::new(config.root.clone(), config.home.clone());
    tauri::async_runtime::spawn_blocking(move || {
        crate::key_vault::register(&config, std::path::Path::new(&path), &label, managed)
    })
    .await
    .map_err(|_| "密钥导入失败")?
}
#[tauri::command]
async fn create_vault_key(
    config: tauri::State<'_, ConfigStore>,
    name: String,
    algorithm: String,
) -> Result<ssh::PublicKey, String> {
    let config = ConfigStore::new(config.root.clone(), config.home.clone());
    tauri::async_runtime::spawn_blocking(move || {
        crate::key_vault::generate(&config, &name, &algorithm)
    })
    .await
    .map_err(|_| "密钥生成失败")?
}
