use crate::{config::Host, ssh};
use serde::Serialize;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatus {
    pub id: String,
    pub status: String,
    pub message: String,
}
static NEXT: AtomicU64 = AtomicU64::new(1);
struct Entry {
    generation: u64,
    state: ConnectionStatus,
    stop: mpsc::Sender<()>,
    done: Arc<Mutex<mpsc::Receiver<()>>>,
}
#[derive(Default)]
pub struct EnvironmentConnections {
    entries: Arc<Mutex<HashMap<String, Entry>>>,
}
impl EnvironmentConnections {
    pub fn list(&self) -> Vec<ConnectionStatus> {
        self.entries
            .lock()
            .unwrap()
            .values()
            .map(|e| e.state.clone())
            .collect()
    }
    pub fn disconnect(&self, id: &str) {
        if let Some(e) = self.entries.lock().unwrap().get_mut(id) {
            let _ = e.stop.send(());
            e.state.status = "disconnected".into();
            e.state.message.clear();
        }
    }
    pub fn close_all(&self) {
        let done: Vec<_> = self
            .entries
            .lock()
            .unwrap()
            .values()
            .map(|e| {
                let _ = e.stop.send(());
                e.done.clone()
            })
            .collect();
        for receiver in done {
            let _ = receiver
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_secs(2));
        }
    }
    pub fn connect(&self, id: String, mut command: Command) -> Result<(), String> {
        let mut entries = self.entries.lock().unwrap();
        if entries
            .get(&id)
            .is_some_and(|e| matches!(e.state.status.as_str(), "connected" | "connecting"))
        {
            return Ok(());
        }
        let (stop, rx) = mpsc::channel();
        let (done_tx, done_rx) = mpsc::channel();
        let generation = NEXT.fetch_add(1, Ordering::Relaxed);
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("无法启动环境连接：{e}"))?;
        entries.insert(
            id.clone(),
            Entry {
                generation,
                state: ConnectionStatus {
                    id: id.clone(),
                    status: "connecting".into(),
                    message: String::new(),
                },
                stop,
                done: Arc::new(Mutex::new(done_rx)),
            },
        );
        let weak = Arc::downgrade(&self.entries);
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let (ready_tx, ready_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout.take(8192));
            for line in reader.split(b'\n').take(100) {
                if line.ok().is_some_and(|l| l == b"ROVIDE_ENV_READY") {
                    let _ = ready_tx.send(());
                    break;
                }
            }
        });
        let error = std::thread::spawn(move || {
            let mut bytes = Vec::new();
            let mut reader = stderr;
            let mut buffer = [0; 1024];
            while let Ok(n) = reader.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                let remaining = 8192usize.saturating_sub(bytes.len());
                bytes.extend_from_slice(&buffer[..n.min(remaining)]);
            }
            String::from_utf8(bytes).unwrap_or_else(|_| "连接失败（非 UTF-8 错误输出）".into())
        });
        std::thread::spawn(move || {
            let started = Instant::now();
            let mut ready = false;
            let mut cancelled = false;
            loop {
                if rx.try_recv().is_ok() || weak.strong_count() == 0 {
                    cancelled = true;
                    let _ = child.kill();
                    break;
                }
                if !ready && ready_rx.try_recv().is_ok() {
                    ready = true;
                    if let Some(entries) = weak.upgrade() {
                        if let Some(e) = entries.lock().unwrap().get_mut(&id).filter(|e| {
                            e.generation == generation && e.state.status == "connecting"
                        }) {
                            e.state.status = "connected".into();
                        }
                    }
                }
                if child.try_wait().ok().flatten().is_some() {
                    break;
                }
                if !ready && started.elapsed() > Duration::from_secs(30) {
                    let _ = child.kill();
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            let _ = child.wait();
            let message = error.join().unwrap_or_default();
            if let Some(entries) = weak.upgrade() {
                if let Some(e) = entries
                    .lock()
                    .unwrap()
                    .get_mut(&id)
                    .filter(|e| e.generation == generation)
                {
                    e.state.status = if cancelled { "disconnected" } else { "error" }.into();
                    e.state.message = if cancelled {
                        String::new()
                    } else if message.trim().is_empty() {
                        "环境连接已结束".into()
                    } else {
                        message.trim().into()
                    };
                }
            }
            let _ = done_tx.send(());
        });
        Ok(())
    }
}
impl Drop for EnvironmentConnections {
    fn drop(&mut self) {
        self.close_all();
    }
}
pub fn ssh_connection(host: &Host) -> Result<Command, String> {
    let mut command = Command::new(ssh::ssh_program());
    command
        .args([
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-T",
        ])
        .args(ssh::ssh_arguments(host)?)
        .arg(&host.target)
        .arg("printf 'ROVIDE_ENV_READY\\n'; exec cat >/dev/null");
    Ok(command)
}
pub fn wsl_connection(name: &str) -> Result<Command, String> {
    crate::environment::validate_distribution(name)?;
    let mut command = Command::new(crate::environment::wsl_program());
    command.args([
        "--distribution",
        name,
        "--exec",
        "sh",
        "-c",
        "printf 'ROVIDE_ENV_READY\\n'; exec cat >/dev/null",
    ]);
    Ok(command)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Command {
        let mut cmd = Command::new(std::env::current_exe().unwrap());
        cmd.args([
            "--ignored",
            "--exact",
            "connections::tests::connection_fixture",
            "--nocapture",
        ]);
        cmd
    }
    fn wait_for(manager: &EnvironmentConnections, wanted: &str) {
        let start = Instant::now();
        while manager.list().first().map(|c| c.status.as_str()) != Some(wanted) {
            assert!(
                start.elapsed() < Duration::from_secs(5),
                "state never reached {wanted}"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }
    #[test]
    #[ignore = "child-process fixture used by lifecycle test"]
    fn connection_fixture() {
        use std::io::Write;
        println!("ROVIDE_ENV_READY");
        std::io::stdout().flush().unwrap();
        let mut bytes = Vec::new();
        let _ = std::io::stdin().read_to_end(&mut bytes);
    }
    #[test]
    fn environment_lifecycle_is_independent_and_reconnect_safe() {
        let manager = EnvironmentConnections::default();
        manager.connect("fixture".into(), fixture()).unwrap();
        wait_for(&manager, "connected");
        manager.disconnect("fixture");
        manager.connect("fixture".into(), fixture()).unwrap();
        wait_for(&manager, "connected");
        std::thread::sleep(Duration::from_millis(250));
        assert_eq!(manager.list()[0].status, "connected");
        assert_eq!(manager.list().len(), 1);
        manager.disconnect("fixture");
        wait_for(&manager, "disconnected");
    }
    #[test]
    fn connection_failure_does_not_claim_online() {
        let manager = EnvironmentConnections::default();
        let mut command = Command::new(std::env::current_exe().unwrap());
        command.arg("--invalid-fixture-option");
        manager.connect("failed".into(), command).unwrap();
        wait_for(&manager, "error");
        assert!(!manager.list()[0].message.is_empty());
    }
}
