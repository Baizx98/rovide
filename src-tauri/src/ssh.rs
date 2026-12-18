use crate::config::{validate_host, ConfigStore, Host};
use portable_pty::CommandBuilder;
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};
use wait_timeout::ChildExt;

pub fn ssh_program() -> PathBuf {
    #[cfg(windows)]
    {
        PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()))
            .join("System32/OpenSSH/ssh.exe")
    }
    #[cfg(not(windows))]
    {
        PathBuf::from("ssh")
    }
}
pub fn keygen_program() -> PathBuf {
    ssh_program().with_file_name(if cfg!(windows) {
        "ssh-keygen.exe"
    } else {
        "ssh-keygen"
    })
}

pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}

pub fn environment_options(text: &str) -> Result<Vec<String>, String> {
    if text.len() > 16384 {
        return Err("环境变量过长".into());
    }
    let mut result = vec![];
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let (name, value) = line.split_once('=').ok_or("环境变量应为 NAME=value")?;
        if name.is_empty()
            || !name
                .chars()
                .enumerate()
                .all(|(i, c)| c == '_' || c.is_ascii_alphabetic() || (i > 0 && c.is_ascii_digit()))
            || value.chars().any(char::is_control)
        {
            return Err("环境变量名称或值无效".into());
        }
        result.push(format!(
            "\"{}={}\"",
            name,
            value.replace('\\', "\\\\").replace('\"', "\\\"")
        ));
    }
    Ok(result)
}

pub fn ssh_arguments(host: &Host) -> Result<Vec<String>, String> {
    validate_host(host)?;
    let mut args = vec![
        "-o".into(),
        "ConnectTimeout=15".into(),
        "-o".into(),
        "StrictHostKeyChecking=ask".into(),
        "-o".into(),
        "ServerAliveInterval=15".into(),
        "-o".into(),
        "ServerAliveCountMax=3".into(),
    ];
    if let Some(config) = &host.runtime_config {
        args.extend(["-F".into(), config.clone()]);
    }
    if let Some(proxy) = &host.proxy_command {
        args.extend(["-o".into(), format!("ProxyCommand={proxy}")]);
    }
    let env = environment_options(&host.environment)?;
    if !env.is_empty() {
        args.extend(["-o".into(), format!("SetEnv={}", env.join(" "))]);
    }
    if let Some(user) = &host.username {
        args.extend(["-l".into(), user.clone()]);
    }
    if let Some(port) = host.port {
        args.extend(["-p".into(), port.to_string()]);
    }
    if let Some(key) = &host.identity_file {
        args.extend([
            "-i".into(),
            key.clone(),
            "-o".into(),
            "IdentitiesOnly=yes".into(),
        ]);
    }
    if let Some(jump) = &host.proxy_jump {
        args.extend(["-J".into(), jump.clone()]);
    }
    Ok(args)
}

pub fn terminal_command(
    host: &Host,
    directory: Option<&str>,
    marker: &str,
) -> Result<CommandBuilder, String> {
    session_command(host, directory, marker, None, None, None, false)
}

fn tmux_command(name: &str) -> Result<String, String> {
    if name.is_empty()
        || name.len() > 48
        || name.starts_with('-')
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("会话名仅允许 1–48 个英文字母、数字、下划线或短横线，不能以短横线开头".into());
    }
    Ok(format!(
        "command -v tmux >/dev/null 2>&1 || {{ echo 'Rovide: tmux is not installed on this host. Use regular SSH.' >&2; exit 127; }}; exec tmux new-session -s {}",
        shell_quote(name)
    ))
}

pub fn tmux_target(id: &str) -> Result<String, String> {
    if id.is_empty() || id.len() > 16 || !id.bytes().all(|c| c.is_ascii_digit()) {
        return Err("会话编号无效".into());
    }
    Ok(format!("'${id}'"))
}

