//! SFTP v3 over the system OpenSSH subsystem. No shell listing or text parsing.
use crate::{
    config::Host,
    ssh::{ssh_arguments, ssh_program},
};
use serde::Serialize;
use std::{
    io::{Cursor, Read, Write},
    process::{Command, Stdio},
    time::Duration,
};
const LIMIT: usize = 64 * 1024 * 1024;
fn u32v(c: &mut Cursor<Vec<u8>>) -> Result<u32, String> {
    let mut b = [0; 4];
    c.read_exact(&mut b).map_err(|e| e.to_string())?;
    Ok(u32::from_be_bytes(b))
}
fn u64v(c: &mut Cursor<Vec<u8>>) -> Result<u64, String> {
    let mut b = [0; 8];
    c.read_exact(&mut b).map_err(|e| e.to_string())?;
    Ok(u64::from_be_bytes(b))
}
fn string(c: &mut Cursor<Vec<u8>>) -> Result<Vec<u8>, String> {
    let n = u32v(c)? as usize;
    if n > 1_048_576 || n > c.get_ref().len().saturating_sub(c.position() as usize) {
        return Err("SFTP 字符串长度无效".into());
    }
    let mut v = vec![0; n];
    c.read_exact(&mut v).map_err(|e| e.to_string())?;
    Ok(v)
}
fn put(v: &mut Vec<u8>, s: &[u8]) {
    v.extend((s.len() as u32).to_be_bytes());
    v.extend(s);
}
fn path_payload(path: &str) -> Vec<u8> {
    let mut v = vec![];
    put(&mut v, path.as_bytes());
    v
}
struct Reply {
    kind: u8,
    body: Cursor<Vec<u8>>,
}
fn status(mut r: Reply) -> Result<(), String> {
    if r.kind != 101 {
        return Err("SFTP 响应类型错误".into());
    }
    let code = u32v(&mut r.body)?;
    let message = crate::utf8::decode(&string(&mut r.body)?, "SFTP 错误信息")?.to_owned();
    if code == 0 {
        Ok(())
    } else {
        Err(format!("SFTP {code}: {message}"))
    }
}
pub(crate) struct Client {
    input: std::process::ChildStdin,
    output: std::process::ChildStdout,
    id: u32,
    extensions: std::collections::HashMap<String, String>,
}
impl Client {
    fn send(&mut self, kind: u8, data: &[u8]) -> Result<(), String> {
        self.input
            .write_all(&((data.len() + 1) as u32).to_be_bytes())
            .and_then(|_| self.input.write_all(&[kind]))
            .and_then(|_| self.input.write_all(data))
            .and_then(|_| self.input.flush())
            .map_err(|e| e.to_string())
    }
    fn receive(&mut self) -> Result<Reply, String> {
        let mut len = [0; 4];
        self.output
            .read_exact(&mut len)
            .map_err(|e| format!("SFTP 连接中断：{e}"))?;
        let n = u32::from_be_bytes(len) as usize;
        if n == 0 || n > 1_048_576 {
            return Err("SFTP 数据包长度无效".into());
        }
        let mut data = vec![0; n];
        self.output
            .read_exact(&mut data)
            .map_err(|e| e.to_string())?;
        Ok(Reply {
            kind: data[0],
            body: Cursor::new(data[1..].to_vec()),
        })
    }
    fn init(&mut self) -> Result<(), String> {
        self.send(1, &3u32.to_be_bytes())?;
        let mut reply = self.receive()?;
        if reply.kind != 2 || u32v(&mut reply.body)? != 3 {
            return Err("服务器未协商 SFTP v3".into());
        }
        while (reply.body.position() as usize) < reply.body.get_ref().len() {
            let name = String::from_utf8(string(&mut reply.body)?).map_err(|e| e.to_string())?;
            let value = String::from_utf8(string(&mut reply.body)?).map_err(|e| e.to_string())?;
            self.extensions.insert(name, value);
        }
        Ok(())
    }
    fn request(&mut self, kind: u8, body: Vec<u8>) -> Result<Reply, String> {
        self.id += 1;
        let mut data = self.id.to_be_bytes().to_vec();
        data.extend(body);
        self.send(kind, &data)?;
        let mut reply = self.receive()?;
        if u32v(&mut reply.body)? != self.id {
            return Err("SFTP 请求 ID 不匹配".into());
        }
        Ok(reply)
    }
    fn handle(&mut self, kind: u8, body: Vec<u8>) -> Result<Vec<u8>, String> {
        let mut reply = self.request(kind, body)?;
        if reply.kind == 101 {
            status(reply)?;
            return Err("SFTP 缺少句柄".into());
        }
        if reply.kind != 102 {
            return Err("SFTP 句柄响应错误".into());
        }
        string(&mut reply.body)
    }
    fn close(&mut self, handle: &[u8]) -> Result<(), String> {
        let mut data = vec![];
        put(&mut data, handle);
        status(self.request(4, data)?)
    }
    pub(crate) fn realpath(&mut self, path: &str) -> Result<String, String> {
        let mut reply = self.request(16, path_payload(path))?;
        if reply.kind == 101 {
            status(reply)?;
            return Err("SFTP 缺少路径".into());
        }
        if reply.kind != 104 || u32v(&mut reply.body)? == 0 {
            return Err("SFTP 路径响应错误".into());
        }
        String::from_utf8(string(&mut reply.body)?).map_err(|e| e.to_string())
    }
    pub(crate) fn read_file(&mut self, path: &str, max: usize) -> Result<Vec<u8>, String> {
        let mut data = path_payload(path);
        data.extend(1u32.to_be_bytes());
        data.extend(0u32.to_be_bytes());
        let handle = self.handle(3, data)?;
        let result: Result<Vec<u8>, String> = (|| {
            let mut bytes = vec![];
            loop {
                let mut data = vec![];
                put(&mut data, &handle);
                data.extend((bytes.len() as u64).to_be_bytes());
                data.extend(32768u32.to_be_bytes());
                let mut r = self.request(5, data)?;
                if r.kind == 101 {
                    let position = r.body.position();
                    let code = u32v(&mut r.body)?;
                    if code == 1 {
                        break;
                    }
                    r.body.set_position(position);
                    status(r)?;
                    return Err("SFTP 读取状态异常".into());
                }
                if r.kind != 103 {
                    return Err("SFTP 文件响应错误".into());
                }
                let chunk = string(&mut r.body)?;
                if chunk.is_empty() {
                    return Err("SFTP 未返回数据".into());
                }
                if bytes.len() + chunk.len() > max {
                    return Err(format!("文件超过 {} KiB 限制", max / 1024));
                }
                bytes.extend(chunk);
            }
            Ok(bytes)
        })();
        let closed = self.close(&handle);
        let bytes = result?;
        closed?;
        Ok(bytes)
    }
    fn upload(&mut self, path: &str, bytes: &[u8]) -> Result<(), String> {
        let mut data = path_payload(path);
        data.extend(42u32.to_be_bytes());
        data.extend(0u32.to_be_bytes());
        let handle = self.handle(3, data)?;
        let result: Result<(), String> = (|| {
            for (index, chunk) in bytes.chunks(32768).enumerate() {
                let mut data = vec![];
                put(&mut data, &handle);
                data.extend(((index * 32768) as u64).to_be_bytes());
                put(&mut data, chunk);
                status(self.request(6, data)?)?;
            }
            Ok(())
        })();
        let closed = self.close(&handle);
        result?;
        closed
    }

