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
    route: Option<crate::config::Route>,
    action: String,
    path: String,
    local_path: Option<String>,
    target: Option<String>,
) -> Result<crate::sftp::SftpResult, String> {
    let host = config.on_route(&host_id, route)?;
    tauri::async_runtime::spawn_blocking(move || {
        if action == "rename" {
            crate::sftp::rename(&host, &path, target.as_deref().ok_or("缺少目标路径")?)
        } else {
            crate::sftp::operation(&host, &action, &path, local_path.as_deref())
        }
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
    password: Option<String>,
) -> Result<config::Identity, String> {
    let previous = config
        .identities()?
        .into_iter()
        .find(|i| i.id == identity.id);
    let saved = config.save_identity(identity)?;
    if let Some(secret) = password.filter(|s| !s.is_empty()) {
        if let Err(error) = crate::secure_store::save_password(&config, &saved.id, &secret) {
            config
                .rollback_identity(&saved.id, previous)
                .map_err(|_| "凭据保存失败，Identity 回滚失败，请刷新检查")?;
            return Err(error);
        }
    }
    Ok(saved)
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
async fn probe_sites(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    route: Option<crate::config::Route>,
    port: u16,
    socks: bool,
) -> Result<Vec<String>, String> {
    let host = config.on_route(&host_id, route)?;
    if port == 0 {
        return Err("端口无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let protocol=if socks{"socks5h"}else{"http"};
        let script=format!(r#"command -v curl >/dev/null || exit 127
for url in https://www.google.com/generate_204 https://github.com/ https://pypi.org/; do
  curl -q --noproxy '' --proxy {protocol}://127.0.0.1:{port} --max-time 3 --silent --output /dev/null --write-out '%{{http_code}} %{{time_total}}\n' "$url"
done
exit 0"#);
        let mut cmd=std::process::Command::new(ssh::ssh_program());
        cmd.args(["-T","-o","BatchMode=yes"]).args(ssh::ssh_arguments(&host)?).arg(&host.target).arg(script);
        let result=ssh::bounded_output(cmd)?;
        let rows:Vec<_>=result.lines().map(str::to_owned).collect();
        if rows.len()!=3{return Err("请检查远端 curl 与代理配置".to_string());}
        Ok(rows)
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn sample_host(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    route: Option<crate::config::Route>,
) -> Result<crate::environment::HostMetrics, String> {
    let host = config.on_route(&host_id, route)?;
    tauri::async_runtime::spawn_blocking(move || crate::environment::sample_host(&host))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn open_environment(
    terminals: tauri::State<'_, Terminals>,
    config: tauri::State<'_, ConfigStore>,
    kind: String,
    directory: Option<String>,
    distribution: Option<String>,
    agent: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let home = config.home.clone();
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cmd = match kind.as_str() {
            "local" => crate::environment::local_session(
                directory.as_deref().or(home.to_str()),
                agent.as_deref(),
            )?,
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
async fn save_host(
    config: tauri::State<'_, ConfigStore>,
    mut host: Host,
    password: Option<String>,
    proxy_password: Option<String>,
) -> Result<Host, String> {
    if host.source == "system" {
        return Err("SSH Config 为只读来源".into());
    }
    let previous = if host.id.is_empty() {
        None
    } else {
        config
            .inventory()?
            .hosts
            .into_iter()
            .find(|h| h.id == host.id)
    };
    if let Some(proxy) = &mut host.proxy {
        proxy.has_password = match proxy_password.as_ref() {
            Some(secret) => !secret.is_empty(),
            None => previous
                .as_ref()
                .and_then(|h| h.proxy.as_ref())
                .is_some_and(|p| p.has_password && p.same_account(proxy)),
        };
        if proxy_password
            .as_ref()
            .is_some_and(|p| p.len() > 255 || p.chars().any(char::is_control))
        {
            return Err("代理密码格式无效".into());
        }
    }
    let saved = config.save(host)?;
    {
        if let Err(error) = crate::secure_store::save_host_passwords(
            &config,
            &saved.id,
            password.as_deref().filter(|s| !s.is_empty()),
            if saved.proxy.is_some() {
                proxy_password.as_deref()
            } else {
                None
            },
        ) {
            let rollback = if let Some(previous) = previous {
                config.save(previous).map(|_| ())
            } else {
                config.remove(&saved.id)
            };
            return Err(if rollback.is_err() {
                format!("{error}；主机配置回滚失败，请刷新检查")
            } else {
                error
            });
        }
    }
    Ok(saved)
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
    let config = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || ssh::list_keys(&config))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn tmux_control(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    route: Option<crate::config::Route>,
    action: String,
    target: String,
    created: String,
    name: String,
) -> Result<String, String> {
    let host = config.on_route(&host_id, route)?;
    if !matches!(action.as_str(), "list" | "rename" | "kill") {
        return Err("会话操作无效".into());
    }
    if action != "list" {
        ssh::tmux_target(&target)?;
    }
    if action == "rename"
        && (name.is_empty()
            || name.len() > 48
            || name.starts_with('-')
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'))
    {
        return Err("会话名无效".into());
    }
    let script = include_str!("tmux.sh").replace('\r', "");
    let args = [script, action, target, created, name].map(|v| ssh::shell_quote(&v));
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(ssh::ssh_program());
        cmd.args([
            "-T",
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "ConnectTimeout=7",
        ])
        .args(ssh::ssh_arguments(&host)?)
        .arg(&host.target)
        .arg(format!("sh -c {} rovide {}", args[0], args[1..].join(" ")));
        ssh::bounded_output(cmd)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn connect_ssh(
    config: tauri::State<'_, ConfigStore>,
    terminals: tauri::State<'_, Terminals>,
    host_id: String,
    route: Option<crate::config::Route>,
    directory: Option<String>,
    persistent_session: Option<String>,
    tmux_id: Option<String>,
    tmux_created: Option<u64>,
    exclusive: Option<bool>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let host = config.on_route(&host_id, route)?;
    let directory = directory.or_else(|| Some(host.workspace.directory.clone()));
    let mut password = crate::secure_store::password(&config, &host_id)?;
    if password.is_none() {
        if let Some(identity) = config.identities()?.into_iter().find(|i| {
            Some(&i.id) == host.identity_id.as_ref() && Some(&i.username) == host.username.as_ref()
        }) {
            password = crate::secure_store::password(&config, &identity.id)?;
        }
    }

    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let marker = format!("rovide-{}", uuid::Uuid::new_v4());
        let password = if let Some(password) = password {
            let resolved = ssh::resolve(&host)?;
            if host.proxy_jump.is_none()
                && host.proxy_command.is_none()
                && resolved.proxy_jump.is_none()
                && resolved.proxy_command.is_none()
            {
                Some((
                    password,
                    format!("{}@{}\'s password:", resolved.username, resolved.hostname),
                ))
            } else {
                None
            }
        } else {
            None
        };
        let cmd = ssh::session_command(
            &host,
            directory.as_deref(),
            &marker,
            persistent_session.as_deref(),
            tmux_id.as_deref(),
            tmux_created,
            exclusive.unwrap_or(false),
        )?;
        terminals.open_authenticated(
            cmd,
            cols,
            rows,
            std::sync::Arc::new(move |event| on_event.send(event).is_ok()),
            Some(marker),
            password,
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Terminals::default())
        .manage(crate::connections::EnvironmentConnections::default())
        .manage(crate::webdav_sync::SyncManager::default())
        .setup(|app| {
            // Let the workspace and PTY handle Ctrl chords instead of WebView2
            // opening a browser dialog (notably Ctrl+Shift+P for printing).
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                window.with_webview(|view| {
                    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                    use windows_core::Interface;
                    // SAFETY: Tauri runs this closure on the WebView's owning UI thread.
                    // Older runtimes may not expose Settings3. Don't abort startup on them.
                    let settings = unsafe {
                        view.controller()
                            .CoreWebView2()
                            .and_then(|webview| webview.Settings())
                            .and_then(|settings| settings.cast::<ICoreWebView2Settings3>())
                    };
                    if let Ok(settings) = settings {
                        let _ = unsafe { settings.SetAreBrowserAcceleratorKeysEnabled(false) };
                    }
                })?;
            }
            let home = app.path().home_dir()?;
            let old = app.path().app_config_dir()?;
            let root = home.join(".rovide");
            let config = ConfigStore::new(root, home);
            crate::secure_store::migrate_legacy(&config, &old).map_err(std::io::Error::other)?;
            crate::webdav_sync::recover(&config).map_err(std::io::Error::other)?;
            app.manage(config);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_environment_connections,
            connect_environment,
            disconnect_environment,
            app_info,
            read_ui_state,
            read_webdav_settings,
            save_webdav_settings,
            test_webdav_connection,
            webdav_sync_status,
            preview_webdav_sync,
            commit_webdav_sync,
            cancel_webdav_sync,
            enable_webdav_sync,
            forget_webdav_account,
            write_ui_state,
            list_hosts,
            save_host,
            remove_host,
            resolve_host,
            list_keys,
            pick_private_key,
            pick_transfer_path,
            pick_terminal_folder,
            register_private_key,
            import_key_text,
            import_key_pair,
            preview_private_key,
            remove_vault_key,
            create_vault_key,
            app_update,
            tmux_control,
            history_blob,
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
            probe_sites,
            open_environment,
            sftp_operation,
            open_remote_file,
            preview_remote_image,
            save_remote_file,
            open_remote_vscode,
            list_identities,
            save_identity,
            set_host_tags
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Rovide")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Terminals>().close_all();
                app.state::<crate::connections::EnvironmentConnections>()
                    .close_all();
            }
        });
}

#[tauri::command]
async fn pick_terminal_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(crate::key_vault::pick_folder)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn pick_private_key() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(crate::key_vault::pick_file)
        .await
        .map_err(|_| "文件选择器失败")?
}
#[tauri::command]
async fn pick_transfer_path(save: bool) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || crate::key_vault::pick_transfer_path(save))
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
    let config = config.inner().clone();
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
    let config = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::key_vault::generate(&config, &name, &algorithm)
    })
    .await
    .map_err(|_| "密钥生成失败")?
}

#[tauri::command]
fn read_ui_state(
    config: tauri::State<'_, ConfigStore>,
    key: String,
) -> Result<Option<String>, String> {
    config.ui_value(&key)
}
#[tauri::command]
fn write_ui_state(
    config: tauri::State<'_, ConfigStore>,
    key: String,
    value: Option<String>,
) -> Result<(), String> {
    config.save_ui_value(key, value)
}

#[tauri::command]
async fn import_key_pair(
    config: tauri::State<'_, ConfigStore>,
    private_path: Option<String>,
    private_text: Option<String>,
    public_path: Option<String>,
    public_text: Option<String>,
    label: String,
) -> Result<ssh::PublicKey, String> {
    let store = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        fn material(path: Option<String>, text: Option<String>) -> Result<String, String> {
            if let Some(path) = path {
                let meta = std::fs::metadata(&path).map_err(|_| "无法读取密钥文件")?;
                if !meta.is_file() || meta.len() > 1048576 {
                    return Err("请选择不超过 1 MiB 的密钥文件".into());
                }
                std::fs::read_to_string(path).map_err(|_| "密钥文件读取失败".into())
            } else {
                Ok(text.unwrap_or_default())
            }
        }
        let private = material(private_path, private_text)?;
        let public = material(public_path, public_text)?;
        crate::key_vault::import_pair(&store, &private, &public, &label)
    })
    .await
    .map_err(|_| "密钥导入失败")?
}
#[tauri::command]
async fn import_key_text(
    config: tauri::State<'_, ConfigStore>,
    text: String,
    label: String,
) -> Result<ssh::PublicKey, String> {
    let config = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::key_vault::import_text(&config, &text, &label)
    })
    .await
    .map_err(|_| "密钥导入失败")?
}
#[tauri::command]
fn remove_vault_key(config: tauri::State<'_, ConfigStore>, id: String) -> Result<(), String> {
    config.remove_key(&id)
}

#[tauri::command]
async fn preview_private_key(
    config: tauri::State<'_, ConfigStore>,
    path: Option<String>,
    text: Option<String>,
) -> Result<ssh::PublicKey, String> {
    let config = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::key_vault::preview(
            &config,
            path.as_deref().map(std::path::Path::new),
            text.as_deref(),
        )
    })
    .await
    .map_err(|_| "密钥解析失败")?
}

