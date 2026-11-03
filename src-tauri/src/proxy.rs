//! Small stdio transport used by OpenSSH ProxyCommand. No external proxy program is required.
use crate::config::ConfigStore;
use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    net::{TcpStream, ToSocketAddrs},
    time::Duration,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProxySettings {
    pub protocol: String,
    pub hostname: String,
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub has_password: bool,
}
impl ProxySettings {
    pub fn validate(&self) -> Result<(), String> {
        if !["http", "socks5"].contains(&self.protocol.as_str())
            || self.port == 0
            || self.hostname.is_empty()
            || self.hostname.len() > 253
            || self
                .hostname
                .chars()
                .any(|c| c.is_whitespace() || c.is_control() || "/@\\".contains(c))
            || self.username.len() > 255
            || self.username.chars().any(char::is_control)
            || (self.protocol == "http" && self.username.contains(':'))
            || (self.has_password && self.username.is_empty())
        {
            return Err("代理协议、地址、端口或用户名无效".into());
        }
        Ok(())
    }
    pub fn same_account(&self, other: &Self) -> bool {
        self.protocol == other.protocol
            && self.hostname == other.hostname
            && self.port == other.port
            && self.username == other.username
    }
}

pub fn command(store: &ConfigStore, id: &str) -> Result<String, String> {
    uuid::Uuid::parse_str(id).map_err(|_| "代理主机 ID 无效")?;
    // Only local paths and a UUID reach the shell, never a target, username or secret.
    let quote = |s: &str| -> Result<String, String> {
        if s.contains(['\0', '\r', '\n', '%']) {
            return Err("应用路径不支持代理命令展开字符".into());
        }
        if cfg!(windows) {
            if s.contains('"') {
                return Err("应用路径无效".into());
            }
            Ok(format!("\"{}\"", s.replace('\\', "/")))
        } else {
            Ok(crate::ssh::shell_quote(s))
        }
    };
    Ok(format!(
        "{} --ssh-proxy {} {} {}",
        quote(
            &std::env::current_exe()
                .map_err(|_| "无法定位 Rovide")?
                .to_string_lossy()
        )?,
        quote(&store.root.to_string_lossy())?,
        quote(&store.home.to_string_lossy())?,
        id
    ))
}

fn io_error(_: std::io::Error) -> String {
    "代理连接中断或超时".into()
}
fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::new();
    for chunk in bytes.chunks(3) {
        let bits = (chunk[0] as u32) << 16
            | (chunk.get(1).copied().unwrap_or(0) as u32) << 8
            | chunk.get(2).copied().unwrap_or(0) as u32;
        result.push(ALPHABET[(bits >> 18) as usize] as char);
        result.push(ALPHABET[((bits >> 12) & 63) as usize] as char);
        result.push(if chunk.len() > 1 {
            ALPHABET[((bits >> 6) & 63) as usize] as char
        } else {
            '='
        });
        result.push(if chunk.len() > 2 {
            ALPHABET[(bits & 63) as usize] as char
        } else {
            '='
        });
    }
    result
}

