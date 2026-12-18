use rovide_lib::{
    config::{ConfigStore, Host},
    ssh,
    terminal::{TerminalEvent, Terminals},
};
use std::{
    sync::{mpsc, Arc},
    time::{Duration, Instant},
};

#[test]
#[ignore = "Set ROVIDE_TEST_SSH_HOST to an authorized host before running"]
fn real_ssh_pty_acceptance() {
    let target = std::env::var("ROVIDE_TEST_SSH_HOST").expect("set ROVIDE_TEST_SSH_HOST");
    let host = Host {
        id: "acceptance".into(),
        name: target.clone(),
        target,
        username: None,
        port: None,
        identity_file: None,
        identity_id: None,
        proxy_jump: None,
        proxy_command: None,
        jump_hosts: vec![],
        proxy: None,
        environment: String::new(),
        workspace: Default::default(),
        runtime_config: None,
        tags: vec![],
        group: String::new(),
        source: "system".into(),
    };
    let terminals = Terminals::default();
    let (tx, rx) = mpsc::channel();
    let marker = format!("rovide-{}", uuid::Uuid::new_v4());
    let id = terminals
        .open(
            ssh::terminal_command(&host, Some("/tmp"), &marker).unwrap(),
            100,
            30,
            Arc::new(move |e| tx.send(e).is_ok()),
            Some(marker),
        )
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(35);
    let mut output = Vec::new();
    let mut connected = false;
    let mut navigation = 0;
    let mut code = None;
    while Instant::now() < deadline {
        let event = match rx.recv_timeout(Duration::from_secs(2)) {
            Ok(e) => e,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        match event {
            TerminalEvent::Data { data } => {
                if data.windows(4).any(|w| w == b"\x1b[6n") {
                    terminals.write(&id, "\x1b[1;1R").unwrap();
                }
                terminals.ack(&id, data.len());
                output.extend(data);
                let text = String::from_utf8_lossy(&output);
                if connected && navigation == 0 && text.contains("\x1b]7;file://localhost/tmp") {
                    terminals.write(&id, "cd /etc\r").unwrap();
                    navigation = 1;
                } else if navigation == 1 && text.contains("\x1b]7;file://localhost/etc") {
                    terminals.write(&id,"printf '__ROVIDE_NATIVE__\\n'; pwd; tty; stty size; printf '中文\\n'; exit\r").unwrap();
                    navigation = 2;
                }
            }
            TerminalEvent::Connected => {
                connected = true;
                terminals.resize(&id, 100, 37).unwrap();
            }
            TerminalEvent::Exit { code: c } => {
                code = c;
                break;
            }
            TerminalEvent::Error { message } => panic!("{message}"),
        }
    }
    let _ = terminals.close(&id);
    let text = String::from_utf8_lossy(&output);
    let cwd_reports: Vec<_> = text
        .split("\x1b]7;")
        .skip(1)
        .map(|s| {
            s.chars()
                .take_while(|c| !c.is_control())
                .take(180)
                .collect::<String>()
        })
        .collect();
    assert!(
        connected,
        "SSH shell did not report ready; collected {} bytes",
        output.len()
    );
    assert_eq!(
        code,
        Some(0),
        "cwd stage {navigation}, OSC7 present {}, bashrc error {}, reports {cwd_reports:?}",
        text.contains("\x1b]7;"),
        text.contains("syntax error")
    );
    assert_eq!(navigation, 2, "shell cwd did not follow cd");
    assert!(text.contains("__ROVIDE_NATIVE__"));
    assert!(text.contains("/tmp"));
    assert!(text.contains("/dev/pts/"));
    assert!(text.contains("37 100"));
    assert!(text.contains("中文"));
    assert!(
        !text.contains("Directory not empty"),
        "temporary shell startup files were not cleaned up"
    );
}

#[test]
#[ignore = "Read-only preview on an explicitly authorized SSH host"]
fn real_project_preview() {
    let target = std::env::var("ROVIDE_TEST_SSH_HOST").unwrap();
    let host = Host {
        id: "acceptance".into(),
        name: target.clone(),
        target,
        username: None,
        port: None,
        identity_file: None,
        identity_id: None,
        proxy_jump: None,
        proxy_command: None,
        jump_hosts: vec![],
        proxy: None,
        environment: String::new(),
        workspace: Default::default(),
        runtime_config: None,
        tags: vec![],
        group: String::new(),
        source: "system".into(),
    };
    let result = rovide_lib::files::read_project(&host, "/", "", "list").unwrap();
    let value: serde_json::Value = serde_json::from_str(&result.json).unwrap();
    assert!(value["entries"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["name"] == "etc"));
    let text = rovide_lib::files::read_project(&host, "/", "etc/os-release", "read").unwrap();
    assert!(text.json.contains("NAME="));
    assert!(rovide_lib::files::read_project(&host, "/etc", "../home", "list").is_err());
    let metrics = rovide_lib::environment::sample_host(&host).unwrap();
    assert!((0.0..=100.0).contains(&metrics.cpu_percent));
    assert!(metrics.memory_total > 0);
    assert!(metrics.memory_used <= metrics.memory_total);
}

#[test]
#[cfg(windows)]
fn native_local_terminal() {
    let directory = tempfile::tempdir().unwrap();
    // PowerShell expands Windows short paths. Verify the working directory by its contents.
    std::fs::write(directory.path().join("cwd.txt"), "LOCAL_READY").unwrap();
    let terminals = Terminals::default();
    let (tx, rx) = mpsc::channel();
    let id = terminals
        .open(
            rovide_lib::environment::local_terminal(directory.path().to_str()).unwrap(),
            100,
            30,
            Arc::new(move |e| tx.send(e).is_ok()),
            None,
        )
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut output = Vec::new();
    let mut sent = false;
    let mut code = None;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(TerminalEvent::Data { data }) => {
                if data.windows(4).any(|w| w == b"\x1b[6n") {
                    terminals.write(&id, "\x1b[1;1R").unwrap();
                }
                terminals.ack(&id, data.len());
                output.extend(data);
                if !sent && String::from_utf8_lossy(&output).contains("PS ") {
                    terminals
                        .write(&id, "Get-Content -LiteralPath .\\cwd.txt; exit\r")
                        .unwrap();
                    sent = true;
                }
            }
            Ok(TerminalEvent::Exit { code: c }) => {
                code = c;
                break;
            }
            _ => {}
        }
    }
    let _ = terminals.close(&id);
    let text = String::from_utf8_lossy(&output);
    assert_eq!(code, Some(0), "{text}");
    assert!(text.contains("LOCAL_READY"), "{text}");
}

