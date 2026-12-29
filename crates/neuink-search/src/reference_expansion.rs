//! Sparse reference extraction and post-ranking reference expansion helpers.
//!
//! A reference is "this document names another document's title" (citation, wiki link,
//! explicit cross-reference). This mirrors the historical `document_graph::references`
//! experiment while keeping the helper independent of any index implementation.

use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReferenceExtractionConfig {
    /// Longest title, in words, that may be matched inside body text.
    pub max_title_words: usize,
    /// References kept per document. Text that name-drops everything is not a reference list.
    pub max_references_per_document: usize,
    /// A normalised title shared by more documents than this is ambiguous and is skipped.
    pub max_homonyms: usize,
}

impl Default for ReferenceExtractionConfig {
    fn default() -> Self {
        Self {
            max_title_words: 4,
            max_references_per_document: 32,
            max_homonyms: 4,
        }
    }
}

pub struct ReferenceDocument<'a> {
    pub entry_id: &'a str,
    pub title: &'a str,
    pub text: &'a str,
}

fn words(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    for character in text.chars() {
        if character.is_alphanumeric() {
            for lower in character.to_lowercase() {
                current.push(lower);
            }
        } else if !current.is_empty() {
            out.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

pub fn normalize_reference_title(title: &str) -> String {
    words(title).join(" ")
}

pub fn extract_references(
    documents: &[ReferenceDocument<'_>],
    config: ReferenceExtractionConfig,
) -> BTreeMap<String, BTreeSet<String>> {
    let max_words = config.max_title_words.max(1);
    let mut titles: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for document in documents {
        if document.entry_id.trim().is_empty() {
            continue;
        }
        let key = normalize_reference_title(document.title);
        if key.is_empty() || key.split(' ').count() > max_words {
            continue;
        }
        let entries = titles.entry(key).or_default();
        if !entries.iter().any(|id| id == document.entry_id) {
            entries.push(document.entry_id.to_string());
        }
    }
    let mut by_first_word: BTreeMap<String, Vec<(usize, Vec<String>, String)>> = BTreeMap::new();
    for (key, entries) in &titles {
        if entries.len() > config.max_homonyms.max(1) {
            continue;
        }
        let parts: Vec<String> = key.split(' ').map(str::to_string).collect();
        if let Some(first) = parts.first() {
            by_first_word
                .entry(first.clone())
                .or_default()
                .push((parts.len(), parts, key.clone()));
        }
    }
    for candidates in by_first_word.values_mut() {
        candidates.sort_by(|left, right| right.0.cmp(&left.0).then(left.2.cmp(&right.2)));
    }
    let mut result: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for document in documents {
        if document.entry_id.trim().is_empty() {
            continue;
        }
        let body = words(document.text);
        if body.is_empty() {
            continue;
        }
        let mut found: BTreeSet<String> = BTreeSet::new();
        for start in 0..body.len() {
            if found.len() >= config.max_references_per_document {
                break;
            }
            let Some(candidates) = by_first_word.get(&body[start]) else {
                continue;
            };
            for (count, parts, key) in candidates {
                if found.len() >= config.max_references_per_document {
                    break;
                }
                let end = start + count;
                if end > body.len() || body[start..end] != parts[..] {
                    continue;
                }
                let Some(entries) = titles.get(key) else {
                    continue;
                };
                for target in entries {
                    if target != document.entry_id {
                        found.insert(target.clone());
                    }
                }
            }
        }
        if !found.is_empty() {
            result.insert(document.entry_id.to_string(), found);
        }
    }
    result
}

/// Appends references of the top ranked seeds after the original ranked order. The
/// original order is never changed; references only extend the candidate pool.
/// `allowed` is the frozen scope and targets outside it are ignored; an empty allowed
/// set allows nothing. `max_added` bounds how many referenced entries a query may gain.
pub fn expand_entry_order(
    ranked: &[String],
    references: &BTreeMap<String, Vec<String>>,
    max_seeds: usize,
    max_added: usize,
    allowed: &BTreeSet<String>,
) -> Vec<String> {
    let mut out = ranked.to_vec();
    let mut seen: BTreeSet<String> = out.iter().cloned().collect();
    let mut added = 0usize;
    for seed in ranked.iter().take(max_seeds.max(1)) {
        if added >= max_added {
            break;
        }
        let Some(targets) = references.get(seed) else {
            continue;
        };
        for target in targets {
            if added >= max_added {
                break;
            }
            if !allowed.contains(target) {
                continue;
            }
            if seen.insert(target.clone()) {
                out.push(target.clone());
                added += 1;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc<'a>(entry: &'a str, title: &'a str, text: &'a str) -> ReferenceDocument<'a> {
        ReferenceDocument { entry_id: entry, title, text }
    }

    #[test]
    fn text_naming_another_title_is_a_reference() {
        let documents = [
            doc("a", "Alpha", "We compare against Graph Retrieval on the same corpus."),
            doc("b", "Graph Retrieval", "A retrieval method."),
        ];
        let references = extract_references(&documents, ReferenceExtractionConfig::default());
        assert_eq!(references.get("a").unwrap().iter().cloned().collect::<Vec<_>>(), vec!["b".to_string()]);
        assert!(references.get("b").is_none());
    }

    #[test]
    fn title_normalisation_and_reference_cap_work() {
        let documents = [
            doc("a", "Alpha", "See RETRIEVAL-AUGMENTED   generation and One Two Three."),
            doc("b", "Retrieval-Augmented Generation", "x"),
            doc("c", "One Two Three", "x"),
        ];
        let references = extract_references(
            &documents,
            ReferenceExtractionConfig { max_references_per_document: 1, ..Default::default() },
        );
        assert_eq!(references.get("a").unwrap().len(), 1);
    }

    #[test]
    fn expansion_appends_after_original_order_without_duplicates() {
        let mut references = BTreeMap::new();
        references.insert("a".to_string(), vec!["b".to_string(), "c".to_string()]);
        let ranked = vec!["a".to_string(), "d".to_string()];
        let allowed: BTreeSet<String> = ["a", "b", "c", "d"].iter().map(|s| s.to_string()).collect();
        assert_eq!(
            expand_entry_order(&ranked, &references, 1, 10, &allowed),
            vec!["a".to_string(), "d".to_string(), "b".to_string(), "c".to_string()]
        );
    }

    #[test]
    fn expansion_respects_scope_and_added_cap() {
        let mut references = BTreeMap::new();
        references.insert("a".to_string(), vec!["b".to_string(), "x".to_string(), "c".to_string()]);
        let ranked = vec!["a".to_string()];
        let allowed: BTreeSet<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        assert_eq!(
            expand_entry_order(&ranked, &references, 1, 1, &allowed),
            vec!["a".to_string(), "b".to_string()]
        );
        assert_eq!(
            expand_entry_order(&ranked, &references, 1, 10, &allowed),
            vec!["a".to_string(), "b".to_string(), "c".to_string()]
        );
        let empty: BTreeSet<String> = BTreeSet::new();
        assert_eq!(
            expand_entry_order(&ranked, &references, 1, 10, &empty),
            vec!["a".to_string()]
        );
    }
}