fn handshake(
    stream: &mut TcpStream,
    proxy: &ProxySettings,
    password: &[u8],
    target: &str,
    port: u16,
) -> Result<(), String> {
    proxy.validate()?;
    if target.is_empty()
        || target.len() > 253
        || target
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "/@\\".contains(c))
        || port == 0
    {
        return Err("代理目标无效".into());
    }
    if password.len() > 255 || password.iter().any(|b| *b < 32 || *b == 127) {
        return Err("代理密码格式无效".into());
    }
    if proxy.protocol == "http" {
        let authority = if target.contains(':') {
            format!("[{}]:{port}", target.trim_matches(['[', ']']))
        } else {
            format!("{target}:{port}")
        };
        let mut request =
            format!("CONNECT {authority} HTTP/1.1\r\nHost: {authority}\r\n").into_bytes();
        if !proxy.username.is_empty() {
            let mut credentials = proxy.username.as_bytes().to_vec();
            credentials.push(b':');
            credentials.extend_from_slice(password);
            request.extend_from_slice(
                format!("Proxy-Authorization: Basic {}\r\n", base64(&credentials)).as_bytes(),
            );
            credentials.fill(0);
        }
        request.extend_from_slice(b"\r\n");
        let written = stream.write_all(&request);
        request.fill(0);
        written.map_err(io_error)?;
        // Read only through CRLFCRLF so an early SSH banner remains in the stream.
        let mut response = Vec::new();
        while !response.ends_with(b"\r\n\r\n") && response.len() < 16384 {
            let mut b = [0];
            stream.read_exact(&mut b).map_err(io_error)?;
            response.push(b[0]);
        }
        let status = std::str::from_utf8(&response).ok().and_then(|r| {
            let mut parts = r.lines().next()?.split_whitespace();
            if !["HTTP/1.0", "HTTP/1.1"].contains(&parts.next()?) {
                return None;
            }
            parts.next()?.parse::<u16>().ok()
        });
        if !response.ends_with(b"\r\n\r\n") {
            return Err("代理响应头过长".into());
        }
        match status {
            Some(200..=299) => Ok(()),
            Some(407) => Err("代理认证失败，请检查用户名和密码".into()),
            Some(code) => Err(format!("HTTP 代理拒绝连接（{code}）")),
            None => Err("HTTP 代理响应无效".into()),
        }
    } else {
        let authenticated = !proxy.username.is_empty();
        // With explicit credentials, do not silently downgrade to no authentication.
        stream
            .write_all(&[5, 1, if authenticated { 2 } else { 0 }])
            .map_err(io_error)?;
        let mut reply = [0; 2];
        stream.read_exact(&mut reply).map_err(io_error)?;
        if reply != [5, if authenticated { 2 } else { 0 }] {
            return Err("SOCKS5 代理不支持所选认证方式".into());
        }
        if authenticated {
            let mut auth = vec![1, proxy.username.len() as u8];
            auth.extend_from_slice(proxy.username.as_bytes());
            auth.push(password.len() as u8);
            auth.extend_from_slice(password);
            let written = stream.write_all(&auth);
            auth.fill(0);
            written.map_err(io_error)?;
            stream.read_exact(&mut reply).map_err(io_error)?;
            if reply != [1, 0] {
                return Err("代理认证失败，请检查用户名和密码".into());
            }
        }
        let mut request = vec![5, 1, 0];
        match target.trim_matches(['[', ']']).parse::<std::net::IpAddr>() {
            Ok(std::net::IpAddr::V4(ip)) => {
                request.push(1);
                request.extend_from_slice(&ip.octets());
            }
            Ok(std::net::IpAddr::V6(ip)) => {
                request.push(4);
                request.extend_from_slice(&ip.octets());
            }
            Err(_) => {
                request.extend_from_slice(&[3, target.len() as u8]);
                request.extend_from_slice(target.as_bytes());
            }
        }
        request.extend_from_slice(&port.to_be_bytes());
        stream.write_all(&request).map_err(io_error)?;
        let mut head = [0; 4];
        stream.read_exact(&mut head).map_err(io_error)?;
        if head[0] != 5 || head[2] != 0 {
            return Err("SOCKS5 代理响应无效".into());
        }
        if head[1] != 0 {
            return Err(format!("SOCKS5 代理拒绝连接（{}）", head[1]));
        }
        let length = match head[3] {
            1 => 4,
            4 => 16,
            3 => {
                let mut n = [0];
                stream.read_exact(&mut n).map_err(io_error)?;
                n[0] as usize
            }
            _ => return Err("SOCKS5 地址类型无效".into()),
        };
        stream
            .read_exact(&mut vec![0; length + 2])
            .map_err(io_error)?;
        Ok(())
    }
}

