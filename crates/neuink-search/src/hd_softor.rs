//! HD-SoftOR document-channel fusion.
//!
//! P1 aligns text and visual scores (optional clipped logit for probability-calibrated
//! channels, then a population z-score, then Blom scaling for lists shorter than 25).
//! The application's text RRF and visual cosine channels use [`HdSoftorScoreMode::Natural`];
//! [`HdSoftorScoreMode::AutoLogit`] exists for probability-calibrated callers.
//! P2 reads reliability weights before the update and debias hubs with the R24
//! prior-positive Poisson 2-sigma gate. P3 maps the debiased z-scores to
//! non-negative evidence and mixes the two channels.
//!
//! The short-list scale uses Acklam's inverse normal. The research harness used
//! Abramowitz & Stegun 26.2.23; the two ratios differ by about 0.003 at M = 2
//! and by less than 1e-4 once M is at least 8. Lists of 25 or more are unscaled.

use std::collections::{HashMap, VecDeque};

use serde::{Deserialize, Serialize};

use neuink_config::{HdSoftorCandidateGate, HdSoftorScoreMap, HdSoftorSettings, HdSoftorVariant};

const BLOM_REFERENCE: usize = 25;

/// How P1 treats raw channel scores before canonical standardization.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HdSoftorScoreMode {
    /// Apply the endpoint-saturation logit heuristic for probability-like scores.
    AutoLogit,
    /// Keep natural scores unchanged, e.g. RRF decays or cosine similarities.
    Natural,
}

/// Ranked fusion of one query. `weights` is `None` when a channel was empty and
/// the tracker was left unchanged.
#[derive(Clone, Debug, PartialEq)]
pub struct HdSoftorFusion {
    pub ranked: Vec<(String, f64)>,
    pub weights: Option<(f32, f32)>,
    pub updated: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct OnlineHybridTracker {
    #[serde(default)]
    n_q: u64,
    #[serde(default)]
    n_md: u64,
    #[serde(default = "default_gap12")]
    g12_t: f64,
    #[serde(default = "default_gap12")]
    g12_v: f64,
    #[serde(default = "default_gap15")]
    g15_t: f64,
    #[serde(default = "default_gap15")]
    g15_v: f64,
    #[serde(default = "default_z1")]
    raw_z1_t: f64,
    #[serde(default = "default_z1")]
    raw_z1_v: f64,
    #[serde(default = "default_z1")]
    clean_z1_t: f64,
    #[serde(default = "default_z1")]
    clean_z1_v: f64,
    #[serde(default)]
    recent_t1: VecDeque<String>,
    #[serde(default)]
    recent_v1: VecDeque<String>,
    #[serde(default)]
    t_cnt: HashMap<String, u32>,
    #[serde(default)]
    v_cnt: HashMap<String, u32>,
    #[serde(default)]
    t_sum: HashMap<String, f64>,
    #[serde(default)]
    v_sum: HashMap<String, f64>,
    #[serde(default)]
    total_t_occ: u64,
    #[serde(default)]
    total_v_occ: u64,
    #[serde(default = "default_window")]
    ema_window: usize,
}

fn default_gap12() -> f64 {
    1.0
}

fn default_gap15() -> f64 {
    1.5
}

fn default_z1() -> f64 {
    2.0
}

fn default_window() -> usize {
    100
}

impl Default for OnlineHybridTracker {
    fn default() -> Self {
        Self {
            n_q: 0,
            n_md: 0,
            g12_t: default_gap12(),
            g12_v: default_gap12(),
            g15_t: default_gap15(),
            g15_v: default_gap15(),
            raw_z1_t: default_z1(),
            raw_z1_v: default_z1(),
            clean_z1_t: default_z1(),
            clean_z1_v: default_z1(),
            recent_t1: VecDeque::new(),
            recent_v1: VecDeque::new(),
            t_cnt: HashMap::new(),
            v_cnt: HashMap::new(),
            t_sum: HashMap::new(),
            v_sum: HashMap::new(),
            total_t_occ: 0,
            total_v_occ: 0,
            ema_window: default_window(),
        }
    }
}

impl OnlineHybridTracker {
    pub fn query_count(&self) -> u64 {
        self.n_q
    }