    pub(crate) fn exists(&mut self, path: &str) -> Result<bool, String> {
        let mut r = self.request(7, path_payload(path))?;
        if r.kind == 105 {
            return Ok(true);
        }
        if r.kind == 101 {
            let position = r.body.position();
            if u32v(&mut r.body)? == 2 {
                return Ok(false);
            }
            r.body.set_position(position);
            status(r)?;
        }
        Err("SFTP 属性响应异常".into())
    }
    pub(crate) fn extension(&self, name: &str) -> bool {
        self.extensions.get(name).is_some_and(|v| v == "1")
    }
    pub(crate) fn remove_file(&mut self, path: &str) -> Result<(), String> {
        status(self.request(13, path_payload(path))?)
    }
    pub(crate) fn rename_file(
        &mut self,
        source: &str,
        target: &str,
        replace: bool,
    ) -> Result<(), String> {
        let mut data = vec![];
        if replace {
            put(&mut data, b"posix-rename@openssh.com");
        }
        put(&mut data, source.as_bytes());
        put(&mut data, target.as_bytes());
        status(self.request(if replace { 200 } else { 18 }, data)?)
    }
    pub(crate) fn temporary(
        &mut self,
        path: &str,
        bytes: &[u8],
        original: Option<&Attributes>,
        created: &mut bool,
    ) -> Result<bool, String> {
        let mut data = path_payload(path);
        data.extend(42u32.to_be_bytes());
        data.extend(4u32.to_be_bytes());
        data.extend(0o600u32.to_be_bytes());
        let handle = self.handle(3, data)?;
        *created = true;
        let result: Result<bool, String> = (|| {
            for (index, chunk) in bytes.chunks(32768).enumerate() {
                let mut data = vec![];
                put(&mut data, &handle);
                data.extend(((index * 32768) as u64).to_be_bytes());
                put(&mut data, chunk);
                status(self.request(6, data)?)?;
            }
            if let Some(a) = original {
                let mut data = vec![];
                put(&mut data, &handle);
                let ids = a.uid.zip(a.gid);
                data.extend((4u32 | if ids.is_some() { 2 } else { 0 }).to_be_bytes());
                if let Some((uid, gid)) = ids {
                    data.extend(uid.to_be_bytes());
                    data.extend(gid.to_be_bytes());
                }
                data.extend((a.permissions & 0o7777).to_be_bytes());
                status(self.request(10, data)?)?;
            }
            let durable = self.extension("fsync@openssh.com");
            if durable {
                let mut data = vec![];
                put(&mut data, b"fsync@openssh.com");
                put(&mut data, &handle);
                status(self.request(200, data)?)?;
            }
            Ok(durable)
        })();
        let closed = self.close(&handle);
        let durable = result?;
        closed?;
        if let Some(a) = original {
            let actual = self.stat(path, false)?;
            if actual.permissions & 0o7777 != a.permissions & 0o7777
                || actual.uid != a.uid
                || actual.gid != a.gid
            {
                return Err("无法保留文件权限或所属用户/组，已取消替换".into());
            }
        }
        Ok(durable)
    }

