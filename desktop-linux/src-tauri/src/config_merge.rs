// SPDX-License-Identifier: Apache-2.0
// Atomic 0600 AI Desktop config merge with .bak backup and ancestor-symlink refusal.

use crate::proxy::validate_safe_https_url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Component, Path, PathBuf};

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeConfigRequest {
    pub surface: String,
    pub server_name: String,
    pub endpoint_url: String,
    pub target_path: String,
    pub format: String,
    pub snippet_content: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeConfigOutcome {
    pub target_path: String,
    pub backup_path: Option<String>,
}

pub fn validate_identifier(raw: &str, label: &str) -> Result<String, String> {
    let ok = !raw.is_empty()
        && raw.len() <= 64
        && raw.bytes().enumerate().all(|(i, b)| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || (i > 0 && (b == b'-' || b == b'_'))
        });
    if !ok {
        return Err(format!("Invalid {label}: {raw}"));
    }
    Ok(raw.to_string())
}

pub fn resolve_safe_home_path(raw_path: &str, home_dir: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    let home = home_dir.trim_end_matches('/');
    if trimmed.is_empty() || trimmed.contains('\0') || !home.starts_with('/') {
        return Err("Invalid target or home path.".into());
    }
    let expanded = if let Some(rest) = trimmed.strip_prefix("~/") {
        format!("{home}/{rest}")
    } else if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        return Err(format!("Target path must be absolute or start with ~/: {raw_path}"));
    };
    let path = PathBuf::from(&expanded);
    let mut normals = 0usize;
    for comp in path.components() {
        match comp {
            Component::RootDir => {}
            Component::Normal(_) => normals += 1,
            _ => return Err(format!("Refusing unsafe path segment in {raw_path}")),
        }
    }
    if normals == 0 {
        return Err("Target path must not be root.".into());
    }
    Ok(path)
}

pub fn assert_no_ancestor_symlinks(target: &Path) -> Result<(), String> {
    let mut cur = PathBuf::new();
    let total = target.components().count();
    for (idx, comp) in target.components().enumerate() {
        cur.push(comp);
        if matches!(comp, Component::RootDir) {
            continue;
        }
        match fs::symlink_metadata(&cur) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err(format!("Refusing symbolic link at {}", cur.display()));
                }
                if idx + 1 < total && !meta.is_dir() {
                    return Err(format!("Expected directory at {}", cur.display()));
                }
                if idx + 1 == total && !meta.is_file() {
                    return Err(format!("Target is not a regular file: {}", cur.display()));
                }
            }
            Err(e) if e.kind() == ErrorKind::NotFound => break,
            Err(e) => return Err(format!("Metadata check failed for {}: {e}", cur.display())),
        }
    }
    Ok(())
}

