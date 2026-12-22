//! Explicit single-field reveal. Settings/status responses remain redacted.
use super::{research, selection_translation};
use neuink_config::{AppSettings, SelectionTranslationProvider};
use serde::Deserialize;
use tauri::{AppHandle, Runtime, Webview};

#[derive(Deserialize)]
#[serde(tag = "service", rename_all = "snake_case", deny_unknown_fields)]
pub enum ServiceKeyRequest {
    Translation {
        provider: SelectionTranslationProvider,
        endpoint: String,
    },
    Tavily,
    Clarivate,
    OfficialMineru,
    Text {
        endpoint: String,
    },
    Visual {
        endpoint: String,
    },
    Rerank {
        endpoint: String,
    },
}

// The UI can confirm the endpoint it is displaying, never choose a vault entry by name.
fn saved_key(settings: &AppSettings, request: ServiceKeyRequest) -> Option<String> {
    let matches =
        |expected: &str, saved: Option<&str>| expected.trim() == saved.unwrap_or_default().trim();
    let key = match request {
        ServiceKeyRequest::Translation { provider, endpoint } => {
            let service = selection_translation::registry::configured(settings, provider).ok()?;
            if !matches(&endpoint, Some(&service.endpoint)) {
                return None;
            }
            selection_translation::key(&service, None).ok()
        }
        ServiceKeyRequest::Tavily => research::settings::web_key().ok(),
        ServiceKeyRequest::Clarivate => research::settings::jcr_key().ok(),
        ServiceKeyRequest::OfficialMineru => super::mineru::official::token().ok(),
        ServiceKeyRequest::Text { endpoint }
            if matches(&endpoint, settings.text_model.endpoint.as_deref()) =>
        {
            settings.text_model.api_key.clone()
        }
        ServiceKeyRequest::Visual { endpoint }
            if matches(&endpoint, settings.visual.endpoint.as_deref()) =>
        {
            settings.visual.api_key.clone()
        }
        ServiceKeyRequest::Rerank { endpoint }
            if matches(&endpoint, settings.rerank.api_endpoint.as_deref()) =>
        {
            settings.rerank.api_key.clone()
        }
        _ => None,
    };
    key.filter(|value| !value.trim().is_empty())
}

#[tauri::command]
pub async fn reveal_service_api_key<R: Runtime>(
    app: AppHandle<R>,
    webview: Webview<R>,
    request: ServiceKeyRequest,
) -> Result<String, String> {
    const UNAVAILABLE: &str = "无法查看已保存的密钥";
    if webview.label() != "main" {
        return Err(UNAVAILABLE.into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let settings = crate::storage::read_settings(&app).ok()?;
        saved_key(&settings, request)
    })
    .await
    .ok()
    .flatten()
    .ok_or_else(|| UNAVAILABLE.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reveals_only_the_named_service_at_its_saved_address() {
        let mut settings = AppSettings::default();
        let endpoint = "https://example.invalid/v1".to_owned();
        settings.text_model.endpoint = Some(endpoint.clone());
        settings.text_model.api_key = Some("text-example".into());
        settings.visual.endpoint = Some(endpoint.clone());
        settings.visual.api_key = Some("visual-example".into());
        settings.rerank.api_endpoint = Some(endpoint.clone());
        settings.rerank.api_key = Some("rerank-example".into());
        for service in ["text", "visual", "rerank"] {
            let request = |address: &str| {
                serde_json::from_value(serde_json::json!({"service": service, "endpoint": address}))
                    .unwrap()
            };
            assert_eq!(
                saved_key(&settings, request(&endpoint)),
                Some(format!("{service}-example"))
            );
            assert!(saved_key(&settings, request("https://other.invalid")).is_none());
        }
    }

    #[test]
    fn rejects_unknown_services_and_stale_translation_endpoints() {
        let settings = AppSettings::default();
        assert!(serde_json::from_str::<ServiceKeyRequest>(r#"{"service":"account"}"#).is_err());
        for provider in [
            SelectionTranslationProvider::Deepl,
            SelectionTranslationProvider::ReadingModel,
        ] {
            assert!(saved_key(
                &settings,
                ServiceKeyRequest::Translation {
                    provider,
                    endpoint: "https://other.invalid".into(),
                }
            )
            .is_none());
        }
    }
}
