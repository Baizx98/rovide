#![cfg(all(feature = "desktop", target_os = "windows"))]
use std::{
    fs,
    io::{Read, Write},
    net::TcpListener,
    path::PathBuf,
    thread,
    time::Duration,
};
use tauri_plugin_updater::UpdaterExt;

// Test the actual updater with a loopback-only feed. Never run the installer.
#[test]
#[ignore = "Requires signed release directory in ROVIDE_RELEASE_DIR"]
fn verify_update_feed() {
    let dir = PathBuf::from(std::env::var("ROVIDE_RELEASE_DIR").unwrap());
    let manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.join("latest.json")).unwrap()).unwrap();
    let url = manifest["platforms"]["windows-x86_64"]["url"]
        .as_str()
        .unwrap();
    let bytes = fs::read(dir.join(url.rsplit('/').next().unwrap())).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mut feed = manifest.clone();
    feed["platforms"]["windows-x86_64"]["url"] = serde_json::json!(format!("{base}/installer.exe"));
    let json = serde_json::to_vec(&feed).unwrap();
    let size = bytes.len();
    let server = thread::spawn(move || {
        let mut attempts = 0;
        for incoming in listener.incoming() {
            let mut stream = incoming.unwrap();
            let mut buf = [0; 4096];
            let n = stream.read(&mut buf).unwrap();
            let mut data = if buf[..n].starts_with(b"GET /latest.json ") {
                json.clone()
            } else {
                attempts += 1;
                bytes.clone()
            };
            if attempts == 2 {
                data[size / 2] ^= 1;
            }
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                data.len()
            )
            .unwrap();
            stream.write_all(&data).unwrap();
            if attempts == 2 {
                break;
            }
        }
    });
    assert_eq!(manifest["version"], env!("CARGO_PKG_VERSION"));
    for previous in [false, true] {
        let mut context = tauri::generate_context!();
        if previous {
            context.package_info_mut().version = "3.1.0".parse().unwrap();
        }
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap();
        tauri::async_runtime::block_on(async {
            let build = || {
                app.updater_builder()
                    .no_proxy()
                    .timeout(Duration::from_secs(12))
                    .endpoints(vec![format!("{base}/latest.json").parse().unwrap()])
                    .unwrap()
            };
            let result = build().build().unwrap().check().await.unwrap();
            if !previous {
                assert!(result.is_none());
                return;
            }
            let candidate = result.unwrap();
            assert_eq!(
                candidate.download(|_, _| {}, || {}).await.unwrap().len(),
                size
            );
            assert!(candidate.download(|_, _| {}, || {}).await.is_err());
        });
    }
    server.join().unwrap();
}
