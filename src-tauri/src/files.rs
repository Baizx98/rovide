use crate::{
    config::Host,
    ssh::{bounded_output, shell_quote, ssh_arguments, ssh_program},
};
use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileResult {
    pub json: String,
}

pub fn read_project(
    host: &Host,
    root: &str,
    path: &str,
    action: &str,
) -> Result<ProjectFileResult, String> {
    if !root.starts_with('/')
        || root.contains(['\0', '\r', '\n'])
        || path.contains(['\0', '\r', '\n'])
        || !["list", "read"].contains(&action)
    {
        return Err("项目路径或读取操作无效".into());
    }
    let script = r#"import json,os,sys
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
    let remote = format!(
        "python3 -c {} {} {} {}",
        shell_quote(script),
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
