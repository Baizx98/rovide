use super::*;
use crate::{
    config::{Host, Identity},
    key_vault,
};
use std::{
    fs,
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};

const PHRASE: &str = "fixture-sync-passphrase";
#[derive(Default)]
struct Remote {
    files: BTreeMap<String, Vec<u8>>,
    version: u64,
    puts: usize,
    slow_get: bool,
    ignore_conditions: bool,
    entered: bool,
}
struct Dav {
    endpoint: String,
    state: Arc<Mutex<Remote>>,
    stop: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Dav {
    fn new() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://{}/dav/", listener.local_addr().unwrap());
        let state = Arc::new(Mutex::new(Remote::default()));
        let stop = Arc::new(AtomicBool::new(false));
        let shared = state.clone();
        let done = stop.clone();
        let worker = thread::spawn(move || {
            while !done.load(Ordering::SeqCst) {
                let Ok((mut socket, _)) = listener.accept() else {
                    thread::sleep(Duration::from_millis(5));
                    continue;
                };
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut request = Vec::new();
                let header_end = loop {
                    let mut bytes = [0; 4096];
                    let count = socket.read(&mut bytes).unwrap();
                    if count == 0 {
                        break None;
                    }
                    request.extend_from_slice(&bytes[..count]);
                    if let Some(index) = request.windows(4).position(|v| v == b"\r\n\r\n") {
                        break Some(index + 4);
                    }
                };
                let Some(end) = header_end else {
                    continue;
                };
                let header = String::from_utf8_lossy(&request[..end]).to_string();
                let mut first = header.lines().next().unwrap().split_whitespace();
                let method = first.next().unwrap();
                let path = first.next().unwrap();
                assert!(
                    path.starts_with("/dav/rovide/"),
                    "all requests must use the fixed application directory"
                );
                let fields = header
                    .lines()
                    .skip(1)
                    .filter_map(|line| line.split_once(':'))
                    .map(|(k, v)| (k.to_ascii_lowercase(), v.trim().to_string()))
                    .collect::<BTreeMap<_, _>>();
                assert_eq!(
                    fields.get("authorization").map(String::as_str),
                    Some("Basic Zml4dHVyZTpmaXh0dXJlLXBhc3N3b3Jk")
                );
                let length = fields
                    .get("content-length")
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0);
                while request.len() - end < length {
                    let mut bytes = [0; 4096];
                    let count = socket.read(&mut bytes).unwrap();
                    if count == 0 {
                        break;
                    }
                    request.extend_from_slice(&bytes[..count]);
                }
                let slow = {
                    let mut remote = shared.lock().unwrap();
                    remote.entered = true;
                    remote.slow_get && method == "GET"
                };
                if slow {
                    thread::sleep(Duration::from_millis(700));
                }
                let (code, body, etag) = {
                    let mut remote = shared.lock().unwrap();
                    let etag = format!("\"{}\"", remote.version);
                    let exists = remote.files.contains_key(path);
                    let (code, body) = match method {
                        "MKCOL" => (201, Vec::new()),
                        "GET" => remote
                            .files
                            .get(path)
                            .map(|v| (200, v.clone()))
                            .unwrap_or((404, Vec::new())),
                        "DELETE" => {
                            remote.files.remove(path);
                            (204, Vec::new())
                        }
                        "PUT" => {
                            let reject = !remote.ignore_conditions
                                && ((fields.get("if-none-match").is_some_and(|v| v == "*")
                                    && exists)
                                    || fields
                                        .get("if-match")
                                        .is_some_and(|v| !exists || v != &etag));
                            if reject {
                                (412, Vec::new())
                            } else {
                                remote.files.insert(path.into(), request[end..].to_vec());
                                if path.ends_with("vault.enc") {
                                    remote.version += 1;
                                    remote.puts += 1;
                                }
                                (if exists { 204 } else { 201 }, Vec::new())
                            }
                        }
                        _ => (405, Vec::new()),
                    };
                    (code, body, format!("\"{}\"", remote.version))
                };
                let head = format!("HTTP/1.1 {code} Fixture\r\nContent-Length: {}\r\nETag: {etag}\r\nConnection: close\r\n\r\n",body.len());
                let _ = socket
                    .write_all(head.as_bytes())
                    .and_then(|_| socket.write_all(&body));
            }
        });
        Self {
            endpoint,
            state,
            stop,
            worker: Some(worker),
        }
    }
    fn bytes(&self) -> Vec<u8> {
        self.state.lock().unwrap().files["/dav/rovide/vault.enc"].clone()
    }
}
impl Drop for Dav {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let result = self.worker.take().unwrap().join();
        if !thread::panicking() {
            result.unwrap();
        }
    }
}
fn device(root: &std::path::Path, dav: &Dav) -> (ConfigStore, SyncManager) {
    let store = ConfigStore::new(root.join("app"), root.join("home"));
    fs::create_dir_all(&store.home).unwrap();
    let manager = SyncManager::default();
    manager
        .save_account(
            &store,
            dav.endpoint.clone(),
            "fixture".into(),
            Some("fixture-password".into()),
        )
        .unwrap();
    manager.set_enabled(&store, true).unwrap();
    (store, manager)
}
fn preview(manager: &SyncManager, store: &ConfigStore) -> Preview {
    manager
        .preview(store, PHRASE.into(), uuid::Uuid::new_v4().to_string())
        .unwrap()
}
fn sync(manager: &SyncManager, store: &ConfigStore) {
    let p = preview(manager, store);
    assert_eq!(p.conflicts, 0, "{}", serde_json::to_string(&p).unwrap());
    manager.commit(store, p.id, vec![]).unwrap();
}
fn host(store: &ConfigStore, path: Option<String>) -> Host {
    store
        .save(Host {
            id: String::new(),
            name: "fixture host".into(),
            target: "192.0.2.10".into(),
            username: Some("fixture".into()),
            port: Some(22),
            identity_file: path,
            identity_id: None,
            proxy_jump: None,
            jump_hosts: vec![],
            proxy_command: None,
            proxy: None,
            environment: String::new(),
            workspace: Default::default(),
            runtime_config: None,
            tags: vec!["test".into()],
            group: "Test".into(),
            source: "app".into(),
        })
        .unwrap()
}