    pub fn multidoc_count(&self) -> u64 {
        self.n_md
    }
}

/// Acklam's rational approximation of the standard-normal quantile.
/// The published absolute error is below 1.15e-9 on (0, 1).
pub fn inv_normal_cdf(p: f64) -> f64 {
    let p = p.clamp(f64::MIN_POSITIVE, 1.0 - f64::EPSILON);
    const A: [f64; 6] = [
        -3.969683028665376e1,
        2.209460984245205e2,
        -2.759285104469687e2,
        1.383577518672690e2,
        -3.066479806614716e1,
        2.506628277459239e0,
    ];
    const B: [f64; 5] = [
        -5.447609879822406e1,
        1.615858368580409e2,
        -1.556989798598866e2,
        6.680131188771972e1,
        -1.328068155288572e1,
    ];
    const C: [f64; 6] = [
        -7.784894002430293e-3,
        -3.223964580411365e-1,
        -2.400758277161838e0,
        -2.549732539343734e0,
        4.374664141464968e0,
        2.938163982698783e0,
    ];
    const D: [f64; 4] = [
        7.784695709041462e-3,
        3.224671290700398e-1,
        2.445134137142996e0,
        3.754408661907416e0,
    ];
    const PLOW: f64 = 0.02425;
    const PHIGH: f64 = 1.0 - PLOW;

    if p < PLOW {
        let q = (-2.0 * p.ln()).sqrt();
        return (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5])
            / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0);
    }
    if p > PHIGH {
        let q = (-2.0 * (1.0 - p).ln()).sqrt();
        return -(((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5])
            / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0);
    }
    let q = p - 0.5;
    let r = q * q;
    (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q
        / (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1.0)
}

fn blom_expected_max(m: usize) -> f64 {
    if m <= 1 {
        return 1.0;
    }
    let m = m as f64;
    inv_normal_cdf((m - 0.375) / (m + 0.25))
}

/// Canonical z-scores. Statistics use the first `min(len, k_ref)` hits. A repeated
/// uid keeps the larger z. `score_mode` makes the probability-logit decision explicit:
/// channel scores that are not probabilities (RRF decays, cosine similarities) must
/// use [`HdSoftorScoreMode::Natural`].
pub fn canonical_z_blom(
    hits: &[(String, String, f32)],
    k_ref: usize,
    score_mode: HdSoftorScoreMode,
) -> HashMap<String, f64> {
    let finite: Vec<&(String, String, f32)> = hits.iter().filter(|hit| hit.2.is_finite()).collect();
    if finite.is_empty() || k_ref == 0 {
        return HashMap::new();
    }
    let m = finite.len().min(k_ref);
    let head: Vec<f64> = finite.iter().take(m).map(|hit| f64::from(hit.2)).collect();
    let lo = head.iter().copied().fold(f64::INFINITY, f64::min);
    let hi = head.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let probability = score_mode == HdSoftorScoreMode::AutoLogit
        && lo >= -1e-6
        && hi <= 1.0 + 1e-6
        && (lo < 0.02 || hi > 0.90);
    let mut head_nat = Vec::with_capacity(m);
    for score in &head {
        head_nat.push(if probability { logit(*score) } else { *score });
    }
    let mean = head_nat.iter().sum::<f64>() / m as f64;
    let variance = head_nat
        .iter()
        .map(|value| {
            let delta = value - mean;
            delta * delta
        })
        .sum::<f64>()
        / m as f64;
    let sd = variance.sqrt() + 1e-6;
    let scale = if (2..BLOM_REFERENCE).contains(&m) {
        blom_expected_max(BLOM_REFERENCE) / blom_expected_max(m)
    } else {
        1.0
    };
    let mut z_map = HashMap::new();
    for hit in finite {
        let natural = if probability {
            logit(f64::from(hit.2))
        } else {
            f64::from(hit.2)
        };
        let z = ((natural - mean) / sd) * scale;
        z_map
            .entry(hit.0.clone())
            .and_modify(|current: &mut f64| {
                if z > *current {
                    *current = z;
                }
            })
            .or_insert(z);
    }
    z_map
}

fn logit(score: f64) -> f64 {
    let p = score.clamp(1e-5, 1.0 - 1e-5);
    (p / (1.0 - p)).ln()
}

/// True when either channel's first 10 hits name at least two documents.
pub fn is_multidoc_stream(
    text_hits: &[(String, String, f32)],
    visual_hits: &[(String, String, f32)],
) -> bool {
    [text_hits, visual_hits].into_iter().any(|hits| {
        let mut docs = std::collections::BTreeSet::new();
        for (_, doc, _) in hits.iter().take(10) {
            docs.insert(doc.as_str());
            if docs.len() >= 2 {
                return true;
            }
        }
        false
    })
}

