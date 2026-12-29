use super::*;
use serde_json::{json, Value};
use std::io::{Read, Write};

fn binding() -> Binding {
    Binding { server_id: "1".repeat(64), account_id: "2".repeat(64), library_id: "3".repeat(64) }
}
fn serve(responses: Vec<(&'static str, u16, Value)>) -> (String, std::thread::JoinHandle<()>) {
    serve_with_tokens(responses.into_iter().map(|(path, status, body)| (path, status, body, "test-token")).collect())
}
fn serve_with_tokens(responses: Vec<(&'static str, u16, Value, &'static str)>) -> (String, std::thread::JoinHandle<()>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let thread = std::thread::spawn(move || {
        for (path, status, body, token) in responses {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        assert!(std::time::Instant::now() < deadline, "missing request");
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    Err(e) => panic!("{e}"),
                }
            };
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(std::time::Duration::from_secs(30))).unwrap();
            let mut request = Vec::new();
            let mut byte = [0];
            while !request.ends_with(b"\r\n\r\n") { stream.read_exact(&mut byte).unwrap(); request.push(byte[0]); }
            let request = String::from_utf8(request).unwrap();
            assert!(request.lines().next().unwrap().contains(path));
            if path != "/.well-known/neuink-sync" {
                assert!(request.lines().any(|line| line.eq_ignore_ascii_case(&format!("Authorization: Bearer {token}"))));
            }
            assert!(!request.lines().next().unwrap().contains("test-token"));
            let body = body.to_string();
            write!(stream, "HTTP/1.1 {status} Response\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        }
    });
    (endpoint, thread)
}

#[tokio::test]
async fn loopback_proxy_502_recovers_only_on_public_ip_endpoint_discovery() {
    let discovery = "/.well-known/neuink-sync";
    let valid = json!({"protocol_version":1,"server_id":"1".repeat(64),"epoch":"2".repeat(64)});
    let (endpoint, server) = serve(vec![
        (discovery, 200, valid),
        ("/v1/profile", 200, json!({"ok":true})),
    ]);
    let (proxy, proxy_server) = serve(vec![(discovery, 502, json!({}))]);
    let mut client = SyncClient::new(&endpoint).unwrap();
    client.client = reqwest::Client::builder().proxy(reqwest::Proxy::http(proxy).unwrap()).build().unwrap();
    let sibling = client.clone();
    assert_eq!(client.discovery().await.unwrap()["protocol_version"], 1);
    assert_eq!(sibling.request(Method::GET, "/v1/profile", Some("test-token"), None).await.unwrap()["ok"], true);
    assert!(!client.retryable_failure());
    proxy_server.join().unwrap();
    server.join().unwrap();
}

#[tokio::test]
async fn an_origin_502_or_a_failed_write_never_switches_routes() {
    let discovery = "/.well-known/neuink-sync";
    let (origin, server) = serve(vec![(discovery, 502, json!({}))]);
    let mut client = SyncClient::new(&origin).unwrap();
    client.client = reqwest::Client::builder().no_proxy().build().unwrap();
    assert!(client.discovery().await.is_err());
    assert!(client.direct.get().is_none());
    server.join().unwrap();

    let (proxy, server) = serve(vec![("/v1/uploads", 502, json!({}))]);
    client.client = reqwest::Client::builder().proxy(reqwest::Proxy::http(proxy).unwrap()).build().unwrap();
    let failure = client.request_detailed(Method::POST, "/v1/uploads", Some("test-token"), None).await.unwrap_err();
    assert_eq!(failure.status, Some(502));
    assert!(client.direct.get().is_none());
    server.join().unwrap();
}

#[tokio::test]
async fn session_renewal_retries_only_a_confirmed_login_challenge_and_keeps_the_new_access() {
    use std::sync::{Arc, atomic::{AtomicUsize, Ordering}};
    let (endpoint, server) = serve_with_tokens(vec![
        ("/v1/profile", 401, json!({"error":"login_required"}), "test-token"),
        ("/v1/profile", 200, json!({"ok":true}), "new-access"),
        ("/v1/profile", 200, json!({"ok":true}), "new-access"),
        ("/v1/auth/password", 401, json!({"error":"invalid_credentials"}), "new-access"),
        ("/v1/profile", 503, json!({}), "new-access"),
    ]);
    let rotations = Arc::new(AtomicUsize::new(0));
    let count = rotations.clone();
    let client = SyncClient::new(&endpoint).unwrap().with_access_renewal("test-token", move |old| {
        count.fetch_add(1, Ordering::SeqCst);
        async move { assert_eq!(old, "test-token"); Ok("new-access".into()) }
    });
    for _ in 0..2 {
        assert_eq!(client.request(Method::GET, "/v1/profile", Some("test-token"), None).await.unwrap()["ok"], true);
    }
    let wrong_password = client.request_detailed(Method::POST, "/v1/auth/password", Some("test-token"), None).await.unwrap_err();
    assert!(!wrong_password.login_required());
    assert_eq!(wrong_password.message, "账号或密码不正确");
    assert_eq!(client.request_detailed(Method::GET, "/v1/profile", Some("test-token"), None).await.unwrap_err().status, Some(503));
    assert_eq!(rotations.load(Ordering::SeqCst), 1);
    server.join().unwrap();
}