    pub(crate) fn stat(&mut self, path: &str, follow: bool) -> Result<Attributes, String> {
        let mut r = self.request(if follow { 17 } else { 7 }, path_payload(path))?;
        if r.kind == 101 {
            status(r)?;
            return Err("SFTP 缺少属性".into());
        }
        if r.kind != 105 {
            return Err("SFTP 属性响应错误".into());
        }
        attributes(&mut r.body)
    }
    fn entry(&mut self, path: &str) -> Result<SftpEntry, String> {
        let a = self.stat(path, false)?;
        let mut e = SftpEntry::new(
            path.rsplit('/').next().unwrap_or(path).into(),
            path.into(),
            a,
        );
        if e.symlink {
            let mut r = self.request(19, path_payload(path))?;
            if r.kind == 104 && u32v(&mut r.body)? > 0 {
                e.link_target =
                    Some(crate::utf8::decode(&string(&mut r.body)?, "链接目标")?.to_owned());
            }
            e.target_directory = self
                .stat(path, true)
                .map(|a| a.permissions & 0o170000 == 0o040000)
                .unwrap_or(false);
        }
        Ok(e)
    }
    fn resolve_owners(&mut self, entries: &mut [SftpEntry]) {
        let users = self
            .read_file("/etc/passwd", 524288)
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
            .map(|s| account_names(&s))
            .unwrap_or_default();
        let groups = self
            .read_file("/etc/group", 524288)
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
            .map(|s| account_names(&s))
            .unwrap_or_default();
        for e in entries {
            if let Some(name) = e.uid.and_then(|id| users.get(&id)) {
                e.owner = Some(name.clone());
            }
            if let Some(name) = e.gid.and_then(|id| groups.get(&id)) {
                e.group = Some(name.clone());
            }
        }
    }