fn write_atomic_0600(target: &Path, content: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("Target missing parent directory.")?;
    let mut rand_bytes = [0u8; 8];
    getrandom::fill(&mut rand_bytes).map_err(|e| format!("Random failed: {e}"))?;
    let hex: String = rand_bytes.iter().map(|b| format!("{b:02x}")).collect();
    let tmp = parent.join(format!(".leaderbeard-tmp-{}-{hex}", std::process::id()));
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    opts.mode(0o600);
    let res = (|| -> Result<(), String> {
        let mut f = opts.open(&tmp).map_err(|e| format!("Temp create failed: {e}"))?;
        f.write_all(content).and_then(|_| f.sync_all()).map_err(|e| format!("Write failed: {e}"))?;
        #[cfg(unix)]
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).map_err(|e| format!("chmod failed: {e}"))?;
        fs::rename(&tmp, target).map_err(|e| format!("Atomic rename failed: {e}"))?;
        #[cfg(unix)]
        fs::set_permissions(target, fs::Permissions::from_mode(0o600)).map_err(|e| format!("Final chmod failed: {e}"))?;
        Ok(())
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

pub fn atomic_write_0600_with_backup(target: &Path, next_content: &[u8]) -> Result<Option<PathBuf>, String> {
    let backup = PathBuf::from(format!("{}.bak", target.display()));
    assert_no_ancestor_symlinks(target)?;
    assert_no_ancestor_symlinks(&backup)?;
    if let Some(parent) = target.parent() {
        let mut b = DirBuilder::new();
        b.recursive(true);
        #[cfg(unix)]
        b.mode(0o700);
        b.create(parent).map_err(|e| format!("Config dir create failed: {e}"))?;
    }
    assert_no_ancestor_symlinks(target)?;
    assert_no_ancestor_symlinks(&backup)?;
    let created_backup = match fs::read(target) {
        Ok(prev) => { write_atomic_0600(&backup, &prev)?; Some(backup) }
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Read existing failed: {e}")),
    };
    write_atomic_0600(target, next_content)?;
    Ok(created_backup)
}

fn merge_json(existing: &str, snippet: &str, surface: &str, server: &str) -> Result<String, String> {
    let s_val: Value = serde_json::from_str(snippet).map_err(|e| format!("Invalid snippet JSON: {e}"))?;
    let s_obj = s_val.as_object().ok_or("Snippet must be a JSON object.")?;
    let mut base = if existing.trim().is_empty() {
        serde_json::Map::new()
    } else {
        serde_json::from_str::<Value>(existing).map_err(|e| format!("Existing config is invalid JSON: {e}"))?
            .as_object().ok_or("Existing config must be a JSON object.")?.clone()
    };
    let ckey = match surface {
        "copilot" | "github-copilot" => "servers",
        "opencode" => "mcp",
        "zed" => "context_servers",
        _ => "mcpServers",
    };
    if surface == "m365-copilot" && !s_obj.contains_key(ckey) && s_obj.contains_key("runtimes") {
        for (k, v) in s_obj {
            base.insert(k.clone(), v.clone());
        }
        return serde_json::to_string_pretty(&Value::Object(base))
            .map(|s| format!("{s}\n"))
            .map_err(|e| e.to_string());
    }
    let mut container = match base.get(ckey) {
        Some(v) => v.as_object().ok_or("Container key must be a JSON object.")?.clone(),
        None => serde_json::Map::new(),
    };
    let entry = s_obj.get(ckey).and_then(|v| v.as_object()).and_then(|m| m.get(server)).ok_or("Missing entry.")?;
    container.insert(server.to_string(), entry.clone());
    base.insert(ckey.to_string(), Value::Object(container));
    serde_json::to_string_pretty(&Value::Object(base)).map(|s| format!("{s}\n")).map_err(|e| e.to_string())
}

fn merge_toml_or_yaml(existing: &str, snippet: &str, header: &str, indent_child: bool) -> String {
    if existing.trim().is_empty() { return format!("{}\n", snippet.trim_end()); }
    let lines: Vec<&str> = existing.lines().collect();
    let child_block = || snippet.lines().skip(1).collect::<Vec<_>>().join("\n");
    let (mut out, mut i, mut replaced) = (Vec::new(), 0usize, false);
    while i < lines.len() {
        if lines[i].trim_end() == header {
            out.push(if indent_child { child_block() } else { snippet.trim_end().to_string() });
            replaced = true;
            i += 1;
            while i < lines.len() && if indent_child { lines[i].starts_with("    ") || lines[i].trim().is_empty() } else { !lines[i].trim().starts_with('[') } {
                i += 1;
            }
            continue;
        }
        out.push(lines[i].to_string());
        i += 1;
    }
    if !replaced {
        if indent_child {
            if let Some(pos) = out.iter().position(|l| l.trim_start() == "extensions:" && !l.starts_with(' ')) {
                let mut ins = pos + 1;
                while ins < out.len() && (out[ins].trim().is_empty() || out[ins].starts_with(' ')) { ins += 1; }
                out.insert(ins, child_block());
            } else { out.push(snippet.trim_end().to_string()); }
        } else { out.push(snippet.trim_end().to_string()); }
    }
    format!("{}\n", out.join("\n").trim())
}

pub fn merge_and_install_config(req: &MergeConfigRequest, home_dir: &str) -> Result<MergeConfigOutcome, String> {
    let server = validate_identifier(&req.server_name, "serverName")?;
    let _ = validate_safe_https_url(&req.endpoint_url)?;
    let target = resolve_safe_home_path(&req.target_path, home_dir)?;
    assert_no_ancestor_symlinks(&target)?;
    let existing = match fs::read_to_string(&target) {
        Ok(s) => s,
        Err(e) if e.kind() == ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("Failed reading config: {e}")),
    };
    let merged = match req.format.as_str() {
        "json" => merge_json(&existing, &req.snippet_content, &req.surface, &server)?,
        "toml" => merge_toml_or_yaml(&existing, &req.snippet_content, &format!("[mcp_servers.{server}]"), false),
        "yaml" => merge_toml_or_yaml(&existing, &req.snippet_content, &format!("  {server}:"), true),
        other => return Err(format!("Unsupported config format: {other}")),
    };
    let backup = atomic_write_0600_with_backup(&target, merged.as_bytes())?;
    Ok(MergeConfigOutcome {
        target_path: target.display().to_string(),
        backup_path: backup.map(|p| p.display().to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    fn temp_dir(name: &str) -> PathBuf {
        let mut r = [0u8; 6];
        getrandom::fill(&mut r).unwrap();
        let hex: String = r.iter().map(|b| format!("{b:02x}")).collect();
        let raw = std::env::temp_dir().join(format!("leaderbeard-{name}-{hex}"));
        fs::create_dir_all(&raw).unwrap();
        fs::canonicalize(raw).unwrap()
    }

    #[test]
    fn merges_json_atomically_at_0600_with_bak() {
        let root = temp_dir("merge");
        let cfg = root.join(".config/opencode/opencode.json");
        fs::create_dir_all(cfg.parent().unwrap()).unwrap();
        let original = "{\n  \"theme\": \"light\",\n  \"mcp\": {\"other\": {\"url\": \"https://example.com/mcp\"}}\n}\n";
        fs::write(&cfg, original).unwrap();
        let snippet = "{\n  \"mcp\": {\"leaderbeard\": {\"type\": \"remote\", \"url\": \"https://coloradostartups.org/mcp/leaderbeard\", \"enabled\": true}}\n}\n";
        let req = MergeConfigRequest {
            surface: "opencode".into(),
            server_name: "leaderbeard".into(),
            endpoint_url: "https://coloradostartups.org/mcp/leaderbeard".into(),
            target_path: cfg.display().to_string(),
            format: "json".into(),
            snippet_content: snippet.into(),
        };
        let out = merge_and_install_config(&req, root.to_str().unwrap()).unwrap();
        assert!(out.backup_path.is_some());
        assert_eq!(fs::read_to_string(cfg.with_extension("json.bak")).unwrap(), original);
        let parsed: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(parsed["theme"], "light");
        assert!(parsed["mcp"]["other"].is_object());
        assert!(parsed["mcp"]["leaderbeard"].is_object());
        #[cfg(unix)]
        {
            assert_eq!(fs::metadata(&cfg).unwrap().permissions().mode() & 0o777, 0o600);
            assert_eq!(fs::metadata(cfg.with_extension("json.bak")).unwrap().permissions().mode() & 0o777, 0o600);
        }
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_ancestor_and_target_symlinks() {
        let root = temp_dir("symlink");
        let real_dir = root.join("real");
        let link_dir = root.join("linked");
        fs::create_dir_all(&real_dir).unwrap();
        symlink(&real_dir, &link_dir).unwrap();
        let err = assert_no_ancestor_symlinks(&link_dir.join("sub/config.json")).unwrap_err();
        assert!(err.contains("symbolic link"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn merges_github_copilot_into_servers_and_m365_copilot_into_mcp_servers_preserving_siblings() {
        let gh_existing = "{\n  \"inputs\": [],\n  \"servers\": {\"other\": {\"type\": \"http\", \"url\": \"https://example.org/mcp\"}}\n}\n";
        let gh_snippet = "{\n  \"servers\": {\"leaderbeard\": {\"type\": \"http\", \"url\": \"https://coloradostartups.org/mcp/leaderbeard\"}}\n}\n";
        let gh_merged = merge_json(gh_existing, gh_snippet, "github-copilot", "leaderbeard").unwrap();
        let gh_val: Value = serde_json::from_str(&gh_merged).unwrap();
        assert!(gh_val["inputs"].is_array());
        assert!(gh_val["servers"]["other"].is_object());
        assert_eq!(gh_val["servers"]["leaderbeard"]["url"], "https://coloradostartups.org/mcp/leaderbeard");

        let m365_existing = "{\n  \"mcpServers\": {\"existing\": {\"url\": \"https://example.org/m\"}}\n}\n";
        let m365_snippet = "{\n  \"mcpServers\": {\"leaderbeard\": {\"url\": \"https://coloradostartups.org/mcp/leaderbeard\"}}\n}\n";
        let m365_merged = merge_json(m365_existing, m365_snippet, "m365-copilot", "leaderbeard").unwrap();
        let m365_val: Value = serde_json::from_str(&m365_merged).unwrap();
        assert!(m365_val["mcpServers"]["existing"].is_object());
        assert_eq!(m365_val["mcpServers"]["leaderbeard"]["url"], "https://coloradostartups.org/mcp/leaderbeard");

        let m365_plugin_snippet = "{\n  \"schema_version\": \"v2.4\",\n  \"namespace\": \"leaderbeard\",\n  \"runtimes\": [{\"type\": \"RemoteMCPServer\", \"spec\": {\"url\": \"https://coloradostartups.org/mcp/leaderbeard\"}}]\n}\n";
        let m365_plugin_merged = merge_json("{\"custom\": true}\n", m365_plugin_snippet, "m365-copilot", "leaderbeard").unwrap();
        let m365_plugin_val: Value = serde_json::from_str(&m365_plugin_merged).unwrap();
        assert_eq!(m365_plugin_val["custom"], true);
        assert_eq!(m365_plugin_val["schema_version"], "v2.4");
        assert_eq!(m365_plugin_val["runtimes"][0]["type"], "RemoteMCPServer");

        let gem_merged = merge_json("{}", "{\"mcpServers\": {\"leaderbeard\": {\"httpUrl\": \"https://coloradostartups.org/mcp/leaderbeard\"}}}", "gemini", "leaderbeard").unwrap();
        let gem_val: Value = serde_json::from_str(&gem_merged).unwrap();
        assert_eq!(gem_val["mcpServers"]["leaderbeard"]["httpUrl"], "https://coloradostartups.org/mcp/leaderbeard");

        let any_merged = merge_json("{}", "{\"mcpServers\": {\"leaderbeard\": {\"type\": \"streamable\", \"url\": \"https://coloradostartups.org/mcp/leaderbeard\"}}}", "anythingllm", "leaderbeard").unwrap();
        let any_val: Value = serde_json::from_str(&any_merged).unwrap();
        assert_eq!(any_val["mcpServers"]["leaderbeard"]["type"], "streamable");
    }
}
