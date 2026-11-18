use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    thread,
    time::Duration,
};
pub type EventSink = Arc<dyn Fn(TerminalEvent) -> bool + Send + Sync>;

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TerminalEvent {
    Data { data: Vec<u8> },
    Connected,
    Exit { code: Option<u32> },
    Error { message: String },
}

struct Session {
    #[cfg(windows)]
    process: std::os::windows::io::OwnedHandle,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    cancelled: AtomicBool,
    pending: Mutex<usize>,
    drained: Condvar,
}

#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<HashMap<String, Arc<Session>>>>);

impl Terminals {
    pub fn open(
        &self,
        command: CommandBuilder,
        cols: u16,
        rows: u16,
        channel: EventSink,
        marker: Option<String>,
    ) -> Result<String, String> {
        self.open_authenticated(command, cols, rows, channel, marker, None)
    }
    pub fn open_authenticated(
        &self,
        command: CommandBuilder,
        cols: u16,
        rows: u16,
        channel: EventSink,
        marker: Option<String>,
        mut password: Option<(Vec<u8>, String)>,
    ) -> Result<String, String> {
        check_size(cols, rows)?;
        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("创建 PTY 失败：{e}"))?;
        let mut child = pair
            .slave
            .spawn_command(command)
            .map_err(|e| format!("启动终端失败：{e}"))?;
        drop(pair.slave);
        let mut reader = match pair.master.try_clone_reader() {
            Ok(reader) => reader,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e.to_string());
            }
        };
        let writer = match pair.master.take_writer() {
            Ok(writer) => writer,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e.to_string());
            }
        };
        #[cfg(windows)]
        let process = {
            use std::os::windows::io::FromRawHandle;
            use windows_sys::Win32::System::Threading::{
                OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
            };
            let handle = unsafe {
                OpenProcess(
                    PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
                    0,
                    child.process_id().ok_or("终端进程 ID 不可用")?,
                )
            };
            if handle.is_null() {
                let error = std::io::Error::last_os_error();
                let _ = child.kill();
                let _ = child.wait();
                return Err(error.to_string());
            }
            unsafe { std::os::windows::io::OwnedHandle::from_raw_handle(handle as _) }
        };
        let session = Arc::new(Session {
            #[cfg(windows)]
            process,
            master: Mutex::new(Some(pair.master)),
            writer: Mutex::new(Some(writer)),
            killer: Mutex::new(child.clone_killer()),
            cancelled: AtomicBool::new(false),
            pending: Mutex::new(0),
            drained: Condvar::new(),
        });
        let id = uuid::Uuid::new_v4().to_string();
        self.0
            .lock()
            .map_err(|e| e.to_string())?
            .insert(id.clone(), session.clone());
        let reading = session.clone();
        let events = channel.clone();
        let reader_thread = thread::spawn(move || {
            let mut buffer = [0_u8; 8192];
            let mut filter =
                MarkerFilter::new(marker.map(|m| format!("\x1b]777;{m}\x07").into_bytes()));
            let mut auth_tail = Vec::new();
            let mut authenticated = false;
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(count) => {
                        let (data, connected) = filter.push(&buffer[..count]);
                        if connected {
                            authenticated = true;
                            if let Some((mut p, _)) = password.take() {
                                p.fill(0);
                            }
                        }
                        if !authenticated && password.is_some() {
                            auth_tail.extend_from_slice(&data);
                            if auth_tail.len() > 1024 {
                                auth_tail.drain(..auth_tail.len() - 512);
                            }
                            if password.as_ref().is_some_and(|(_, prompt)| {
                                crate::utf8::prompt_matches(&auth_tail, prompt)
                            }) {
                                if let Some((mut p, _)) = password.take() {
                                    p.push(b'\r');
                                    if let Ok(mut writer) = reading.writer.lock() {
                                        if let Some(w) = writer.as_mut() {
                                            let _ = w.write_all(&p);
                                            let _ = w.flush();
                                        }
                                    }
                                    p.fill(0);
                                }
                                auth_tail.clear();
                            }
                        }
                        if connected && !events(TerminalEvent::Connected) {
                            break;
                        }
                        if !data.is_empty() && !send_data(&reading, &events, data) {
                            break;
                        }
                    }
                    Err(e) => {
                        if e.kind() == std::io::ErrorKind::Interrupted {
                            continue;
                        }
                        if !reading.cancelled.load(Ordering::SeqCst) {
                            let _ = events(TerminalEvent::Error {
                                message: format!("PTY 读取结束：{e}"),
                            });
                        }
                        break;
                    }
                }
            }
            if let Some((mut p, _)) = password.take() {
                p.fill(0);
            }
            if !filter.pending.is_empty() && !reading.cancelled.load(Ordering::SeqCst) {
                let _ = send_data(&reading, &events, filter.pending);
            }
        });
        let registry = self.clone();
        let closed_id = id.clone();
        thread::spawn(move || {
            let result = child.wait();
            session.cancelled.store(true, Ordering::SeqCst);
            session.drained.notify_all();
            // Closing ConPTY handles unblocks the output reader on Windows.
            if let Ok(mut writer) = session.writer.lock() {
                writer.take();
            }
            if let Ok(mut master) = session.master.lock() {
                master.take();
            }
            let _ = reader_thread.join();
            match result {
                Ok(status) => {
                    let _ = channel(TerminalEvent::Exit {
                        code: Some(status.exit_code()),
                    });
                }
                Err(e) => {
                    let _ = channel(TerminalEvent::Error {
                        message: e.to_string(),
                    });
                    let _ = channel(TerminalEvent::Exit { code: None });
                }
            }
            if let Ok(mut sessions) = registry.0.lock() {
                sessions.remove(&closed_id);
            }
        });
        Ok(id)
    }

    fn session(&self, id: &str) -> Result<Arc<Session>, String> {
        self.0
            .lock()
            .map_err(|e| e.to_string())?
            .get(id)
            .cloned()
            .ok_or_else(|| "终端已结束".into())
    }
    pub fn write(&self, id: &str, data: &str) -> Result<(), String> {
        if data.len() > 1024 * 1024 {
            return Err("单次终端输入超过 1 MiB".into());
        }
        let session = self.session(id)?;
        let mut guard = session.writer.lock().map_err(|e| e.to_string())?;
        let writer = guard.as_mut().ok_or("终端已结束")?;
        writer
            .write_all(data.as_bytes())
            .and_then(|_| writer.flush())
            .map_err(|e| e.to_string())
    }
    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), String> {
        check_size(cols, rows)?;
        let session = self.session(id)?;
        let master = session.master.lock().map_err(|e| e.to_string())?;
        master
            .as_ref()
            .ok_or("终端已结束")?
            .resize(PtySize {
                cols,
                rows,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }
    pub fn ack(&self, id: &str, bytes: usize) {
        if let Ok(session) = self.session(id) {
            if let Ok(mut pending) = session.pending.lock() {
                *pending = pending.saturating_sub(bytes);
                session.drained.notify_all();
            }
        }
    }
    pub fn close(&self, id: &str) -> Result<(), String> {
        let Ok(session) = self.session(id) else {
            return Ok(());
        };
        session.cancelled.store(true, Ordering::SeqCst);
        session.drained.notify_all();
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::System::Threading::{GetExitCodeProcess, TerminateProcess};
            // Keep a process handle from spawn time: no PID reuse and no reliance
            // on portable-pty 0.9's inverted WinChildKiller success result.
            let handle = session.process.as_raw_handle() as _;
            if unsafe { TerminateProcess(handle, 1) } != 0 {
                return Ok(());
            }
            let error = std::io::Error::last_os_error();
            let mut code = 259;
            if unsafe { GetExitCodeProcess(handle, &mut code) } != 0 && code != 259 {
                Ok(())
            } else {
                Err(error.to_string())
            }
        }
        #[cfg(not(windows))]
        {
            session
                .killer
                .lock()
                .map_err(|e| e.to_string())?
                .kill()
                .map_err(|e| e.to_string())
        }
    }
    pub fn close_all(&self) {
        let ids: Vec<_> = self
            .0
            .lock()
            .map(|s| s.keys().cloned().collect())
            .unwrap_or_default();
        for id in ids {
            let _ = self.close(&id);
        }
    }
}