pub fn session_command(
    host: &Host,
    directory: Option<&str>,
    marker: &str,
    persistent_session: Option<&str>,
    tmux_id: Option<&str>,
    tmux_created: Option<u64>,
    exclusive: bool,
) -> Result<CommandBuilder, String> {
    let mut cmd = CommandBuilder::new(ssh_program());
    // OpenSSH sends TERM when allocating the remote PTY. A desktop launch may
    // inherit no terminal type, which leaves ncurses programs with TERM=dumb.
    cmd.env("TERM", "xterm-256color");
    cmd.args(ssh_arguments(host)?);
    cmd.arg("-tt");
    cmd.arg(&host.target);
    if let Some(id) = tmux_id {
        let target = tmux_target(id)?;
        let created = tmux_created.ok_or("缺少会话创建时间，请刷新列表")?;
        let flag = if exclusive { "-d " } else { "" };
        cmd.arg(format!(
            "[ \"$(tmux display-message -p -t {target} '#{{session_created}}')\" = '{created}' ] || {{ echo 'Rovide: tmux session expired'; exit 1; }}; printf '\\033]777;{marker}\\007'; exec tmux attach-session {flag}-t {target}"
        ));
        return Ok(cmd);
    }
    let cd = match directory {
        Some(dir) if !dir.is_empty() => {
            if !dir.starts_with('/') || dir.contains(['\0', '\n', '\r']) {
                return Err("远程工作目录必须是 Linux 绝对路径".into());
            }
            format!("cd -- {} || exit 72; ", shell_quote(dir))
        }
        _ => String::new(),
    };
    // Bash integration lives in a process-substitution fd, never in remote files.
    // Preserve the user's prompt hooks and report cwd as OSC 7 metadata per prompt.
    let rc = r#"[ ! -r /etc/bash.bashrc ] || . /etc/bash.bashrc
[ ! -r "$HOME/.bashrc" ] || . "$HOME/.bashrc"
__rovide_cwd() { local p="$PWD"; p="${p//\%/%25}"; p="${p//\#/%23}"; p="${p//\?/%3F}"; printf '\033]7;file://localhost%s\007' "$p"; }
if declare -p PROMPT_COMMAND 2>/dev/null | grep -q 'declare -a'; then
  PROMPT_COMMAND+=(__rovide_cwd)
else
  PROMPT_COMMAND=("${PROMPT_COMMAND-}" __rovide_cwd)
fi"#;
    let bash = format!(
        "exec bash --rcfile <(printf '%s\\n' {}) -i",
        shell_quote(rc)
    );
    let zsh_env = r#"ZDOTDIR="$ROVIDE_ZDOTDIR"
[[ ! -r "$ZDOTDIR/.zshenv" ]] || source "$ZDOTDIR/.zshenv"
ROVIDE_ZDOTDIR="${ZDOTDIR:-$HOME}"
ZDOTDIR="$ROVIDE_BOOTSTRAP""#;
    let zsh_rc = r#"ZDOTDIR="$ROVIDE_ZDOTDIR"
[[ ! -r "$ZDOTDIR/.zshrc" ]] || source "$ZDOTDIR/.zshrc"
function __rovide_cwd() { local p="$PWD"; p="${p//\%/%25}"; p="${p//\#/%23}"; p="${p//\?/%3F}"; printf '\033]7;file://localhost%s\007' "$p"; }
autoload -Uz add-zsh-hook
add-zsh-hook precmd __rovide_cwd
command rm -f -- "$ROVIDE_BOOTSTRAP/.zshrc" "$ROVIDE_BOOTSTRAP/.zshenv" "$ROVIDE_BOOTSTRAP/.zcompdump" "$ROVIDE_BOOTSTRAP/.zcompdump.zwc"
command rmdir -- "$ROVIDE_BOOTSTRAP" 2>/dev/null
unset ROVIDE_BOOTSTRAP ROVIDE_ZDOTDIR"#;
    let zsh = format!(
        "rovide_boot=$(mktemp -d /tmp/rovide-shell.XXXXXXXX) || exec \"$SHELL\" -i; printf '%s\\n' {} > \"$rovide_boot/.zshenv\"; printf '%s\\n' {} > \"$rovide_boot/.zshrc\"; ROVIDE_ZDOTDIR=\"${{ZDOTDIR:-$HOME}}\" ROVIDE_BOOTSTRAP=\"$rovide_boot\" ZDOTDIR=\"$rovide_boot\" exec \"$SHELL\" -i",
        shell_quote(zsh_env), shell_quote(zsh_rc)
    );
    if let Some(name) = persistent_session {
        let mut attach = tmux_command(name)?;
        if !cd.is_empty() {
            attach.push_str(" -c \"$PWD\"");
        }
        cmd.arg(format!("{cd}printf '\\033]777;{marker}\\007'; {attach}"));
        return Ok(cmd);
    }
    // Show actual remote metadata and the available server welcome message.
    let greeting = r#"printf '\033]778;rovide-user=%s\007' "$(id -un 2>/dev/null | tr -d '[:cntrl:]' | head -c 128)"
printf '\n\033[1;36mRovide · SSH\033[0m\n'
printf 'Host    %s\n' "$(hostname 2>/dev/null)"
printf 'User    %s\n' "$(id -un 2>/dev/null)"
printf 'System  %s\n' "$(uname -sr 2>/dev/null)"
printf 'Uptime  %s\n\n' "$(uptime 2>/dev/null)"
if [ ! -e "$HOME/.hushlogin" ]; then
  if [ -r /run/motd.dynamic ]; then cat /run/motd.dynamic
  elif [ -r /etc/motd ]; then cat /etc/motd
  fi
fi
"#;
    cmd.arg(format!(
        "{cd}if [ -r /etc/os-release ]; then printf '\\033]778;rovide-os=%s\\007' \"$(sed -n 's/^ID=//p' /etc/os-release | tr -d '\"' | head -c 32)\"; fi; printf '\\033]777;{marker}\\007'; {greeting}case \"${{SHELL##*/}}\" in bash) exec bash -c {};; zsh) {zsh};; *) exec \"${{SHELL:-/bin/sh}}\" -i;; esac",
        shell_quote(&bash),
    ));
    Ok(cmd)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedHost {
    pub hostname: String,
    pub username: String,
    pub port: String,
    pub identity_files: Vec<String>,
    pub proxy_jump: Option<String>,
    pub proxy_command: Option<String>,
}

pub fn resolve(host: &Host) -> Result<ResolvedHost, String> {
    let mut command = Command::new(ssh_program());
    command
        .arg("-G")
        .args(ssh_arguments(host)?)
        .arg(&host.target);
    let output = bounded_output(command)?;
    let mut result = ResolvedHost {
        hostname: host.target.clone(),
        username: String::new(),
        port: "22".into(),
        identity_files: vec![],
        proxy_jump: None,
        proxy_command: None,
    };
    for line in output.lines() {
        if let Some((key, value)) = line.split_once(' ') {
            match key {
                "hostname" => result.hostname = value.into(),
                "user" => result.username = value.into(),
                "port" => result.port = value.into(),
                "identityfile" => result.identity_files.push(value.into()),
                "proxyjump" if value != "none" => result.proxy_jump = Some(value.into()),
                "proxycommand" if value != "none" => result.proxy_command = Some(value.into()),
                _ => {}
            }
        }
    }
    Ok(result)
}

pub fn bounded_output(command: Command) -> Result<String, String> {
    let bytes = bounded_bytes(command)?;
    Ok(crate::utf8::decode(&bytes, "命令输出")?.to_owned())
}
pub fn bounded_bytes(mut command: Command) -> Result<Vec<u8>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("无法启动 OpenSSH：{e}"))?;
    // Drain both pipes concurrently so errors and large configs cannot deadlock wait().
    use std::io::Read;
    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let out = std::thread::spawn(move || {
        let mut data = Vec::new();
        let _ = stdout.read_to_end(&mut data);
        data
    });
    let err = std::thread::spawn(move || {
        let mut data = Vec::new();
        let _ = stderr.read_to_end(&mut data);
        data
    });
    let status = child
        .wait_timeout(Duration::from_secs(15))
        .map_err(|e| e.to_string())?;
    if status.is_none() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let output = out.join().unwrap_or_default();
    let errors = err.join().unwrap_or_default();
    let status = status.ok_or("OpenSSH 配置解析超时")?;
    if !status.success() {
        return Err(crate::utf8::decode(&errors, "OpenSSH 错误信息")?.to_owned());
    }
    Ok(output)
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicKey {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub public_key: String,
    pub fingerprint: String,
    pub private_path: String,
    #[serde(default)]
    pub algorithm: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub encrypted: bool,
}

