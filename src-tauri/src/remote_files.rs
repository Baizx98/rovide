//! Remote document I/O only. No UI, PTY, local mirrors or remote daemon.
use crate::{
    config::Host,
    sftp::{self, Attributes, Client},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
pub const EDIT_LIMIT: usize = 2 * 1024 * 1024;
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileVersion {
    pub hash: String,
    pub size: u64,
    pub permissions: u32,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
    pub modified: Option<u32>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDocument {
    pub path: String,
    pub canonical_path: String,
    pub content: String,
    pub version: FileVersion,
    pub bom: bool,
}
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SaveResult {
    Saved {
        document: RemoteDocument,
        atomic: bool,
        durable: bool,
    },
    Conflict {
        remote: Option<RemoteDocument>,
        reason: String,
    },
}
fn fingerprint(a: &Attributes, bytes: &[u8]) -> FileVersion {
    FileVersion {
        hash: format!("{:x}", Sha256::digest(bytes)),
        size: bytes.len() as u64,
        permissions: a.permissions,
        uid: a.uid,
        gid: a.gid,
        modified: a.modified,
    }
}
fn snapshot(c: &mut Client, path: &str) -> Result<RemoteDocument, String> {
    let canonical = c.realpath(path)?;
    let before = c.stat(&canonical, true)?;
    if before.permissions & 0o170000 != 0o100000 {
        return Err("只能编辑常规文本文件".into());
    }
    if before.size > EDIT_LIMIT as u64 {
        return Err("文件超过 2 MiB，请下载或在 VS Code 中打开".into());
    }
    let bytes = c.read_file(&canonical, EDIT_LIMIT)?;
    let content = crate::utf8::preview(&bytes)?.to_owned();
    if content
        .chars()
        .any(|ch| ch < ' ' && !matches!(ch, '\n' | '\r' | '\t' | '\u{c}'))
    {
        return Err("二进制文件不能作为文本编辑".into());
    }
    if content.lines().take(100001).count() > 100000 {
        return Err("文件行数超过 100000，请下载或在 VS Code 中打开".into());
    }
    let after = c.stat(&canonical, true)?;
    if before != after {
        return Err("文件在读取期间发生变化，请重试".into());
    }
    Ok(RemoteDocument {
        path: path.into(),
        canonical_path: canonical,
        content,
        version: fingerprint(&after, &bytes),
        bom: bytes.starts_with(b"\xef\xbb\xbf"),
    })
}
pub fn read(host: &Host, path: &str) -> Result<RemoteDocument, String> {
    sftp::validate_path(path)?;
    let path = path.to_owned();
    sftp::with_client(host, move |c| snapshot(c, &path))
}
pub fn save(
    host: &Host,
    path: &str,
    content: &str,
    bom: bool,
    expected: Option<FileVersion>,
    canonical: Option<String>,
) -> Result<SaveResult, String> {
    sftp::validate_path(path)?;
    if !path.starts_with('/') || path.ends_with('/') {
        return Err("文件必须为远程绝对路径".into());
    }
    let mut bytes = if bom {
        b"\xef\xbb\xbf".to_vec()
    } else {
        vec![]
    };
    bytes.extend_from_slice(content.as_bytes());
    if bytes.len() > EDIT_LIMIT {
        return Err("编辑保存限制为 2 MiB".into());
    }
    if content.contains('\0') {
        return Err("不能保存二进制文本".into());
    }
    let path = path.to_owned();
    sftp::with_client(host, move |c| {
        let original = if c.exists(&path)? {
            Some(snapshot(c, &path)?)
        } else {
            None
        };
        if original.as_ref().map(|d| &d.version) != expected.as_ref()
            || original
                .as_ref()
                .is_some_and(|d| canonical.as_ref() != Some(&d.canonical_path))
        {
            return Ok(SaveResult::Conflict {
                remote: original,
                reason: "远程文件已变化，请比较、重新加载或确认覆盖".into(),
            });
        }
        if original.is_some() && !c.extension("posix-rename@openssh.com") {
            return Err("服务器不支持安全原子替换，未写入原文件；请另存为新路径".into());
        }
        let target = match &original {
            Some(d) => d.canonical_path.clone(),
            None => path.clone(),
        };
        let parent = target
            .rsplit_once('/')
            .map(|p| if p.0.is_empty() { "/" } else { p.0 })
            .ok_or("目标目录无效")?;
        let temp = format!(
            "{}/.rovide-save-{}",
            parent.trim_end_matches('/'),
            uuid::Uuid::new_v4()
        );
        let attrs = original.as_ref().map(|d| Attributes {
            size: d.version.size,
            permissions: d.version.permissions,
            uid: d.version.uid,
            gid: d.version.gid,
            modified: d.version.modified,
        });
        let mut created = false;
        let result = (|| {
            let durable = c.temporary(&temp, &bytes, attrs.as_ref(), &mut created)?;
            let latest = if c.exists(&path)? {
                Some(snapshot(c, &path)?)
            } else {
                None
            };
            if latest.as_ref().map(|d| (&d.version, &d.canonical_path))
                != original.as_ref().map(|d| (&d.version, &d.canonical_path))
            {
                return Ok(SaveResult::Conflict {
                    remote: latest,
                    reason: "保存期间远程文件再次变化，未替换原文件".into(),
                });
            }
            c.rename_file(&temp, &target, original.is_some())?;
            // Returning the exact bytes sent avoids treating a later external write as our saved baseline.
            let a = c
                .stat(&target, true)
                .map_err(|e| format!("替换已完成，但无法确认远程状态：{e}"))?;
            let document = RemoteDocument {
                path: path.clone(),
                canonical_path: target.clone(),
                content: crate::utf8::decode(&bytes, "文件")?.into(),
                version: fingerprint(&a, &bytes),
                bom,
            };
            Ok(SaveResult::Saved {
                document,
                atomic: original.is_some(),
                durable,
            })
        })();
        if created
            && !matches!(&result, Ok(SaveResult::Saved { .. }))
            && c.remove_file(&temp).is_err()
        {
            return Err(format!(
                "未完成替换；临时文件可能保留：{temp}。{}",
                result.err().unwrap_or_default()
            ));
        }
        result
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fingerprints_detect_same_size_same_mtime_changes() {
        let a = Attributes {
            size: 3,
            modified: Some(1),
            permissions: 0o100640,
            ..Default::default()
        };
        assert_ne!(fingerprint(&a, b"one"), fingerprint(&a, b"two"));
    }
}
pub fn open_vscode(host: &Host, path: &str) -> Result<(), String> {
    if host.source != "system" {
        return Err("此主机仅保存在 Rovide；请先在 VS Code Remote-SSH 中配置对应别名，再打开原始远程路径。不会打开本地缓存文件。".into());
    }
    let mut command;
    #[cfg(windows)]
    {
        use std::path::PathBuf;
        let mut roots = vec![];
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            roots.push(PathBuf::from(local).join("Programs/Microsoft VS Code"));
        }
        if let Some(programs) = std::env::var_os("ProgramFiles") {
            roots.push(PathBuf::from(programs).join("Microsoft VS Code"));
        }
        if let Some(paths) = std::env::var_os("PATH") {
            for path in std::env::split_paths(&paths) {
                if path.join("code.cmd").is_file() {
                    if let Some(parent) = path.parent() {
                        roots.push(parent.to_path_buf());
                    }
                }
            }
        }
        let root = roots
            .into_iter()
            .find(|p| p.join("Code.exe").is_file() && p.join("resources/app/out/cli.js").is_file())
            .ok_or("未找到 VS Code CLI，请安装 VS Code 并将 code 加入 PATH")?;
        command = std::process::Command::new(root.join("Code.exe"));
        command
            .env("ELECTRON_RUN_AS_NODE", "1")
            .arg(root.join("resources/app/out/cli.js"));
    }
    #[cfg(not(windows))]
    {
        command = std::process::Command::new("code");
    }
    let mut probe = std::process::Command::new(command.get_program());
    probe.args(command.get_args());
    for (key, value) in command.get_envs() {
        if let Some(value) = value {
            probe.env(key, value);
        }
    }
    probe.arg("--list-extensions");
    let extensions =
        crate::ssh::bounded_output(probe).map_err(|e| format!("无法检查 VS Code 扩展：{e}"))?;
    if !extensions.lines().any(|line| {
        line.trim()
            .eq_ignore_ascii_case("ms-vscode-remote.remote-ssh")
    }) {
        return Err(
            "VS Code 未安装 Remote-SSH 扩展；请在 VS Code 配置后重试。未打开本地缓存文件。".into(),
        );
    }
    command.args([
        "--new-window",
        "--remote",
        &format!("ssh-remote+{}", host.name),
        "--",
        path,
    ]);
    crate::ssh::bounded_output(command)
        .map(|_| ())
        .map_err(|e| {
            format!("无法通过 VS Code Remote-SSH 打开，请检查 code CLI 和 Remote-SSH 扩展：{e}")
        })
}
pub fn image(host: &Host, path: &str) -> Result<String, String> {
    use base64::Engine;
    sftp::validate_path(path)?;
    let path = path.to_owned();
    sftp::with_client(host, move |c| {
        let a = c.stat(&path, true)?;
        if a.size > EDIT_LIMIT as u64 || a.permissions & 0o170000 != 0o100000 {
            return Err("图片预览仅支持 2 MiB 内的常规文件".into());
        }
        let bytes = c.read_file(&path, EDIT_LIMIT)?;
        let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            "image/png"
        } else if bytes.starts_with(b"\xff\xd8\xff") {
            "image/jpeg"
        } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
            "image/gif"
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            "image/webp"
        } else {
            return Err("不支持此图片格式，请下载后查看".into());
        };
        Ok(format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ))
    })
}
