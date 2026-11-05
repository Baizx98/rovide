//! Explicit opt-in live SFTP smoke test. Uses only a unique directory in the user's home.
use rovide_lib::{
    config::{ConfigStore, Host},
    sftp, ssh,
};
use std::{path::PathBuf, process::Command};
fn authorized_host() -> Host {
    let alias = std::env::var("ROVIDE_TEST_HOST")
        .expect("set ROVIDE_TEST_HOST to explicitly authorize a host");
    let home = PathBuf::from(
        std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .unwrap(),
    );
    let config = ConfigStore::new(home.join(".rovide"), home);
    let entry = config
        .inventory()
        .unwrap()
        .hosts
        .into_iter()
        .find(|h| h.name == alias || h.id == alias)
        .expect("test host not found");
    config.host(&entry.id).unwrap()
}
struct Sandbox {
    host: Host,
    path: String,
}
impl Drop for Sandbox {
    fn drop(&mut self) {
        if let Ok(list) = sftp::operation(&self.host, "list", &self.path, None) {
            for entry in list.entries {
                let _ = sftp::operation(&self.host, "remove", &entry.path, None);
            }
            let _ = sftp::operation(&self.host, "remove", &self.path, None);
        }
    }
}
#[test]
#[ignore = "requires explicitly authorized live SSH test host"]
fn phase1_remote_file_management() {
    let host = authorized_host();
    let home = sftp::operation(&host, "list", ".", None)
        .expect("real SFTP connection failed")
        .path;
    let path = format!(
        "{}/.rovide-sftp-test-{}",
        home.trim_end_matches('/'),
        uuid::Uuid::new_v4()
    );
    sftp::operation(&host, "mkdir", &path, None).unwrap();
    let test = Sandbox { host, path };
    let file = format!("{}/文件.txt", test.path);
    let renamed = format!("{}/renamed.txt", test.path);
    let empty = format!("{}/empty.txt", test.path);
    let link = format!("{}/link", test.path);
    let temp = tempfile::tempdir().unwrap();
    let local = temp.path().join("source.txt");
    std::fs::write(&local, "你好 Rovide\n").unwrap();
    sftp::operation(&test.host, "upload", &file, Some(local.to_str().unwrap())).unwrap();
    assert!(
        sftp::operation(&test.host, "upload", &file, Some(local.to_str().unwrap())).is_err(),
        "must not silently overwrite"
    );
    sftp::operation(&test.host, "create", &empty, None).unwrap();
    let listing = sftp::operation(&test.host, "list", &test.path, None).unwrap();
    let entry = listing.entries.iter().find(|e| e.path == file).unwrap();
    assert_eq!(entry.file_type, "file");
    assert_eq!(entry.size, "你好 Rovide\n".len() as u64);
    assert!(entry.uid.is_some() && entry.gid.is_some() && entry.modified.is_some());
    assert!(entry.owner.is_some() && entry.group.is_some());
    assert_ne!(entry.permissions & 0o777, 0);
    assert_eq!(
        sftp::operation(&test.host, "read", &file, None)
            .unwrap()
            .content
            .as_deref(),
        Some("你好 Rovide\n")
    );
    assert!(sftp::rename(&test.host, &file, &empty).is_err());
    sftp::rename(&test.host, &file, &renamed).unwrap();
    let target = temp.path().join("download.txt");
    sftp::operation(
        &test.host,
        "download",
        &renamed,
        Some(target.to_str().unwrap()),
    )
    .unwrap();
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "你好 Rovide\n");
    assert!(sftp::operation(
        &test.host,
        "download",
        &renamed,
        Some(target.to_str().unwrap())
    )
    .is_err());
    // Create exactly one link inside this test's UUID directory, not user data.
    let mut cmd = Command::new(ssh::ssh_program());
    cmd.args(ssh::ssh_arguments(&test.host).unwrap())
        .args(["-T", "-o", "BatchMode=yes"])
        .arg(&test.host.target)
        .arg(format!(
            "ln -s -- {} {}",
            ssh::shell_quote(&renamed),
            ssh::shell_quote(&link)
        ));
    ssh::bounded_output(cmd).unwrap();
    let properties = sftp::operation(&test.host, "stat", &link, None).unwrap();
    assert!(properties.entries[0].symlink);
    assert_eq!(
        properties.entries[0].link_target.as_deref(),
        Some(renamed.as_str())
    );
    assert!(
        sftp::operation(&test.host, "remove", &test.path, None).is_err(),
        "nonempty folders must not be recursively deleted"
    );
    sftp::operation(&test.host, "remove", &renamed, None).unwrap();
    assert!(sftp::operation(&test.host, "read", &renamed, None).is_err());
    println!("Phase 1 live SFTP metadata, UTF-8, exclusive upload/download, rename, symlink and remove checks passed");
}
