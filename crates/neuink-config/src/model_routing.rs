use crate::AppSettings;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelTier {
    Global,
    Simple,
    Complex,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct ModelRouting {
    pub simple: Option<String>,
    pub complex: Option<String>,
    /// Missing keys inherit their task category. Explicit profiles use "profile:<id>".
    pub overrides: BTreeMap<String, String>,
}

impl AppSettings {
    pub fn tier_id(&self, tier: ModelTier) -> Option<&str> {
        let global = self.assistant_llm_profile_id.as_deref();
        match tier {
            ModelTier::Global => global,
            ModelTier::Simple => self.model_routing.simple.as_deref().or(global),
            ModelTier::Complex => self.model_routing.complex.as_deref().or(global),
        }
    }

    pub fn task_id(&self, task: &str, category: ModelTier) -> Option<&str> {
        match self.model_routing.overrides.get(task).map(String::as_str) {
            None => self.tier_id(category),
            Some("global") => self.tier_id(ModelTier::Global),
            Some("simple") => self.tier_id(ModelTier::Simple),
            Some("complex") => self.tier_id(ModelTier::Complex),
            Some(profile) => profile.strip_prefix("profile:"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inherit_legacy_default_and_keep_explicit_choices() {
        let mut config: AppSettings =
            serde_json::from_str(r#"{"assistant_llm_profile_id":"old"}"#).unwrap();
        assert_eq!(config.task_id("tags", ModelTier::Simple), Some("old"));
        config.model_routing.simple = Some("light".into());
        assert_eq!(config.task_id("tags", ModelTier::Simple), Some("light"));
        config
            .model_routing
            .overrides
            .insert("tags".into(), "profile:fixed".into());
        config.model_routing.simple = Some("new".into());
        let restored: AppSettings =
            serde_json::from_str(&serde_json::to_string(&config).unwrap()).unwrap();
        assert_eq!(restored.task_id("tags", ModelTier::Simple), Some("fixed"));
        assert_eq!(restored.task_id("search", ModelTier::Simple), Some("new"));
    }
}
