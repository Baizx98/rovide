mod crypto;
mod data;
#[cfg(all(test, windows))]
mod integration_tests;
mod transport;
use crate::{config::ConfigStore, secure_store};
pub use data::recover;
use data::{Item, Local, Snapshot, SyncState};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};
pub use transport::{directory, normalized_base};
use zeroize::Zeroizing;

#[derive(Default, Clone)]
pub struct SyncManager {
    inner: Arc<Inner>,
}
#[derive(Default)]
struct Inner {
    busy: AtomicBool,
    cancel: AtomicBool,
    committing: AtomicBool,
    control: Mutex<()>,
    phase: Mutex<String>,
    error: Mutex<Option<String>>,
    plan: Mutex<Option<Plan>>,
    cancelled_ids: Mutex<BTreeSet<String>>,
    active_id: Mutex<Option<String>>,
}
struct Operation(Arc<Inner>);
impl Drop for Operation {
    fn drop(&mut self) {
        *self.0.active_id.lock().unwrap() = None;
        self.0.committing.store(false, Ordering::SeqCst);
        self.0.busy.store(false, Ordering::SeqCst);
    }
}
struct Plan {
    id: String,
    account: String,
    phrase: Zeroizing<String>,
    local: Local,
    remote: Snapshot,
    etag: Option<String>,
    state: SyncState,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub enabled: bool,
    pub directory: String,
    pub busy: bool,
    pub committing: bool,
    pub phase: String,
    pub error: Option<String>,
    pub last_sync: Option<u64>,
    pub has_preview: bool,
    pub request_id: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub action: String,
    pub conflict: bool,
    pub local: Option<Summary>,
    pub cloud: Option<Summary>,
    pub fields: Vec<String>,
}
#[derive(Serialize)]
pub struct Summary {
    pub name: String,
    pub detail: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub id: String,
    pub changes: Vec<Change>,
    pub conflicts: usize,
    pub hosts: usize,
    pub keys: usize,
    pub identities: usize,
    pub warnings: Vec<String>,
    pub cloud_exists: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Resolution {
    pub id: String,
    pub choice: String,
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn account_id(account: &secure_store::WebDavAccount) -> Result<String, String> {
    Ok(data::hash(
        format!(
            "{}\0{}",
            normalized_base(&account.endpoint)?,
            account.username
        )
        .as_bytes(),
    ))
}
fn state_for(store: &ConfigStore, account: &str) -> Result<SyncState, String> {
    let state = data::read_state(store)?;
    Ok(if state.account == account {
        state
    } else {
        SyncState {
            account: account.into(),
            ..Default::default()
        }
    })
}
fn summary(item: &Item) -> Summary {
    let detail = match item.kind.as_str() {
        "host" => item.value["host"]["target"]
            .as_str()
            .unwrap_or("—")
            .to_string(),
        "key" => item.value["fingerprint"]
            .as_str()
            .unwrap_or("—")
            .to_string(),
        _ => item.value["username"].as_str().unwrap_or("—").to_string(),
    };
    Summary {
        name: item.name.clone(),
        detail,
    }
}
// Three-way record merge. A remote tombstone is a conflict for a previously
// unseen local record, so an old device cannot silently resurrect deletions.
fn selection<'a>(
    id: &str,
    local: &'a Snapshot,
    remote: &'a Snapshot,
    base: &SyncState,
) -> Result<Option<&'a Item>, ()> {
    let left = local.records.get(id);
    let right = remote.records.get(id);
    let l = data::item_hash(left);
    let r = data::item_hash(right);
    let b = base.hashes.get(id);
    if l == r {
        return Ok(left);
    }
    if b.is_none() && remote.deleted.contains(id) && left.is_some() {
        return Err(());
    }
    if l.as_ref() == b {
        return Ok(right);
    }
    if r.as_ref() == b {
        return Ok(left);
    }
    Err(())
}
fn ids(plan: &Plan) -> BTreeSet<String> {
    plan.local
        .snapshot
        .records
        .keys()
        .chain(plan.remote.records.keys())
        .chain(plan.state.hashes.keys())
        .chain(plan.remote.deleted.iter())
        .cloned()
        .collect()
}
fn proposed(plan: &Plan, resolutions: &BTreeMap<String, String>) -> Result<Snapshot, String> {
    let mut result = Snapshot {
        version: 1,
        revision: uuid::Uuid::new_v4().to_string(),
        records: BTreeMap::new(),
        deleted: plan.remote.deleted.clone(),
    };
    for id in ids(plan) {
        let selected = match selection(&id, &plan.local.snapshot, &plan.remote, &plan.state) {
            Ok(value) => value,
            Err(()) => match resolutions.get(&id).map(String::as_str) {
                Some("local") => plan.local.snapshot.records.get(&id),
                Some("cloud") => plan.remote.records.get(&id),
                _ => return Err("请为每个冲突选择本地或云端版本".into()),
            },
        };
        if let Some(item) = selected {
            result.records.insert(id.clone(), item.clone());
            result.deleted.remove(&id);
        } else if plan.state.hashes.contains_key(&id)
            || plan.remote.records.contains_key(&id)
            || plan.remote.deleted.contains(&id)
        {
            result.deleted.insert(id);
        }
    }
    data::normalize_names(&mut result);
    data::validate(&result)?;
    Ok(result)
}
impl SyncManager {
    fn phase(&self, value: &str) {
        *self.inner.phase.lock().unwrap() = value.into();
    }
    fn run<T>(&self, action: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        if self
            .inner
            .busy
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("已有同步操作正在进行".into());
        }
        let _operation = Operation(self.inner.clone());
        self.inner.cancel.store(false, Ordering::SeqCst);
        *self.inner.error.lock().unwrap() = None;
        let result = action();
        if let Err(error) = &result {
            *self.inner.error.lock().unwrap() = Some(error.clone());
            self.phase(if self.inner.cancel.load(Ordering::SeqCst) {
                "cancelled"
            } else {
                "error"
            });
        }
        result
    }
    fn check_cancel(&self) -> Result<(), String> {
        if self.inner.cancel.load(Ordering::SeqCst) {
            Err("本次同步已取消".into())
        } else {
            Ok(())
        }
    }
    pub fn status(&self, store: &ConfigStore) -> Result<SyncStatus, String> {
        let account = secure_store::webdav_account(store)?;
        let (directory, state) = if account.endpoint.is_empty() {
            (String::new(), SyncState::default())
        } else {
            (
                directory(&account.endpoint)?,
                state_for(store, &account_id(&account)?)?,
            )
        };
        let preview_id = self
            .inner
            .plan
            .lock()
            .unwrap()
            .as_ref()
            .map(|plan| plan.id.clone());
        let active_id = self.inner.active_id.lock().unwrap().clone();
        Ok(SyncStatus {
            enabled: state.enabled,
            directory,
            busy: self.inner.busy.load(Ordering::SeqCst),
            committing: self.inner.committing.load(Ordering::SeqCst),
            phase: self.inner.phase.lock().unwrap().clone(),
            error: self.inner.error.lock().unwrap().clone(),
            last_sync: state.last_sync,
            has_preview: preview_id.is_some(),
            request_id: active_id.or(preview_id),
        })
    }
    pub fn cancel(&self, id: Option<String>) -> Result<(), String> {
        let _control = self.inner.control.lock().map_err(|_| "同步控制锁不可用")?;
        if self.inner.committing.load(Ordering::SeqCst) {
            return Err("已经进入原子提交阶段，请等待完成后再停用同步".into());
        }
        if let Some(id) = &id {
            uuid::Uuid::parse_str(id).map_err(|_| "同步任务 ID 无效")?;
            let mut cancelled = self.inner.cancelled_ids.lock().unwrap();
            if cancelled.len() >= 128 {
                cancelled.clear();
            }
            cancelled.insert(id.clone());
            let active = self.inner.active_id.lock().unwrap();
            let plan = self.inner.plan.lock().unwrap();
            if active.as_ref() != Some(id) && plan.as_ref().map(|plan| &plan.id) != Some(id) {
                return Ok(());
            }
        }
        self.inner.cancel.store(true, Ordering::SeqCst);
        self.inner.plan.lock().unwrap().take();
        if !self.inner.busy.load(Ordering::SeqCst) {
            *self.inner.error.lock().unwrap() = None;
            self.phase("cancelled");
        }
        Ok(())
    }
    pub fn set_enabled(&self, store: &ConfigStore, enabled: bool) -> Result<(), String> {
        let _control = self.inner.control.lock().map_err(|_| "同步控制锁不可用")?;
        if self.inner.committing.load(Ordering::SeqCst) {
            return Err("正在提交，请等待完成后再停用".into());
        }
        if enabled && self.inner.busy.load(Ordering::SeqCst) {
            return Err("请等待当前同步结束".into());
        }
        let account = secure_store::webdav_account(store)?;
        if account.endpoint.is_empty() || account.password.is_empty() {
            return Err("请先保存 WebDAV 账号".into());
        }
        let mut state = state_for(store, &account_id(&account)?)?;
        state.enabled = enabled;
        if !enabled {
            self.inner.cancel.store(true, Ordering::SeqCst);
            self.inner.plan.lock().unwrap().take();
        }
        let _lock = store.lock.lock().map_err(|_| "本地配置锁不可用")?;
        data::write_state(store, &state)?;
        if !self.inner.busy.load(Ordering::SeqCst) {
            *self.inner.error.lock().unwrap() = None;
            self.phase("idle");
        }
        Ok(())
    }
    pub fn save_account(
        &self,
        store: &ConfigStore,
        endpoint: String,
        username: String,
        password: Option<String>,
    ) -> Result<(), String> {
        self.run(|| {
            let endpoint = normalized_base(&endpoint)?;
            let old = secure_store::webdav_account(store)?;
            let same = !old.endpoint.is_empty()
                && normalized_base(&old.endpoint)? == endpoint
                && old.username == username;
            let password = password.filter(|value| !value.is_empty()).or_else(|| {
                if same {
                    Some(old.password)
                } else {
                    None
                }
            });
            secure_store::save_webdav_settings(
                store,
                endpoint.clone(),
                username.clone(),
                password,
            )?;
            self.inner.plan.lock().unwrap().take();
            if !same {
                let _lock = store.lock.lock().map_err(|_| "本地配置锁不可用")?;
                data::write_state(
                    store,
                    &SyncState {
                        account: data::hash(format!("{endpoint}\0{username}").as_bytes()),
                        ..Default::default()
                    },
                )?;
            }
            self.phase("idle");
            Ok(())
        })
    }
    pub fn forget(&self, store: &ConfigStore) -> Result<(), String> {
        self.run(|| {
            self.inner.plan.lock().unwrap().take();
            let _lock = store.lock.lock().map_err(|_| "本地配置锁不可用")?;
            secure_store::forget_webdav(store)?;
            data::write_state(store, &SyncState::default())?;
            self.phase("idle");
            Ok(())
        })
    }
    pub fn preview(
        &self,
        store: &ConfigStore,
        phrase: String,
        request_id: String,
    ) -> Result<Preview, String> {
        let phrase = Zeroizing::new(phrase);
        self.run(|| {
            uuid::Uuid::parse_str(&request_id).map_err(|_|"同步任务 ID 无效")?;
            *self.inner.active_id.lock().unwrap()=Some(request_id.clone());
            if self.inner.cancelled_ids.lock().unwrap().remove(&request_id) {
                self.inner.cancel.store(true,Ordering::SeqCst);
                return Err("本次同步已取消".into());
            }
            self.inner.plan.lock().unwrap().take();
            if phrase.chars().count()<12 || phrase.len()>1024 {return Err("同步加密口令需至少 12 个字符，最多 1024 字节".into());}
            crate::key_vault::secure_dir(store)?;
            {let _lock=store.lock.lock().map_err(|_|"配置锁不可用")?;data::recover(store)?;}
            let account=secure_store::webdav_account(store)?;
            let account_hash=account_id(&account)?;
            let state=state_for(store,&account_hash)?;
            if !state.enabled {return Err("请先启用云同步".into());}
            self.phase("reading_local");
            let local=data::capture(store,&self.inner.cancel)?;
            self.check_cancel()?;
            self.phase("downloading");
            let client=transport::Client {store,account:&account,cancel:&self.inner.cancel};
            let response=client.request("GET",&format!("{}vault.enc",directory(&account.endpoint)?),None,&[],true)?;
            let cloud_exists=response.code==200;
            let remote=match response.code {
                404 if state.revision.is_some()=>return Err("云端资料库已丢失，请检查账号或恢复云端文件。未修改本地数据。".into()),
                404=>Snapshot {version:1,..Default::default()},
                200=>{
                    transport::write_validator(&account.endpoint,response.etag.as_deref())?;
                    self.phase("decrypting");
                    let bytes=crypto::open(&response.body,&phrase)?;
                    let value: Snapshot=serde_json::from_slice(&bytes).map_err(|_|"云端快照结构无效")?;
                    uuid::Uuid::parse_str(&value.revision).map_err(|_|"云端快照版本标识无效")?;
                    data::validate(&value)?;
                    value
                },
                code=>return Err(format!("无法读取云端快照（HTTP {code}）")),
            };
            self.check_cancel()?;
            let plan=Plan {id:request_id,account:account_hash,phrase,local,remote,etag:response.etag,state};
            let mut changes=Vec::new();
            for id in ids(&plan) {
                let left=plan.local.snapshot.records.get(&id);
                let right=plan.remote.records.get(&id);
                if data::item_hash(left)==data::item_hash(right) {continue;}
                let item=left.or(right);
                let conflict=selection(&id,&plan.local.snapshot,&plan.remote,&plan.state).is_err();
                let action=if conflict {"conflict"} else {
                    match selection(&id,&plan.local.snapshot,&plan.remote,&plan.state).unwrap() {
                        None=>"delete",
                        Some(selected) if Some(selected)==left=>"upload",
                        _=>"download",
                    }
                };
                let fields=if let (Some(left),Some(right))=(left,right) {
                    let keys=left.value.as_object().into_iter().flat_map(|v|v.keys()).chain(right.value.as_object().into_iter().flat_map(|v|v.keys())).cloned().collect::<BTreeSet<_>>();
                    keys.into_iter().filter(|key|left.value.get(key)!=right.value.get(key)).collect()
                } else {vec![]};
                changes.push(Change {id,kind:item.map(|item|item.kind.clone()).unwrap_or_else(||"host".into()),name:item.map(|item|item.name.clone()).unwrap_or_default(),action:action.into(),conflict,local:left.map(summary),cloud:right.map(summary),fields});
            }
            let mut warnings=vec!["同步内容包含应用 Host、SSH Config 的可移植主机副本、身份和 Rovide 托管私钥及已保存凭据；系统 .ssh 私钥需先导入密钥库。".into()];
            for item in plan.local.snapshot.records.values().chain(plan.remote.records.values()) {
                if item.kind!="key" && item.value["keyHint"].is_string() && !item.value["keyRef"].is_string() {
                    let warning=format!("{} 的密钥尚未托管，其他设备需要重新绑定密钥。",item.name);
                    if !warnings.contains(&warning){warnings.push(warning);}
                }
                if item.kind=="host" && (item.value["host"]["proxyCommand"].is_string() || item.value["host"]["proxyJump"].is_string()) {
                    let warning=format!("{} 含 SSH Config 代理或跳板设置，其他设备需确认对应命令或别名可用。",item.name);
                    if !warnings.contains(&warning){warnings.push(warning);}
                }
            }
            let merged_kinds=plan.local.snapshot.records.iter().chain(plan.remote.records.iter()).collect::<BTreeMap<_,_>>();
            let mut names=BTreeSet::new();
            if merged_kinds.values().filter(|item|item.kind=="host").any(|item|!names.insert(&item.name)) {
                warnings.push("存在同名但 ID 不同的主机；合并时会为重复名称追加记录 ID 尾缀。".into());
            }
            let preview=Preview {id:plan.id.clone(),conflicts:changes.iter().filter(|change|change.conflict).count(),hosts:merged_kinds.values().filter(|item|item.kind=="host").count(),keys:merged_kinds.values().filter(|item|item.kind=="key").count(),identities:merged_kinds.values().filter(|item|item.kind=="identity").count(),changes,warnings,cloud_exists};
            {
                let _control=self.inner.control.lock().map_err(|_|"同步控制锁不可用")?;
                self.check_cancel()?;
                *self.inner.plan.lock().unwrap()=Some(plan);
                self.phase("review");
            }
            Ok(preview)
        })
    }
    pub fn commit(
        &self,
        store: &ConfigStore,
        id: String,
        choices: Vec<Resolution>,
    ) -> Result<(), String> {
        self.run(|| {
            let plan = self
                .inner
                .plan
                .lock()
                .unwrap()
                .take()
                .ok_or("预览已取消或过期，请重新预览")?;
            *self.inner.active_id.lock().unwrap() = Some(id.clone());
            if self.inner.cancelled_ids.lock().unwrap().remove(&id) {
                self.inner.cancel.store(true, Ordering::SeqCst);
                return Err("本次同步已取消".into());
            }
            if plan.id != id {
                return Err("同步预览已过期".into());
            }
            let account = secure_store::webdav_account(store)?;
            if account_id(&account)? != plan.account || !state_for(store, &plan.account)?.enabled {
                return Err("同步账号或启用状态已变化，请重新预览".into());
            }
            let resolutions = choices
                .into_iter()
                .map(|choice| {
                    if !["local", "cloud"].contains(&choice.choice.as_str()) {
                        return Err("冲突选择无效".to_string());
                    }
                    Ok((choice.id, choice.choice))
                })
                .collect::<Result<BTreeMap<_, _>, _>>()?;
            let snapshot = proposed(&plan, &resolutions)?;
            let fresh = data::capture(store, &self.inner.cancel)?;
            if data::hash(&serde_json::to_vec(&fresh.snapshot.records).unwrap())
                != data::hash(&serde_json::to_vec(&plan.local.snapshot.records).unwrap())
            {
                return Err("预览后本地数据已变化，请重新预览".into());
            }
            self.check_cancel()?;
            self.phase("encrypting");
            let bytes =
                Zeroizing::new(serde_json::to_vec(&snapshot).map_err(|_| "无法编码同步快照")?);
            if bytes.len() > 16 * 1024 * 1024 {
                return Err("同步数据超过 16 MiB，请减少托管密钥数量".into());
            }
            let encrypted = crypto::seal(&bytes, &plan.phrase)?;
            self.phase("validating_local");
            let prepared = data::prepare(store, &fresh, &snapshot, &self.inner.cancel)?;
            self.check_cancel()?;
            let client = transport::Client {
                store,
                account: &account,
                cancel: &self.inner.cancel,
            };
            let directory = directory(&account.endpoint)?;
            self.phase("checking_server");
            let collection = client.request("MKCOL", &directory, None, &[], true)?;
            if ![201, 405].contains(&collection.code) {
                return Err(format!("无法创建固定同步目录（HTTP {}）", collection.code));
            }
            // Probe only our own random resource. Refuse servers that ignore
            // conditional writes before touching the user's encrypted snapshot.
            let probe = format!("{directory}.conditional-{}", uuid::Uuid::new_v4());
            let probe_result = (|| {
                let created = client.request(
                    "PUT",
                    &probe,
                    Some(b"rovide conditional-write check"),
                    &[("If-None-Match", "*")],
                    true,
                )?;
                if ![201, 204].contains(&created.code) {
                    return Err("服务不允许创建同步文件".to_string());
                }
                let invalid = match plan.etag.as_deref() {
                    _ if plan.remote.revision.is_empty() => ("If-None-Match", "*"),
                    Some(tag) if !tag.starts_with('"') => ("If-Match", "rovide-invalid-revision"),
                    _ => ("If-Match", "\"rovide-invalid-revision\""),
                };
                let rejected =
                    client.request("PUT", &probe, Some(b"conditional check"), &[invalid], true)?;
                if rejected.code != 412 {
                    return Err("服务未正确支持条件写入，已停止同步以避免覆盖其他设备".into());
                }
                Ok(())
            })();
            let cleanup = client.request("DELETE", &probe, None, &[], false);
            probe_result?;
            if !cleanup.is_ok_and(|response| [200, 204, 404].contains(&response.code)) {
                return Err("服务无法清理能力验证临时文件，请检查目录删除权限".into());
            }
            self.check_cancel()?;
            let headers = if plan.remote.revision.is_empty() {
                vec![
                    ("If-None-Match", "*"),
                    ("Content-Type", "application/octet-stream"),
                ]
            } else {
                vec![
                    (
                        "If-Match",
                        transport::write_validator(&account.endpoint, plan.etag.as_deref())?,
                    ),
                    ("Content-Type", "application/octet-stream"),
                ]
            };
            {
                let _control = self.inner.control.lock().map_err(|_| "同步控制锁不可用")?;
                self.check_cancel()?;
                if !state_for(store, &plan.account)?.enabled {
                    return Err("云同步已停用".into());
                }
                self.inner.committing.store(true, Ordering::SeqCst);
                self.phase("committing");
            }
            let uploaded = client.request(
                "PUT",
                &format!("{directory}vault.enc"),
                Some(&encrypted),
                &headers,
                false,
            )?;
            if uploaded.code == 412 {
                return Err("另一台设备已经修改云端数据，请重新预览并处理冲突".into());
            }
            if ![201, 204].contains(&uploaded.code) {
                return Err(format!(
                    "云端提交失败（HTTP {}），本地数据未覆盖",
                    uploaded.code
                ));
            }
            let confirmed =
                client.request("GET", &format!("{directory}vault.enc"), None, &[], false)?;
            if confirmed.code != 200 {
                return Err("云端提交结果无法确认，请重新预览；本地数据未覆盖".into());
            }
            let confirmed: Snapshot =
                serde_json::from_slice(&crypto::open(&confirmed.body, &plan.phrase)?)
                    .map_err(|_| "云端提交校验失败")?;
            if confirmed.revision != snapshot.revision {
                return Err("云端已出现后续版本，请重新预览；本地数据未覆盖".into());
            }
            self.phase("applying");
            let mut suppressed_system = plan.state.suppressed_system;
            suppressed_system.retain(|id, _| snapshot.deleted.contains(id));
            for id in &snapshot.deleted {
                if let Some(item) = fresh.system_items.get(id) {
                    let mut item = item.clone();
                    if item.value["keyRef"]
                        .as_str()
                        .is_some_and(|key| !snapshot.records.contains_key(key))
                    {
                        item.value["keyRef"] = serde_json::Value::Null;
                    }
                    suppressed_system.insert(id.clone(), data::item_hash(Some(&item)).unwrap());
                }
            }
            let state = SyncState {
                enabled: true,
                account: plan.account,
                hashes: snapshot
                    .records
                    .iter()
                    .map(|(id, item)| (id.clone(), data::item_hash(Some(item)).unwrap()))
                    .collect(),
                last_sync: Some(now()),
                revision: Some(snapshot.revision.clone()),
                system_aliases: snapshot
                    .records
                    .iter()
                    .filter_map(|(id, item)| {
                        item.value["systemAlias"].as_str().map(|alias| {
                            (
                                id.strip_prefix("host:").unwrap_or(id).to_string(),
                                alias.to_string(),
                            )
                        })
                    })
                    .collect(),
                suppressed_system,
            };
            data::apply(store, &fresh, prepared, &state)?;
            self.phase("complete");
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn item(name: &str) -> Item {
        Item {
            kind: "host".into(),
            name: name.into(),
            value: json!({"test":name}),
        }
    }
    fn snapshot(value: Option<Item>) -> Snapshot {
        Snapshot {
            version: 1,
            records: value
                .map(|value| BTreeMap::from([("id".into(), value)]))
                .unwrap_or_default(),
            ..Default::default()
        }
    }
    #[test]
    fn merge_covers_first_sync_edits_deletes_and_offline_resurrection() {
        let old = item("old");
        let local = item("local");
        let cloud = item("cloud");
        let base = SyncState {
            hashes: BTreeMap::from([("id".into(), data::item_hash(Some(&old)).unwrap())]),
            ..Default::default()
        };
        assert_eq!(
            selection(
                "id",
                &snapshot(Some(local.clone())),
                &snapshot(Some(old.clone())),
                &base
            )
            .unwrap()
            .unwrap()
            .name,
            "local"
        );
        assert_eq!(
            selection(
                "id",
                &snapshot(Some(old.clone())),
                &snapshot(Some(cloud.clone())),
                &base
            )
            .unwrap()
            .unwrap()
            .name,
            "cloud"
        );
        assert!(selection(
            "id",
            &snapshot(Some(local.clone())),
            &snapshot(Some(cloud)),
            &base
        )
        .is_err());
        assert!(
            selection("id", &snapshot(None), &snapshot(Some(old)), &base)
                .unwrap()
                .is_none()
        );
        let remote = Snapshot {
            deleted: BTreeSet::from(["id".into()]),
            ..snapshot(None)
        };
        assert!(selection("id", &snapshot(Some(local)), &remote, &SyncState::default()).is_err());
    }
}

// The application encrypts history separately from the SSH vault.
pub fn history_blob(
    store: &ConfigStore,
    payload: Option<String>,
    revision: String,
) -> Result<serde_json::Value, String> {
    let account = secure_store::webdav_account(store)?;
    if !state_for(store, &account_id(&account)?)?.enabled {
        return Err("请先在资料同步设置 WebDAV".into());
    }
    let cancel = AtomicBool::new(false);
    let client = transport::Client {
        store,
        account: &account,
        cancel: &cancel,
    };
    let dir = directory(&account.endpoint)?;
    let path = format!("{dir}history-v1.enc");
    if let Some(body) = payload.as_deref() {
        if !body.starts_with("RVH1.") || body.len() > 1_048_576 {
            return Err("历史快照无效".into());
        }
        let condition = if revision.is_empty() {
            ("If-None-Match", "*")
        } else {
            (
                "If-Match",
                transport::write_validator(&account.endpoint, Some(&revision))?,
            )
        };
        let response = client.request("PUT", &path, Some(body.as_bytes()), &[condition], false)?;
        if !(200..300).contains(&response.code) {
            return Err(format!("无法合并历史，请重试 (HTTP {})", response.code));
        }
    }
    let read = client.request("GET", &path, None, &[], false)?;
    if read.code == 404 && payload.is_none() {
        return Ok(serde_json::json!({"body":"","revision":""}));
    }
    if read.code != 200 || read.body.len() > 1_048_576 || read.body.is_empty() {
        return Err(format!("读取命令历史失败 (HTTP {})", read.code));
    }
    let text = String::from_utf8(read.body).map_err(|_| "快照编码错误")?;
    if payload.as_ref().is_some_and(|v| v != &text) {
        return Err("云端副本已变化，请重试".into());
    }
    let tag = transport::write_validator(&account.endpoint, read.etag.as_deref())?;
    Ok(serde_json::json!({"body":text,"revision":tag}))
}
