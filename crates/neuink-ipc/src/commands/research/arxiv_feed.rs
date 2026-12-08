use super::arxiv_query::split_version;
use neuink_domain::paper::{ArxivMetadata, Paper};
use quick_xml::{events::Event, name::ResolveResult, NsReader};
use serde::Deserialize;

#[derive(Deserialize)]
struct Feed {
    #[serde(default, rename = "totalResults")]
    total: Option<u64>,
    #[serde(default, rename = "startIndex")]
    start: Option<u64>,
    #[serde(default, rename = "itemsPerPage")]
    page_size: Option<u64>,
    #[serde(default)]
    entry: Vec<AtomPaper>,
}

#[derive(Deserialize)]
struct AtomPaper {
    id: String,
    title: String,
    summary: String,
    #[serde(default)]
    published: String,
    #[serde(default)]
    updated: Option<String>,
    #[serde(default)]
    author: Vec<Author>,
    #[serde(default)]
    category: Vec<Category>,
    #[serde(default)]
    primary_category: Option<Category>,
    #[serde(default)]
    doi: Option<String>,
    #[serde(default)]
    comment: Option<String>,
    #[serde(default)]
    journal_ref: Option<String>,
}

#[derive(Deserialize)]
struct Author {
    name: String,
}

#[derive(Deserialize)]
struct Category {
    #[serde(rename = "@term")]
    term: String,
}

pub struct Page {
    pub papers: Vec<Paper>,
    pub total: Option<u64>,
    pub start: Option<u64>,
    pub page_size: Option<u64>,
}

pub fn parse_page(xml: &str) -> Result<Page, &'static str> {
    let (feed, pdf_links) = read_feed(xml)?;
    for paper in &feed.entry {
        if chrono::DateTime::parse_from_rfc3339(&paper.published).is_err()
            || paper
                .updated
                .as_ref()
                .is_some_and(|value| chrono::DateTime::parse_from_rfc3339(value).is_err())
        {
            return Err("invalid_feed");
        }
    }
    let mut papers = convert(feed.entry).map_err(|_| "invalid_feed")?;
    for (paper, has_pdf) in papers.iter_mut().zip(pdf_links) {
        paper.pdf_url = has_pdf.then(|| pdf_url(&paper.id));
    }
    Ok(Page {
        papers,
        total: feed.total,
        start: feed.start,
        page_size: feed.page_size,
    })
}

fn read_feed(xml: &str) -> Result<(Feed, Vec<bool>), &'static str> {
    let mut reader = NsReader::from_str(xml);
    reader.config_mut().expand_empty_elements = true;
    let mut depth = 0u32;
    let mut root = false;
    // arXiv can put a DOI link after other entry fields and the earlier PDF link.
    let mut entry_has_pdf = None;
    let mut pdf_links = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                match (depth, e.local_name().as_ref()) {
                    (0, b"feed") if !root => {
                        root = match reader.resolver().resolve_element(e.name()).0 {
                            // Keep unqualified feeds compatible with the legacy parser.
                            ResolveResult::Unbound => true,
                            ResolveResult::Bound(namespace) => {
                                namespace.as_ref() == b"http://www.w3.org/2005/Atom"
                            }
                            ResolveResult::Unknown(_) => false,
                        };
                        if !root {
                            return Err("invalid_feed");
                        }
                    }
                    (0, _) => return Err("invalid_feed"),
                    (1, b"entry") => entry_has_pdf = Some(false),
                    (2, b"link") if entry_has_pdf == Some(false) => {
                        let is_pdf = e
                            .try_get_attribute("title")
                            .map_err(|_| "invalid_feed")?
                            .is_some_and(|attribute| attribute.value.as_ref() == b"pdf");
                        entry_has_pdf = Some(
                            is_pdf
                                && e.try_get_attribute("href")
                                    .map_err(|_| "invalid_feed")?
                                    .is_some_and(|attribute| !attribute.value.is_empty()),
                        );
                    }
                    _ => {}
                }
                depth += 1;
            }
            Ok(Event::End(_)) => {
                depth = depth.checked_sub(1).ok_or("invalid_feed")?;
                if depth == 1 {
                    pdf_links.extend(entry_has_pdf.take());
                }
            }
            Ok(Event::Eof) if root && depth == 0 => break,
            Ok(Event::DocType(_) | Event::Eof) => return Err("invalid_feed"),
            Ok(Event::Text(t)) if depth == 0 && !t.iter().all(u8::is_ascii_whitespace) => {
                return Err("invalid_feed")
            }
            Ok(_) => {}
            Err(_) => return Err("invalid_feed"),
        }
    }
    let feed: Feed = quick_xml::de::from_str(xml).map_err(|_| "invalid_feed")?;
    if feed.entry.iter().any(|p| p.id.contains("/api/errors")) {
        return Err("upstream_query_error");
    }
    if feed.entry.len() != pdf_links.len() {
        return Err("invalid_feed");
    }
    Ok((feed, pdf_links))
}

