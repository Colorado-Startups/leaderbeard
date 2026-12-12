// SPDX-License-Identifier: Apache-2.0
// Loopback 127.0.0.1:0 PKCE (S256) OAuth session helper.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::TcpListener;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use url::Url;

pub struct PendingPkce {
    pub listener: TcpListener,
    pub code_verifier: String,
    pub state: String,
    pub redirect_uri: String,
}

#[derive(Default)]
pub struct PkceState(pub Mutex<Option<PendingPkce>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PkceChallenge {
    pub redirect_uri: String,
    pub code_challenge: String,
    pub state: String,
    pub code_challenge_method: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PkceCallbackResult {
    pub code: String,
    pub state: String,
    pub code_verifier: String,
    pub redirect_uri: String,
}

fn random_b64(len: usize) -> Result<String, String> {
    let mut buf = vec![0u8; len];
    getrandom::fill(&mut buf).map_err(|e| format!("Random generator failed: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(&buf))
}

fn eq_ct(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn start_pkce(store: &PkceState) -> Result<PkceChallenge, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Loopback bind failed: {e}"))?;
    let port = listener.local_addr().map_err(|e| format!("Addr lookup failed: {e}"))?.port();
    let code_verifier = random_b64(32)?;
    let state = random_b64(16)?;
    let code_challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(code_verifier.as_bytes()));
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    *store.0.lock().map_err(|_| "PKCE lock poisoned.")? = Some(PendingPkce {
        listener,
        code_verifier,
        state: state.clone(),
        redirect_uri: redirect_uri.clone(),
    });
    Ok(PkceChallenge { redirect_uri, code_challenge, state, code_challenge_method: "S256".into() })
}

pub fn take_pending(store: &PkceState) -> Result<PendingPkce, String> {
    store.0.lock().map_err(|_| "PKCE lock poisoned.")?.take().ok_or_else(|| "No active PKCE session.".into())
}

pub fn wait_for_callback(pending: PendingPkce) -> Result<PkceCallbackResult, String> {
    pending.listener.set_nonblocking(true).map_err(|e| format!("Nonblocking failed: {e}"))?;
    let started = Instant::now();
    let (mut stream, _) = loop {
        match pending.listener.accept() {
            Ok(pair) => break pair,
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                if started.elapsed() > Duration::from_secs(120) {
                    return Err("OAuth loopback callback timed out after 120s.".into());
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => return Err(format!("Callback accept failed: {e}")),
        }
    };
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).map_err(|e| format!("Callback read failed: {e}"))?;
    let line = String::from_utf8_lossy(&buf[..n]).lines().next().unwrap_or_default().to_string();
    let path = line.split_whitespace().nth(1).unwrap_or("/");
    let parsed = Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| format!("Bad callback URL: {e}"))?;
    let code = parsed.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.into_owned());
    let recv_state = parsed.query_pairs().find(|(k, _)| k == "state").map(|(_, v)| v.into_owned());
    let html = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<!doctype html><title>Leaderbeard Auth</title><body style=\"background:#fff;color:#001970;font-family:sans-serif;padding:24px\"><h2>Authorization complete</h2><p>Return to Leaderbeard Desktop.</p></body>";
    let _ = stream.write_all(html.as_bytes());
    let recv_state = recv_state.ok_or("Callback missing state parameter.")?;
    if !eq_ct(&recv_state, &pending.state) {
        return Err("OAuth PKCE state mismatch.".into());
    }
    let code = code.ok_or("Callback missing authorization code.")?;
    Ok(PkceCallbackResult { code, state: pending.state, code_verifier: pending.code_verifier, redirect_uri: pending.redirect_uri })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpStream;

    #[test]
    fn loopback_pkce_generates_s256_and_verifies_callback() {
        let state = PkceState::default();
        let ch = start_pkce(&state).unwrap();
        assert_eq!(ch.code_challenge_method, "S256");
        let port = Url::parse(&ch.redirect_uri).unwrap().port().unwrap();
        let expected_state = ch.state.clone();
        let client = std::thread::spawn(move || {
            let mut conn = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let req = format!("GET /callback?code=authcode123&state={expected_state} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
            conn.write_all(req.as_bytes()).unwrap();
        });
        let res = wait_for_callback(take_pending(&state).unwrap()).unwrap();
        client.join().unwrap();
        assert_eq!(res.code, "authcode123");
        assert_eq!(URL_SAFE_NO_PAD.encode(Sha256::digest(res.code_verifier.as_bytes())), ch.code_challenge);
    }
}