pub fn run(args: &[String]) -> Result<(), String> {
    if args.len() != 3 {
        return Err("代理启动参数无效".into());
    }
    uuid::Uuid::parse_str(&args[2]).map_err(|_| "代理主机 ID 无效")?;
    let store = ConfigStore::new(args[0].clone().into(), args[1].clone().into());
    let host = store
        .inventory()?
        .hosts
        .into_iter()
        .find(|h| h.id == args[2] && h.source == "app")
        .ok_or("代理主机不存在")?;
    let proxy = host.proxy.as_ref().ok_or("未配置代理")?;
    proxy.validate()?;
    let target = crate::ssh::resolve(&host)?; // ssh -G only; keeps HostName/Port semantics without shell expansion.
    let mut password = if proxy.has_password {
        crate::secure_store::proxy_password(&store, &host.id)?.ok_or("代理凭据不存在")?
    } else {
        Vec::new()
    };
    let hostname = proxy.hostname.trim_matches(['[', ']']);
    let addresses = (hostname, proxy.port)
        .to_socket_addrs()
        .map_err(|_| "无法解析代理地址")?;
    let mut stream = addresses
        .filter_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(10)).ok())
        .next()
        .ok_or("无法连接代理")?;
    stream
        .set_read_timeout(Some(Duration::from_secs(15)))
        .map_err(io_error)?;
    stream
        .set_write_timeout(Some(Duration::from_secs(15)))
        .map_err(io_error)?;
    let result = handshake(
        &mut stream,
        proxy,
        &password,
        &target.hostname,
        target.port.parse().map_err(|_| "目标端口无效")?,
    );
    password.fill(0);
    result?;
    stream.set_read_timeout(None).map_err(io_error)?;
    stream.set_write_timeout(None).map_err(io_error)?;
    let mut input = stream.try_clone().map_err(io_error)?;
    std::thread::spawn(move || {
        let _ = std::io::copy(&mut std::io::stdin().lock(), &mut input);
        let _ = input.shutdown(std::net::Shutdown::Write);
    });
    let result = relay(&mut stream, &mut std::io::stdout().lock());
    let _ = stream.shutdown(std::net::Shutdown::Both);
    result
}