pub(super) fn parse_legacy(xml: &str) -> Result<Vec<Paper>, String> {
    let (mut feed, _) = read_feed(xml).map_err(|_| "arXiv 响应格式无效")?;
    if feed.entry.is_empty()
        && feed.total.is_some_and(|total| total > feed.start.unwrap_or(0))
    {
        return Err("arXiv 响应缺少论文条目".into());
    }
    feed.entry.truncate(20);
    if feed.entry.iter().any(|paper| paper.published.trim().is_empty()) {
        return Err("arXiv 缺少发表时间".into());
    }
    convert(feed.entry)
}

#[cfg(test)]
pub fn parse_arxiv(xml: &str) -> Result<Vec<super::arxiv_paper::ArxivPaper>, String> {
    use neuink_domain::paper::SearchHit;

    let feed: Feed = quick_xml::de::from_str(xml).map_err(|_| "arXiv 响应格式无效")?;
    if feed.entry.iter().any(|entry| entry.published.is_empty()) {
        return Err("arXiv 缺少发表时间".into());
    }
    Ok(convert(feed.entry)?
        .into_iter()
        .map(|paper| {
            super::arxiv_paper::ArxivPaper::from(&SearchHit {
                paper,
                evidence_level: "abstract".into(),
                rank: None,
            })
        })
        .collect())
}

pub(super) fn pdf_url(id: &str) -> String {
    let id = id.strip_prefix("arxiv:").unwrap_or(id);
    format!("https://arxiv.org/pdf/{id}")
}

fn convert(entries: impl IntoIterator<Item = AtomPaper>) -> Result<Vec<Paper>, String> {
    entries
        .into_iter()
        .map(|p| {
            let id =
                p.id.split("/abs/")
                    .nth(1)
                    .ok_or("arXiv 璁烘枃鏍囪瘑鏃犳晥")?;
            if id.is_empty()
                || id.len() > 100
                || !id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || ".-/".contains(c))
                || id.contains("..")
            {
                return Err("arXiv 璁烘枃鏍囪瘑鏃犳晥".into());
            }
            let (base_id, _) = split_version(id);
            Ok(Paper {
                id: format!("arxiv:{id}"),
                title: p.title.split_whitespace().collect::<Vec<_>>().join(" "),
                authors: p.author.into_iter().map(|a| a.name).collect(),
                year: p.published.get(..4).map(str::to_owned),
                abstract_text: Some(p.summary),
                doi: p.doi,
                url: format!("https://arxiv.org/abs/{id}"),
                pdf_url: None,
                provider: "arxiv".into(),
                arxiv: Some(ArxivMetadata {
                    base_id: Some(base_id.to_string()),
                    categories: Some(p.category.into_iter().map(|c| c.term).collect()),
                    primary_category: p.primary_category.map(|c| c.term),
                    published: (!p.published.is_empty()).then_some(p.published),
                    updated: p.updated,
                    comment: p.comment,
                    journal_ref: p.journal_ref,
                }),
            })
        })
        .collect()
}
