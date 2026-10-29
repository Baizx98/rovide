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
    let message = String::from_utf8_lossy(&string(&mut r.body)?).into_owned();
    if code == 0 {
        Ok(())
    } else {
        Err(format!("SFTP {code}: {message}"))
    }
}
struct Client {
    input: std::process::ChildStdin,
    output: std::process::ChildStdout,
    id: u32,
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
    fn realpath(&mut self, path: &str) -> Result<String, String> {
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
    fn read_file(&mut self, path: &str, max: usize) -> Result<Vec<u8>, String> {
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
                if count > 2000 {
                    return Err("目录超过 2000 项".into());
                }
                for _ in 0..count {
                    let name =
                        String::from_utf8(string(&mut reply.body)?).map_err(|e| e.to_string())?;
                    let _longname = string(&mut reply.body)?;
                    let (size, permissions) = attributes(&mut reply.body)?;
                    if name == "." || name == ".." {
                        continue;
                    }
                    if name.contains(['/', '\0']) {
                        return Err("SFTP 文件名无效".into());
                    }
                    entries.push(SftpEntry {
                        name: name.clone(),
                        path: format!("{}/{}", canonical.trim_end_matches('/'), name),
                        directory: permissions & 0o170000 == 0o040000,
                        size,
                        permissions,
                    });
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
fn attributes(c: &mut Cursor<Vec<u8>>) -> Result<(u64, u32), String> {
    let flags = u32v(c)?;
    let size = if flags & 1 != 0 { u64v(c)? } else { 0 };
    if flags & 2 != 0 {
        u32v(c)?;
        u32v(c)?;
    }
    let permissions = if flags & 4 != 0 { u32v(c)? } else { 0 };
    if flags & 8 != 0 {
        u32v(c)?;
        u32v(c)?;
    }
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
    Ok((size, permissions))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpEntry {
    pub name: String,
    pub path: String,
    pub directory: bool,
    pub size: u64,
    pub permissions: u32,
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
    if path.contains(['\0', '\n', '\r']) || path.len() > 32768 {
        return Err("远程路径无效".into());
    }
    if !["list", "read", "upload", "download", "mkdir"].contains(&action) {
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
        };
        let result = (|| {
            c.init()?;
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
                "read" => {
                    let bytes = c.read_file(&path, 524288)?;
                    if bytes.contains(&0) {
                        return Err("二进制文件请下载查看".into());
                    }
                    result.bytes = bytes.len();
                    result.content =
                        Some(String::from_utf8(bytes).map_err(|_| "文件不是 UTF-8 文本")?);
                }
                "download" => {
                    let local = local.ok_or("缺少本地文件路径")?;
                    let bytes = c.read_file(&path, LIMIT)?;
                    let mut f = std::fs::OpenOptions::new()
                        .write(true)
                        .create_new(true)
                        .open(&local)
                        .map_err(|e| e.to_string())?;
                    f.write_all(&bytes)
                        .and_then(|_| f.sync_all())
                        .map_err(|e| e.to_string())?;
                    result.bytes = bytes.len();
                }
                "upload" => {
                    let local = local.ok_or("缺少本地文件路径")?;
                    let mut bytes = vec![];
                    std::fs::File::open(local)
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
                "mkdir" => {
                    let mut data = path_payload(&path);
                    data.extend(0u32.to_be_bytes());
                    status(c.request(14, data)?)?;
                }
                _ => return Err("未知操作".into()),
            };
            Ok(result)
        })();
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
            (123, 0o040755)
        );
    }
}