#[tauri::command]
fn read_webdav_settings(
    config: tauri::State<'_, ConfigStore>,
) -> Result<crate::secure_store::WebDavSettings, String> {
    crate::secure_store::webdav_settings(&config)
}
#[tauri::command]
async fn test_webdav_connection(
    config: tauri::State<'_, ConfigStore>,
    endpoint: String,
    username: String,
    password: Option<String>,
) -> Result<String, String> {
    let endpoint = crate::webdav_sync::normalized_base(&endpoint)?;
    let url = tauri::Url::parse(endpoint.trim()).map_err(|_| "地址无效")?;
    if !["http", "https"].contains(&url.scheme())
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("请输入 HTTP(S) WebDAV 地址".into());
    }
    let store = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::secure_store::test_webdav(&store, url.to_string(), username.trim().into(), password)
    })
    .await
    .map_err(|_| "验证任务失败")?
}
#[tauri::command]
async fn save_webdav_settings(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
    endpoint: String,
    username: String,
    password: Option<String>,
) -> Result<(), String> {
    let store = config.inner().clone();
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        sync.save_account(&store, endpoint, username.trim().into(), password)
    })
    .await
    .map_err(|_| "保存 WebDAV 账号失败")?
}
#[tauri::command]
fn webdav_sync_status(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
) -> Result<crate::webdav_sync::SyncStatus, String> {
    sync.status(&config)
}
#[tauri::command]
async fn preview_webdav_sync(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
    phrase: String,
    request_id: String,
) -> Result<crate::webdav_sync::Preview, String> {
    let store = config.inner().clone();
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sync.preview(&store, phrase, request_id))
        .await
        .map_err(|_| "同步预览任务失败")?
}
#[tauri::command]
async fn commit_webdav_sync(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
    id: String,
    choices: Vec<crate::webdav_sync::Resolution>,
) -> Result<(), String> {
    let store = config.inner().clone();
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sync.commit(&store, id, choices))
        .await
        .map_err(|_| "同步提交任务失败，请重新预览")?
}
#[tauri::command]
fn cancel_webdav_sync(
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
    id: Option<String>,
) -> Result<(), String> {
    sync.cancel(id)
}
#[tauri::command]
async fn enable_webdav_sync(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
    enabled: bool,
) -> Result<(), String> {
    let store = config.inner().clone();
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sync.set_enabled(&store, enabled))
        .await
        .map_err(|_| "更新云同步状态失败")?
}
#[tauri::command]
async fn forget_webdav_account(
    config: tauri::State<'_, ConfigStore>,
    sync: tauri::State<'_, crate::webdav_sync::SyncManager>,
) -> Result<(), String> {
    let store = config.inner().clone();
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sync.forget(&store))
        .await
        .map_err(|_| "解除云同步关联失败")?
}