fn check_size(cols: u16, rows: u16) -> Result<(), String> {
    if !(2..=1000).contains(&cols) || !(1..=500).contains(&rows) {
        Err("终端尺寸超出范围".into())
    } else {
        Ok(())
    }
}

fn send_data(session: &Session, channel: &EventSink, data: Vec<u8>) -> bool {
    let Ok(mut pending) = session.pending.lock() else {
        return false;
    };
    while *pending >= 256 * 1024 && !session.cancelled.load(Ordering::SeqCst) {
        match session
            .drained
            .wait_timeout(pending, Duration::from_secs(1))
        {
            Ok((guard, _)) => pending = guard,
            Err(_) => return false,
        }
    }
    *pending += data.len();
    drop(pending);
    if !channel(TerminalEvent::Data { data }) {
        session.cancelled.store(true, Ordering::SeqCst);
        let _ = session.killer.lock().map(|mut k| k.kill());
        false
    } else {
        true
    }
}

struct MarkerFilter {
    marker: Option<Vec<u8>>,
    pending: Vec<u8>,
}
impl MarkerFilter {
    fn new(marker: Option<Vec<u8>>) -> Self {
        Self {
            marker,
            pending: vec![],
        }
    }
    fn push(&mut self, data: &[u8]) -> (Vec<u8>, bool) {
        self.pending.extend_from_slice(data);
        let Some(marker) = &self.marker else {
            return (std::mem::take(&mut self.pending), false);
        };
        if let Some(index) = self.pending.windows(marker.len()).position(|w| w == marker) {
            self.pending.drain(index..index + marker.len());
            self.marker = None;
            return (std::mem::take(&mut self.pending), true);
        }
        let retained = (1..marker.len().min(self.pending.len() + 1))
            .rev()
            .find(|len| self.pending.ends_with(&marker[..*len]))
            .unwrap_or(0);
        let data = self
            .pending
            .drain(..self.pending.len() - retained)
            .collect();
        (data, false)
    }
}

