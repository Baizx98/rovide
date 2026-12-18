use crate::{
    config::{ConfigStore, Host, HostDocument, Identity},
    secure_store,
    ssh::{self, PublicKey},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use zeroize::Zeroizing;

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(super) struct Item {
    pub kind: String,
    pub name: String,
    pub value: Value,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Snapshot {
    pub version: u32,
    pub revision: String,
    pub records: BTreeMap<String, Item>,
    pub deleted: BTreeSet<String>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct SyncState {
    pub enabled: bool,
    pub account: String,
    pub hashes: BTreeMap<String, String>,
    pub last_sync: Option<u64>,
    pub revision: Option<String>,
    pub system_aliases: BTreeMap<String, String>,
    pub suppressed_system: BTreeMap<String, String>,
}
pub(super) fn read_state(store: &ConfigStore) -> Result<SyncState, String> {
    let path = store.root.join("vault/webdav-sync-state.credential");
    if !path.exists() {
        return Ok(SyncState::default());
    }
    let bytes = Zeroizing::new(secure_store::read_protected(&path)?);
    serde_json::from_slice(&bytes).map_err(|_| "本地同步基线无效".into())
}
pub(super) fn write_state(store: &ConfigStore, state: &SyncState) -> Result<(), String> {
    let bytes = Zeroizing::new(serde_json::to_vec(state).map_err(|_| "无法编码同步状态")?);
    secure_store::write_protected(
        store,
        store.root.join("vault/webdav-sync-state.credential"),
        &bytes,
    )
}
pub(super) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub(super) fn item_hash(item: Option<&Item>) -> Option<String> {
    item.map(|item| hash(&serde_json::to_vec(item).unwrap()))
}
fn stable_uuid(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    uuid::Uuid::from_bytes(digest[..16].try_into().unwrap()).to_string()
}
fn key_id(public: &str) -> String {
    stable_uuid(
        &public
            .split_whitespace()
            .take(2)
            .collect::<Vec<_>>()
            .join(" "),
    )
}
fn record_key_id(key: &PublicKey) -> String {
    if uuid::Uuid::parse_str(&key.id).is_ok() {
        key.id.clone()
    } else {
        key_id(&key.public_key)
    }
}
fn display_path(path: &Path) -> String {
    let value = path.to_string_lossy();
    let value = if let Some(unc) = value.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        value.strip_prefix(r"\\?\").unwrap_or(&value).into()
    };
    if cfg!(windows) {
        value.replace('/', "\\")
    } else {
        value
    }
}
fn expanded(store: &ConfigStore, value: &str) -> PathBuf {
    if value.starts_with("~/") || value.starts_with("~\\") {
        store.home.join(&value[2..])
    } else {
        value.into()
    }
}
fn canonical(store: &ConfigStore, value: &str) -> PathBuf {
    let path = expanded(store, value);
    fs::canonicalize(&path).unwrap_or(path)
}
pub(super) struct Local {
    pub snapshot: Snapshot,
    pub stamps: BTreeMap<PathBuf, Option<String>>,
    pub hosts: Vec<Host>,
    pub keys: Vec<PublicKey>,
    pub key_paths: BTreeMap<String, PathBuf>,
    pub system_items: BTreeMap<String, Item>,
}
fn file_hash(path: &Path) -> Result<Option<String>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(hash(&bytes))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("无法读取本地同步数据，未修改任何记录".into()),
    }
}
pub(super) fn capture(store: &ConfigStore, cancel: &AtomicBool) -> Result<Local, String> {
    let inventory = store.inventory()?;
    let mut system_hosts = Vec::new();
    let mut id_map = BTreeMap::new();
    for host in &inventory.hosts {
        id_map.insert(
            host.id.clone(),
            if host.source == "system" {
                stable_uuid(&host.id)
            } else {
                host.id.clone()
            },
        );
    }
    for mut host in inventory
        .hosts
        .into_iter()
        .filter(|host| host.source == "system")
    {
        if cancel.load(Ordering::SeqCst) {
            return Err("本次同步已取消".into());
        }
        let resolved = ssh::resolve(&host)
            .map_err(|_| format!("无法读取 SSH Config 主机 {} 的有效配置", host.name))?;
        let alias = host.target.clone();
        host.id = id_map[&host.id].clone();
        host.target = resolved.hostname;
        host.username = Some(resolved.username);
        host.port = Some(resolved.port.parse().map_err(|_| "SSH Config 端口无效")?);
        host.proxy_jump = resolved.proxy_jump;
        host.proxy_command = resolved.proxy_command;
        host.identity_file = resolved
            .identity_files
            .into_iter()
            .find(|path| expanded(store, path).is_file());
        host.source = "app".into();
        system_hosts.push((host, alias));
    }
    let _guard = store.lock.lock().map_err(|_| "本地配置锁不可用")?;
    let mut hosts = store.read()?;
    let tag_overrides: BTreeMap<String, Vec<String>> = store.read_json("host-tags.json")?;
    for host in &mut hosts {
        if let Some(tags) = tag_overrides.get(&host.id) {
            host.tags = tags.clone();
        }
    }
    let keys = store.key_records()?;
    let identities = store.identities()?;
    // Windows accepts mixed separators and extended paths for the same file.
    // Metadata entries come last and must replace the scanned representation.
    let all_keys = ssh::list_keys(store)?
        .into_iter()
        .map(|key| (canonical(store, &key.private_path), key))
        .collect::<BTreeMap<_, _>>()
        .into_values()
        .collect::<Vec<_>>();
    let mut records = BTreeMap::new();
    let mut paths = BTreeMap::new();
    let mut key_paths = BTreeMap::new();
    let mut stamps = BTreeMap::new();
    let root = fs::canonicalize(&store.root).unwrap_or_else(|_| store.root.clone());
    let managed_public_ids: BTreeMap<_, _> = all_keys
        .iter()
        .filter(|key| key.source == "managed")
        .map(|key| {
            (
                key_id(&key.public_key),
                format!("key:{}", record_key_id(key)),
            )
        })
        .collect();
    for key in all_keys {
        if cancel.load(Ordering::SeqCst) {
            return Err("本次同步已取消".into());
        }
        let id = if key.source == "managed" {
            format!("key:{}", record_key_id(&key))
        } else {
            managed_public_ids
                .get(&key_id(&key.public_key))
                .cloned()
                .unwrap_or_else(|| format!("key:{}", key_id(&key.public_key)))
        };
        let path = canonical(store, &key.private_path);
        paths.insert(path.clone(), id.clone());
        if key.source != "managed" {
            continue;
        }
        if !path.starts_with(&root) {
            return Err("托管密钥路径超出 Rovide 配置目录".into());
        }
        let private =
            Zeroizing::new(fs::read(&path).map_err(|_| format!("无法读取托管密钥 {}", key.name))?);
        if private.len() > 1024 * 1024 {
            return Err("托管私钥超过 1 MiB".into());
        }
        let private = std::str::from_utf8(&private).map_err(|_| "私钥不是 UTF-8 文本")?;
        stamps.insert(path.clone(), file_hash(&path)?);
        stamps.insert(
            path.with_extension("pub"),
            file_hash(&path.with_extension("pub"))?,
        );
        records.insert(id.clone(),Item {kind:"key".into(),name:key.name.clone(),value:json!({"privateKey":private,"publicKey":key.public_key,"fingerprint":key.fingerprint.split_whitespace().take(2).collect::<Vec<_>>().join(" "),"algorithm":key.algorithm,"encrypted":key.encrypted})});
        key_paths.insert(id, path);
    }
    let key_ref = |path: Option<&String>| {
        path.and_then(|path| paths.get(&canonical(store, path)))
            .filter(|id| records.contains_key(*id))
            .cloned()
    };
    let identity_items=identities.iter().map(|identity| {
        let password=secure_store::password(store,&identity.id)?;
        let password=password.map(|bytes|String::from_utf8(bytes).map_err(|_|"身份凭据无效")).transpose()?;
        let reference=key_ref(identity.identity_file.as_ref());
        let hint=identity.identity_file.as_ref().filter(|_|reference.is_none()).and_then(|p|Path::new(p).file_name()).map(|p|p.to_string_lossy());
        Ok((format!("identity:{}",identity.id),Item { kind:"identity".into(),name:identity.name.clone(), value:json!({"id":identity.id,"name":identity.name,"username":identity.username,"keyRef":reference,"keyHint":hint,"password":password}) }))
    }).collect::<Result<Vec<_>,String>>()?;
    let local_state = read_state(store)?;
    let mut aliases = local_state.system_aliases;
    aliases.extend(
        system_hosts
            .iter()
            .map(|(host, alias)| (host.id.clone(), alias.clone())),
    );
    let combined = system_hosts
        .into_iter()
        .map(|(host, alias)| (host, Some(alias), true))
        .chain(hosts.iter().cloned().map(|host| {
            let alias = aliases.get(&host.id).cloned();
            (host, alias, false)
        }));
    let mut host_items = Vec::new();
    let mut system_items = BTreeMap::new();
    for (mut host, alias, is_system) in combined {
        let original_id = host.id.clone();
        let reference = key_ref(host.identity_file.as_ref());
        let hint = host
            .identity_file
            .as_ref()
            .filter(|_| reference.is_none())
            .and_then(|path| Path::new(path).file_name())
            .map(|name| name.to_string_lossy().into_owned());
        host.identity_file = None;
        host.source = "app".into();
        host.runtime_config = None;
        for route in &mut host.workspace.routes {
            for id in &mut route.jump_hosts {
                if let Some(mapped) = id_map.get(id) {
                    *id = mapped.clone();
                }
            }
        }
        host.jump_hosts = host
            .jump_hosts
            .iter()
            .map(|id| id_map.get(id).cloned().unwrap_or_else(|| id.clone()))
            .collect();
        let password = if is_system {
            None
        } else {
            secure_store::password(store, &original_id)?
        };
        let proxy_password = if is_system {
            None
        } else {
            secure_store::proxy_password(store, &original_id)?
        };
        let password = password
            .map(|bytes| String::from_utf8(bytes).map_err(|_| "主机凭据无效"))
            .transpose()?;
        let proxy_password = proxy_password
            .map(|bytes| String::from_utf8(bytes).map_err(|_| "代理凭据无效"))
            .transpose()?;
        let id = format!("host:{}", host.id);
        let item = Item {
            kind: "host".into(),
            name: host.name.clone(),
            value: json!({"host":host,"keyRef":reference,"keyHint":hint,"systemAlias":alias,"password":password,"proxyPassword":proxy_password}),
        };
        if is_system {
            system_items.insert(id.clone(), item.clone());
            if local_state.suppressed_system.get(&id) == item_hash(Some(&item)).as_ref() {
                continue;
            }
        }
        host_items.push((id, item));
    }
    records.extend(identity_items);
    records.extend(host_items);
    for id in records
        .keys()
        .filter(|id| id.starts_with("host:") || id.starts_with("identity:"))
    {
        let uuid = id.split_once(':').unwrap().1;
        for suffix in ["", ".proxy"] {
            let path = store.root.join(format!("vault/{uuid}{suffix}.credential"));
            stamps.insert(path.clone(), file_hash(&path)?);
        }
    }
    for name in [
        "connections.json",
        "identities.json",
        "key-references.json",
        "host-tags.json",
    ] {
        let path = store.root.join(name);
        stamps.insert(path.clone(), file_hash(&path)?);
    }
    let vault = store.root.join("vault");
    if vault.is_dir() {
        for entry in fs::read_dir(vault).map_err(|_| "无法读取本地凭据目录")? {
            let path = entry.map_err(|_| "无法读取凭据条目")?.path();
            if path.extension().is_some_and(|ext| ext == "credential")
                && !path
                    .file_name()
                    .is_some_and(|name| name == "webdav-sync-journal.credential")
            {
                stamps.insert(path.clone(), file_hash(&path)?);
            }
        }
    }
    let snapshot = Snapshot {
        version: 1,
        revision: String::new(),
        records,
        deleted: BTreeSet::new(),
    };
    validate(&snapshot)?;
    Ok(Local {
        snapshot,
        stamps,
        hosts,
        keys,
        key_paths,
        system_items,
    })
}
fn string<'a>(value: &'a Value, name: &str) -> Result<&'a str, String> {
    value
        .get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("同步记录缺少有效字段 {name}"))
}
fn optional_string(value: &Value, name: &str) -> Result<Option<String>, String> {
    match value.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.clone())),
        _ => Err("同步记录字段类型无效".into()),
    }
}
pub(super) fn validate(snapshot: &Snapshot) -> Result<(), String> {
    if snapshot.version != 1 || snapshot.records.len() > 2048 || snapshot.deleted.len() > 10000 {
        return Err("不支持的同步数据版本或记录数量过多".into());
    }
    for (id, item) in &snapshot.records {
        let (kind, uuid) = id.split_once(':').ok_or("同步记录 ID 无效")?;
        uuid::Uuid::parse_str(uuid).map_err(|_| "同步记录 ID 无效")?;
        if kind != item.kind
            || item.name.is_empty()
            || item.name.len() > 120
            || item.name.chars().any(char::is_control)
            || snapshot.deleted.contains(id)
        {
            return Err("同步记录名称、类型或删除状态无效".into());
        }
        if let Some(reference) = optional_string(&item.value, "keyRef")? {
            if snapshot
                .records
                .get(&reference)
                .map_or(true, |item| item.kind != "key")
            {
                return Err(format!("{} 引用的密钥缺失，请先导入密钥再同步", item.name));
            }
        }
        for field in ["password", "proxyPassword"] {
            if optional_string(&item.value, field)?
                .is_some_and(|value| value.len() > 4096 || value.contains(['\r', '\n', '\0']))
            {
                return Err("同步凭据格式无效".into());
            }
        }
        match kind {
            "host" => {
                let host: Host =
                    serde_json::from_value(item.value.get("host").cloned().ok_or("主机记录无效")?)
                        .map_err(|_| "主机记录无效")?;
                crate::config::validate_host(&host)?;
                if host.id != uuid
                    || host.name != item.name
                    || host.identity_file.is_some()
                    || host.source != "app"
                {
                    return Err("主机同步记录包含本机路径或无效 ID".into());
                }
                if let Some(identity) = &host.identity_id {
                    if snapshot
                        .records
                        .get(&format!("identity:{identity}"))
                        .map_or(true, |item| item.kind != "identity")
                    {
                        return Err("主机引用的身份缺失".into());
                    }
                }
                for route in &host.workspace.routes {
                    if route
                        .jump_hosts
                        .iter()
                        .any(|jump| !snapshot.records.contains_key(&format!("host:{jump}")))
                    {
                        return Err("备用线路引用的跳板不存在".into());
                    }
                }
                for jump in &host.jump_hosts {
                    let jump_item = snapshot
                        .records
                        .get(&format!("host:{jump}"))
                        .ok_or("跳板主机缺失")?;
                    let jump: Host = serde_json::from_value(jump_item.value["host"].clone())
                        .map_err(|_| "跳板配置无效")?;
                    if !jump.jump_hosts.is_empty()
                        || jump.proxy.is_some()
                        || jump.proxy_jump.is_some()
                        || jump.proxy_command.is_some()
                    {
                        return Err("跳板自身不能包含代理或跳板链".into());
                    }
                }
            }
            "identity" => {
                if string(&item.value, "id")? != uuid
                    || string(&item.value, "username")?.is_empty()
                    || string(&item.value, "username")?.starts_with('-')
                    || string(&item.value, "username")?
                        .chars()
                        .any(|c| c.is_control() || c.is_whitespace() || "/@\\".contains(c))
                {
                    return Err("同步身份记录无效".into());
                }
            }
            "key" => {
                let public = string(&item.value, "publicKey")?;
                ssh::validate_public_key(public)?;
                let private = string(&item.value, "privateKey")?;
                if private.len() > 1024 * 1024
                    || !private.starts_with("-----BEGIN ")
                    || !private.contains("PRIVATE KEY-----")
                {
                    return Err("同步密钥记录无效".into());
                }
            }
            _ => return Err("云端包含当前客户端不支持的数据类型，请升级客户端".into()),
        }
    }
    for id in &snapshot.deleted {
        let (kind, uuid) = id.split_once(':').ok_or("删除记录 ID 无效")?;
        if !["host", "key", "identity"].contains(&kind) || uuid::Uuid::parse_str(uuid).is_err() {
            return Err("删除记录 ID 无效".into());
        }
    }
    Ok(())
}
pub(super) fn normalize_names(snapshot: &mut Snapshot) {
    let mut used = BTreeSet::new();
    for (id, item) in &mut snapshot.records {
        if item.kind != "host" {
            continue;
        }
        if !used.insert(item.name.clone()) {
            let mut index = 0;
            let name = loop {
                let suffix = if index == 0 {
                    format!(" · {}", &id[id.len() - 8..])
                } else {
                    format!(" · {}-{index}", &id[id.len() - 8..])
                };
                let mut prefix = item.name.clone();
                while prefix.len() + suffix.len() > 120 {
                    prefix.pop();
                }
                let candidate = format!("{prefix}{suffix}");
                if used.insert(candidate.clone()) {
                    break candidate;
                }
                index += 1;
            };
            item.name = name.clone();
            item.value["host"]["name"] = json!(name);
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn interrupted_transaction_recovers_and_rejects_escaping_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("app"), tmp.path().join("home"));
        crate::key_vault::secure_dir(&store).unwrap();
        let backup = Backup {
            files: BTreeMap::from([
                ("connections.json".into(), Some(b"original".to_vec())),
                ("ssh/keys/new-file".into(), None),
            ]),
        };
        secure_store::write_protected(
            &store,
            store.root.join("vault/webdav-sync-journal.credential"),
            &serde_json::to_vec(&backup).unwrap(),
        )
        .unwrap();
        fs::write(store.root.join("connections.json"), b"partial write").unwrap();
        fs::write(store.key_dir().join("new-file"), b"partial key").unwrap();
        recover(&store).unwrap();
        assert_eq!(
            fs::read(store.root.join("connections.json")).unwrap(),
            b"original"
        );
        assert!(!store.key_dir().join("new-file").exists());
        assert!(!store
            .root
            .join("vault/webdav-sync-journal.credential")
            .exists());
        for value in [
            "../outside",
            "C:/outside",
            "ui-state.json",
            "vault/../../outside",
        ] {
            assert!(checked_path(&store, value).is_err());
        }
    }
    #[test]
    fn concurrent_new_credential_is_detected_before_local_apply() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("app"), tmp.path().join("home"));
        crate::key_vault::secure_dir(&store).unwrap();
        let identity = store
            .save_identity(Identity {
                id: String::new(),
                name: "test".into(),
                username: "test".into(),
                identity_file: None,
            })
            .unwrap();
        let cancel = AtomicBool::new(false);
        let local = capture(&store, &cancel).unwrap();
        let prepared = prepare(&store, &local, &local.snapshot, &cancel).unwrap();
        secure_store::save_password(&store, &identity.id, "new-password-during-upload").unwrap();
        assert!(apply(&store, &local, prepared, &SyncState::default())
            .unwrap_err()
            .contains("本地记录未覆盖"));
        assert_eq!(
            secure_store::password(&store, &identity.id)
                .unwrap()
                .unwrap(),
            b"new-password-during-upload"
        );
    }
    #[test]
    fn device_only_key_bindings_are_preserved_on_the_source_device() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("app"), tmp.path().join("home"));
        crate::key_vault::secure_dir(&store).unwrap();
        let path = tmp
            .path()
            .join("external-key")
            .to_string_lossy()
            .into_owned();
        let identity = Identity {
            id: uuid::Uuid::new_v4().to_string(),
            name: "legacy reference".into(),
            username: "test".into(),
            identity_file: Some(path.clone()),
        };
        store
            .write_json("identities.json", &vec![identity])
            .unwrap();
        let cancel = AtomicBool::new(false);
        let local = capture(&store, &cancel).unwrap();
        let prepared = prepare(&store, &local, &local.snapshot, &cancel).unwrap();
        apply(&store, &local, prepared, &SyncState::default()).unwrap();
        assert_eq!(
            store.identities().unwrap()[0].identity_file.as_deref(),
            Some(path.as_str())
        );
    }
    #[test]
    fn windows_path_spellings_do_not_create_duplicate_sync_keys() {
        let tmp = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(tmp.path().join("app"), tmp.path().join("home"));
        let mut key = crate::key_vault::generate(&store, "fixture", "ed25519").unwrap();
        key.private_path = key.private_path.replace('\\', "/");
        store
            .write_json("key-references.json", &vec![key.clone()])
            .unwrap();
        assert_ne!(
            key.private_path,
            store.key_dir().join("fixture").display().to_string()
        );
        let visible = ssh::list_keys(&store).unwrap();
        assert_eq!(
            visible.len(),
            1,
            "alternate paths must share a single key entry"
        );
        assert_eq!(visible[0].id, key.id);
        let local = capture(&store, &AtomicBool::new(false)).unwrap();
        assert_eq!(local.snapshot.records.len(), 1);
        assert!(local
            .snapshot
            .records
            .contains_key(&format!("key:{}", key.id)));
        assert_eq!(display_path(Path::new(r"C:\a/b")), r"C:\a\b");
    }
}
#[derive(Serialize, Deserialize)]
struct Backup {
    files: BTreeMap<String, Option<Vec<u8>>>,
}
fn checked_path(store: &ConfigStore, relative: &str) -> Result<PathBuf, String> {
    let relative = Path::new(relative);
    if relative.is_absolute()
        || relative
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("本地同步路径无效".into());
    }
    let allowed = [
        "connections.json",
        "identities.json",
        "key-references.json",
        "host-tags.json",
        "webdav-sync-state.json",
    ]
    .iter()
    .any(|name| relative == Path::new(name))
        || relative.starts_with("vault")
        || relative.starts_with(Path::new("ssh").join("keys"));
    if !allowed {
        return Err("同步文件路径超出允许范围".into());
    }
    let target = store.root.join(relative);
    let root = fs::canonicalize(&store.root).map_err(|_| "无法访问配置目录")?;
    let mut ancestor = target.as_path();
    while !ancestor.exists() {
        ancestor = ancestor.parent().ok_or("同步路径无效")?;
    }
    if !fs::canonicalize(ancestor)
        .map_err(|_| "无法解析同步路径")?
        .starts_with(root)
    {
        return Err("同步路径包含越界链接".into());
    }
    Ok(target)
}
fn atomic_write(path: &Path, bytes: Option<&[u8]>) -> Result<(), String> {
    if let Some(bytes) = bytes {
        fs::create_dir_all(path.parent().ok_or("同步目标无父目录")?)
            .map_err(|_| "无法创建同步目录")?;
        let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        let result = (|| {
            use std::io::Write;
            let mut file = fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&temp)
                .map_err(|_| "无法暂存同步文件")?;
            file.write_all(bytes)
                .and_then(|_| file.sync_all())
                .map_err(|_| "无法写入同步文件")?;
            drop(file);
            fs::rename(&temp, path).map_err(|_| "无法提交同步文件")
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result.map_err(String::from)
    } else {
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("无法移除已删除的同步记录".into()),
        }
    }
}
pub fn recover(store: &ConfigStore) -> Result<(), String> {
    let journal = store.root.join("vault/webdav-sync-journal.credential");
    if !journal.exists() {
        return Ok(());
    }
    let bytes = Zeroizing::new(secure_store::read_protected(&journal)?);
    let backup: Backup =
        serde_json::from_slice(&bytes).map_err(|_| "同步恢复日志无效，请保留备份")?;
    for relative in backup.files.keys() {
        checked_path(store, relative)?;
    }
    for (relative, bytes) in backup.files {
        atomic_write(&checked_path(store, &relative)?, bytes.as_deref())?;
    }
    fs::remove_file(journal).map_err(|_| "无法完成本地同步恢复".into())
}
pub(super) struct Prepared {
    writes: BTreeMap<String, Option<Vec<u8>>>,
}
pub(super) fn prepare(
    store: &ConfigStore,
    local: &Local,
    snapshot: &Snapshot,
    cancel: &AtomicBool,
) -> Result<Prepared, String> {
    validate(snapshot)?;
    let _guard = store.lock.lock().map_err(|_| "配置锁不可用")?;
    for (path, expected) in &local.stamps {
        if &file_hash(path)? != expected {
            return Err(
                "本地数据在同步期间发生变化；云端提交已保留，请重新预览，本地记录未覆盖".into(),
            );
        }
    }
    let root = fs::canonicalize(&store.root).map_err(|_| "无法访问配置目录")?;
    let mut writes: BTreeMap<String, Option<Vec<u8>>> = BTreeMap::new();
    let mut key_paths = BTreeMap::new();
    let mut key_records: Vec<_> = local
        .keys
        .iter()
        .filter(|key| !canonical(store, &key.private_path).starts_with(&root))
        .cloned()
        .collect();
    for (id, item) in snapshot
        .records
        .iter()
        .filter(|(_, item)| item.kind == "key")
    {
        if cancel.load(Ordering::SeqCst) {
            return Err("本次同步已取消".into());
        }
        let private = string(&item.value, "privateKey")?;
        let existing = local.key_paths.get(id).filter(|path| {
            fs::read(path).is_ok_and(|bytes| bytes == private.as_bytes())
                && local
                    .snapshot
                    .records
                    .get(id)
                    .is_some_and(|old| old.value["publicKey"] == item.value["publicKey"])
        });
        let path = if let Some(path) = existing {
            path.clone()
        } else {
            let relative = format!(
                "ssh/keys/sync-{}-{}",
                &id[4..],
                &hash(private.as_bytes())[..16]
            );
            let path = checked_path(store, &relative)?;
            let folder = tempfile::Builder::new()
                .prefix("key-validation-")
                .tempdir_in(&store.root)
                .map_err(|_| "无法暂存密钥校验")?;
            let validation = folder.path().join("key");
            fs::write(&validation, private).map_err(|_| "无法校验同步私钥")?;
            crate::key_vault::secure_file(&validation)?;
            let inspected = crate::key_vault::preview(store, Some(&validation), None)?;
            if key_id(&inspected.public_key) != key_id(string(&item.value, "publicKey")?) {
                return Err("云端私钥与公钥不匹配，未应用本地数据".into());
            }
            writes.insert(relative, Some(private.as_bytes().to_vec()));
            writes.insert(
                format!(
                    "{}.pub",
                    path.strip_prefix(&store.root)
                        .map_err(|_| "密钥路径无效")?
                        .to_string_lossy()
                ),
                Some(string(&item.value, "publicKey")?.as_bytes().to_vec()),
            );
            path
        };
        key_records.push(PublicKey {
            id: id[4..].into(),
            name: item.name.clone(),
            public_key: string(&item.value, "publicKey")?.into(),
            fingerprint: string(&item.value, "fingerprint")?.into(),
            algorithm: string(&item.value, "algorithm")?.into(),
            private_path: display_path(&path),
            source: "managed".into(),
            encrypted: item.value["encrypted"].as_bool().unwrap_or(false),
        });
        key_paths.insert(id.clone(), path);
    }
    for path in local
        .key_paths
        .values()
        .filter(|path| !key_paths.values().any(|target| target == *path))
    {
        for path in [path.clone(), path.with_extension("pub")] {
            let relative = path
                .strip_prefix(&root)
                .map_err(|_| "密钥删除路径无效")?
                .to_string_lossy()
                .into_owned();
            writes.insert(relative, None);
        }
    }
    let mut hosts = Vec::new();
    let mut identities = Vec::new();
    let local_identities = store.identities()?;
    for (id, item) in &snapshot.records {
        if item.kind == "key" {
            continue;
        }
        let private = optional_string(&item.value, "keyRef")?
            .and_then(|key| key_paths.get(&key))
            .map(|path| display_path(path))
            .or_else(|| {
                // A device-only reference is outside the sync scope. Keep its
                // existing binding when the portable hint is unchanged.
                if !item.value["keyRef"].is_null()
                    || !item.value["keyHint"].is_string()
                    || !local
                        .snapshot
                        .records
                        .get(id)
                        .is_some_and(|old| old.value["keyHint"] == item.value["keyHint"])
                {
                    return None;
                }
                let uuid = id.split_once(':')?.1;
                if item.kind == "host" {
                    local
                        .hosts
                        .iter()
                        .find(|host| host.id == uuid)
                        .and_then(|host| host.identity_file.clone())
                } else {
                    local_identities
                        .iter()
                        .find(|identity| identity.id == uuid)
                        .and_then(|identity| identity.identity_file.clone())
                }
            });
        if item.kind == "host" {
            let mut host: Host =
                serde_json::from_value(item.value["host"].clone()).map_err(|_| "主机记录无效")?;
            if !local.hosts.iter().any(|old| old.id == host.id)
                && local.snapshot.records.get(id) == Some(item)
                && item.value["systemAlias"].is_string()
            {
                continue;
            }
            host.identity_file = private;
            hosts.push(host);
        } else {
            identities.push(Identity {
                id: string(&item.value, "id")?.into(),
                name: item.name.clone(),
                username: string(&item.value, "username")?.into(),
                identity_file: private,
            });
        }
        let uuid = &id[id.find(':').unwrap() + 1..];
        for (field, suffix) in [("password", ""), ("proxyPassword", ".proxy")] {
            let relative = format!("vault/{uuid}{suffix}.credential");
            writes.insert(
                relative,
                optional_string(&item.value, field)?
                    .map(|value| secure_store::protect(value.as_bytes()))
                    .transpose()?,
            );
        }
    }
    for id in local
        .snapshot
        .records
        .keys()
        .filter(|id| !snapshot.records.contains_key(*id))
    {
        if id.starts_with("host:") || id.starts_with("identity:") {
            let uuid = id.split_once(':').unwrap().1;
            writes.insert(format!("vault/{uuid}.credential"), None);
            writes.insert(format!("vault/{uuid}.proxy.credential"), None);
        }
    }
    writes.insert(
        "connections.json".into(),
        Some(
            serde_json::to_vec_pretty(&HostDocument { version: 1, hosts })
                .map_err(|_| "无法编码主机")?,
        ),
    );
    // App host tags are now in the portable host record. Remove old local
    // overrides or they would conceal a chosen cloud version after import.
    let mut tags: BTreeMap<String, Vec<String>> = store.read_json("host-tags.json")?;
    for host in &local.hosts {
        tags.remove(&host.id);
    }
    for id in snapshot
        .records
        .keys()
        .filter_map(|id| id.strip_prefix("host:"))
    {
        tags.remove(id);
    }
    writes.insert(
        "host-tags.json".into(),
        Some(serde_json::to_vec_pretty(&tags).map_err(|_| "无法编码主机标签")?),
    );
    writes.insert(
        "identities.json".into(),
        Some(serde_json::to_vec_pretty(&identities).map_err(|_| "无法编码身份")?),
    );
    writes.insert(
        "key-references.json".into(),
        Some(serde_json::to_vec_pretty(&key_records).map_err(|_| "无法编码密钥元信息")?),
    );
    Ok(Prepared { writes })
}
pub(super) fn apply(
    store: &ConfigStore,
    local: &Local,
    mut prepared: Prepared,
    state: &SyncState,
) -> Result<(), String> {
    let _guard = store.lock.lock().map_err(|_| "配置锁不可用")?;
    for (path, expected) in &local.stamps {
        if &file_hash(path)? != expected {
            return Err(
                "本地数据在同步期间发生变化；云端提交已保留，请重新预览，本地记录未覆盖".into(),
            );
        }
    }
    let writes = &mut prepared.writes;
    let state_bytes = Zeroizing::new(serde_json::to_vec(state).map_err(|_| "无法编码同步状态")?);
    writes.insert(
        "vault/webdav-sync-state.credential".into(),
        Some(secure_store::protect(&state_bytes)?),
    );
    let mut before = BTreeMap::new();
    for relative in writes.keys() {
        let path = checked_path(store, relative)?;
        before.insert(
            relative.clone(),
            match fs::read(path) {
                Ok(bytes) => Some(bytes),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
                Err(_) => return Err("无法备份本地同步文件".into()),
            },
        );
    }
    let backup = Zeroizing::new(
        serde_json::to_vec(&Backup { files: before }).map_err(|_| "无法生成同步恢复日志")?,
    );
    let journal = store.root.join("vault/webdav-sync-journal.credential");
    secure_store::write_protected(store, journal.clone(), &backup)?;
    let result = (|| {
        for (relative, bytes) in writes.iter() {
            atomic_write(&checked_path(store, relative)?, bytes.as_deref())?;
        }
        fs::remove_file(&journal).map_err(|_| "无法完成同步事务")?;
        Ok::<(), String>(())
    })();
    if let Err(error) = result {
        if recover(store).is_err() {
            return Err(format!("{error}；自动恢复未完成，请重启应用完成本地恢复"));
        }
        return Err(format!("{error}；本地数据已恢复，云端提交保留，请重新预览"));
    }
    Ok(())
}