#[tokio::test]
async fn parse_result_uses_the_session_renewed_by_a_previous_request() {
    let (endpoint, server) = serve_with_tokens(vec![
        ("/v1/profile", 401, json!({"error":"login_required"}), "test-token"),
        ("/v1/profile", 200, json!({}), "new-access"),
        ("/result", 200, json!({"ok":true}), "new-access"),
    ]);
    let client = SyncClient::new(&endpoint).unwrap().with_access_renewal("test-token", |_| async { Ok("new-access".into()) });
    client.request(Method::GET, "/v1/profile", Some("test-token"), None).await.unwrap();
    let bytes = client.parse_task_result("test-token", &"a".repeat(64)).await.unwrap();
    assert_eq!(bytes, br#"{"ok":true}"#);
    server.join().unwrap();
}

#[tokio::test]
async fn a_second_rejected_access_is_reported_without_another_renewal() {
    let (endpoint, server) = serve_with_tokens(vec![
        ("/v1/profile", 401, json!({"error":"login_required"}), "test-token"),
        ("/v1/profile", 401, json!({"error":"login_required"}), "new-access"),
    ]);
    let client = SyncClient::new(&endpoint).unwrap().with_access_renewal("test-token", |_| async { Ok("new-access".into()) });
    assert!(client.request_detailed(Method::GET, "/v1/profile", Some("test-token"), None).await.unwrap_err().login_required());
    server.join().unwrap();
}

#[tokio::test]
async fn remote_hint_never_acknowledges_objects_or_advances_cursor() {
    let binding = binding(); let epoch = "4".repeat(64);
    let dir = tempfile::tempdir().unwrap();
    let mut replica = crate::replica::Replica::open(&dir.path().join("sync.sqlite"), &binding, &epoch).unwrap();
    let (endpoint, server) = serve(vec![("/revision?", 200, json!({"server_id":binding.server_id,"epoch":epoch,"revision":9,"changed":true}))]);
    let hint = SyncClient::new(&endpoint).unwrap().wait_for_revision(&binding, &epoch, replica.cursor().unwrap(), "test-token").await.unwrap();
    server.join().unwrap();
    assert!(hint.changed && hint.long_poll);
    assert_eq!(replica.cursor().unwrap(), 0);
    assert!(replica.pending().unwrap().is_empty());
}

#[tokio::test]
async fn same_revision_is_quiet_and_wrong_identity_is_rejected() {
    let binding = binding(); let epoch = "4".repeat(64);
    let (endpoint, server) = serve(vec![
        ("/revision?", 200, json!({"server_id":binding.server_id,"epoch":epoch,"revision":9})),
        ("/revision?", 200, json!({"server_id":"5".repeat(64),"epoch":epoch,"revision":10})),
        ("/revision?", 409, json!({"error":"cursor_expired"})),
    ]);
    let client = SyncClient::new(&endpoint).unwrap();
    assert!(!client.wait_for_revision(&binding, &epoch, 9, "test-token").await.unwrap().changed);
    assert!(client.wait_for_revision(&binding, &epoch, 9, "test-token").await.is_err());
    assert!(client.wait_for_revision(&binding, &epoch, 9, "test-token").await.unwrap_err().contains("过期"));
    server.join().unwrap();
}

#[tokio::test]
async fn older_server_falls_back_to_read_only_delta_probe() {
    let binding = binding(); let epoch = "4".repeat(64);
    let (endpoint, server) = serve(vec![
        ("/revision?", 404, json!({"error":"not_found"})),
        ("/.well-known/neuink-sync", 200, json!({"protocol_version":1,"server_id":binding.server_id,"epoch":epoch})),
        ("/changes?", 200, json!({"epoch":epoch,"revision":9,"changes":[],"has_more":false})),
    ]);
    let hint = SyncClient::new(&endpoint).unwrap().wait_for_revision(&binding, &epoch, 9, "test-token").await.unwrap();
    assert!(!hint.changed && !hint.long_poll);
    server.join().unwrap();
}
