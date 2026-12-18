use rovide_lib::{config::Host, sftp, ssh};
use std::process::Command;
struct RemoteTemporary {
    host: Host,
    path: String,
}
impl Drop for RemoteTemporary {
    fn drop(&mut self) {
        let mut cmd = Command::new(ssh::ssh_program());
        if let Ok(args) = ssh::ssh_arguments(&self.host) {
            cmd.args(args)
                .args(["-T", "-o", "BatchMode=yes"])
                .arg(&self.host.target)
                .arg(format!("rm -f -- {}", ssh::shell_quote(&self.path)));
            let _ = ssh::bounded_output(cmd);
        }
    }
}
#[test]
#[ignore = "Run only against the explicitly authorized SSH test host"]
fn real_sftp_roundtrip() {
    let target = std::env::var("ROVIDE_TEST_SSH_HOST").expect("set authorized alias");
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
    let listing = sftp::operation(&host, "list", "/etc", None).unwrap();
    assert!(listing.entries.iter().any(|e| e.name == "os-release"));
    let text = sftp::operation(&host, "read", "/etc/os-release", None).unwrap();
    assert!(text.content.unwrap().contains("NAME="));
    let remote = RemoteTemporary {
        host,
        path: format!("/tmp/rovide-sftp-{}", uuid::Uuid::new_v4()),
    };
    let directory = tempfile::tempdir().unwrap();
    let input = directory.path().join("upload.bin");
    let output = directory.path().join("download.bin");
    let payload: Vec<u8> = (0..100000).map(|i| (i % 251) as u8).collect();
    std::fs::write(&input, &payload).unwrap();
    let uploaded = sftp::operation(&remote.host, "upload", &remote.path, input.to_str()).unwrap();
    assert_eq!(uploaded.bytes, payload.len());
    assert!(sftp::operation(&remote.host, "upload", &remote.path, input.to_str()).is_err());
    let downloaded =
        sftp::operation(&remote.host, "download", &remote.path, output.to_str()).unwrap();
    assert_eq!(downloaded.bytes, payload.len());
    assert_eq!(std::fs::read(&output).unwrap(), payload);
    assert!(sftp::operation(&remote.host, "download", &remote.path, output.to_str()).is_err());
    assert_eq!(std::fs::read(&output).unwrap(), payload);
}
