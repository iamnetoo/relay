//! Read-only code review. The host supplies observations, never commands to execute.
use super::*;
mod reconcile;
mod render;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scope {
    pub base: String,
    pub head: Option<String>,
    pub includes_local_changes: bool,
    pub from: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq, Ord, PartialOrd, Serialize, Deserialize)]
enum Severity {
    P0,
    P1,
    P2,
    P3,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Risk {
    Critical,
    High,
    Medium,
    Low,
}

#[derive(Clone, Copy, PartialEq, Eq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Confidence {
    High,
    Medium,
    Low,
}

#[derive(Clone, Copy, PartialEq, Eq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Level {
    Reproduced,
    Tested,
    Traced,
    Unverified,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Action {
    RequestChange,
    BreakingChange,
    Suggestion,
    Question,
    Note,
    Praise,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Side {
    Base,
    #[default]
    Head,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Candidate {
    key: String,
    reviewer: String,
    title: String,
    #[serde(default)]
    summary: String,
    path: String,
    line: u32,
    #[serde(default)]
    end_line: Option<u32>,
    #[serde(default)]
    side: Side,
    category: String,
    severity: Severity,
    risk: Risk,
    confidence: Confidence,
    action: Action,
    level: Level,
    problem: String,
    impact: String,
    evidence: String,
    challenge: String,
    #[serde(default)]
    recommendation: String,
    #[serde(default)]
    snippet: String,
    #[serde(default)]
    snippet_language: String,
    #[serde(default)]
    diff: String,
    #[serde(default)]
    required: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Decision {
    Confirm,
    Reject,
    Partial,
    Resolved,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Check {
    key: String,
    reviewer: String,
    decision: Decision,
    level: Level,
    evidence: String,
    #[serde(default)]
    select: Option<String>,
    #[serde(default)]
    independent: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Submission {
    review_id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    language: Language,
    reviewed: Set<String>,
    roles: Set<String>,
    findings: Vec<Candidate>,
    #[serde(default)]
    checks: Vec<Check>,
    #[serde(default)]
    gaps: Set<String>,
}

#[derive(Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Language {
    #[default]
    En,
    Pt,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Status {
    New,
    StillOpen,
    PartiallyFixed,
    Resolved,
    Regression,
    NeedsRecheck,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    status: Status,
    revision: Option<String>,
    finding: Candidate,
    sources: Set<String>,
    corroboration: Vec<Candidate>,
    pending: Option<Pending>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Pending {
    MissingObservation,
    Disagreement,
    InsufficientEvidence,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Report {
    kind: String,
    review_id: String,
    title: String,
    language: Language,
    pub scope: Scope,
    focus: Set<String>,
    mode: String,
    roles: Set<String>,
    reviewed: Set<String>,
    gaps: Set<String>,
    findings: Vec<Entry>,
    checks: Vec<Check>,
    verdict: String,
}

#[derive(Default)]
pub struct History {
    pub previous: Option<Report>,
    pub digest: Option<String>,
}

impl History {
    fn load(input: &str) -> Result<Self> {
        let mut v = read_json(input)?;
        let digest = v
            .as_object_mut()
            .and_then(|m| m.remove("digest"))
            .context("Missing report digest")?;
        ensure!(
            digest == hash(serde_json::to_vec(&v)?),
            "Report digest mismatch. Use an unchanged JSON snapshot."
        );
        let r: Report = serde_json::from_value(v)?;
        ensure!(r.kind == "relay-review/v1", "Unsupported report format");
        let valid_sha = |v: &str| re!(r"^(?:[a-f0-9]{40}|[a-f0-9]{64})$").is_match(v);
        ensure!(
            valid_sha(&r.scope.base)
                && r.scope.head.as_deref().is_none_or(valid_sha)
                && r.scope.from.as_deref().is_none_or(valid_sha),
            "Invalid report revisions"
        );
        let mut ids = Set::new();
        for e in &r.findings {
            ensure!(
                e.id == reconcile::identity(&e.finding.key) && ids.insert(&e.id),
                "Invalid finding identity"
            );
            reconcile::validate(&e.finding)?;
        }
        ensure!(
            r.verdict == reconcile::verdict(&r),
            "Inconsistent review verdict"
        );
        Ok(Self {
            previous: Some(r),
            digest: Some(text(&digest)?.into()),
        })
    }
    pub fn recheck(&self) -> Vec<V> {
        self.previous
            .iter()
            .flat_map(|p| &p.findings)
            .map(|e| {
                json!({"id":e.id,"key":e.finding.key,"path":e.finding.path,"line":e.finding.line,
                "revision":e.revision,"status":e.status,"title":e.finding.title})
            })
            .collect()
    }
}

pub fn read_json(path: &str) -> Result<V> {
    const LIMIT: u64 = 8 * 1024 * 1024;
    let mut bytes = vec![];
    if path == "-" {
        io::stdin().take(LIMIT + 1).read_to_end(&mut bytes)?;
    } else {
        ensure!(
            fs::symlink_metadata(path)?.is_file(),
            "Expected a regular JSON file"
        );
        fs::File::open(path)?
            .take(LIMIT + 1)
            .read_to_end(&mut bytes)?;
    }
    ensure!(bytes.len() as u64 <= LIMIT, "Review input exceeds 8 MiB");
    Ok(serde_json::from_slice(&bytes)?)
}

fn format_report(r: &Report, a: &Args) -> Result<String> {
    let github = a.get("github", "");
    if !github.is_empty() {
        ensure!(
            re!(r"^[a-zA-Z0-9_-]+/[a-zA-Z0-9_][a-zA-Z0-9._-]*$").is_match(github),
            "Expected --github OWNER/REPO"
        );
    }
    match a.get("format", "markdown") {
        "json" => {
            let mut v = serde_json::to_value(r)?;
            v["digest"] = json!(hash(serde_json::to_vec(&v)?));
            let out = serde_json::to_string_pretty(&v)?;
            ensure!(out.len() < 8 * 1024 * 1024, "Report exceeds 8 MiB");
            Ok(out)
        }
        "markdown" => Ok(render::report(r, github, true)),
        "text" => Ok(render::report(r, github, false)),
        _ => bail!("Use --format markdown, text or json"),
    }
}

fn submissions(a: &Args) -> Result<Submission> {
    a.required("input")?;
    let files = &a.opts["input"];
    ensure!(
        files.iter().filter(|p| p.as_str() == "-").count()
            + usize::from(a.get("previous", "") == "-")
            <= 1,
        "Only one input can use stdin"
    );
    let mut rows = files.iter().map(|file| -> Result<Submission> {
        let row: Submission = serde_json::from_value(read_json(file)?)?;
        ensure!(
            row.findings.iter().all(|f| row.roles.contains(&f.reviewer)),
            "Unknown reviewer in input"
        );
        Ok(row)
    });
    let mut combined = rows.next().context("Missing --input")??;
    for next in rows {
        let next = next?;
        ensure!(
            combined.review_id == next.review_id
                && combined.language == next.language
                && combined.title == next.title,
            "Different review scopes, titles or languages"
        );
        combined.roles.extend(next.roles);
        combined.reviewed.extend(next.reviewed);
        combined.findings.extend(next.findings);
        combined.checks.extend(next.checks);
        combined.gaps.extend(next.gaps);
    }
    Ok(combined)
}

pub fn dispatch(a: &Args) -> Result<String> {
    match a.pos.first().map(String::as_str) {
        Some("render") => {
            a.validate("input format github", 1)?;
            ensure!(
                a.opts.get("input").is_none_or(|paths| paths.len() == 1),
                "Render one report at a time"
            );
            let history = History::load(a.required("input")?)?;
            return format_report(history.previous.as_ref().unwrap(), a);
        }
        Some("report") => a.validate(
            "project base head mode focus previous input format github",
            1,
        )?,
        None => a.validate("project base head mode focus previous", 0)?,
        _ => bail!("Use relay review, relay review report or relay review render"),
    }
    let observations = if a.pos.is_empty() {
        None
    } else {
        Some(submissions(a)?)
    };
    let history = if a.has("previous") {
        History::load(a.required("previous")?)?
    } else {
        History::default()
    };
    let plan = repository::inspect(a, Some(&history))?;
    if let Some(prev) = &history.previous {
        let focus: Set<String> = serde_json::from_value(plan["plan"]["focus"].clone())?;
        ensure!(
            prev.gaps.is_empty() && focus == prev.focus,
            "Previous review incomplete or focus changed. Start a full review."
        );
    }
    let Some(observations) = observations else {
        return Ok(serde_json::to_string_pretty(&plan)?);
    };
    let r = reconcile::run(&plan, history.previous, observations)?;
    validate_anchors(&r, &a.root()?)?;
    format_report(&r, a)
}

fn validate_anchors(r: &Report, dir: &Path) -> Result<()> {
    let root = PathBuf::from(git(dir, &["rev-parse", "--show-toplevel"])?.trim_end());
    let mut lengths = Map::new();
    for entry in &r.findings {
        if matches!(entry.status, Status::Resolved | Status::NeedsRecheck) {
            continue;
        }
        for f in std::iter::once(&entry.finding).chain(&entry.corroboration) {
            let revision = match f.side {
                Side::Base => Some(r.scope.from.as_ref().unwrap_or(&r.scope.base)),
                Side::Head if r.scope.includes_local_changes => None,
                Side::Head => r.scope.head.as_ref(),
            };
            let key = (revision, &f.path);
            let count = if let Some(count) = lengths.get(&key) {
                *count
            } else {
                let source = if let Some(sha) = revision {
                    git(&root, &["cat-file", "blob", &format!("{sha}:{}", f.path)])?
                } else {
                    read(&root, &f.path)?.context("Cannot verify working tree anchor")?
                };
                let n = source.lines().count();
                lengths.insert(key, n);
                n
            };
            ensure!(
                f.end_line.unwrap_or(f.line) as usize <= count,
                "Line outside the cited file for {}",
                f.key
            );
        }
    }
    Ok(())
}
