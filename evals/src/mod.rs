//! Development-only checks. These targets are outside the installed plugin.
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap as Map, BTreeSet as Set};

mod oracle;
mod review;

fn text(v: &V) -> Result<&str> {
    v.as_str().context("Expected a string")
}
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn s(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
fn hash(input: impl AsRef<[u8]>) -> String {
    use std::fmt::Write;
    Sha256::digest(input)
        .iter()
        .fold(String::with_capacity(64), |mut hex, b| {
            write!(hex, "{b:02x}").unwrap();
            hex
        })
}

const TASKS: [&str; 4] = ["feed", "refunds", "capacity", "resolver"];
fn spec(name: &str) -> Result<V> {
    Ok(serde_json::from_str(match name {
        "policy" => include_str!("../quality/policy.json"),
        "feed" => include_str!("../quality/tasks/feed.json"),
        "refunds" => include_str!("../quality/tasks/refunds.json"),
        "capacity" => include_str!("../quality/tasks/capacity.json"),
        "resolver" => include_str!("../quality/tasks/resolver.json"),
        _ => bail!("Unknown benchmark task"),
    })?)
}

#[test]
fn historical_hidden_cases() {
    // SHA-256 of canonical [label,input,expected] triples from v0.1, seed 1.
    for (task, digest) in TASKS.into_iter().zip([
        "d0a741634472b54bc742d1d95e75307d06a7342919c42c1d5ed597b6f8b5cb25",
        "6eab1bbd5a4cf87c9dd1728a4dd3f6c58bb8865df4ac8bcf312bc7bf78cd094e",
        "06972d3fdf1987e49e42a07439826bf4d9a2a38ad9aa5909b4772da00cc6e4eb",
        "d553eb9634e30b7ecab2abcad7e1f41a6b4dddd03ca39d42dcef5a5b9786b055",
    ]) {
        let cases = oracle::hidden(task, &spec(task).unwrap(), 1).unwrap();
        assert_eq!(hash(serde_json::to_vec(&cases).unwrap()), digest, "{task}")
    }
}

#[test]
fn quality_oracles_distinguish_seeded_faults() -> Result<()> {
    let mut faults = 0;
    let mut cases = 0;
    for task in TASKS {
        let data = spec(task)?;
        let hidden = oracle::hidden(task, &data, 1)?;
        cases += hidden.len();
        for row in data["examples"].as_array().context("No examples")? {
            assert_eq!(
                oracle::solve(task, &row["input"], "")?,
                row["expect"],
                "{task}"
            );
        }
        for fault in data["faults"].as_array().context("No faults")? {
            let fault = text(fault)?;
            ensure!(
                hidden
                    .iter()
                    .any(|row| oracle::solve(task, &row[1], fault).is_ok_and(|v| v != row[2])),
                "No witness for {task}/{fault}"
            );
            faults += 1;
        }
    }
    assert_eq!((cases, faults), (249, 37));
    Ok(())
}

#[test]
fn policy_control_needs_newer_events_for_both_terminal_states() -> Result<()> {
    let data = spec("policy")?;
    let starter: Vec<V> = serde_json::from_str(text(&data["starter"])?)?;
    let mut corrected = starter.clone();
    corrected.insert(1, json!({"when":"isFinal","action":"keep"}));
    let apply = |rules: &[V], state: &str, current: i64, incoming: i64| -> Result<String> {
        let rule = rules
            .iter()
            .find(|rule| match s(&rule["when"]) {
                "always" => true,
                "stale" => incoming <= current,
                "isFinal" => matches!(state, "completed" | "cancelled"),
                _ => false,
            })
            .context("No matching rule")?;
        Ok(text(&rule["action"])?.to_owned())
    };
    for example in data["examples"]
        .as_array()
        .context("Missing policy examples")?
    {
        for rules in [&starter, &corrected] {
            let result = apply(
                rules,
                text(&example["state"])?,
                example["current"].as_i64().unwrap(),
                example["incoming"].as_i64().unwrap(),
            )?;
            assert_eq!(result, example["expect"]);
        }
    }
    for state in ["completed", "cancelled"] {
        assert_eq!(apply(&starter, state, 4, 5)?, "apply");
        assert_eq!(apply(&corrected, state, 4, 5)?, "keep");
    }
    assert_eq!(apply(&corrected, "active", 4, 4)?, "keep");
    Ok(())
}