pub fn list_keys(store: &ConfigStore) -> Result<Vec<PublicKey>, String> {
    let mut result = vec![];
    for directory in [store.home.join(".ssh"), store.key_dir()] {
        if !directory.exists() {
            continue;
        }
        for entry in fs::read_dir(&directory)
            .map_err(|e| e.to_string())?
            .flatten()
        {
            let path = entry.path();
            if path.extension().and_then(|x| x.to_str()) != Some("pub") {
                continue;
            }
            let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            if validate_public_key(&text).is_err() {
                continue;
            }
            let mut fingerprint = Command::new(keygen_program());
            fingerprint.args(["-lf", &path.to_string_lossy()]);
            let fingerprint_text = bounded_output(fingerprint)?.trim().to_string();
            result.push(PublicKey {
                id: format!(
                    "key:{}:{}",
                    if directory == store.key_dir() {
                        "managed"
                    } else {
                        "system"
                    },
                    path.display()
                ),
                algorithm: text.split_whitespace().next().unwrap_or("unknown").into(),
                source: if directory == store.key_dir() {
                    "managed"
                } else {
                    "system"
                }
                .into(),
                encrypted: false,
                name: path.file_stem().unwrap().to_string_lossy().into_owned(),
                public_key: text.trim().into(),
                fingerprint: fingerprint_text,
                private_path: path.with_extension("").display().to_string(),
            });
        }
    }
    // A managed metadata record supersedes the directory scan, even when Windows
    // presents short and long spellings of the same path.
    let mut positions = std::collections::HashMap::new();
    let mut keys = Vec::new();
    for key in result.into_iter().chain(store.key_records()?) {
        let path = std::fs::canonicalize(&key.private_path)
            .unwrap_or_else(|_| std::path::PathBuf::from(&key.private_path));
        if let Some(index) = positions.get(&path).copied() {
            keys[index] = key;
        } else {
            positions.insert(path, keys.len());
            keys.push(key);
        }
    }
    Ok(keys)
}

