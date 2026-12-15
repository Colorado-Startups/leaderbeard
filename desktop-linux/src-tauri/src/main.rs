#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(output) = leaderbeard_desktop_lib::handle_cli_args(std::env::args().skip(1)) {
        println!("{output}");
        return;
    }
    leaderbeard_desktop_lib::run();
}
