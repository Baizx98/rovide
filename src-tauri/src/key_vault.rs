use crate::{
    config::ConfigStore,
    ssh::{self, PublicKey},
};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
pub(crate) fn secure_dir(store: &ConfigStore) -> Result<(), String> {
    fs::create_dir_all(store.key_dir()).map_err(|_| "无法创建密钥目录")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&store.root, fs::Permissions::from_mode(0o700))
            .map_err(|_| "无法保护配置目录")?;
        fs::set_permissions(store.key_dir(), fs::Permissions::from_mode(0o700))
            .map_err(|_| "无法保护密钥目录")?;
    }
    #[cfg(windows)]
    {
        let mut who = Command::new("whoami.exe");
        who.args(["/user", "/fo", "csv", "/nh"]);
        let bytes = ssh::bounded_bytes(who)?;
        let text = crate::utf8::decode(
            bytes.rsplit(|b| *b == b',').next().unwrap_or(&[]),
            "用户 SID",
        )?;
        let sid = text
            .split(',')
            .last()
            .unwrap_or("")
            .trim()
            .trim_matches('"');
        if !sid.starts_with("S-1-")
            || !sid
                .chars()
                .all(|c| c.is_ascii_digit() || c == 'S' || c == '-')
        {
            return Err("无法确定本机用户 SID".into());
        }
        let mut acl = Command::new("icacls.exe");
        acl.arg(&store.root)
            .args(["/inheritance:r", "/grant:r", &format!("*{sid}:(OI)(CI)F")]);
        ssh::bounded_bytes(acl).map_err(|_| "无法保护密钥目录 ACL")?;
    }
    Ok(())
}
pub(crate) fn secure_file(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|_| "无法保护密钥文件")?;
    }
    #[cfg(windows)]
    {
        let mut command = Command::new("icacls.exe");
        command.arg(path).arg("/reset");
        ssh::bounded_bytes(command).map_err(|_| "无法保护密钥文件 ACL")?;
    }
    Ok(())
}
pub(crate) fn same_key_file(left: &str, right: &str) -> bool {
    let (left, right) = (Path::new(left), Path::new(right));
    left == right
        || matches!((fs::canonicalize(left), fs::canonicalize(right)),
        (Ok(a),Ok(b)) if a==b)
}
fn inspect(store: &ConfigStore, path: &Path, label: &str) -> Result<PublicKey, String> {
    if label.trim().is_empty() || label.len() > 120 || label.chars().any(char::is_control) {
        return Err("Label 需为 1–120 个字符".into());
    }
    let path = fs::canonicalize(path).map_err(|_| "密钥文件不存在或不可访问")?;
    // Compare resolved paths before converting the Win32 extended path for ssh-keygen.
    // The caller may have reached the same directory using a junction or an 8.3 alias.
    let managed = fs::canonicalize(store.key_dir()).is_ok_and(|root| path.starts_with(root));
    #[cfg(windows)]
    let path = {
        let value = path.to_string_lossy();
        if let Some(rest) = value.strip_prefix(r"\\?\UNC\") {
            PathBuf::from(format!(r"\\{}", rest))
        } else if let Some(rest) = value.strip_prefix(r"\\?\") {
            PathBuf::from(rest)
        } else {
            path
        }
    };
    let meta = fs::metadata(&path).map_err(|_| "无法读取密钥属性")?;
    if !meta.is_file() || meta.len() > 1024 * 1024 {
        return Err("请选择小于 1 MiB 的 SSH 私钥文件".into());
    }
    {
        use std::io::BufRead;
        let mut first = String::new();
        std::io::BufReader::new(fs::File::open(&path).map_err(|_| "无法读取密钥文件")?)
            .read_line(&mut first)
            .map_err(|_| "无法读取密钥格式")?;
        if !first.starts_with("-----BEGIN ") || !first.contains("PRIVATE KEY-----") {
            return Err("请选择 SSH 私钥，不接受公钥文件或其他格式".into());
        }
    }
    let mut derive = Command::new(ssh::keygen_program());
    derive.args(["-y", "-P", ""]).arg("-f").arg(&path);
    let (public, encrypted) = match ssh::bounded_output(derive) {
        Ok(v) => (v, false),
        Err(_) => {
            // OpenSSH keys contain a public portion that can be exported without decrypting the private portion.
            let mut export = Command::new(ssh::keygen_program());
            export.args(["-e", "-P", ""]).arg("-f").arg(&path);
            let rfc=ssh::bounded_output(export).map_err(|_|"无法解析私钥。支持 OpenSSH / PEM；加密 PEM 请先在本机转换为 OpenSSH 格式，口令不会保存。")?;
            fs::create_dir_all(&store.root).map_err(|_| "无法创建配置目录")?;
            let temp = store
                .root
                .join(format!("public-{}.tmp", uuid::Uuid::new_v4()));
            {
                use std::io::Write;
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&temp)
                    .map_err(|_| "无法创建公钥临时文件")?;
                file.write_all(rfc.as_bytes())
                    .map_err(|_| "无法写入公钥临时文件")?;
            }
            let mut convert = Command::new(ssh::keygen_program());
            convert.args(["-i", "-m", "RFC4716", "-f"]).arg(&temp);
            let result = ssh::bounded_output(convert);
            let _ = fs::remove_file(&temp);
            (result.map_err(|_| "公钥转换失败")?, true)
        }
    };
    ssh::validate_public_key(&public).map_err(|_| "文件不是支持的 SSH 私钥")?;
    let mut fingerprint = Command::new(ssh::keygen_program());
    fingerprint.arg("-lf").arg(&path);
    let fingerprint = ssh::bounded_output(fingerprint).map_err(|_| "无法计算密钥指纹")?;
    let algorithm = public
        .split_whitespace()
        .next()
        .unwrap_or("unknown")
        .to_string();
    Ok(PublicKey {
        id: uuid::Uuid::new_v4().to_string(),
        name: label.trim().into(),
        private_path: path.display().to_string(),
        public_key: public.trim().into(),
        fingerprint: fingerprint.trim().into(),
        algorithm,
        source: if managed { "managed" } else { "reference" }.into(),
        encrypted,
    })
}
pub fn register(
    store: &ConfigStore,
    path: &Path,
    label: &str,
    _managed: bool,
) -> Result<PublicKey, String> {
    let key = inspect(store, path, label)?;
    if key.source == "managed" {
        return store.save_key_record(key);
    }
    secure_dir(store)?;
    let target = store
        .key_dir()
        .join(format!("import-{}", uuid::Uuid::new_v4()));
    {
        use std::io::Write;
        let bytes = fs::read(&key.private_path).map_err(|_| "无法读取导入文件")?;
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&target).map_err(|_| "无法创建托管密钥")?;
        file.write_all(&bytes).map_err(|_| "无法写入托管密钥")?;
    }
    secure_file(&target)?;
    let public = target.with_extension("pub");
    fs::write(public, key.public_key.as_bytes()).map_err(|_| "无法写入公钥")?;
    store.save_key_record(PublicKey {
        private_path: target.display().to_string(),
        source: "managed".into(),
        ..key
    })
}
pub fn generate(store: &ConfigStore, name: &str, algorithm: &str) -> Result<PublicKey, String> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-".contains(c))
    {
        return Err("文件名仅支持 1–64 位字母、数字、下划线和连字符".into());
    }
    if !["ed25519", "rsa"].contains(&algorithm) {
        return Err("仅支持 Ed25519 与 RSA".into());
    }
    secure_dir(store)?;
    let path = store.key_dir().join(name);
    if path.exists() || path.with_extension("pub").exists() {
        return Err("同名密钥已存在，拒绝覆盖".into());
    }
    let mut cmd = Command::new(ssh::keygen_program());
    cmd.args(["-q", "-t", algorithm, "-N", "", "-C", "rovide", "-f"])
        .arg(&path);
    if algorithm == "rsa" {
        cmd.args(["-b", "3072"]);
    }
    ssh::bounded_output(cmd).map_err(|_| "密钥生成失败")?;
    register(store, &path, name, false)
}
pub fn pick_file() -> Result<Option<String>, String> {
    pick_local_path(Picker::Key)
}
pub fn pick_transfer_path(save: bool) -> Result<Option<String>, String> {
    pick_local_path(if save { Picker::Save } else { Picker::Open })
}
pub fn pick_folder() -> Result<Option<String>, String> {
    pick_local_path(Picker::Folder)
}
enum Picker {
    Key,
    Open,
    Save,
    Folder,
}
fn pick_local_path(picker: Picker) -> Result<Option<String>, String> {
    let title = match picker {
        Picker::Key => "Select SSH private key",
        Picker::Save => "Save downloaded file",
        Picker::Open => "Select file to upload",
        Picker::Folder => "Select working directory",
    };
    #[cfg(windows)]
    let mut cmd = {
        let mut c = Command::new(
            PathBuf::from(std::env::var_os("WINDIR").unwrap_or_else(|| "C:\\Windows".into()))
                .join("System32/WindowsPowerShell/v1.0/powershell.exe"),
        );
        let (dialog, caption, property) = match picker {
            Picker::Save => ("SaveFileDialog", "Title", "FileName"),
            Picker::Folder => ("FolderBrowserDialog", "Description", "SelectedPath"),
            _ => ("OpenFileDialog", "Title", "FileName"),
        };
        let script = format!("Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.{dialog}; $d.{caption}='{title}'; if($d.ShowDialog() -eq 'OK'){{[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Write($d.{property})}}");
        c.args(["-NoProfile", "-Sta", "-Command", &script]);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("osascript");
        let action = match picker {
            Picker::Save => "choose file name",
            Picker::Folder => "choose folder",
            _ => "choose file",
        };
        let script = format!("POSIX path of ({action} with prompt \"{title}\")");
        c.args(["-e", "try", "-e", &script, "-e", "end try"]);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("zenity");
        c.args(["--file-selection", "--title", title]);
        if matches!(picker, Picker::Save) {
            c.arg("--save");
        } else if matches!(picker, Picker::Folder) {
            c.arg("--directory");
        }
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let output = cmd
        .output()
        .map_err(|_| "无法打开系统文件选择器，请重试文件选择器")?;
    if !output.status.success() {
        return Ok(None);
    }
    let text = crate::utf8::decode(&output.stdout, "文件选择器输出")?
        .trim()
        .to_string();
    Ok((!text.is_empty()).then_some(text))
}
pub fn preview(
    store: &ConfigStore,
    path: Option<&Path>,
    text: Option<&str>,
) -> Result<PublicKey, String> {
    if let Some(text) = text {
        if text.len() > 1024 * 1024 {
            return Err("私钥最大 1 MiB".into());
        }
        secure_dir(store)?;
        let path = store
            .key_dir()
            .join(format!("preview-{}", uuid::Uuid::new_v4()));
        use std::io::Write;
        let mut options = fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let result = (|| {
            options
                .open(&path)
                .map_err(|_| "无法创建安全临时文件")?
                .write_all(text.as_bytes())
                .map_err(|_| "无法写入安全临时文件")?;
            inspect(store, &path, "Preview")
        })();
        let _ = fs::remove_file(path);
        result
    } else {
        inspect(store, path.ok_or("未选择私钥")?, "Preview")
    }
}
pub fn import_pair(
    store: &ConfigStore,
    private: &str,
    public: &str,
    label: &str,
) -> Result<PublicKey, String> {
    let normalized = format!(
        "{}\n",
        private
            .trim_start_matches('\u{feff}')
            .trim()
            .replace("\r\n", "\n")
    );
    if !normalized.starts_with("-----BEGIN ") || !normalized.contains("PRIVATE KEY-----") {
        return Err("请选择 SSH 私钥".into());
    }
    if !public.is_empty() {
        let public = public.trim_start_matches('\u{feff}').trim();
        if public.lines().count() != 1 || public.split_whitespace().count() < 2 {
            return Err("需要单行 OpenSSH 公钥".into());
        }
        let derived = preview(store, None, Some(&normalized))?;
        if !derived
            .public_key
            .split_whitespace()
            .take(2)
            .eq(public.split_whitespace().take(2))
        {
            return Err("公钥与私钥不匹配，未保存".into());
        }
    }
    import_text(store, &normalized, label)
}
pub fn import_text(store: &ConfigStore, text: &str, label: &str) -> Result<PublicKey, String> {
    if text.len() > 1024 * 1024 || !text.starts_with("-----BEGIN ") {
        return Err("请输入有效的 OpenSSH 私钥，最大 1 MiB".into());
    }
    secure_dir(store)?;
    let path = store
        .key_dir()
        .join(format!("paste-{}", uuid::Uuid::new_v4()));
    use std::io::Write;
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
        .open(&path)
        .map_err(|_| "无法创建安全文件")?
        .write_all(text.as_bytes())
        .map_err(|_| "无法写入安全文件")?;
    let result = register(store, &path, label, true);
    if result.is_err() {
        let _ = fs::remove_file(&path);
    } else if let Ok(key) = &result {
        fs::write(path.with_extension("pub"), &key.public_key).map_err(|_| "无法保存公钥")?;
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Requires a local public-key-only SSH fixture"]
    fn pair_loopback() {
        let root = std::path::PathBuf::from(std::env::var("ROVIDE_LOOP").unwrap());
        let store = ConfigStore::new(root.join("config"), root.join("home"));
        let private = fs::read_to_string(root.join("client")).unwrap();
        let public = fs::read_to_string(root.join("client.pub")).unwrap();
        let port: u16 = std::env::var("ROVIDE_PORT").unwrap().parse().unwrap();
        let key = import_pair(
            &store,
            &private.trim().replace('\n', "\r\n"),
            &public,
            "Local",
        )
        .unwrap();
        let host:crate::config::Host=serde_json::from_value(serde_json::json!({"id":"","name":"test","target":"127.0.0.1","username":"dev","port":port,"identityFile":key.private_path,"group":"","source":"app"})).unwrap();
        let saved = store.save(host).unwrap();
        let output = Command::new(ssh::ssh_program())
            .args([
                "-F",
                "none",
                "-o",
                "BatchMode=yes",
                "-o",
                "IdentityAgent=none",
                "-o",
                "StrictHostKeyChecking=yes",
                "-o",
            ])
            .arg(format!(
                "UserKnownHostsFile=\"{}\"",
                root.join("known").display()
            ))
            .args(ssh::ssh_arguments(&saved).unwrap())
            .arg(&saved.target)
            .arg("test")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(output.stdout, b"AUTHENTICATED");
    }
    #[test]
    fn imports_always_create_managed_copies_without_modifying_source() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        fs::create_dir_all(&home).unwrap();
        let store = ConfigStore::new(tmp.path().join("config"), home);
        let source = tmp.path().join("external");
        let mut cmd = Command::new(ssh::keygen_program());
        cmd.args(["-q", "-t", "ed25519", "-N", "test-only", "-f"])
            .arg(&source);
        ssh::bounded_output(cmd).unwrap();
        let key = register(&store, &source, "Encrypted key", false).unwrap();
        assert!(key.encrypted);
        assert_eq!(key.algorithm, "ssh-ed25519");
        assert!(store.key_dir().exists());
        assert_ne!(Path::new(&key.private_path), source);
        assert_eq!(
            fs::read(&source).unwrap(),
            fs::read(&key.private_path).unwrap()
        );
        let json = fs::read_to_string(store.root.join("key-references.json")).unwrap();
        assert!(!json.contains("PRIVATE KEY"));
        assert!(!json.contains("test-only"));
        assert_eq!(store.key_records().unwrap().len(), 1);
    }
    #[test]
    fn managed_keys_are_not_reimported_through_a_directory_alias() {
        let tmp = tempfile::tempdir().unwrap();
        let alias = tmp.path().join("subdir");
        fs::create_dir(&alias).unwrap();
        let store = ConfigStore::new(alias.join("..").join("config"), tmp.path().join("home"));
        let key = generate(&store, "alias_check", "ed25519").unwrap();
        assert_eq!(
            fs::canonicalize(&key.private_path).unwrap(),
            fs::canonicalize(store.key_dir().join("alias_check")).unwrap()
        );
        let updated = register(
            &store,
            &store.key_dir().join("alias_check"),
            "renamed",
            false,
        )
        .unwrap();
        assert_eq!(updated.id, key.id);
        assert_eq!(ssh::list_keys(&store).unwrap().len(), 1);
        store.remove_key(&key.id).unwrap();
        assert!(!Path::new(&key.private_path).exists());
    }
    #[test]
    fn generated_keys_and_managed_copies_keep_metadata_separate() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("config"), tmp.path().join("home"));
        let first = generate(&store, "fixture_ed", "ed25519").unwrap();
        assert_eq!(first.source, "managed");
        assert_eq!(first.algorithm, "ssh-ed25519");
        assert!(generate(&store, "fixture_ed", "ed25519").is_err());
        let renamed = register(&store, Path::new(&first.private_path), "New label", false).unwrap();
        assert_eq!(first.id, renamed.id);
        let external = tmp.path().join("external_rsa");
        let mut cmd = Command::new(ssh::keygen_program());
        cmd.args(["-q", "-t", "rsa", "-b", "2048", "-N", "", "-f"])
            .arg(&external);
        ssh::bounded_output(cmd).unwrap();
        let before = fs::read(&external).unwrap();
        let imported = register(&store, &external, "Managed RSA", true).unwrap();
        assert_eq!(imported.source, "managed");
        assert_ne!(Path::new(&imported.private_path), external);
        assert!(fs::read(&external).unwrap() == before);
        assert!(fs::read(&imported.private_path).unwrap() == before);
        assert_eq!(store.key_records().unwrap().len(), 2);
        let public_file = external.with_extension("pub");
        assert!(register(&store, &public_file, "Reject public", false).is_err());
    }
    #[test]
    fn pasted_keys_are_managed_and_referenced_keys_cannot_be_removed() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("config"), tmp.path().join("home"));
        let original = generate(&store, "fixture_source", "ed25519").unwrap();
        let text = fs::read_to_string(&original.private_path).unwrap();
        let before = store.key_records().unwrap().len();
        let previewed = preview(&store, None, Some(&text)).unwrap();
        assert_eq!(previewed.public_key, original.public_key);
        assert_eq!(store.key_records().unwrap().len(), before);
        assert!(!Path::new(&previewed.private_path).exists());
        assert!(import_pair(&store, &text, "ssh-ed25519 bad", "Mismatch").is_err());
        let pasted = import_pair(
            &store,
            &text.trim().replace("\n", "\r\n"),
            &original.public_key,
            "Pasted Key",
        )
        .unwrap();
        assert_eq!(pasted.source, "managed");
        assert_eq!(pasted.public_key, original.public_key);
        let host:crate::config::Host=serde_json::from_value(serde_json::json!({"id":"","name":"fixture","target":"example.invalid","username":null,"port":22,"identityFile":pasted.private_path,"group":"","source":"app"})).unwrap();
        let mut saved = store.save(host).unwrap();
        assert!(store
            .remove_key(&pasted.id)
            .unwrap_err()
            .contains("fixture"));
        assert!(Path::new(&pasted.private_path).exists());
        saved.identity_file = None;
        store.save(saved).unwrap();
        store.remove_key(&pasted.id).unwrap();
        assert!(!Path::new(&pasted.private_path).exists());
        assert!(Path::new(&original.private_path).exists());
    }
    #[test]
    fn removes_scanned_managed_keys_without_a_metadata_record() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join(".rovide"), tmp.path().join("home"));
        let generated = generate(&store, "orphan_fixture", "ed25519").unwrap();
        store
            .write_json("key-references.json", &Vec::<PublicKey>::new())
            .unwrap();
        let scanned = ssh::list_keys(&store)
            .unwrap()
            .into_iter()
            .find(|k| k.name == "orphan_fixture")
            .unwrap();
        assert_eq!(scanned.source, "managed");
        assert_ne!(scanned.id, generated.id);
        let duplicate = store.key_dir().join("duplicate_fixture");
        fs::copy(&generated.private_path, &duplicate).unwrap();
        fs::copy(
            Path::new(&generated.private_path).with_extension("pub"),
            duplicate.with_extension("pub"),
        )
        .unwrap();
        let all = ssh::list_keys(&store).unwrap();
        assert_eq!(all.len(), 2);
        assert_ne!(all[0].id, all[1].id);
        store.remove_key(&scanned.id).unwrap();
        assert!(!Path::new(&generated.private_path).exists());
        let remaining = ssh::list_keys(&store).unwrap();
        assert_eq!(remaining.len(), 1);
        assert!(duplicate.exists());
        store.remove_key(&remaining[0].id).unwrap();
        assert!(ssh::list_keys(&store).unwrap().is_empty());
    }
    #[test]
    fn rejects_public_keys_and_bad_format() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("config"), tmp.path().join("home"));
        let p = tmp.path().join("bad");
        fs::write(&p, "not a key").unwrap();
        assert!(register(&store, &p, "Bad", false).is_err());
        assert!(generate(&store, "../escape", "ed25519").is_err());
    }
}