#[cfg(test)]
mod tests {
    #[cfg(windows)]
    #[test]
    #[ignore = "requires a configured SSH test host with htop and nvtop"]
    fn real_ssh_full_screen_programs() {
        let host = std::env::var("ROVIDE_TUI_TEST_HOST").expect("SSH test alias");
        let host: crate::config::Host = serde_json::from_value(serde_json::json!({
            "id": format!("system:{host}"), "name": host, "target": host,
            "group": "SSH Config", "source": "system"
        }))
        .unwrap();
        for (program, label) in [("htop", "Tasks"), ("nvtop", "GPU")] {
            let terminals = Terminals::default();
            let cmd = crate::ssh::terminal_command(&host, None, "ready").unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            let id = terminals
                .open(
                    cmd,
                    120,
                    36,
                    Arc::new(move |event| tx.send(event).is_ok()),
                    Some("ready".into()),
                )
                .unwrap();
            let mut output = Vec::new();
            while let Ok(event) = rx.recv_timeout(Duration::from_secs(15)) {
                match event {
                    TerminalEvent::Data { data } => {
                        if data.windows(4).any(|bytes| bytes == b"\x1b[6n") {
                            terminals.write(&id, "\x1b[1;1R").unwrap();
                        }
                        terminals.ack(&id, data.len());
                        output.extend(data);
                    }
                    TerminalEvent::Exit { .. } => break,
                    TerminalEvent::Connected => {
                        terminals
                            .write(
                                &id,
                                &format!(
                                    "printf 'TERM=%s\\n' \"$TERM\"; timeout 3s {program}; exit\r"
                                ),
                            )
                            .unwrap();
                    }
                    TerminalEvent::Error { message } => panic!("{message}"),
                }
            }
            let _ = terminals.close(&id);
            let output = String::from_utf8_lossy(&output);
            assert!(
                output.contains("TERM=xterm-256color"),
                "wrong remote terminal type"
            );
            assert!(output.contains(label), "{program} did not paint its screen");
        }
    }
    use super::*;
    #[cfg(windows)]
    #[test]
    fn successful_windows_disconnect_is_not_an_error() {
        let terminals = Terminals::default();
        let mut command = CommandBuilder::new("cmd.exe");
        command.args(["/d", "/q", "/c", "pause >nul"]);
        let id = terminals
            .open(command, 80, 24, Arc::new(|_| true), None)
            .unwrap();
        assert!(terminals.close(&id).is_ok());
    }
    #[test]
    fn marker_can_cross_chunks_without_swallowing_auth_prompts() {
        let mut filter = MarkerFilter::new(Some(b"\x1b]777;ready\x07".to_vec()));
        assert_eq!(filter.push(b"Password: "), (b"Password: ".to_vec(), false));
        assert_eq!(filter.push(b"\x1b]777;rea"), (vec![], false));
        assert_eq!(filter.push(b"dy\x07$ "), (b"$ ".to_vec(), true));
        assert_eq!(filter.push(b"next"), (b"next".to_vec(), false));
    }

