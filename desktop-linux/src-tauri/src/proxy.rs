// SPDX-License-Identifier: Apache-2.0
// Allowlisted HTTPS CORS proxy with .cn, PRC, aggregator, and private-host blocking.

use reqwest::{redirect::Policy, Method};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::IpAddr;
use std::time::Duration;
use url::Url;

const ALLOWED_PROXY_HOSTS: &[&str] = &["api.github.com", "github.com", "api.cloudflare.com", "coloradostartups.org"];
const BLOCKED_PRC_DOMAINS: &[&str] = &[
    "baidu.com", "bcebos.com", "aliyun.com", "aliyuncs.com", "alibabacloud.com",
    "tencent.com", "qcloud.com", "huaweicloud.com", "volces.com", "bytedance.com",
    "deepseek.com", "zhipuai.com", "baichuan-ai.com", "minimaxi.com", "moonshot.ai", "gitee.com",
];
const BANNED_AGGREGATORS: &[&str] = &[
    "crunchbase.com", "pitchbook.com", "cbinsights.com", "tracxn.com", "zoominfo.com",
    "owler.com", "apollo.io", "rocketreach.co", "linkedin.com", "wikipedia.org",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyRequest {
    pub url: String,
    pub method: String,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyResponse {
    pub status: u16,
    pub body: String,
}

fn matches_domain(host: &str, list: &[&str]) -> bool {
    list.iter().any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

pub fn validate_safe_https_url(raw: &str) -> Result<Url, String> {
    if raw.bytes().any(|b| b < 0x20 || b == 0x7f || b == b'"' || b == b'\'' || b == b'\\') {
        return Err("URL contains invalid control or quote characters.".into());
    }
    let parsed = Url::parse(raw).map_err(|e| format!("Invalid URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Only HTTPS URLs are permitted.".into());
    }
    let host = parsed.host_str().ok_or("URL missing host.")?.to_ascii_lowercase().trim_end_matches('.').to_string();
    if host.is_empty() || host == "localhost" || host.ends_with(".local") || host.ends_with(".internal") || host.trim_matches(['[', ']']).parse::<IpAddr>().is_ok() {
        return Err(format!("Blocked local or IP host: {host}"));
    }
    if host == "cn" || host.ends_with(".cn") || matches_domain(&host, BLOCKED_PRC_DOMAINS) {
        return Err(format!("Blocked .cn or PRC-hosted domain: {host}"));
    }
    if matches_domain(&host, BANNED_AGGREGATORS) {
        return Err(format!("Blocked third-party aggregator host: {host}"));
    }
    Ok(parsed)
}

pub fn validate_allowlisted_proxy_url(raw: &str) -> Result<Url, String> {
    let parsed = validate_safe_https_url(raw)?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if !matches_domain(&host, ALLOWED_PROXY_HOSTS) {
        return Err(format!("Host not in HTTPS proxy allowlist: {host}"));
    }
    Ok(parsed)
}

pub async fn execute_proxy_request(req: ProxyRequest) -> Result<ProxyResponse, String> {
    let url = validate_allowlisted_proxy_url(&req.url)?;
    let method = match req.method.to_ascii_uppercase().as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        other => return Err(format!("Unsupported HTTP method: {other}")),
    };
    let client = reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent("Leaderbeard-Desktop/1.0")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let mut builder = client.request(method, url);
    if let Some(headers) = req.headers {
        for (k, v) in headers {
            if !k.eq_ignore_ascii_case("host") {
                builder = builder.header(k, v);
            }
        }
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }
    let resp = builder.send().await.map_err(|e| format!("HTTPS request failed: {e}"))?;
    let status = resp.status().as_u16();
    let bytes = resp.bytes().await.map_err(|e| format!("Response read failed: {e}"))?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("Proxy response exceeded 2 MiB safety cap.".into());
    }
    Ok(ProxyResponse { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_allowlist_and_blocks() {
        assert!(validate_allowlisted_proxy_url("https://coloradostartups.org/mcp/leaderbeard").is_ok());
        assert!(validate_allowlisted_proxy_url("https://api.github.com/repos/Colorado-Startups/leaderbeard").is_ok());
        assert!(validate_allowlisted_proxy_url("http://coloradostartups.org/mcp").is_err());
        assert!(validate_allowlisted_proxy_url("https://example.cn/mcp").is_err());
        assert!(validate_allowlisted_proxy_url("https://127.0.0.1/mcp").is_err());
        assert!(validate_allowlisted_proxy_url("https://unlisted.example.org/mcp").is_err());
    }
}
