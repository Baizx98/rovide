use crate::{
    config::Host,
    ssh::{bounded_output, shell_quote, ssh_arguments, ssh_program},
};
use portable_pty::CommandBuilder;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    process::Command,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentInventory {
    pub local_name: String,
    pub local_home: String,
    pub wsl_distributions: Vec<String>,
}

pub fn inventory(home: &Path) -> EnvironmentInventory {
    EnvironmentInventory {
        local_name: std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "本机".into()),
        local_home: home.display().to_string(),
        wsl_distributions: wsl_distributions(),
    }
}
pub fn wsl_distributions() -> Vec<String> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let current = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(root) = current.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Lxss")
        else {
            return vec![];
        };
        let mut names: Vec<String> = root
            .enum_keys()
            .flatten()
            .filter_map(|id| {
                root.open_subkey(id)
                    .ok()?
                    .get_value("DistributionName")
                    .ok()
            })
            .collect();
        names.sort();
        names
    }
    #[cfg(not(windows))]
    {
        vec![]
    }
}
pub fn wsl_program() -> PathBuf {
    PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()))
        .join("System32/wsl.exe")
}
pub fn validate_distribution(name: &str) -> Result<(), String> {
    if wsl_distributions().iter().any(|n| n == name) {
        Ok(())
    } else {
        Err("未找到此 WSL 发行版，请刷新环境列表".into())
    }
}
pub fn local_terminal(directory: Option<&str>) -> Result<CommandBuilder, String> {
    local_session(directory, None)
}

pub fn local_session(
    directory: Option<&str>,
    agent: Option<&str>,
) -> Result<CommandBuilder, String> {
    if !matches!(agent, None | Some("codex" | "claude" | "gemini")) {
        return Err("未知的 CLI".into());
    }
    #[cfg(windows)]
    let mut cmd = {
        let root =
            PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()));
        let mut c =
            CommandBuilder::new(root.join("System32/WindowsPowerShell/v1.0/powershell.exe"));
        // portable-pty rebuilds PATH from the registry, losing tools added by
        // the calling shell (for example a project-specific Node environment).
        if let Some(path) = std::env::var_os("PATH") {
            c.env("Path", path);
        }
        // Keep the interactive shell after the CLI exits. Paths are passed only as cwd.
        let mut startup = String::from(
            r#"[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)
function global:prompt {
    if ($PWD.Provider.Name -eq 'FileSystem') {
        [Console]::Write(([string][char]27 + ']7;' + ([uri]$PWD.Path).AbsoluteUri + [char]7))
    }
    'PS ' + $PWD.Path + '> '
}"#,
        );
        if let Some(name) = agent {
            startup.push_str(&format!(
                r#"
$cli = Get-Command {name} -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($cli) {{ & $cli.Source }} else {{ Write-Warning '{name} was not found on PATH.' }}"#
            ));
        }
        c.args(["-NoLogo", "-NoProfile", "-NoExit", "-Command", &startup]);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = CommandBuilder::new(
        agent
            .map(String::from)
            .unwrap_or_else(|| std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into())),
    );
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if let Some(path) = directory {
        if !Path::new(path).is_absolute() || !Path::new(path).is_dir() {
            return Err("本地项目目录不存在或不是绝对路径".into());
        }
        cmd.cwd(path);
    }
    Ok(cmd)
}

#[cfg(all(windows, test))]
#[test]
fn local_shell_and_agent_launchers_keep_the_callers_search_path() {
    let path = std::env::var_os("PATH").unwrap();
    for agent in [None, Some("codex"), Some("claude"), Some("gemini")] {
        let cmd = local_session(None, agent).unwrap();
        assert_eq!(cmd.get_env("Path"), Some(path.as_os_str()));
    }
}

pub fn wsl_terminal(name: &str, directory: Option<&str>) -> Result<CommandBuilder, String> {
    validate_distribution(name)?;
    let mut cmd = CommandBuilder::new(wsl_program());
    cmd.args(["--distribution", name]);
    if let Some(path) = directory {
        if !path.starts_with('/') || path.contains(['\0', '\n', '\r']) {
            return Err("WSL 项目目录必须为 Linux 绝对路径".into());
        }
        cmd.args(["--cd", path]);
    }
    Ok(cmd)
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostMetrics {
    pub collector_ms: u64,
    pub uptime: u64,
    pub clock: u64,
    pub loads: Vec<f64>,
    pub users: Vec<String>,
    pub processes: Vec<String>,
    #[serde(default)]
    pub latency: Option<u64>,
    pub cpu_percent: f64,
    pub memory_used: u64,
    pub memory_total: u64,
    pub primary_interface: Option<String>,
    pub network: Vec<NetworkRate>,
    pub disks: Vec<DiskRate>,
    pub mounts: Vec<MountSpace>,
    pub gpus: Vec<GpuLoad>,
}
#[derive(Serialize, serde::Deserialize)]
pub struct NetworkRate {
    pub name: String,
    pub receive: u64,
    pub transmit: u64,
}
#[derive(Serialize, serde::Deserialize)]
pub struct DiskRate {
    pub name: String,
    pub read: u64,
    pub write: u64,
}
#[derive(Serialize, serde::Deserialize)]
pub struct MountSpace {
    pub device: String,
    pub mount: String,
    pub total: u64,
    pub used: u64,
    pub available: u64,
}
#[derive(Serialize, serde::Deserialize)]
pub struct GpuUser {
    pub name: String,
    pub mib: u64,
}
#[derive(Serialize, serde::Deserialize)]
pub struct GpuLoad {
    #[serde(default)]
    pub users: Vec<GpuUser>,
    pub used: Option<u64>,
    pub total: Option<u64>,
    pub detail: Option<String>,
    pub id: String,
    pub name: String,
    pub percent: Option<u8>,
}

pub fn sample_host(host: &Host) -> Result<HostMetrics, String> {
    let script = include_str!("host_metrics.py");
    let mut cmd = Command::new(ssh_program());
    cmd.args(["-T", "-o", "BatchMode=yes"])
        .args(ssh_arguments(host)?)
        .arg(&host.target)
        .arg(format!("LC_ALL=C python3 -c {}", shell_quote(script)));
    let start = std::time::Instant::now();
    let text = bounded_output(cmd)?;
    let mut value: HostMetrics =
        serde_json::from_str(&text).map_err(|e| format!("无法读取系统指标：{e}"))?;
    if !(0.0..=100.0).contains(&value.cpu_percent)
        || value.memory_total == 0
        || value.memory_used > value.memory_total
    {
        return Err("系统指标超出有效范围".into());
    }
    value.latency = Some((start.elapsed().as_millis() as u64).saturating_sub(value.collector_ms));
    Ok(value)
}
