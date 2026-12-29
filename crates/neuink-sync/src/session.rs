use crate::{failure::SyncFailure, SyncClient};
use futures_util::future::BoxFuture;
use reqwest::{RequestBuilder, Response, StatusCode};
use std::{future::Future, sync::Arc};
use tokio::sync::Mutex;

pub(crate) struct AccessRenewal {
    original: String,
    current: Mutex<String>,
    renew: Box<dyn Fn(String) -> BoxFuture<'static, Result<String, String>> + Send + Sync>,
}

impl SyncClient {
    pub fn with_access_renewal<F, Fut>(mut self, token: &str, renew: F) -> Self
    where
        F: Fn(String) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<String, String>> + Send + 'static,
    {
        self.renewal = Some(Arc::new(AccessRenewal {
            original: token.to_owned(),
            current: Mutex::new(token.to_owned()),
            renew: Box::new(move |rejected| Box::pin(renew(rejected))),
        }));
        self
    }

    pub(crate) async fn send_with_access(
        &self,
        request: RequestBuilder,
        token: Option<&str>,
        network_message: impl Fn(reqwest::Error) -> &'static str,
    ) -> Result<Response, SyncFailure> {
        let network_error = |error| {
            self.network_failure();
            SyncFailure::from(network_message(error))
        };
        let renewal = self
            .renewal
            .as_ref()
            .filter(|r| token == Some(r.original.as_str()));
        let Some(renewal) = renewal else {
            let request = match token {
                Some(token) => request.bearer_auth(token),
                None => request,
            };
            return request.send().await.map_err(network_error);
        };

        let used = renewal.current.lock().await.clone();
        let retry = request.try_clone();
        let response = request
            .bearer_auth(&used)
            .send()
            .await
            .map_err(network_error)?;
        if response.status() != StatusCode::UNAUTHORIZED {
            return Ok(response);
        }
        let failure = SyncFailure::from_response(response).await;
        if !failure.login_required() {
            self.http_failure(401);
            return Err(failure);
        }
        // The server sends login_required before executing the protected action.
        // An ambiguous transport error, denied permission or wrong password is never replayed.
        let Some(retry) = retry else {
            self.http_failure(401);
            return Err(failure);
        };
        let token = {
            let mut current = renewal.current.lock().await;
            if *current == used {
                *current = (renewal.renew)(used).await?;
            }
            current.clone()
        };
        retry.bearer_auth(token).send().await.map_err(network_error)
    }
}
