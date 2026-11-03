use crate::config::ConfigStore;
use std::{fs, path::Path};
#[cfg(windows)]
fn crypt(bytes: &[u8], protect: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr() as *mut u8,
    };
    let mut out: CRYPT_INTEGER_BLOB = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        if protect {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        }
    };
    if ok == 0 {
        return Err("系统安全存储操作失败".into());
    }
    let result = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec() };
    unsafe {
        std::ptr::write_bytes(out.pbData, 0, out.cbData as usize);
        LocalFree(out.pbData as _);
    }
    Ok(result)
}
#[cfg(not(windows))]
fn crypt(_bytes: &[u8], _protect: bool) -> Result<Vec<u8>, String> {
    Err("此平台尚未接入系统凭据保护，不会明文保存密码".into())
}
fn password_path(store: &ConfigStore, id: &str) -> Result<std::path::PathBuf, String> {
    if uuid::Uuid::parse_str(id).is_err() {
        return Err("只允许保存 Rovide 主机凭据".into());
    }
    Ok(store.root.join("vault").join(format!("{id}.credential")))
}
pub fn save_password(store: &ConfigStore, id: &str, password: &str) -> Result<(), String> {
    if password.len() > 4096 || password.contains(['\r', '\n', '\0']) {
        return Err("密码格式无效".into());
    }
    write_protected(store, password_path(store, id)?, password.as_bytes())
}
fn write_protected(
    store: &ConfigStore,
    path: std::path::PathBuf,
    bytes: &[u8],
) -> Result<(), String> {
    crate::key_vault::secure_dir(store)?;
    fs::create_dir_all(path.parent().unwrap()).map_err(|_| "无法创建凭据目录")?;
    let encrypted = crypt(bytes, true)?;
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        use std::io::Write;
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temp)
            .map_err(|_| "无法创建受保护凭据")?;
        file.write_all(&encrypted)
            .and_then(|_| file.sync_all())
            .map_err(|_| "无法保存受保护凭据")?;
        drop(file);
        fs::rename(&temp, &path).map_err(|_| "无法替换受保护凭据")
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result.map_err(String::from)
}
pub fn password(store: &ConfigStore, id: &str) -> Result<Option<Vec<u8>>, String> {
    let path = match password_path(store, id) {
        Ok(p) => p,
        Err(_) => return Ok(None),
    };
    if !path.exists() {
        return Ok(None);
    }
    crypt(&fs::read(path).map_err(|_| "无法读取受保护凭据")?, false).map(Some)
}