/// The fixed historical 3% diagnostic used by Stage 2b of the reference
/// implementation. It is intentionally independent of `candidate_gate`; stage
/// 2a may change candidate scores without changing the reliability history.
fn legacy_diagnostic_dehub(
    z_raw: &HashMap<String, f64>,
    cnt: &HashMap<String, u32>,
    sum: &HashMap<String, f64>,
    n_md: u64,
    is_multidoc: bool,
) -> HashMap<String, f64> {
    if !is_multidoc || n_md < 2 || z_raw.is_empty() {
        return z_raw.clone();
    }
    let denom_q = (n_md as f64).max(20.0);
    z_raw
        .iter()
        .map(|(uid, z)| {
            let count = cnt.get(uid).copied().unwrap_or(0);
            if count < 2 {
                return (uid.clone(), *z);
            }
            let mean = (sum.get(uid).copied().unwrap_or(0.0) / f64::from(count)).max(0.0);
            let frequency_gate = ((f64::from(count) / denom_q) / 0.03).min(1.0);
            (uid.clone(), z - frequency_gate * mean)
        })
        .collect()
}

fn null_calibrated_dehub(
    z_raw: &HashMap<String, f64>,
    cnt: &HashMap<String, u32>,
    sum: &HashMap<String, f64>,
    n_md: u64,
    total_occ: u64,
    is_multidoc: bool,
    gate: HdSoftorCandidateGate,
) -> HashMap<String, f64> {
    if gate == HdSoftorCandidateGate::Off || !is_multidoc || n_md < 2 || z_raw.is_empty() {
        return z_raw.clone();
    }
    let n_uniq = cnt.len();
    let c_bar = if n_uniq == 0 {
        0.0
    } else {
        total_occ as f64 / n_uniq as f64
    };
    let b = c_bar.max(1.0);
    let thresh = b + 2.0 * b.sqrt();
    z_raw
        .iter()
        .map(|(uid, z)| {
            let count = cnt.get(uid).copied().unwrap_or(0);
            if count < 2 {
                return (uid.clone(), *z);
            }
            let mean = (sum.get(uid).copied().unwrap_or(0.0) / f64::from(count)).max(0.0);
            let g = (1.0 - thresh / f64::from(count)).max(0.0);
            (uid.clone(), z - g * mean)
        })
        .collect()
}

fn softplus_stable(x: f64) -> f64 {
    if x > 30.0 {
        return x;
    }
    if x < -30.0 {
        return x.exp();
    }
    x.exp().ln_1p()
}

fn floor_evidence(z_map: &HashMap<String, f64>, score_map: HdSoftorScoreMap) -> HashMap<String, f64> {
    if z_map.is_empty() {
        return HashMap::new();
    }
    let min_z = z_map.values().copied().fold(f64::INFINITY, f64::min);
    let floor = min_z - 0.5;
    match score_map {
        HdSoftorScoreMap::Softplus => {
            let floor_sp = softplus_stable(floor);
            z_map
                .iter()
                .map(|(uid, z)| (uid.clone(), (softplus_stable(*z) - floor_sp).max(0.0)))
                .collect()
        }
        HdSoftorScoreMap::ReluZ => z_map
            .iter()
            .map(|(uid, z)| (uid.clone(), z.max(0.0)))
            .collect(),
        HdSoftorScoreMap::LinearFloor => z_map
            .iter()
            .map(|(uid, z)| (uid.clone(), (z - floor).max(0.0)))
            .collect(),
    }
}

fn window_diversity(recent: &VecDeque<String>, window: usize) -> f64 {
    let start = recent.len().saturating_sub(window.max(1));
    let mut counts: HashMap<&str, u32> = HashMap::new();
    let mut total = 0u32;
    for uid in recent.iter().skip(start) {
        *counts.entry(uid.as_str()).or_default() += 1;
        total += 1;
    }
    let n = (total as usize).max(2) as f64;
    let mut entropy = 0.0;
    for count in counts.values() {
        let p = f64::from(*count) / n;
        entropy -= p * p.ln();
    }
    entropy.exp() / n
}

fn reliability_weights(
    tracker: &OnlineHybridTracker,
    variant: HdSoftorVariant,
    is_multidoc: bool,
) -> (f64, f64) {
    let (eff_t, eff_v, clean_t, clean_v) = if is_multidoc && tracker.n_md >= 15 {
        let clean = |clean_z: f64, raw_z: f64| (clean_z / raw_z.max(1e-6)).clamp(0.1, 1.0);
        (
            window_diversity(&tracker.recent_t1, tracker.ema_window),
            window_diversity(&tracker.recent_v1, tracker.ema_window),
            clean(tracker.clean_z1_t, tracker.raw_z1_t),
            clean(tracker.clean_z1_v, tracker.raw_z1_v),
        )
    } else {
        (1.0, 1.0, 1.0, 1.0)
    };
    let (r_t, r_v) = match variant {
        HdSoftorVariant::Base => (
            tracker.g15_t * clean_t * eff_t.sqrt(),
            tracker.g15_v * clean_v * eff_v.sqrt(),
        ),
        HdSoftorVariant::Safe => (
            tracker.g12_t * clean_t * eff_t,
            tracker.g12_v * clean_v * eff_v,
        ),
    };
    let r_t2 = r_t * r_t;
    let r_v2 = r_v * r_v;
    let w_t = r_t2 / (r_t2 + r_v2 + 1e-12);
    (w_t, 1.0 - w_t)
}

