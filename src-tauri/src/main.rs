#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--ssh-proxy") {
        let result = rovide_lib::proxy::run(&args[1..]);
        if let Err(error) = &result {
            eprintln!("Rovide proxy: {error}");
        }
        std::process::exit(if result.is_ok() { 0 } else { 1 });
    }
    rovide_lib::run()
}