    fn list(&mut self, path: &str) -> Result<SftpResult, String> {
        let canonical = self.realpath(path)?;
        let handle = self.handle(11, path_payload(&canonical))?;
        let result: Result<SftpResult, String> = (|| {
            let mut entries = vec![];
            for _ in 0..4096 {
                let mut data = vec![];
                put(&mut data, &handle);
                let mut reply = self.request(12, data)?;
                if reply.kind == 101 {
                    let position = reply.body.position();
                    let code = u32v(&mut reply.body)?;
                    if code == 1 {
                        self.resolve_owners(&mut entries);
                        entries.sort_by(|a: &SftpEntry, b| {
                            b.directory
                                .cmp(&a.directory)
                                .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
                        });
                        return Ok(SftpResult {
                            path: canonical,
                            entries,
                            content: None,
                            bytes: 0,
                        });
                    }
                    reply.body.set_position(position);
                    status(reply)?;
                    return Err("SFTP 目录状态异常".into());
                }
                if reply.kind != 104 {
                    return Err("SFTP 目录响应错误".into());
                }
                let count = u32v(&mut reply.body)?;
                if count > 20000 {
                    return Err("SFTP 目录数据包条目过多".into());
                }
                for _ in 0..count {
                    let name =
                        String::from_utf8(string(&mut reply.body)?).map_err(|e| e.to_string())?;
                    let _longname = string(&mut reply.body)?;
                    let attr = attributes(&mut reply.body)?;
                    if name == "." || name == ".." {
                        continue;
                    }
                    if name.contains(['/', '\0']) {
                        return Err("SFTP 文件名无效".into());
                    }
                    entries.push(SftpEntry::new(
                        name.clone(),
                        format!("{}/{}", canonical.trim_end_matches('/'), name),
                        attr,
                    ));
                    if entries.len() > 2000 {
                        return Err("目录超过 2000 项".into());
                    }
                }
            }
            Err("SFTP 目录分页超出限制".into())
        })();
        let closed = self.close(&handle);
        let value = result?;
        closed?;
        Ok(value)
    }
}
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Attributes {
    pub size: u64,
    pub permissions: u32,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
    pub modified: Option<u32>,
}
fn attributes(c: &mut Cursor<Vec<u8>>) -> Result<Attributes, String> {
    let flags = u32v(c)?;
    let size = if flags & 1 != 0 { u64v(c)? } else { 0 };
    let (uid, gid) = if flags & 2 != 0 {
        (Some(u32v(c)?), Some(u32v(c)?))
    } else {
        (None, None)
    };
    let permissions = if flags & 4 != 0 { u32v(c)? } else { 0 };
    let modified = if flags & 8 != 0 {
        u32v(c)?;
        Some(u32v(c)?)
    } else {
        None
    };
    if flags & 0x80000000 != 0 {
        let count = u32v(c)?;
        if count > 64 {
            return Err("SFTP 属性过多".into());
        }
        for _ in 0..count {
            string(c)?;
            string(c)?;
        }
    }
    if flags & !0x8000000f != 0 {
        return Err("未知 SFTP 属性".into());
    }
    Ok(Attributes {
        size,
        permissions,
        uid,
        gid,
        modified,
    })
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpEntry {
    pub name: String,
    pub path: String,
    pub directory: bool,
    pub size: u64,
    pub permissions: u32,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
    pub owner: Option<String>,
    pub group: Option<String>,
    pub modified: Option<u32>,
    pub file_type: String,
    pub symlink: bool,
    pub link_target: Option<String>,
    pub target_directory: bool,
}
impl SftpEntry {
    fn new(name: String, path: String, a: Attributes) -> Self {
        let kind = a.permissions & 0o170000;
        Self {
            name,
            path,
            directory: kind == 0o040000,
            size: a.size,
            permissions: a.permissions,
            uid: a.uid,
            gid: a.gid,
            owner: a.uid.map(|id| id.to_string()),
            group: a.gid.map(|id| id.to_string()),
            modified: a.modified,
            file_type: match kind {
                0o040000 => "directory",
                0o120000 => "symlink",
                0o100000 => "file",
                _ => "other",
            }
            .into(),
            symlink: kind == 0o120000,
            link_target: None,
            target_directory: false,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpResult {
    pub path: String,
    pub entries: Vec<SftpEntry>,
    pub content: Option<String>,
    pub bytes: usize,
}
pub fn operation(
    host: &Host,
    action: &str,
    path: &str,
    local_path: Option<&str>,
) -> Result<SftpResult, String> {
    validate_path(path)?;
    if ![
        "list", "read", "upload", "download", "mkdir", "stat", "create", "remove",
    ]
    .contains(&action)
    {
        return Err("未知 SFTP 操作".into());
    }
    let action = action.to_string();
    let path = if path.is_empty() {
        ".".into()
    } else {
        path.to_string()
    };
    let local = local_path.map(str::to_string);
    if let Some(value) = &local {
        if !std::path::Path::new(value).is_absolute() {
            return Err("本地文件路径必须是绝对路径".into());
        }
    }
    with_client(host, move |c| {
        if action == "list" {
            return c.list(&path);
        }
        let mut result = SftpResult {
            path: path.clone(),
            entries: vec![],
            content: None,
            bytes: 0,
        };
        match action.as_str() {
            "stat" => {
                let mut entry = c.entry(&path)?;
                c.resolve_owners(std::slice::from_mut(&mut entry));
                result.entries.push(entry);
            }
            "read" => {
                let bytes = c.read_file(&path, 524288)?;
                result.bytes = bytes.len();
                result.content = Some(crate::utf8::preview(&bytes)?.to_owned());
            }
            "download" => {
                let bytes = c.read_file(&path, LIMIT)?;
                let mut f = std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(local.ok_or("缺少本地文件路径")?)
                    .map_err(|e| e.to_string())?;
                f.write_all(&bytes)
                    .and_then(|_| f.sync_all())
                    .map_err(|e| e.to_string())?;
                result.bytes = bytes.len();
            }
            "upload" => {
                let mut bytes = vec![];
                std::fs::File::open(local.ok_or("缺少本地文件路径")?)
                    .map_err(|e| e.to_string())?
                    .take((LIMIT + 1) as u64)
                    .read_to_end(&mut bytes)
                    .map_err(|e| e.to_string())?;
                if bytes.len() > LIMIT {
                    return Err("上传限制为 64 MiB".into());
                }
                c.upload(&path, &bytes)?;
                result.bytes = bytes.len();
            }
            "create" => c.upload(&path, &[])?,
            "mkdir" => {
                let mut data = path_payload(&path);
                data.extend(0u32.to_be_bytes());
                status(c.request(14, data)?)?;
            }
            "remove" => {
                let a = c.stat(&path, false)?;
                status(c.request(
                    if a.permissions & 0o170000 == 0o040000 {
                        15
                    } else {
                        13
                    },
                    path_payload(&path),
                )?)?;
            }
            _ => return Err("未知操作".into()),
        };
        Ok(result)
    })
}
pub fn rename(host: &Host, path: &str, target: &str) -> Result<SftpResult, String> {
    validate_path(path)?;
    validate_path(target)?;
    if target.is_empty() {
        return Err("目标路径不能为空".into());
    }
    let path = path.to_owned();
    let target = target.to_owned();
    with_client(host, move |c| {
        let mut data = path_payload(&path);
        put(&mut data, target.as_bytes());
        status(c.request(18, data)?)?;
        Ok(SftpResult {
            path: target,
            entries: vec![],
            content: None,
            bytes: 0,
        })
    })
}
pub(crate) fn validate_path(path: &str) -> Result<(), String> {
    if path.contains(['\0', '\n', '\r']) || path.len() > 32768 {
        Err("远程路径无效".into())
    } else {
        Ok(())
    }
}
pub(crate) fn with_client<T: Send + 'static>(
    host: &Host,
    operation: impl FnOnce(&mut Client) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let mut command = Command::new(ssh_program());
    command
        .args(ssh_arguments(host)?)
        .args(["-T", "-o", "BatchMode=yes", "-s"])
        .arg(&host.target)
        .arg("sftp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let input = child.stdin.take().ok_or("SFTP stdin 不可用")?;
    let output = child.stdout.take().ok_or("SFTP stdout 不可用")?;
    let error = child.stderr.take().ok_or("SFTP stderr 不可用")?;
    let stderr = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = error.take(65536).read_to_string(&mut text);
        text
    });
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut c = Client {
            input,
            output,
            id: 0,
            extensions: Default::default(),
        };
        let result = c.init().and_then(|_| operation(&mut c));
        let _ = tx.send(result);
    });
    let result = rx
        .recv_timeout(Duration::from_secs(60))
        .map_err(|_| "SFTP 操作超时（60 秒）".to_string());
    let _ = child.kill();
    let _ = child.wait();
    let error = stderr.join().unwrap_or_default();
    match result {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(e)) => Err(if error.trim().is_empty() {
            e
        } else {
            format!("{e}\n{}", error.trim())
        }),
        Err(e) => Err(e),
    }
}
fn account_names(text: &str) -> std::collections::HashMap<u32, String> {
    text.lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.split(':').collect();
            Some((fields.get(2)?.parse().ok()?, fields.first()?.to_string()))
        })
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_truncated_strings_and_attributes() {
        assert!(string(&mut Cursor::new(vec![0, 0, 0, 50, 1])).is_err());
        assert!(attributes(&mut Cursor::new(vec![0, 0, 0, 1, 0])).is_err());
    }
    #[test]
    fn parses_v3_attributes() {
        let mut bytes = 13u32.to_be_bytes().to_vec();
        bytes.extend(123u64.to_be_bytes());
        bytes.extend(0o040755u32.to_be_bytes());
        bytes.extend(0u32.to_be_bytes());
        bytes.extend(1u32.to_be_bytes());
        assert_eq!(
            attributes(&mut Cursor::new(bytes)).unwrap(),
            Attributes {
                size: 123,
                permissions: 0o040755,
                modified: Some(1),
                ..Default::default()
            }
        );
    }
}