#[tauri::command]
fn list_environment_connections(
    connections: tauri::State<'_, crate::connections::EnvironmentConnections>,
) -> Vec<crate::connections::ConnectionStatus> {
    connections.list()
}
#[tauri::command]
fn connect_environment(
    config: tauri::State<'_, ConfigStore>,
    connections: tauri::State<'_, crate::connections::EnvironmentConnections>,
    kind: String,
    target: String,
) -> Result<(), String> {
    let command = match kind.as_str() {
        "ssh" => crate::connections::ssh_connection(&config.host(&target)?)?,
        "wsl" => crate::connections::wsl_connection(&target)?,
        _ => return Err("不支持的环境类型".into()),
    };
    connections.connect(format!("{kind}:{target}"), command)
}
#[tauri::command]
fn disconnect_environment(
    connections: tauri::State<'_, crate::connections::EnvironmentConnections>,
    id: String,
) {
    connections.disconnect(&id);
}

#[tauri::command]
async fn open_remote_file(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    route: Option<crate::config::Route>,
    path: String,
) -> Result<crate::remote_files::RemoteDocument, String> {
    let host = config.on_route(&host_id, route)?;
    tauri::async_runtime::spawn_blocking(move || crate::remote_files::read(&host, &path))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_remote_file(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    route: Option<crate::config::Route>,
    path: String,
    content: String,
    bom: bool,
    expected: Option<crate::remote_files::FileVersion>,
    canonical: Option<String>,
) -> Result<crate::remote_files::SaveResult, String> {
    let host = config.on_route(&host_id, route)?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::remote_files::save(&host, &path, &content, bom, expected, canonical)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn open_remote_vscode(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    path: String,
) -> Result<(), String> {
    let host = config.host(&host_id)?;
    crate::sftp::validate_path(&path)?;
    if !path.starts_with('/') {
        return Err("需要远程绝对路径".into());
    }
    tauri::async_runtime::spawn_blocking(move || crate::remote_files::open_vscode(&host, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn preview_remote_image(
    config: tauri::State<'_, ConfigStore>,
    host_id: String,
    path: String,
) -> Result<String, String> {
    let host = config.host(&host_id)?;
    tauri::async_runtime::spawn_blocking(move || crate::remote_files::image(&host, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn history_blob(
    config: tauri::State<'_, ConfigStore>,
    payload: Option<String>,
    revision: String,
) -> Result<serde_json::Value, String> {
    let store = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::webdav_sync::history_blob(&store, payload, revision)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn app_update(
    app: tauri::AppHandle,
    install: Option<String>,
) -> Result<serde_json::Value, String> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(serde_json::Value::Null);
    };
    if let Some(version) = install {
        if version != update.version {
            return Err("版本已变更，请重新检查".into());
        }
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(serde_json::json!({"version":update.version,"notes":update.body}))
}