fn fuse_value(w_t: f64, e_t: f64, w_v: f64, e_v: f64, alpha: f64) -> f64 {
    w_t * e_t + w_v * e_v + alpha * w_t * w_v * (e_t * e_v).max(0.0).sqrt()
}

fn order_stats(z_map: &HashMap<String, f64>) -> (f64, f64, f64) {
    if z_map.is_empty() {
        return (0.0, 0.0, 0.0);
    }
    let mut values: Vec<f64> = z_map.values().copied().collect();
    values.sort_by(|left, right| right.total_cmp(left));
    let top = values[0];
    if values.len() < 2 {
        return (top, 0.0, 0.0);
    }
    let gap12 = values[0] - values[1];
    let gap15 = values[0] - values[4.min(values.len() - 1)];
    (top, gap12, gap15)
}

fn ema(previous: f64, sample: f64, alpha: f64) -> f64 {
    (1.0 - alpha) * previous + alpha * sample.max(0.0)
}

fn push_recent(buffer: &mut VecDeque<String>, uid: &str, window: usize) {
    if uid.is_empty() {
        return;
    }
    buffer.push_back(uid.to_string());
    let cap = window.max(2);
    while buffer.len() > cap {
        buffer.pop_front();
    }
}

/// Scores both channels, then updates the tracker. An empty channel returns the
/// text uid order and does not touch the tracker. `score_mode` declares the P1
/// score semantics; the unified pipeline passes [`HdSoftorScoreMode::Natural`] for
/// RRF votes and cosine similarities.
pub fn score_and_update(
    tracker: &mut OnlineHybridTracker,
    config: &HdSoftorSettings,
    text_hits: &[(String, String, f32)],
    visual_hits: &[(String, String, f32)],
    score_mode: HdSoftorScoreMode,
) -> HdSoftorFusion {
    let text_hits: Vec<(String, String, f32)> = text_hits
        .iter()
        .filter(|hit| hit.2.is_finite())
        .cloned()
        .collect();
    let visual_hits: Vec<(String, String, f32)> = visual_hits
        .iter()
        .filter(|hit| hit.2.is_finite())
        .cloned()
        .collect();
    if text_hits.is_empty() || visual_hits.is_empty() {
        return HdSoftorFusion {
            ranked: text_hits
                .iter()
                .map(|(uid, _, score)| (uid.clone(), f64::from(*score)))
                .collect(),
            weights: None,
            updated: false,
        };
    }

    let is_multidoc = is_multidoc_stream(&text_hits, &visual_hits);
    let z_text = canonical_z_blom(&text_hits, BLOM_REFERENCE, score_mode);
    let z_visual = canonical_z_blom(&visual_hits, BLOM_REFERENCE, score_mode);
    let (w_t, w_v) = reliability_weights(tracker, config.variant, is_multidoc);
    let z_text_deb = null_calibrated_dehub(
        &z_text,
        &tracker.t_cnt,
        &tracker.t_sum,
        tracker.n_md,
        tracker.total_t_occ,
        is_multidoc,
        config.candidate_gate,
    );
    let z_visual_deb = null_calibrated_dehub(
        &z_visual,
        &tracker.v_cnt,
        &tracker.v_sum,
        tracker.n_md,
        tracker.total_v_occ,
        is_multidoc,
        config.candidate_gate,
    );
    let e_text = floor_evidence(&z_text_deb, config.score_map);
    let e_visual = floor_evidence(&z_visual_deb, config.score_map);
    let mut uids = std::collections::BTreeSet::new();
    uids.extend(z_text.keys().cloned());
    uids.extend(z_visual.keys().cloned());
    let alpha = f64::from(config.alpha);
    let mut ranked: Vec<(String, f64)> = uids
        .into_iter()
        .map(|uid| {
            let score = fuse_value(
                w_t,
                e_text.get(&uid).copied().unwrap_or(0.0),
                w_v,
                e_visual.get(&uid).copied().unwrap_or(0.0),
                alpha,
            );
            (uid, score)
        })
        .collect();
    ranked.sort_by(|left, right| right.1.total_cmp(&left.1).then_with(|| left.0.cmp(&right.0)));

    let (raw_t, _, _) = order_stats(&z_text);
    let (raw_v, _, _) = order_stats(&z_visual);
    let z_text_diag = legacy_diagnostic_dehub(
        &z_text,
        &tracker.t_cnt,
        &tracker.t_sum,
        tracker.n_md,
        is_multidoc,
    );
    let z_visual_diag = legacy_diagnostic_dehub(
        &z_visual,
        &tracker.v_cnt,
        &tracker.v_sum,
        tracker.n_md,
        is_multidoc,
    );
    let (clean_t, gap12_t, gap15_t) = order_stats(&z_text_diag);
    let (clean_v, gap12_v, gap15_v) = order_stats(&z_visual_diag);
    let alpha_ema = f64::from(config.ema_alpha);
    tracker.n_q = tracker.n_q.saturating_add(1);
    tracker.g12_t = ema(tracker.g12_t, gap12_t, alpha_ema);
    tracker.g12_v = ema(tracker.g12_v, gap12_v, alpha_ema);
    tracker.g15_t = ema(tracker.g15_t, gap15_t, alpha_ema);
    tracker.g15_v = ema(tracker.g15_v, gap15_v, alpha_ema);
    tracker.raw_z1_t = ema(tracker.raw_z1_t, raw_t, alpha_ema);
    tracker.raw_z1_v = ema(tracker.raw_z1_v, raw_v, alpha_ema);
    tracker.clean_z1_t = ema(tracker.clean_z1_t, clean_t, alpha_ema);
    tracker.clean_z1_v = ema(tracker.clean_z1_v, clean_v, alpha_ema);
    tracker.ema_window = config.ema_window.max(2);
    if is_multidoc {
        tracker.n_md = tracker.n_md.saturating_add(1);
        push_recent(
            &mut tracker.recent_t1,
            text_hits.first().map(|hit| hit.0.as_str()).unwrap_or(""),
            tracker.ema_window,
        );
        push_recent(
            &mut tracker.recent_v1,
            visual_hits.first().map(|hit| hit.0.as_str()).unwrap_or(""),
            tracker.ema_window,
        );
        for (uid, z) in &z_text {
            *tracker.t_sum.entry(uid.clone()).or_default() += *z;
            let count = tracker.t_cnt.entry(uid.clone()).or_default();
            *count = count.saturating_add(1);
        }
        for (uid, z) in &z_visual {
            *tracker.v_sum.entry(uid.clone()).or_default() += *z;
            let count = tracker.v_cnt.entry(uid.clone()).or_default();
            *count = count.saturating_add(1);
        }
        tracker.total_t_occ = tracker.total_t_occ.saturating_add(z_text.len() as u64);
        tracker.total_v_occ = tracker.total_v_occ.saturating_add(z_visual.len() as u64);
    }

    let w_t_f = w_t as f32;
    HdSoftorFusion {
        ranked,
        weights: Some((w_t_f, 1.0 - w_t_f)),
        updated: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(actual: f64, expected: f64) {
        assert!(
            (actual - expected).abs() < 1e-9,
            "{actual} != {expected} (delta {})",
            (actual - expected).abs()
        );
    }

    fn near_score(actual: f64, expected: f64) {
        assert!(
            (actual - expected).abs() < 1e-6,
            "{actual} != {expected} (delta {})",
            (actual - expected).abs()
        );
    }

    #[test]
    fn acklam_matches_known_normal_quantiles() {
        near(inv_normal_cdf(0.5), 0.0);
        let upper = inv_normal_cdf(0.975);
        assert!((upper - 1.959963984540054).abs() < 2e-9);
        near(upper, 1.959963986120195);
    }

    #[test]
    fn blom_z_matches_the_logit_and_population_reference() {
        let long: Vec<(String, String, f32)> = (0..25)
            .map(|index| {
                (
                    format!("u{index}"),
                    format!("d{index}"),
                    (2.5 - index as f32 * 0.07) as f32,
                )
            })
            .collect();
        let z = canonical_z_blom(&long, 25, HdSoftorScoreMode::AutoLogit);
        // Channel scores are f32, so the f64 reference is matched to 1e-6.
        near_score(z["u0"], 1.664097291979);
        near_score(z["u24"], -1.664097291979);

        let short = vec![
            ("a".into(), "d".into(), 0.91_f32),
            ("b".into(), "d".into(), 0.42),
            ("c".into(), "d".into(), 0.11),
            ("e".into(), "d".into(), 0.01),
        ];
        let z = canonical_z_blom(&short, 25, HdSoftorScoreMode::AutoLogit);
        near_score(z["a"], 2.589365466189);
        near_score(z["b"], 0.631845694323);
        near_score(z["c"], -0.680861335831);
        near_score(z["e"], -2.540349824681);
    }

    #[test]
    fn natural_scores_skip_the_probability_heuristic() {
        // RRF-like values are below 0.02 but are rank votes, not probabilities.
        let hits = vec![
            ("a".into(), "d".into(), 0.0272_f32),
            ("b".into(), "d".into(), 0.0161),
            ("c".into(), "d".into(), 0.0159),
        ];
        // Derive the expected natural z from the current Blom helper so changing the
        // normal-quantile approximation (for example Acklam to A&S) does not make this
        // assertion brittle.
        let raw: Vec<f64> = hits.iter().map(|hit| f64::from(hit.2)).collect();
        let mean = raw.iter().sum::<f64>() / raw.len() as f64;
        let variance = raw
            .iter()
            .map(|value| (value - mean).powi(2))
            .sum::<f64>()
            / raw.len() as f64;
        let scale = blom_expected_max(BLOM_REFERENCE) / blom_expected_max(raw.len());
        let expected = |index: usize| ((raw[index] - mean) / (variance.sqrt() + 1e-6)) * scale;
        let natural = canonical_z_blom(&hits, 25, HdSoftorScoreMode::Natural);
        near_score(natural["a"], expected(0));
        near_score(natural["b"], expected(1));
        near_score(natural["c"], expected(2));
        let automatic = canonical_z_blom(&hits, 25, HdSoftorScoreMode::AutoLogit);
        assert!((automatic["a"] - natural["a"]).abs() > 1e-4);
    }

    #[test]
    fn duplicate_uids_keep_the_larger_z() {
        let hits = vec![
            ("u".into(), "d".into(), 0.20_f32),
            ("v".into(), "d".into(), 0.50),
            ("u".into(), "d".into(), 0.90),
        ];
        let z = canonical_z_blom(&hits, 25, HdSoftorScoreMode::AutoLogit);
        assert!(z["u"] > z["v"]);
    }

    #[test]
    fn a_singleton_list_is_zero() {
        let z = canonical_z_blom(
            &[("only".into(), "d".into(), 0.4)],
            25,
            HdSoftorScoreMode::AutoLogit,
        );
        near(z["only"], 0.0);
    }

    #[test]
    fn prior_positive_gate_does_not_insert_the_current_uid() {
        let cnt = HashMap::from([("hub".into(), 10_u32)]);
        let sum = HashMap::from([("hub".into(), 20.0)]);
        let z = HashMap::from([("hub".into(), 2.0), ("fresh".into(), 1.0)]);
        let before = cnt.len();
        let deb = null_calibrated_dehub(
            &z,
            &cnt,
            &sum,
            20,
            10,
            true,
            HdSoftorCandidateGate::PoissonD2,
        );
        assert_eq!(cnt.len(), before);
        assert!(!cnt.contains_key("fresh"));
        near(deb["hub"], 2.0);
        near(deb["fresh"], 1.0);
    }

    #[test]
    fn uniform_history_and_single_doc_scope_do_not_gate() {
        let cnt: HashMap<String, u32> = (0..70).map(|i| (format!("p{i}"), 70)).collect();
        let sum: HashMap<String, f64> = (0..70).map(|i| (format!("p{i}"), 70.0 * 1.5)).collect();
        let total = cnt.values().map(|count| u64::from(*count)).sum();
        let z = HashMap::from([("p0".into(), 2.0), ("p1".into(), 1.0)]);
        let deb = null_calibrated_dehub(
            &z,
            &cnt,
            &sum,
            200,
            total,
            true,
            HdSoftorCandidateGate::PoissonD2,
        );
        assert_eq!(deb, z);

        let hub = null_calibrated_dehub(
            &HashMap::from([("p0".into(), 2.0)]),
            &HashMap::from([("p0".into(), 100)]),
            &HashMap::from([("p0".into(), 200.0)]),
            200,
            100,
            false,
            HdSoftorCandidateGate::PoissonD2,
        );
        near(hub["p0"], 2.0);
    }

    #[test]
    fn a_true_hub_is_pulled_down_by_the_poisson_gate() {
        let mut cnt: HashMap<String, u32> = (0..500).map(|i| (format!("p{i}"), 5)).collect();
        cnt.insert("hub".into(), 80);
        let sum: HashMap<String, f64> = cnt
            .iter()
            .map(|(uid, count)| (uid.clone(), f64::from(*count) * 1.6))
            .collect();
        let total = cnt.values().map(|count| u64::from(*count)).sum();
        let deb = null_calibrated_dehub(
            &HashMap::from([("hub".into(), 2.2), ("p1".into(), 1.0)]),
            &cnt,
            &sum,
            200,
            total,
            true,
            HdSoftorCandidateGate::PoissonD2,
        );
        near(2.2 - deb["hub"], 0.878896363099 * 1.6);
        near(deb["p1"], 1.0);
        assert!(deb["hub"] < 2.2 - 1.3);
    }

    #[test]
    fn softplus_floor_matches_the_frozen_transform() {
        let z = HashMap::from([("a".into(), 2.0), ("b".into(), 0.5)]);
        let evidence = floor_evidence(&z, HdSoftorScoreMap::Softplus);
        near(evidence["a"], 1.433780830483);
        near(evidence["b"], 0.280929803620);
        let relu = floor_evidence(
            &HashMap::from([("a".into(), 1.0), ("b".into(), -0.2)]),
            HdSoftorScoreMap::ReluZ,
        );
        near(relu["a"], 1.0);
        near(relu["b"], 0.0);
        let linear = floor_evidence(
            &HashMap::from([("a".into(), 1.0), ("b".into(), -0.2)]),
            HdSoftorScoreMap::LinearFloor,
        );
        near(linear["a"], 1.7);
        near(linear["b"], 0.5);
        near(fuse_value(0.5, 4.0, 0.5, 1.0, 2.0), 3.5);
    }

    #[test]
    fn weights_are_read_before_the_update_and_an_empty_channel_is_ignored() {
        let mut tracker = OnlineHybridTracker::default();
        let config = HdSoftorSettings::default();
        let text = vec![
            ("a".into(), "a".into(), 1.4_f32),
            ("b".into(), "b".into(), 0.2),
        ];
        let visual = vec![
            ("b".into(), "b".into(), 1.1_f32),
            ("a".into(), "a".into(), 0.3),
        ];
        let first = score_and_update(
            &mut tracker,
            &config,
            &text,
            &visual,
            HdSoftorScoreMode::Natural,
        );
        assert!(first.updated);
        let (w_t, w_v) = first.weights.unwrap();
        near(f64::from(w_t), 0.5);
        near(f64::from(w_v), 0.5);
        assert_eq!(tracker.n_q, 1);
        assert_eq!(tracker.n_md, 1);
        assert!(tracker.t_cnt.contains_key("a"));
        assert!(!tracker.t_cnt.contains_key("missing"));

        let skipped = score_and_update(
            &mut tracker,
            &config,
            &text,
            &[],
            HdSoftorScoreMode::Natural,
        );
        assert!(!skipped.updated);
        assert!(skipped.weights.is_none());
        assert_eq!(tracker.n_q, 1);
        assert_eq!(tracker.n_md, 1);
    }

    #[test]
    fn safe_and_base_use_different_gap_and_diversity_exponents() {
        let mut tracker = OnlineHybridTracker::default();
        tracker.n_md = 15;
        tracker.ema_window = 100;
        tracker.g12_t = 2.0;
        tracker.g12_v = 1.0;
        tracker.g15_t = 3.0;
        tracker.g15_v = 1.0;
        for index in 0..15 {
            tracker.recent_t1.push_back(format!("t{index}"));
            tracker.recent_v1.push_back("same".into());
        }
        let (safe_t, _) = reliability_weights(&tracker, HdSoftorVariant::Safe, true);
        let (base_t, _) = reliability_weights(&tracker, HdSoftorVariant::Base, true);
        let eff_v: f64 = 1.0 / 15.0;
        let safe_r_t = 2.0_f64;
        let safe_r_v = eff_v;
        let base_r_t = 3.0_f64;
        let base_r_v = eff_v.sqrt();
        near(
            safe_t,
            safe_r_t.powi(2) / (safe_r_t.powi(2) + safe_r_v.powi(2) + 1e-12),
        );
        near(
            base_t,
            base_r_t.powi(2) / (base_r_t.powi(2) + base_r_v.powi(2) + 1e-12),
        );
        assert!((safe_t - base_t).abs() > 1e-3);
    }

    #[test]
    fn the_top1_window_forgets_uids_outside_ema_window() {
        let mut tracker = OnlineHybridTracker::default();
        let mut config = HdSoftorSettings::default();
        config.ema_window = 2;
        for (index, uid) in ["a", "b", "c"].into_iter().enumerate() {
            let text = vec![
                (uid.into(), "d1".into(), 1.0_f32),
                ("other".into(), "d2".into(), 0.1),
            ];
            let visual = vec![
                (format!("v{index}"), "d1".into(), 0.8_f32),
                ("v-other".into(), "d2".into(), 0.2),
            ];
            score_and_update(
                &mut tracker,
                &config,
                &text,
                &visual,
                HdSoftorScoreMode::Natural,
            );
        }
        assert_eq!(tracker.recent_t1.len(), 2);
        assert_eq!(
            tracker.recent_t1.iter().cloned().collect::<Vec<_>>(),
            vec!["b".to_string(), "c".to_string()]
        );
        assert_eq!(tracker.n_md, 3);
    }

    #[test]
    fn a_single_document_stream_does_not_count_hub_history() {
        let mut tracker = OnlineHybridTracker::default();
        let config = HdSoftorSettings::default();
        let text = vec![("p".into(), "paper".into(), 0.8_f32)];
        let visual = vec![("page".into(), "paper".into(), 0.7_f32)];
        let fused = score_and_update(
            &mut tracker,
            &config,
            &text,
            &visual,
            HdSoftorScoreMode::Natural,
        );
        assert!(fused.updated);
        assert_eq!(tracker.n_q, 1);
        assert_eq!(tracker.n_md, 0);
        assert!(tracker.t_cnt.is_empty());
    }

    #[test]
    fn gate_off_leaves_a_repeated_hub_untouched() {
        let mut tracker = OnlineHybridTracker::default();
        tracker.n_md = 30;
        tracker.t_cnt.insert("hub".into(), 80);
        tracker.t_sum.insert("hub".into(), 80.0 * 1.6);
        tracker.total_t_occ = 80;
        let mut config = HdSoftorSettings::default();
        config.candidate_gate = HdSoftorCandidateGate::Off;
        let z = HashMap::from([("hub".into(), 2.2)]);
        let deb = null_calibrated_dehub(
            &z,
            &tracker.t_cnt,
            &tracker.t_sum,
            tracker.n_md,
            tracker.total_t_occ,
            true,
            config.candidate_gate,
        );
        near(deb["hub"], 2.2);
    }

    fn reliability_history_tracker() -> OnlineHybridTracker {
        let mut tracker = OnlineHybridTracker::default();
        tracker.n_q = 200;
        tracker.n_md = 200;
        for index in 0..100 {
            let uid = format!("p{index}");
            tracker.t_cnt.insert(uid.clone(), 2);
            tracker.t_sum.insert(uid.clone(), 3.2);
            tracker.v_cnt.insert(uid.clone(), 2);
            tracker.v_sum.insert(uid.clone(), 3.2);
        }
        tracker.t_cnt.insert("hub".into(), 80);
        tracker.t_sum.insert("hub".into(), 80.0 * 1.6);
        tracker.v_cnt.insert("hub".into(), 80);
        tracker.v_sum.insert("hub".into(), 80.0 * 1.6);
        tracker.total_t_occ = 280;
        tracker.total_v_occ = 280;
        tracker
    }

    #[test]
    fn reliability_history_is_independent_of_candidate_gate() {
        let base = reliability_history_tracker();
        let mut d2 = base.clone();
        let mut off = base;
        let text = vec![
            ("hub".into(), "d1".into(), 0.9_f32),
            ("fresh".into(), "d2".into(), 0.2),
        ];
        let visual = vec![
            ("hub".into(), "d1".into(), 0.8_f32),
            ("fresh".into(), "d2".into(), 0.3),
        ];
        let mut cfg_d2 = HdSoftorSettings::default();
        cfg_d2.candidate_gate = HdSoftorCandidateGate::PoissonD2;
        let mut cfg_off = HdSoftorSettings::default();
        cfg_off.candidate_gate = HdSoftorCandidateGate::Off;
        score_and_update(&mut d2, &cfg_d2, &text, &visual, HdSoftorScoreMode::Natural);
        score_and_update(&mut off, &cfg_off, &text, &visual, HdSoftorScoreMode::Natural);
        assert_eq!(d2.g12_t, off.g12_t);
        assert_eq!(d2.g12_v, off.g12_v);
        assert_eq!(d2.g15_t, off.g15_t);
        assert_eq!(d2.g15_v, off.g15_v);
        assert_eq!(d2.raw_z1_t, off.raw_z1_t);
        assert_eq!(d2.raw_z1_v, off.raw_z1_v);
        assert_eq!(d2.clean_z1_t, off.clean_z1_t);
        assert_eq!(d2.clean_z1_v, off.clean_z1_v);
    }
}