#[test]
#[cfg(windows)]
fn agent_returns_to_interactive_shell_and_other_pty_survives_close() {
    use rovide_lib::environment::local_session;
    let tmp = tempfile::tempdir().unwrap();
    let project = tmp.path().join("工作区 & demo");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(
        tmp.path().join("codex.cmd"),
        "@echo off\r\necho CLI_STARTED\r\n",
    )
    .unwrap();
    assert!(local_session(None, Some("codex; exit")).is_err());
    let terminals = Terminals::default();
    let (tx, rx) = mpsc::channel();
    let mut command = local_session(project.to_str(), Some("codex")).unwrap();
    command.env(
        "PATH",
        std::env::join_paths([tmp.path(), std::path::Path::new(r"C:\Windows\System32")]).unwrap(),
    );
    let id = terminals
        .open(
            command,
            120,
            30,
            Arc::new(move |e| tx.send(e).is_ok()),
            None,
        )
        .unwrap();
    let other = terminals
        .open(
            local_session(None, None).unwrap(),
            80,
            24,
            Arc::new(|_| true),
            None,
        )
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut output = Vec::new();
    let mut sent = false;
    let mut code = None;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(TerminalEvent::Data { data }) => {
                if data.windows(4).any(|w| w == b"\x1b[6n") {
                    terminals.write(&id, "\x1b[1;1R").unwrap();
                }
                terminals.ack(&id, data.len());
                output.extend(data);
                let text = String::from_utf8_lossy(&output);
                if !sent && text.contains("PS ") {
                    terminals.close(&other).unwrap();
                    terminals.resize(&id, 105, 27).unwrap();
                    terminals
                        .write(&id, "[Console]::WriteLine('继续'+'运行'); exit 7\r")
                        .unwrap();
                    sent = true;
                }
            }
            Ok(TerminalEvent::Exit { code: c }) => {
                code = c;
                break;
            }
            _ => {}
        }
    }
    terminals.close_all();
    let text = String::from_utf8_lossy(&output);
    assert_eq!(code, Some(7), "{text}");
    assert!(text.contains("CLI_STARTED"), "{text}");
    assert!(text.contains("继续运行"), "{text}");
    assert!(text.contains("工作区 & demo"), "{text}");
    assert!(text.contains("\x1b]7;file:///"), "{text}");
}

#[test]
fn native_key_generation() {
    let directory = tempfile::tempdir().unwrap();
    let config = ConfigStore::new(directory.path().join("app"), directory.path().join("home"));
    let terminals = Terminals::default();
    let (tx, rx) = mpsc::channel();
    let id = terminals
        .open(
            ssh::keygen_command(&config, "acceptance").unwrap(),
            100,
            30,
            Arc::new(move |e| tx.send(e).is_ok()),
            None,
        )
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut output = Vec::new();
    let mut supplied = 0;
    let mut code = None;
    while Instant::now() < deadline {
        let event = match rx.recv_timeout(Duration::from_secs(2)) {
            Ok(e) => e,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        match event {
            TerminalEvent::Data { data } => {
                if data.windows(4).any(|w| w == b"\x1b[6n") {
                    terminals.write(&id, "\x1b[1;1R").unwrap();
                }
                terminals.ack(&id, data.len());
                output.extend(data);
                let text = String::from_utf8_lossy(&output);
                if supplied == 0 && text.contains("passphrase") {
                    terminals.write(&id, "\r").unwrap();
                    supplied = 1;
                } else if supplied == 1 && text.contains("again") {
                    terminals.write(&id, "\r").unwrap();
                    supplied = 2;
                }
            }
            TerminalEvent::Exit { code: c } => {
                code = c;
                break;
            }
            _ => {}
        }
    }
    let _ = terminals.close(&id);
    assert_eq!(code, Some(0), "{}", String::from_utf8_lossy(&output));
    let keys = ssh::list_keys(&config).unwrap();
    assert_eq!(keys.len(), 1);
    assert!(keys[0].public_key.starts_with("ssh-ed25519 "));
    assert!(keys[0].fingerprint.contains("SHA256:"));
    assert!(ssh::keygen_command(&config, "acceptance").is_err());
}
