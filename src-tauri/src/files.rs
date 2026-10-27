use crate::{
    config::Host,
    ssh::{bounded_output, shell_quote, ssh_arguments, ssh_program},
};
use serde::Serialize;
use std::{fs, path::Path, process::Command};
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileResult {
    pub json: String,
}
const SCRIPT: &str = r#"import json,os,sys
root=os.path.realpath(sys.argv[1]); target=os.path.realpath(os.path.join(root,sys.argv[2])); action=sys.argv[3]
if os.path.commonpath([root,target])!=root: raise ValueError('Path is outside project')
if action=='list':
 entries=[]
 with os.scandir(target) as scan:
  for item in scan:
   if len(entries)>=2000: raise ValueError('Directory contains more than 2000 entries')
   entries.append({'name':item.name,'path':os.path.relpath(item.path,root),'directory':item.is_dir(follow_symlinks=True)})
 print(json.dumps({'entries':sorted(entries,key=lambda e:(not e['directory'],e['name'].lower()))},ensure_ascii=False))
else:
 with open(target,'rb') as f: content=f.read(524289)
 if len(content)>524288: raise ValueError('Preview is limited to 512 KiB')
 if b'\x00' in content: raise ValueError('Binary file cannot be previewed')
 print(json.dumps({'content':content.decode('utf-8'),'path':os.path.relpath(target,root)},ensure_ascii=False))
"#;
fn validate(root: &str, path: &str, action: &str) -> Result<(), String> {
    if root.contains(['\0', '\r', '\n'])
        || path.contains(['\0', '\r', '\n'])
        || !["list", "read"].contains(&action)
    {
        Err("项目路径或读取操作无效".into())
    } else {
        Ok(())
    }
}
pub fn read_project(
    host: &Host,
    root: &str,
    path: &str,
    action: &str,
) -> Result<ProjectFileResult, String> {
    validate(root, path, action)?;
    if !root.starts_with('/') {
        return Err("项目目录必须为 Linux 绝对路径".into());
    }
    let remote = format!(
        "python3 -c {} {} {} {}",
        shell_quote(SCRIPT),
        shell_quote(root),
        shell_quote(path),
        shell_quote(action)
    );
    let mut cmd = Command::new(ssh_program());
    cmd.args(ssh_arguments(host)?)
        .args(["-T", "-o", "BatchMode=yes"])
        .arg(&host.target)
        .arg(remote);
    bounded_output(cmd).map(|json| ProjectFileResult { json })
}
pub fn read_wsl(
    distribution: &str,
    root: &str,
    path: &str,
    action: &str,
) -> Result<ProjectFileResult, String> {
    validate(root, path, action)?;
    if !root.starts_with('/') {
        return Err("WSL 项目目录必须为 Linux 绝对路径".into());
    }
    crate::environment::validate_distribution(distribution)?;
    let mut cmd = Command::new(crate::environment::wsl_program());
    cmd.args([
        "--distribution",
        distribution,
        "--exec",
        "python3",
        "-c",
        SCRIPT,
        root,
        path,
        action,
    ]);
    bounded_output(cmd).map(|json| ProjectFileResult { json })
}
pub fn read_local(root: &str, path: &str, action: &str) -> Result<ProjectFileResult, String> {
    validate(root, path, action)?;
    if !Path::new(root).is_absolute() {
        return Err("本地项目目录必须为绝对路径".into());
    }
    let root = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    let target = root.join(path).canonicalize().map_err(|e| e.to_string())?;
    if !target.starts_with(&root) {
        return Err("不能读取项目目录之外的文件".into());
    }
    let value = if action == "list" {
        let mut entries = vec![];
        for item in fs::read_dir(&target).map_err(|e| e.to_string())? {
            let item = item.map_err(|e| e.to_string())?;
            if entries.len() >= 2000 {
                return Err("目录条目超过 2000 个".into());
            }
            entries.push(serde_json::json!({"name":item.file_name().to_string_lossy(),"path":item.path().strip_prefix(&root).map_err(|e|e.to_string())?.to_string_lossy().replace('\\',"/"),"directory":item.path().is_dir()}));
        }
        entries.sort_by(|a, b| {
            b["directory"]
                .as_bool()
                .cmp(&a["directory"].as_bool())
                .then_with(|| {
                    a["name"]
                        .as_str()
                        .unwrap_or("")
                        .to_lowercase()
                        .cmp(&b["name"].as_str().unwrap_or("").to_lowercase())
                })
        });
        serde_json::json!({"entries":entries})
    } else {
        use std::io::Read;
        let mut bytes = vec![];
        fs::File::open(&target)
            .map_err(|e| e.to_string())?
            .take(524289)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 524288 {
            return Err("文件预览限制为 512 KiB".into());
        }
        if bytes.contains(&0) {
            return Err("不支持预览二进制文件".into());
        }
        let content = String::from_utf8(bytes).map_err(|_| "文件不是 UTF-8 文本")?;
        serde_json::json!({"content":content,"path":path})
    };
    Ok(ProjectFileResult {
        json: value.to_string(),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_preview_stays_inside_root() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        fs::create_dir(&root).unwrap();
        fs::write(root.join("hello.txt"), "中文 preview").unwrap();
        fs::write(dir.path().join("outside"), "private").unwrap();
        let r = root.to_str().unwrap();
        assert!(read_local(r, "hello.txt", "read")
            .unwrap()
            .json
            .contains("中文"));
        assert!(read_local(r, "../outside", "read").is_err());
        assert!(read_local(r, "", "list")
            .unwrap()
            .json
            .contains("hello.txt"));
    }
}