fn relay(input: &mut impl Read, output: &mut impl Write) -> Result<(), String> {
    let mut buffer = [0; 32768];
    loop {
        let size = input.read(&mut buffer).map_err(io_error)?;
        if size == 0 {
            return Ok(());
        }
        output.write_all(&buffer[..size]).map_err(io_error)?;
        // stdout is line-buffered; SSH's binary packets must not wait for a newline.
        output.flush().map_err(io_error)?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    fn proxy(protocol: &str, username: &str) -> ProxySettings {
        ProxySettings {
            protocol: protocol.into(),
            hostname: "127.0.0.1".into(),
            port: 8080,
            username: username.into(),
            has_password: false,
        }
    }
    #[test]
    fn structured_proxy_keeps_password_and_helper_out_of_host_json() {
        let temp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(
            temp.path().join("app with spaces"),
            temp.path().join("home"),
        );
        let host = store.save(serde_json::from_value(serde_json::json!({
            "id":"", "name":"Fixture", "target":"target.test", "username":"test", "port":22,
            "identityFile":null, "group":"", "source":"app",
            "proxy":{"protocol":"socks5","hostname":"127.0.0.1","port":1080,"username":"fixture-user"}
        })).unwrap()).unwrap();
        let runtime = store.host(&host.id).unwrap();
        let command = runtime.proxy_command.unwrap();
        assert!(command.contains("--ssh-proxy"));
        assert!(!command.contains("target.test"));
        assert!(!command.contains("fixture-user"));
        let json = std::fs::read_to_string(store.path()).unwrap();
        assert!(!json.contains("--ssh-proxy"));
        assert!(json.contains("socks5"));
        let mut conflict = host.clone();
        conflict.jump_hosts = vec!["some-id".into()];
        assert!(crate::config::validate_host(&conflict).is_err());
    }
    #[test]
    fn socks5_anonymous_ipv6_and_binary_banner() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut greeting = [0; 3];
            s.read_exact(&mut greeting).unwrap();
            assert_eq!(greeting, [5, 1, 0]);
            s.write_all(&[5, 0]).unwrap();
            let mut request = [0; 22];
            s.read_exact(&mut request).unwrap();
            assert_eq!(&request[..4], &[5, 1, 0, 4]);
            assert_eq!(&request[4..20], &std::net::Ipv6Addr::LOCALHOST.octets());
            s.write_all(&[5, 0, 0, 3, 3, b'b', b'n', b'd', 0, 22, 0, 128, 255])
                .unwrap();
        });
        let mut stream = TcpStream::connect(address).unwrap();
        handshake(&mut stream, &proxy("socks5", ""), b"", "::1", 22).unwrap();
        let mut output = Vec::new();
        relay(&mut stream, &mut output).unwrap();
        assert_eq!(output, vec![0, 128, 255]);
        server.join().unwrap();
    }
    #[test]
    fn socks5_authentication_failure_is_reported() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut greeting = [0; 3];
            s.read_exact(&mut greeting).unwrap();
            s.write_all(&[5, 2]).unwrap();
            let mut auth = [0; 11];
            s.read_exact(&mut auth).unwrap();
            s.write_all(&[1, 1]).unwrap();
        });
        assert!(handshake(
            &mut TcpStream::connect(address).unwrap(),
            &proxy("socks5", "user"),
            b"pass",
            "target.test",
            22
        )
        .unwrap_err()
        .contains("认证失败"));
        server.join().unwrap();
    }
    #[test]
    fn http_connect_keeps_banner_and_sends_basic_credentials() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut data = Vec::new();
            while !data.ends_with(b"\r\n\r\n") {
                let mut b = [0];
                s.read_exact(&mut b).unwrap();
                data.push(b[0]);
            }
            let request = String::from_utf8(data).unwrap();
            assert!(request.starts_with("CONNECT target.test:2222 HTTP/1.1\r\n"));
            assert!(request.contains("Proxy-Authorization: Basic dXNlcjpwYXNz\r\n"));
            s.write_all(b"HTTP/1.1 200 Connection established\r\n\r\nSSH-2.0-fixture\r\n")
                .unwrap();
        });
        let mut s = TcpStream::connect(address).unwrap();
        handshake(&mut s, &proxy("http", "user"), b"pass", "target.test", 2222).unwrap();
        let mut banner = String::new();
        s.read_to_string(&mut banner).unwrap();
        assert_eq!(banner, "SSH-2.0-fixture\r\n");
        server.join().unwrap();
    }
    #[test]
    fn socks5_authenticates_and_resolves_domain_at_proxy() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut greeting = [0; 3];
            s.read_exact(&mut greeting).unwrap();
            assert_eq!(greeting, [5, 1, 2]);
            s.write_all(&[5, 2]).unwrap();
            let mut auth = [0; 11];
            s.read_exact(&mut auth).unwrap();
            assert_eq!(&auth, b"\x01\x04user\x04pass");
            s.write_all(&[1, 0]).unwrap();
            let mut head = [0; 5];
            s.read_exact(&mut head).unwrap();
            assert_eq!(head, [5, 1, 0, 3, 11]);
            let mut destination = [0; 13];
            s.read_exact(&mut destination).unwrap();
            assert_eq!(&destination[..11], b"target.test");
            assert_eq!(&destination[11..], &22u16.to_be_bytes());
            s.write_all(&[5, 0, 0, 1, 127, 0, 0, 1, 0, 22]).unwrap();
        });
        handshake(
            &mut TcpStream::connect(address).unwrap(),
            &proxy("socks5", "user"),
            b"pass",
            "target.test",
            22,
        )
        .unwrap();
        server.join().unwrap();
    }
    #[test]
    fn http_errors_do_not_echo_proxy_headers_or_secrets() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut data = Vec::new();
            while !data.ends_with(b"\r\n\r\n") {
                let mut b = [0];
                s.read_exact(&mut b).unwrap();
                data.push(b[0]);
            }
            s.write_all(b"HTTP/1.1 407 Auth\r\nX-Secret: fixture-secret\r\n\r\n")
                .unwrap();
        });
        let error = handshake(
            &mut TcpStream::connect(address).unwrap(),
            &proxy("http", ""),
            b"",
            "target.test",
            22,
        )
        .unwrap_err();
        assert!(error.contains("认证失败"));
        assert!(!error.contains("fixture-secret"));
        server.join().unwrap();
    }
}
