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
    #[cfg(windows)]
    let mut cmd = {
        let root =
            PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()));
        let mut c =
            CommandBuilder::new(root.join("System32/WindowsPowerShell/v1.0/powershell.exe"));
        c.args(["-NoLogo", "-NoProfile"]);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = CommandBuilder::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()));
    if let Some(path) = directory {
        if !Path::new(path).is_absolute() || !Path::new(path).is_dir() {
            return Err("本地项目目录不存在或不是绝对路径".into());
        }
        cmd.cwd(path);
    }
    Ok(cmd)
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostMetrics {
    pub cpu_percent: f64,
    pub memory_used: u64,
    pub memory_total: u64,
}
pub fn sample_host(host: &Host) -> Result<HostMetrics, String> {
    let script = r#"import json,time
def cpu():
 with open('/proc/stat') as f: v=[int(n) for n in f.readline().split()[1:9]]
 return sum(v),v[3]+v[4]
a=cpu();time.sleep(.15);b=cpu();total=b[0]-a[0];idle=b[1]-a[1]
with open('/proc/meminfo') as f: m={k:int(v.split()[0])*1024 for k,v in (line.split(':',1) for line in f)}
print(json.dumps({'cpuPercent':round(max(0,min(100,100*(1-idle/total))),1) if total>0 else 0,'memoryTotal':m['MemTotal'],'memoryUsed':m['MemTotal']-m.get('MemAvailable',m.get('MemFree',0))}))
"#;
    let mut cmd = Command::new(ssh_program());
    cmd.args(ssh_arguments(host)?)
        .args(["-T", "-o", "BatchMode=yes"])
        .arg(&host.target)
        .arg(format!("python3 -c {}", shell_quote(script)));
    let text = bounded_output(cmd)?;
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Sample {
        cpu_percent: f64,
        memory_used: u64,
        memory_total: u64,
    }
    let value: Sample =
        serde_json::from_str(&text).map_err(|e| format!("无法读取系统指标：{e}"))?;
    if !value.cpu_percent.is_finite()
        || !(0.0..=100.0).contains(&value.cpu_percent)
        || value.memory_total == 0
        || value.memory_used > value.memory_total
    {
        return Err("系统指标超出有效范围".into());
    }
    Ok(HostMetrics {
        cpu_percent: value.cpu_percent,
        memory_used: value.memory_used,
        memory_total: value.memory_total,
    })
}