#[test]
fn two_devices_sync_keys_credentials_conflicts_deletion_and_unlink() {
    let dav = Dav::new();
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    let (a, ma) = device(a.path(), &dav);
    let (b, mb) = device(b.path(), &dav);
    let key = key_vault::generate(&a, "fixture", "ed25519").unwrap();
    let original = fs::read(&key.private_path).unwrap();
    let identity = a
        .save_identity(Identity {
            id: String::new(),
            name: "fixture identity".into(),
            username: "fixture".into(),
            identity_file: Some(key.private_path.clone()),
        })
        .unwrap();
    secure_store::save_password(&a, &identity.id, "fixture-identity-secret").unwrap();
    let mut h = host(&a, Some(key.private_path.clone()));
    h.workspace.directory = "/data/fixture".into();
    h.workspace.route_name = "LAN".into();
    h.workspace.sftp = "off".into();
    h.workspace.routes.push(crate::config::Route {
        name: "FRP".into(),
        target: "relay.example.org".into(),
        port: 50002,
        jump_hosts: vec![],
    });
    h.identity_id = Some(identity.id.clone());
    a.save(h.clone()).unwrap();
    secure_store::save_host_passwords(
        &a,
        &h.id,
        Some("fixture-host-secret"),
        Some("fixture-proxy-secret"),
    )
    .unwrap();
    sync(&ma, &a);
    let encrypted = dav.bytes();
    for secret in [
        "PRIVATE KEY",
        "relay.example.org",
        "fixture-host-secret",
        "192.0.2.10",
        "fixture-identity-secret",
    ] {
        assert!(!String::from_utf8_lossy(&encrypted).contains(secret));
    }
    assert!(mb
        .preview(
            &b,
            "incorrect-passphrase".into(),
            uuid::Uuid::new_v4().to_string()
        )
        .is_err());
    assert!(b.read().unwrap().is_empty());
    sync(&mb, &b);
    let imported = b.read().unwrap().pop().unwrap();
    let captured = data::capture(&b, &AtomicBool::new(false)).unwrap();
    assert_eq!(
        captured
            .snapshot
            .records
            .values()
            .filter(|item| item.kind == "key")
            .count(),
        1,
        "scanned and metadata paths must identify one key"
    );
    assert_eq!(imported.id, h.id);
    assert_eq!(imported.workspace.routes[0].port, 50002);
    assert_eq!(imported.workspace.routes[0].target, "relay.example.org");
    assert_eq!(imported.workspace.directory, "/data/fixture");
    assert_eq!(imported.workspace.sftp, "off");
    assert_eq!(
        fs::read(imported.identity_file.as_ref().unwrap()).unwrap(),
        original
    );
    assert!(!imported.identity_file.as_ref().unwrap().contains("\\?\\"));
    assert_eq!(
        secure_store::password(&b, &h.id).unwrap().unwrap(),
        b"fixture-host-secret"
    );
    assert_eq!(
        secure_store::proxy_password(&b, &h.id).unwrap().unwrap(),
        b"fixture-proxy-secret"
    );
    assert_eq!(
        secure_store::password(&b, &identity.id).unwrap().unwrap(),
        b"fixture-identity-secret"
    );
    // Baseline equality across different filesystem locations and repeat syncs.
    assert!(preview(&ma, &a).changes.is_empty());
    ma.cancel(None).unwrap();
    h.target = "192.0.2.11".into();
    a.save(h.clone()).unwrap();
    sync(&ma, &a);
    let mut edited = imported.clone();
    edited.target = "192.0.2.12".into();
    b.save(edited).unwrap();
    let p = preview(&mb, &b);
    assert_eq!(p.conflicts, 1);
    let before = dav.bytes();
    assert!(mb.commit(&b, p.id, vec![]).is_err());
    assert_eq!(before, dav.bytes());
    let p = preview(&mb, &b);
    let choices = p
        .changes
        .iter()
        .filter(|v| v.conflict)
        .map(|v| Resolution {
            id: v.id.clone(),
            choice: "cloud".into(),
        })
        .collect();
    mb.commit(&b, p.id, choices).unwrap();
    assert_eq!(b.read().unwrap()[0].target, "192.0.2.11");
    // A stale cloud ETag cannot overwrite a newer device commit.
    let stale = preview(&mb, &b);
    h.target = "192.0.2.13".into();
    a.save(h.clone()).unwrap();
    sync(&ma, &a);
    let before = dav.bytes();
    assert!(mb
        .commit(&b, stale.id, vec![])
        .unwrap_err()
        .contains("另一台设备"));
    assert_eq!(before, dav.bytes());
    sync(&mb, &b);
    // A local edit after preview is rejected before any vault upload.
    let stale = preview(&ma, &a);
    h.target = "192.0.2.14".into();
    a.save(h.clone()).unwrap();
    let before = dav.bytes();
    assert!(ma
        .commit(&a, stale.id, vec![])
        .unwrap_err()
        .contains("本地数据已变化"));
    assert_eq!(before, dav.bytes());
    sync(&ma, &a);
    sync(&mb, &b);
    a.remove(&h.id).unwrap();
    sync(&ma, &a);
    sync(&mb, &b);
    assert!(b.read().unwrap().is_empty());
    assert!(fs::metadata(b.identities().unwrap()[0].identity_file.as_ref().unwrap()).is_ok());
    let before = dav.bytes();
    mb.set_enabled(&b, false).unwrap();
    assert!(!mb.status(&b).unwrap().enabled);
    assert!(mb
        .preview(&b, PHRASE.into(), uuid::Uuid::new_v4().to_string())
        .is_err());
    assert!(secure_store::webdav_settings(&b).unwrap().has_password);
    mb.forget(&b).unwrap();
    assert!(!secure_store::webdav_settings(&b).unwrap().has_password);
    assert_eq!(before, dav.bytes());
    assert_eq!(b.identities().unwrap().len(), 1);
    assert_eq!(b.key_records().unwrap().len(), 1);
    assert!(dav
        .state
        .lock()
        .unwrap()
        .files
        .keys()
        .all(|key| !key.contains(".conditional-")));
}