pub fn validate_public_key(key: &str) -> Result<(), String> {
    let parts: Vec<_> = key.split_whitespace().collect();
    if key.trim().contains(['\n', '\r'])
        || parts.len() < 2
        || ![
            "ssh-ed25519",
            "ssh-rsa",
            "ecdsa-sha2-nistp256",
            "ecdsa-sha2-nistp384",
            "ecdsa-sha2-nistp521",
            "sk-ssh-ed25519@openssh.com",
            "sk-ecdsa-sha2-nistp256@openssh.com",
        ]
        .contains(&parts[0])
        || !parts[1]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "+/=".contains(c))
    {
        return Err("只接受单行 OpenSSH 公钥，不接受私钥或 authorized_keys 选项".into());
    }
    Ok(())
}

pub fn keygen_command(store: &ConfigStore, name: &str) -> Result<CommandBuilder, String> {
    keygen_command_with_algorithm(store, name, "ed25519")
}
pub fn keygen_command_with_algorithm(
    store: &ConfigStore,
    name: &str,
    algorithm: &str,
) -> Result<CommandBuilder, String> {
    if !["ed25519", "rsa"].contains(&algorithm) {
        return Err("不支持的密钥算法".into());
    }
    if name.is_empty()
        || name.len() > 64
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-".contains(c))
    {
        return Err("密钥名仅支持字母、数字、下划线与连字符".into());
    }
    crate::key_vault::secure_dir(store)?;
    let path = store.key_dir().join(name);
    if path.exists() || path.with_extension("pub").exists() {
        return Err("同名密钥已存在，拒绝覆盖".into());
    }
    let mut cmd = CommandBuilder::new(keygen_program());
    cmd.args(["-t", algorithm, "-C", "rovide", "-f"]);
    cmd.arg(path);
    if algorithm == "rsa" {
        cmd.args(["-b", "3072"]);
    }
    // Passphrases are entered directly in the PTY, never passed as process arguments.
    Ok(cmd)
}

pub fn upload_command(host: &Host, public_key: &str) -> Result<CommandBuilder, String> {
    validate_public_key(public_key)?;
    let key = shell_quote(public_key.trim());
    // Use exact-line deduplication; never replace existing authorized_keys.
    let script = format!("set -eu; umask 077; mkdir -p \"$HOME/.ssh\"; touch \"$HOME/.ssh/authorized_keys\"; chmod 700 \"$HOME/.ssh\"; chmod 600 \"$HOME/.ssh/authorized_keys\"; if ! grep -qxF -- {key} \"$HOME/.ssh/authorized_keys\"; then printf '\\n%s\\n' {key} >> \"$HOME/.ssh/authorized_keys\"; fi; printf 'Rovide: public key installed\\n'");
    let mut cmd = CommandBuilder::new(ssh_program());
    cmd.args(ssh_arguments(host)?);
    cmd.arg("-tt");
    cmd.arg(&host.target);
    cmd.arg(script);
    Ok(cmd)
}

pub fn public_key_from_path(store: &ConfigStore, private_path: &Path) -> Result<String, String> {
    list_keys(store)?
        .into_iter()
        .find(|k| Path::new(&k.private_path) == private_path)
        .map(|k| k.public_key)
        .ok_or_else(|| "未找到已列出的公钥，请刷新密钥列表".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn persistent_sessions_use_literal_names_and_reject_shell_syntax() {
        assert!(tmux_command("rovide_1-dev")
            .unwrap()
            .ends_with("exec tmux new-session -s 'rovide_1-dev'"));
        for name in [
            "",
            "-D",
            "a:b",
            "a.b",
            "a;exit",
            "x\n",
            "$(id)",
            &"a".repeat(49),
        ] {
            assert!(tmux_command(name).is_err());
        }
    }
    #[test]
    fn shell_arguments_are_data() {
        assert_eq!(
            shell_quote("/home/a'b/$(touch x)"),
            "'/home/a'\"'\"'b/$(touch x)'"
        );
        assert!(validate_public_key("-----BEGIN OPENSSH PRIVATE KEY-----").is_err());
        assert!(validate_public_key("ssh-ed25519 AAAA\nssh-ed25519 BBBB").is_err());
        assert!(validate_public_key("ssh-ed25519 AAAA comment").is_ok());
    }
}
