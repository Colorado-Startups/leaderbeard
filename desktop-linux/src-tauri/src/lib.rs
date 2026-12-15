// SPDX-License-Identifier: Apache-2.0
// Thin Tauri 2.13 OS bridge: keyring, save dialog, loopback PKCE, HTTPS proxy, and 0600 config merge.

mod config_merge;
mod pkce;
mod proxy;

use config_merge::{merge_and_install_config, validate_identifier, MergeConfigOutcome, MergeConfigRequest};
use pkce::{start_pkce, take_pending, wait_for_callback, PkceCallbackResult, PkceChallenge, PkceState};
use proxy::{execute_proxy_request, ProxyRequest, ProxyResponse};
use std::path::Path;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

const KEYRING_SERVICE: &str = "org.coloradostartups.leaderbeard";

pub fn handle_cli_args<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for arg in args {
        match arg.as_ref() {
            "-V" | "--version" => {
                return Some(format!(
                    "{} {}",
                    env!("CARGO_PKG_NAME"),
                    env!("CARGO_PKG_VERSION")
                ));
            }
            "-h" | "--help" => {
                return Some(format!(
                    "{} {}\n\nUsage: {} [OPTIONS]\n\nOptions:\n  -h, --help     Print help\n  -V, --version  Print version",
                    env!("CARGO_PKG_NAME"),
                    env!("CARGO_PKG_VERSION"),
                    env!("CARGO_PKG_NAME")
                ));
            }
            _ => {}
        }
    }
    None
}

fn keyring_entry(account: &str) -> Result<keyring::Entry, String> {
    let slot = validate_identifier(account, "keyring account")?;
    keyring::Entry::new(KEYRING_SERVICE, &slot).map_err(|e| format!("Keyring init failed: {e}"))
}

#[tauri::command]
fn keyring_set_secret(account: String, secret: String) -> Result<(), String> {
    if secret.is_empty() || secret.len() > 4096 {
        return Err("Secret length must be between 1 and 4096 bytes.".into());
    }
    keyring_entry(&account)?.set_password(&secret).map_err(|e| format!("Keyring store failed: {e}"))
}

#[tauri::command]
fn keyring_has_secret(account: String) -> Result<bool, String> {
    match keyring_entry(&account)?.get_password() {
        Ok(val) => Ok(!val.is_empty()),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("Keyring lookup failed: {e}")),
    }
}

#[tauri::command]
fn keyring_delete_secret(account: String) -> Result<(), String> {
    match keyring_entry(&account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Keyring delete failed: {e}")),
    }
}

#[tauri::command]
fn save_exported_file(
    app: tauri::AppHandle,
    suggested_name: String,
    content: String,
) -> Result<Option<String>, String> {
    let clean_name = Path::new(&suggested_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("leaderbeard-export.json");
    let chosen = app.dialog().file().set_file_name(clean_name).blocking_save_file();
    let Some(file_path) = chosen else {
        return Ok(None);
    };
    let path = file_path.into_path().map_err(|e| format!("Invalid save path: {e}"))?;
    config_merge::atomic_write_0600_with_backup(&path, content.as_bytes())?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
fn merge_desktop_config(req: MergeConfigRequest) -> Result<MergeConfigOutcome, String> {
    let home = std::env::var("HOME").map_err(|_| "HOME environment variable is not set.".to_string())?;
    merge_and_install_config(&req, &home)
}

#[tauri::command]
fn begin_pkce_auth(state: State<'_, PkceState>) -> Result<PkceChallenge, String> {
    start_pkce(&state)
}

#[tauri::command]
async fn await_pkce_callback(state: State<'_, PkceState>) -> Result<PkceCallbackResult, String> {
    let pending = take_pending(&state)?;
    tauri::async_runtime::spawn_blocking(move || wait_for_callback(pending))
        .await
        .map_err(|e| format!("PKCE callback join failed: {e}"))?
}

#[tauri::command]
async fn proxy_https_request(req: ProxyRequest) -> Result<ProxyResponse, String> {
    execute_proxy_request(req).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(PkceState::default())
        .invoke_handler(tauri::generate_handler![
            keyring_set_secret,
            keyring_has_secret,
            keyring_delete_secret,
            save_exported_file,
            merge_desktop_config,
            begin_pkce_auth,
            await_pkce_callback,
            proxy_https_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running Leaderbeard desktop application");
}

#[cfg(test)]
mod cli_tests {
    use super::handle_cli_args;

    #[test]
    fn handles_version_and_help_flags() {
        let ver = handle_cli_args(["--version"]).expect("expected version output");
        assert!(ver.starts_with("leaderbeard-desktop "));
        let short_ver = handle_cli_args(["-V"]).expect("expected -V output");
        assert_eq!(ver, short_ver);

        let help = handle_cli_args(["--help"]).expect("expected help output");
        assert!(help.contains("Usage: leaderbeard-desktop"));
        assert!(help.contains("--version"));
        assert_eq!(Some(help), handle_cli_args(["-h"]));

        let empty: [&str; 0] = [];
        assert_eq!(handle_cli_args(empty), None);
    }
}