#[test]
fn cancellations_and_unsafe_servers_leave_the_vault_untouched() {
    let dav = Dav::new();
    let tmp = tempfile::tempdir().unwrap();
    let (store, manager) = device(tmp.path(), &dav);
    host(&store, None);
    let id = uuid::Uuid::new_v4().to_string();
    manager.cancel(Some(id.clone())).unwrap();
    assert!(manager
        .preview(&store, PHRASE.into(), id)
        .err()
        .unwrap()
        .contains("取消"));
    assert!(!manager.status(&store).unwrap().has_preview);
    dav.state.lock().unwrap().slow_get = true;
    let worker_manager = manager.clone();
    let worker_store = store.clone();
    let id = uuid::Uuid::new_v4().to_string();
    let worker_id = id.clone();
    let worker =
        thread::spawn(move || worker_manager.preview(&worker_store, PHRASE.into(), worker_id));
    let start = Instant::now();
    while !dav.state.lock().unwrap().entered {
        assert!(start.elapsed() < Duration::from_secs(10));
        thread::sleep(Duration::from_millis(20));
    }
    manager.cancel(Some(id)).unwrap();
    assert!(worker.join().unwrap().err().unwrap().contains("取消"));
    assert!(!manager.status(&store).unwrap().busy);
    assert!(!manager.status(&store).unwrap().has_preview);
    assert_eq!(dav.state.lock().unwrap().puts, 0);
    dav.state.lock().unwrap().slow_get = false;
    // Some servers accept conditional headers but ignore them; refuse these.
    let p = preview(&manager, &store);
    dav.state.lock().unwrap().ignore_conditions = true;
    assert!(manager
        .commit(&store, p.id, vec![])
        .unwrap_err()
        .contains("条件写入"));
    assert_eq!(dav.state.lock().unwrap().puts, 0);
    assert_eq!(store.read().unwrap().len(), 1);
}

#[test]
fn history_blob_is_separate_and_conditional() {
    let dav = Dav::new();
    let root = tempfile::tempdir().unwrap();
    let (store, _manager) = device(root.path(), &dav);
    let first = history_blob(&store, None, String::new()).unwrap();
    assert_eq!(first["body"], "");
    let saved = history_blob(&store, Some("RVH1.test".into()), String::new()).unwrap();
    assert!(history_blob(&store, Some("RVH1.retry".into()), String::new()).is_err());
    assert_eq!(history_blob(&store, None, String::new()).unwrap(), saved);
}