fn proxy_password_path(store: &ConfigStore, id: &str) -> Result<std::path::PathBuf, String> {
    uuid::Uuid::parse_str(id).map_err(|_| "代理主机 ID 无效")?;
    Ok(store
        .root
        .join("vault")
        .join(format!("{id}.proxy.credential")))
}
pub fn proxy_password(store: &ConfigStore, id: &str) -> Result<Option<Vec<u8>>, String> {
    let path = proxy_password_path(store, id)?;
    if !path.exists() {
        return Ok(None);
    }
    crypt(&fs::read(path).map_err(|_| "无法读取代理凭据")?, false).map(Some)
}
// Encrypt all new secrets before writing any of them, and restore encrypted backups on failure.
pub fn save_host_passwords(
    store: &ConfigStore,
    id: &str,
    password: Option<&str>,
    proxy_password: Option<&str>,
) -> Result<(), String> {
    let mut changes = Vec::new();
    for (path, secret) in [
        (password_path(store, id)?, password),
        (proxy_password_path(store, id)?, proxy_password),
    ] {
        if let Some(secret) = secret {
            if secret.len() > 4096 || secret.contains(['\r', '\n', '\0']) {
                return Err("密码格式无效".into());
            }
            // Preflight protection before an earlier credential can be changed.
            crypt(secret.as_bytes(), true)?;
            let previous = match fs::read(&path) {
                Ok(bytes) => Some(bytes),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                Err(_) => return Err("无法读取现有凭据".into()),
            };
            changes.push((path, secret, previous));
        }
    }
    for (index, (path, secret, _)) in changes.iter().enumerate() {
        if let Err(error) = write_protected(store, path.clone(), secret.as_bytes()) {
            let mut restored = true;
            for (path, _, previous) in &changes[..index] {
                restored &= match previous {
                    Some(bytes) => fs::write(path, bytes).is_ok(),
                    None => fs::remove_file(path).is_ok(),
                };
            }
            return Err(if restored {
                error
            } else {
                format!("{error}；凭据回滚失败，请检查")
            });
        }
    }
    Ok(())
}
#[derive(Default, serde::Serialize, serde::Deserialize)]
struct WebDavAccount {
    endpoint: String,
    username: String,
    password: String,
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebDavSettings {
    pub endpoint: String,
    pub username: String,
    pub has_password: bool,
}
fn webdav_account(store: &ConfigStore) -> Result<WebDavAccount, String> {
    let path = store.root.join("vault/webdav.credential");
    if !path.exists() {
        return Ok(WebDavAccount::default());
    }
    let mut bytes = crypt(&fs::read(path).map_err(|_| "无法读取 WebDAV 账号")?, false)?;
    let result = serde_json::from_slice(&bytes).map_err(|_| "WebDAV 账号存储无效".to_string());
    bytes.fill(0);
    result
}
pub fn webdav_settings(store: &ConfigStore) -> Result<WebDavSettings, String> {
    let account = webdav_account(store)?;
    Ok(WebDavSettings {
        endpoint: account.endpoint,
        username: account.username,
        has_password: !account.password.is_empty(),
    })
}
pub fn save_webdav_settings(
    store: &ConfigStore,
    endpoint: String,
    username: String,
    password: Option<String>,
) -> Result<(), String> {
    if username.is_empty() || username.len() > 512 || username.chars().any(char::is_control) {
        return Err("请输入有效的 WebDAV 账号".into());
    }
    let previous = webdav_account(store)?;
    let password = match password.filter(|p| !p.is_empty()) {
        Some(password) => password,
        None if previous.endpoint == endpoint && previous.username == username => previous.password,
        None => return Err("新账号或服务地址需要填写密码/应用专用密码".into()),
    };
    if password.is_empty() || password.len() > 4096 || password.contains(['\0', '\r', '\n']) {
        return Err("WebDAV 密码格式无效".into());
    }
    let mut bytes = serde_json::to_vec(&WebDavAccount {
        endpoint,
        username,
        password,
    })
    .map_err(|_| "无法编码 WebDAV 账号")?;
    let result = write_protected(store, store.root.join("vault/webdav.credential"), &bytes);
    bytes.fill(0);
    result
}
pub fn migrate_legacy(store: &ConfigStore, old: &Path) -> Result<(), String> {
    crate::key_vault::secure_dir(store)?;
    if store.root.join("storage-v2.json").exists() {
        return Ok(());
    }
    for name in [
        "connections.json",
        "identities.json",
        "host-tags.json",
        "key-references.json",
    ] {
        let source = old.join(name);
        let dest = store.root.join(name);
        if source.is_file() && !dest.exists() {
            fs::copy(source, dest).map_err(|_| "迁移旧配置失败，原文件未修改")?;
        }
    }
    let old_keys = old.join("ssh/keys");
    if old_keys.is_dir() {
        for e in fs::read_dir(&old_keys)
            .map_err(|_| "无法读取旧密钥目录")?
            .flatten()
        {
            if e.file_type().map_err(|_| "无法读取旧密钥属性")?.is_file() {
                let dest = store.key_dir().join(e.file_name());
                if !dest.exists() {
                    fs::copy(e.path(), &dest).map_err(|_| "迁移密钥失败，原文件未修改")?;
                    crate::key_vault::secure_file(&dest)?;
                }
            }
        }
    }
    for name in ["connections.json", "identities.json", "key-references.json"] {
        let path = store.root.join(name);
        if path.is_file() {
            let mut v: serde_json::Value =
                serde_json::from_slice(&fs::read(&path).map_err(|_| "读取迁移配置失败")?)
                    .map_err(|_| "旧配置格式错误，未覆盖")?;
            fn rewrite(v: &mut serde_json::Value, old: &Path, new: &Path) {
                match v {
                    serde_json::Value::String(s) => {
                        if let Ok(p) = Path::new(s).strip_prefix(old) {
                            *s = new.join(p).display().to_string();
                        }
                    }
                    serde_json::Value::Array(a) => a.iter_mut().for_each(|v| rewrite(v, old, new)),
                    serde_json::Value::Object(o) => {
                        o.values_mut().for_each(|v| rewrite(v, old, new))
                    }
                    _ => {}
                }
            }
            rewrite(&mut v, &old_keys, &store.key_dir());
            fs::write(
                path,
                serde_json::to_vec_pretty(&v).map_err(|_| "迁移编码失败")?,
            )
            .map_err(|_| "迁移写入失败")?;
        }
    }
    // Convert legacy application references into managed copies. System SSH sources are never changed.
    let mut replacements = std::collections::BTreeMap::<String, String>::new();
    for key in store.key_records()? {
        if !Path::new(&key.private_path).starts_with(store.key_dir()) {
            let mut managed =
                crate::key_vault::register(store, Path::new(&key.private_path), &key.name, true)?;
            managed.id = key.id.clone();
            store.save_key_record(managed.clone())?;
            replacements.insert(key.private_path, managed.private_path);
        }
    }
    for name in ["connections.json", "identities.json"] {
        let path = store.root.join(name);
        if !path.is_file() {
            continue;
        }
        let mut v: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).map_err(|_| "读取迁移记录失败")?)
                .map_err(|_| "迁移记录无效")?;
        fn convert(
            v: &mut serde_json::Value,
            store: &ConfigStore,
            map: &mut std::collections::BTreeMap<String, String>,
        ) -> Result<(), String> {
            match v {
                serde_json::Value::Array(a) => {
                    for v in a {
                        convert(v, store, map)?;
                    }
                }
                serde_json::Value::Object(o) => {
                    if let Some(serde_json::Value::String(p)) = o.get_mut("identityFile") {
                        if !Path::new(p).starts_with(store.key_dir()) {
                            let next = if let Some(next) = map.get(p) {
                                next.clone()
                            } else {
                                let key = crate::key_vault::register(
                                    store,
                                    Path::new(p),
                                    "Migrated Key",
                                    true,
                                )?;
                                map.insert(p.clone(), key.private_path.clone());
                                key.private_path
                            };
                            *p = next;
                        }
                    }
                    for v in o.values_mut() {
                        convert(v, store, map)?;
                    }
                }
                _ => {}
            }
            Ok(())
        }
        convert(&mut v, store, &mut replacements)?;
        store.write_json(name, &v)?;
    }
    let keys: Vec<_> = store
        .key_records()?
        .into_iter()
        .filter(|k| !replacements.contains_key(&k.private_path))
        .collect();
    store.write_json("key-references.json", &keys)?;
    fs::write(
        store.root.join("storage-v2.json"),
        br#"{"version":2,"cloudSync":"pending-configuration","enabledByDefault":true}"#,
    )
    .map_err(|_| "保存存储版本失败")?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_migration_is_idempotent_and_retains_originals() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        let old = ConfigStore::new(tmp.path().join("old"), home.clone());
        let key = crate::key_vault::generate(&old, "migration_fixture", "ed25519").unwrap();
        let bytes = fs::read(&key.private_path).unwrap();
        let new = ConfigStore::new(tmp.path().join(".rovide"), home);
        migrate_legacy(&new, &old.root).unwrap();
        migrate_legacy(&new, &old.root).unwrap();
        assert_eq!(fs::read(&key.private_path).unwrap(), bytes);
        let keys = new.key_records().unwrap();
        assert_eq!(keys.len(), 1);
        assert!(Path::new(&keys[0].private_path).starts_with(new.key_dir()));
        assert_eq!(keys[0].id, key.id);
        assert_eq!(fs::read(&keys[0].private_path).unwrap(), bytes);
        assert!(new.root.join("storage-v2.json").exists());
    }
    #[cfg(windows)]
    #[test]
    fn encrypted_password_file_never_contains_plaintext() {
        let t = tempfile::tempdir().unwrap();
        let s = ConfigStore::new(t.path().join("config"), t.path().join("home"));
        let id = uuid::Uuid::new_v4().to_string();
        save_password(&s, &id, "fixture-only-secret").unwrap();
        let raw = fs::read(password_path(&s, &id).unwrap()).unwrap();
        assert!(!raw.windows(19).any(|w| w == b"fixture-only-secret"));
        assert!(password(&s, &id).unwrap().unwrap() == b"fixture-only-secret");
        save_host_passwords(&s, &id, None, Some("fixture-proxy-secret")).unwrap();
        assert!(proxy_password(&s, &id).unwrap().unwrap() == b"fixture-proxy-secret");
        let proxy_bytes = fs::read(proxy_password_path(&s, &id).unwrap()).unwrap();
        assert!(!proxy_bytes
            .windows(20)
            .any(|w| w == b"fixture-proxy-secret"));
        // Invalid second credential must not change the first one.
        assert!(save_host_passwords(&s, &id, Some("changed-secret"), Some("bad\nsecret")).is_err());
        assert!(password(&s, &id).unwrap().unwrap() == b"fixture-only-secret");
    }
}
