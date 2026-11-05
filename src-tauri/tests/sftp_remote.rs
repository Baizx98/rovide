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
#[test]
#[ignore = "requires explicitly authorized live SSH test host"]
fn phase2_remote_editing() {
    use rovide_lib::remote_files::{self, SaveResult};
    let host = authorized_host();
    let home = sftp::operation(&host, "list", ".", None).unwrap().path;
    let path = format!(
        "{}/.rovide-sftp-test-{}",
        home.trim_end_matches('/'),
        uuid::Uuid::new_v4()
    );
    sftp::operation(&host, "mkdir", &path, None).unwrap();
    let test = Sandbox { host, path };
    let file = format!("{}/code.txt", test.path);
    let link = format!("{}/code-link", test.path);
    let copy = format!("{}/copy.txt", test.path);
    let temp = tempfile::tempdir().unwrap();
    let local = temp.path().join("source");
    std::fs::write(&local, b"\xef\xbb\xbffirst\r\n").unwrap();
    sftp::operation(&test.host, "upload", &file, Some(local.to_str().unwrap())).unwrap();
    let mut cmd = Command::new(ssh::ssh_program());
    cmd.args(ssh::ssh_arguments(&test.host).unwrap())
        .args(["-T", "-o", "BatchMode=yes"])
        .arg(&test.host.target)
        .arg(format!(
            "chmod 640 -- {}; ln -s -- {} {}",
            ssh::shell_quote(&file),
            ssh::shell_quote(&file),
            ssh::shell_quote(&link)
        ));
    ssh::bounded_output(cmd).unwrap();
    let first = remote_files::read(&test.host, &file).unwrap();
    assert!(first.bom);
    assert_eq!(first.content, "first\r\n");
    let saved = remote_files::save(
        &test.host,
        &file,
        "second\r\n",
        true,
        Some(first.version.clone()),
        Some(first.canonical_path.clone()),
    )
    .unwrap();
    let second = match saved {
        SaveResult::Saved {
            document, atomic, ..
        } => {
            assert!(atomic);
            assert_eq!(document.version.permissions & 0o777, 0o640);
            document
        }
        _ => panic!("unexpected conflict"),
    };
    assert_eq!(
        remote_files::read(&test.host, &file).unwrap().content,
        "second\r\n"
    );
    let conflict = remote_files::save(
        &test.host,
        &file,
        "stale",
        true,
        Some(first.version),
        Some(first.canonical_path),
    )
    .unwrap();
    match conflict {
        SaveResult::Conflict {
            remote: Some(remote),
            ..
        } => assert_eq!(remote.content, "second\r\n"),
        _ => panic!("external change must conflict"),
    };
    let linked = remote_files::read(&test.host, &link).unwrap();
    assert_eq!(linked.canonical_path, second.canonical_path);
    let overwritten = remote_files::save(
        &test.host,
        &link,
        "third\r\n",
        true,
        Some(linked.version),
        Some(linked.canonical_path),
    )
    .unwrap();
    assert!(matches!(overwritten, SaveResult::Saved { .. }));
    assert!(
        sftp::operation(&test.host, "stat", &link, None)
            .unwrap()
            .entries[0]
            .symlink
    );
    let created = remote_files::save(&test.host, &copy, "copy", false, None, None).unwrap();
    assert!(matches!(created, SaveResult::Saved { atomic: false, .. }));
    assert!(matches!(
        remote_files::save(&test.host, &copy, "no silent overwrite", false, None, None).unwrap(),
        SaveResult::Conflict { .. }
    ));
    assert!(remote_files::save(
        &test.host,
        &format!("{}/missing/file", test.path),
        "unsaved",
        false,
        None,
        None
    )
    .is_err());
    let current = remote_files::read(&test.host, &file).unwrap();
    assert_eq!(current.content, "third\r\n");
    let mut offline = test.host.clone();
    offline.target = "127.0.0.1".into();
    offline.port = Some(1);
    offline.proxy_jump = None;
    offline.proxy_command = None;
    offline.runtime_config = None;
    assert!(remote_files::save(
        &offline,
        &file,
        "offline buffer",
        true,
        Some(current.version.clone()),
        Some(current.canonical_path.clone())
    )
    .is_err());
    assert!(matches!(
        remote_files::save(
            &test.host,
            &file,
            "after reconnect",
            true,
            Some(current.version),
            Some(current.canonical_path)
        )
        .unwrap(),
        SaveResult::Saved { .. }
    ));
    let binary = format!("{}/binary", test.path);
    std::fs::write(&local, b"a\0b").unwrap();
    sftp::operation(&test.host, "upload", &binary, Some(local.to_str().unwrap())).unwrap();
    assert!(remote_files::read(&test.host, &binary)
        .unwrap_err()
        .contains("二进制"));
    let invalid = format!("{}/invalid", test.path);
    std::fs::write(&local, b"\xff\xfea\0").unwrap();
    sftp::operation(
        &test.host,
        "upload",
        &invalid,
        Some(local.to_str().unwrap()),
    )
    .unwrap();
    assert!(remote_files::read(&test.host, &invalid).is_err());
    let large = format!("{}/large", test.path);
    std::fs::write(&local, vec![b'a'; remote_files::EDIT_LIMIT + 1]).unwrap();
    sftp::operation(&test.host, "upload", &large, Some(local.to_str().unwrap())).unwrap();
    assert!(remote_files::read(&test.host, &large)
        .unwrap_err()
        .contains("2 MiB"));
    assert!(
        !sftp::operation(&test.host, "list", &test.path, None)
            .unwrap()
            .entries
            .iter()
            .any(|e| e.name.starts_with(".rovide-save-")),
        "temporary files must be cleaned"
    );
    println!("Phase 2 live SFTP atomic save, permissions, BOM/CRLF, conflicts, symlinks, save-as, failure/retry and file guards passed");
}
#[test]
#[ignore = "requires explicitly authorized live SSH test host"]
fn phase2_remote_image_preview() {
    use base64::Engine;
    let host = authorized_host();
    let home = sftp::operation(&host, "list", ".", None).unwrap().path;
    let path = format!(
        "{}/.rovide-sftp-test-{}",
        home.trim_end_matches('/'),
        uuid::Uuid::new_v4()
    );
    sftp::operation(&host, "mkdir", &path, None).unwrap();
    let test = Sandbox { host, path };
    let source="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5QAAAABJRU5ErkJggg==";
    let temp = tempfile::tempdir().unwrap();
    let local = temp.path().join("image");
    std::fs::write(
        &local,
        base64::engine::general_purpose::STANDARD
            .decode(source)
            .unwrap(),
    )
    .unwrap();
    let image = format!("{}/picture.png", test.path);
    sftp::operation(&test.host, "upload", &image, Some(local.to_str().unwrap())).unwrap();
    let value = rovide_lib::remote_files::image(&test.host, &image).unwrap();
    assert_eq!(value, format!("data:image/png;base64,{source}"));
    let fake = format!("{}/fake.png", test.path);
    std::fs::write(&local, "<svg><script>invalid</script></svg>").unwrap();
    sftp::operation(&test.host, "upload", &fake, Some(local.to_str().unwrap())).unwrap();
    assert!(rovide_lib::remote_files::image(&test.host, &fake).is_err());
    println!("Live image preview validates magic bytes and returns exact data URI");
}
