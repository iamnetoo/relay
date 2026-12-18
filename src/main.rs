use anyhow::{Context, Result, anyhow, bail, ensure};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap as Map, BTreeSet as Set},
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tempfile::{NamedTempFile, tempdir};
type Files = Map<String, String>;

macro_rules! re {
    ($r:literal) => {{
        static R: std::sync::LazyLock<Regex> = std::sync::LazyLock::new(|| Regex::new($r).unwrap());
        &*R
    }};
}
mod bundle;
mod evals;
mod hooks;
mod mutations;
mod pipeline;
mod repository;
mod review;
mod runner;
mod validation;
mod workspace;
use workspace::*;
fn hash(s: impl AsRef<[u8]>) -> String {
    Sha256::digest(s.as_ref())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn elapsed(t: Instant) -> f64 {
    (t.elapsed().as_secs_f64() * 100000.).round() / 100.
}
fn env_or(k: &str, d: &str) -> String {
    env::var(k).unwrap_or_else(|_| d.to_owned())
}
fn s(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn text(v: &V) -> Result<&str> {
    v.as_str().context("Expected a string")
}
fn push(v: &mut V, item: V) {
    if v.is_null() {
        *v = json!([])
    }
    v.as_array_mut().expect("internal list").push(item)
}
fn argv(v: &V) -> Result<Vec<String>> {
    let a: Vec<String> = serde_json::from_value(v.clone())?;
    ensure!(
        !a.is_empty() && !a[0].is_empty() && !a.iter().any(|x| x.contains('\0')),
        "Invalid argv"
    );
    Ok(a)
}
#[derive(Default)]
struct Args {
    opts: Map<String, Vec<String>>,
    pos: Vec<String>,
}
impl Args {
    fn parse(mut args: impl Iterator<Item = String>) -> Result<Self> {
        let mut a = Self::default();
        while let Some(k) = args.next() {
            if !k.starts_with("--") {
                a.pos.push(k);
                continue;
            }
            let (name, inline) = k[2..]
                .split_once('=')
                .map_or((&k[2..], None), |(x, y)| (x, Some(y)));
            let flag = matches!(
                name,
                "dry-run"
                    | "no-hooks"
                    | "apply"
                    | "implementation"
                    | "no-mutations"
                    | "yes"
                    | "live"
                    | "json"
                    | "serial"
                    | "quality-only"
                    | "blind"
                    | "fast-recheck"
                    | "include-control"
                    | "allow-incomplete"
                    | "from-source"
            );
            let v = if flag {
                ensure!(inline.is_none(), "Unexpected value for --{name}");
                String::new()
            } else if let Some(v) = inline {
                v.into()
            } else {
                args.next()
                    .filter(|v| !v.starts_with("--"))
                    .with_context(|| format!("Missing --{name} value"))?
            };
            ensure!(
                flag || !v.is_empty() || name == "reviewer",
                "Empty --{name}"
            );
            ensure!(
                matches!(
                    name,
                    "file" | "task" | "scenario" | "input" | "reference" | "model"
                ) || !a.has(name),
                "Duplicate --{name}"
            );
            a.opts.entry(name.into()).or_default().push(v)
        }
        Ok(a)
    }
    fn validate(&self, allowed: &str, max: usize) -> Result<()> {
        ensure!(self.pos.len() <= max, "Unexpected argument");
        for k in self.opts.keys() {
            ensure!(
                allowed.split_whitespace().any(|x| x == k),
                "Unknown option --{k}"
            )
        }
        Ok(())
    }
    fn get<'a>(&'a self, k: &str, d: &'a str) -> &'a str {
        self.opts.get(k).map_or(d, |v| v[0].as_str())
    }
    fn required(&self, k: &str) -> Result<&str> {
        let x = self.get(k, "");
        ensure!(!x.trim().is_empty(), "Missing --{k}");
        Ok(x)
    }
    fn has(&self, k: &str) -> bool {
        self.opts.contains_key(k)
    }
    fn num(&self, k: &str, default: &str, max: u64) -> Result<u64> {
        self.get(k, default)
            .parse::<u64>()
            .ok()
            .filter(|x| (1..=max).contains(x))
            .with_context(|| format!("Invalid --{k}"))
    }
    fn root(&self) -> Result<PathBuf> {
        let p = fs::canonicalize(self.get("project", "."))?;
        ensure!(p.is_dir(), "Expected project directory");
        Ok(p)
    }
}
const HELP: &str = "Relay — engineering workflows
relay init [--project DIR] [--target codex|claude|cursor|generic|all] [--dry-run] [--no-hooks]
relay doctor | status [--project DIR]
relay context [--project DIR] [--head REF]
relay review [--project DIR] [--base REF] [--head REF] [--mode MODE] [--focus NAMES] [--previous REPORT.json]
relay review report --input FILE|- [--input FILE ...] [same scope options] [--format json|markdown|text] [--github OWNER/REPO]
relay review render --input REPORT.json|- [--format markdown|text|json] [--github OWNER/REPO]
Review plans and reports are local. Supply completed review observations to report.
relay validation --task TEXT [--project DIR] [--file PATH ...]
relay run --writer COMMAND --reviewer COMMAND --verify COMMAND [--project DIR]
    [--task TEXT] [--file PATH ...] [--apply] [--rounds 2] [--timeout 120000]
    [--quality-reviewer COMMAND|off] [--test-reviewer COMMAND|off] [--no-mutations]
COMMAND is a JSON argument array. Writers and reviewers also accept codex or claude.
relay build [--output DIR] | validate | version
relay update [--version VERSION] | uninstall
relay eval [offline|review|hooks|anti-slop|live|quality|performance|report|study|calibration] [--dry-run]
relay eval review [--dry-run | --input RESULTS.json | --include-control]
Real evals require --live. See evals/README.md.";
fn main() -> std::process::ExitCode {
    let mut args = env::args().skip(1);
    let cmd = args.next().unwrap_or_default();
    let rest: Vec<_> = args.collect();
    if cmd == "hook" {
        hooks::entry(&rest);
        return std::process::ExitCode::SUCCESS;
    }
    if matches!(cmd.as_str(), "" | "help" | "--help" | "-h")
        || rest.iter().any(|x| x == "--help" || x == "-h")
    {
        println!("{HELP}");
        return std::process::ExitCode::SUCCESS;
    }
    if matches!(cmd.as_str(), "version" | "--version" | "-V") {
        println!("relay {}", env!("CARGO_PKG_VERSION"));
        return std::process::ExitCode::SUCCESS;
    }
    let args = Args::parse(rest.into_iter());
    if cmd == "review" {
        return match args.and_then(|a| review::dispatch(&a)) {
            Ok(output) => {
                println!("{output}");
                std::process::ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("Relay: {e:#}");
                std::process::ExitCode::FAILURE
            }
        };
    }
    let result = args.and_then(|a| match cmd.as_str() {
        "init" | "install" | "build" | "validate" | "doctor" | "status" | "update"
        | "uninstall" => bundle::dispatch(&cmd, &a),
        "context" => repository::inspect(&a, None),
        "validation" => validation::preview(&a),
        "run" => Ok(pipeline::run(&a)),
        "eval" => evals::dispatch(&a),
        _ => bail!("Unknown command. See relay --help"),
    });
    match result {
        Ok(v) => {
            println!("{}", serde_json::to_string_pretty(&v).unwrap());
            if v["status"] != "blocked" && v["pass"] != false {
                return std::process::ExitCode::SUCCESS;
            }
        }
        Err(e) => eprintln!("Relay: {e:#}"),
    }
    std::process::ExitCode::FAILURE
}
