// Oculta janela de console em builds release no Windows (inclusive em --sync-daily e --uninstall-cleanup).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|arg| arg == "--sync-daily") {
        let _ = dailyastra_lib::sync::run_daily_sync();
        return;
    }

    if args.iter().any(|arg| arg == "--uninstall-cleanup") {
        dailyastra_lib::cleanup::run_uninstall_cleanup();
        return;
    }

    dailyastra_lib::run();
}