    #[cfg(unix)]
    #[test]
    fn real_pty_input_resize_unicode_and_exit_status() {
        let terminals = Terminals::default();
        let (tx, rx) = std::sync::mpsc::channel();
        let mut command = CommandBuilder::new("/bin/sh");
        command.args(["-c", "stty -echo; printf '\\033]777;ready\\007'; read -r line; stty size; printf '%s\\n' \"$line\"; exit 7"]);
        let id = terminals
            .open(
                command,
                80,
                24,
                Arc::new(move |event| tx.send(event).is_ok()),
                Some("ready".into()),
            )
            .unwrap();
        let mut output = Vec::new();
        let mut connected = false;
        for _ in 0..100 {
            match rx.recv_timeout(Duration::from_secs(5)).unwrap() {
                TerminalEvent::Connected => {
                    connected = true;
                    terminals.resize(&id, 100, 40).unwrap();
                    terminals.write(&id, "中文 PTY\n").unwrap();
                }
                TerminalEvent::Data { data } => {
                    terminals.ack(&id, data.len());
                    output.extend(data);
                }
                TerminalEvent::Exit { code } => {
                    assert_eq!(code, Some(7));
                    break;
                }
                TerminalEvent::Error { message } => panic!("{message}"),
            }
        }
        let output = String::from_utf8_lossy(&output);
        assert!(connected);
        assert!(output.contains("40 100"), "{output}");
        assert!(output.contains("中文 PTY"), "{output}");
    }

    #[cfg(unix)]
    #[test]
    fn disconnect_isolated_from_other_sessions() {
        let terminals = Terminals::default();
        let (tx, rx) = std::sync::mpsc::channel();
        let mut first = CommandBuilder::new("/bin/sh");
        first.args(["-c", "read -r ignored"]);
        let a = terminals
            .open(first, 80, 24, Arc::new(|_| true), None)
            .unwrap();
        let mut second = CommandBuilder::new("/bin/sh");
        second.args(["-c", "read -r line; printf 'ISOLATED:%s\\n' \"$line\""]);
        let b = terminals
            .open(
                second,
                80,
                24,
                Arc::new(move |event| tx.send(event).is_ok()),
                None,
            )
            .unwrap();
        terminals.close(&a).unwrap();
        terminals.write(&b, "alive\n").unwrap();
        let mut output = Vec::new();
        loop {
            match rx.recv_timeout(Duration::from_secs(5)).unwrap() {
                TerminalEvent::Data { data } => {
                    terminals.ack(&b, data.len());
                    output.extend(data);
                }
                TerminalEvent::Exit { code } => {
                    assert_eq!(code, Some(0));
                    break;
                }
                _ => {}
            }
        }
        assert!(String::from_utf8_lossy(&output).contains("ISOLATED:alive"));
    }
}
