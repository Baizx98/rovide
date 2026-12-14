use crate::{config::ConfigStore, secure_store::WebDavAccount};
use std::{
    fs,
    io::Write,
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use url::Url;
use zeroize::Zeroizing;
pub(super) const MAX_BODY: usize = 64 * 1024 * 1024;
pub fn normalized_base(value: &str) -> Result<String, String> {
    let mut url = Url::parse(value.trim()).map_err(|_| "WebDAV 地址无效")?;
    if !["https", "http"].contains(&url.scheme())
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("请填写不含账号、密码、查询或片段的 HTTP(S) WebDAV 地址".into());
    }
    let mut path = url.path().trim_end_matches('/').to_owned();
    if path.ends_with("/rovide") {
        path.truncate(path.len() - 7);
    }
    path.push('/');
    url.set_path(&path);
    Ok(url.to_string())
}
pub fn directory(value: &str) -> Result<String, String> {
    Ok(format!("{}rovide/", normalized_base(value)?))
}
pub(super) struct Response {
    pub code: u16,
    pub etag: Option<String>,
    pub body: Vec<u8>,
}
pub(super) struct Client<'a> {
    pub store: &'a ConfigStore,
    pub account: &'a WebDavAccount,
    pub cancel: &'a AtomicBool,
}
impl Client<'_> {
    pub fn request(
        &self,
        method: &str,
        url: &str,
        body: Option<&[u8]>,
        headers: &[(&str, &str)],
        cancellable: bool,
    ) -> Result<Response, String> {
        if cancellable && self.cancel.load(Ordering::SeqCst) {
            return Err("本次同步已取消".into());
        }
        let folder = tempfile::Builder::new()
            .prefix("webdav-")
            .tempdir_in(&self.store.root)
            .map_err(|_| "无法创建同步临时目录")?;
        let output = folder.path().join("response.bin");
        let head = folder.path().join("headers.txt");
        let upload = folder.path().join("upload.bin");
        let quote = |s: &str| s.replace('\\', "\\\\").replace('"', "\\\"");
        let mut config = Zeroizing::new(
            format!(
                "url = \"{}\"\nuser = \"{}:{}\"\n",
                quote(url),
                quote(&self.account.username),
                quote(&self.account.password)
            )
            .into_bytes(),
        );
        if self.account.username.contains(':')
            || self.account.username.chars().any(char::is_control)
            || self.account.password.chars().any(char::is_control)
        {
            return Err("WebDAV 账号或密码格式无效".into());
        }
        let program = if cfg!(windows) {
            std::path::PathBuf::from(
                std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()),
            )
            .join("System32/curl.exe")
        } else {
            "curl".into()
        };
        let mut command = Command::new(program);
        command
            .args([
                "-q",
                "--config",
                "-",
                "--silent",
                "--request",
                method,
                "--connect-timeout",
                "8",
                "--max-time",
                "30",
                "--max-filesize",
                &MAX_BODY.to_string(),
                "--proto",
                "=http,https",
                "--dump-header",
            ])
            .arg(&head)
            .arg("--output")
            .arg(&output)
            .args(["--write-out", "%{http_code}"]);
        for (name, value) in headers {
            if name.contains(['\r', '\n']) || value.contains(['\r', '\n']) {
                return Err("无效 WebDAV 请求头".into());
            }
            command.arg("--header").arg(format!("{name}: {value}"));
        }
        if let Some(bytes) = body {
            fs::write(&upload, bytes).map_err(|_| "无法暂存加密快照")?;
            command.arg("--upload-file").arg(&upload);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "无法启动系统 curl")?;
        let sent = child.stdin.take().unwrap().write_all(&config);
        config.fill(0);
        if sent.is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("无法发送 WebDAV 请求".into());
        }
        let started = std::time::Instant::now();
        loop {
            if (cancellable && self.cancel.load(Ordering::SeqCst))
                || started.elapsed() > Duration::from_secs(35)
            {
                let _ = child.kill();
                let _ = child.wait();
                return Err(if self.cancel.load(Ordering::SeqCst) {
                    "本次同步已取消"
                } else {
                    "WebDAV 请求超时"
                }
                .into());
            }
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => std::thread::sleep(Duration::from_millis(60)),
                Err(_) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("无法等待 WebDAV 请求".into());
                }
            }
        }
        let result = child.wait_with_output().map_err(|_| "WebDAV 请求失败")?;
        if !result.status.success() {
            return Err("WebDAV 请求失败，请检查网络、证书或文件大小".into());
        }
        let code = String::from_utf8_lossy(&result.stdout)
            .trim()
            .parse::<u16>()
            .map_err(|_| "无效 HTTP 状态")?;
        if [401, 403].contains(&code) {
            return Err("WebDAV 认证失败或无访问权限，请使用应用专用密码".into());
        }
        if (300..400).contains(&code) {
            return Err("WebDAV 地址重定向，请填写最终服务地址".into());
        }
        if code == 429 {
            return Err("服务请求频率受限，请稍后重试".into());
        }
        let head_bytes = fs::read(&head).map_err(|_| "无法读取 WebDAV 响应头")?;
        if head_bytes.len() > 64 * 1024 {
            return Err("WebDAV 响应头过大".into());
        }
        let head_text = String::from_utf8_lossy(&head_bytes);
        let etag = head_text
            .lines()
            .filter_map(|line| line.split_once(':'))
            .filter(|(name, _)| name.eq_ignore_ascii_case("etag"))
            .map(|(_, value)| value.trim().to_string())
            .last();
        let bytes = fs::read(&output).unwrap_or_default();
        if bytes.len() > MAX_BODY {
            return Err("云端同步文件过大".into());
        }
        Ok(Response {
            code,
            etag,
            body: bytes,
        })
    }
}
pub(super) fn write_validator<'a>(
    endpoint: &str,
    value: Option<&'a str>,
) -> Result<&'a str, String> {
    // Nutstore can return a bare revision and compare If-Match literally.
    // Preserve the token exactly. Do not strip W/ or manufacture quotes.
    let tag = value.unwrap_or_default();
    let quoted = tag
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .is_some_and(|v| !v.is_empty() && v.bytes().all(|b| b.is_ascii_graphic() && b != b'"'));
    let nutstore = Url::parse(endpoint).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str() == Some("dav.jianguoyun.com")
            && u.port_or_known_default() == Some(443)
    });
    let bare = nutstore
        && !tag.is_empty()
        && tag.len() <= 512
        && tag
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:+=".contains(&b));
    if quoted || bare {
        Ok(tag)
    } else {
        Err("服务未提供可安全使用的 ETag，无法提交双向同步".into())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suffix_is_fixed_and_never_repeated() {
        for input in [
            "https://dav.jianguoyun.com/dav",
            "https://dav.jianguoyun.com/dav/",
            "https://dav.jianguoyun.com/dav/rovide/",
        ] {
            assert_eq!(
                directory(input).unwrap(),
                "https://dav.jianguoyun.com/dav/rovide/"
            );
        }
        assert!(directory("https://user:secret@example.com/dav").is_err());
        assert!(directory("https://example.com/dav?path=other").is_err());
    }
    #[test]
    fn nutstore_preserves_literal_revisions_without_accepting_weak_or_wildcard_tags() {
        let endpoint = "https://dav.jianguoyun.com/dav/";
        for valid in ["\"a19\"", "abc_123-456"] {
            assert_eq!(write_validator(endpoint, Some(valid)).unwrap(), valid);
        }
        for invalid in ["", "*", "W/\"abc\"", "\"x\", \"y\"", "a\r\nb", "a b"] {
            assert!(write_validator(endpoint, Some(invalid)).is_err());
        }
        assert!(write_validator("https://dav.jianguoyun.com.example.org/", Some("abc")).is_err());
        assert!(write_validator("https://example.org/", Some("\"abc\"")).is_ok());
    }
}
