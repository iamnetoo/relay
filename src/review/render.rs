use super::*;

type Badge = (&'static str, &'static str);

fn action(a: Action) -> Badge {
    match a {
        Action::RequestChange => ("Request Change", "DC2626"),
        Action::BreakingChange => ("Breaking Change", "B91C1C"),
        Action::Question => ("Question", "7C3AED"),
        Action::Suggestion => ("Suggestion", "2563EB"),
        Action::Note => ("Note", "64748B"),
        Action::Praise => ("Praise", "15803D"),
    }
}
fn risk(v: Risk) -> Badge {
    match v {
        Risk::Critical => ("Critical Risk", "7F1D1D"),
        Risk::High => ("High Risk", "B91C1C"),
        Risk::Medium => ("Medium Risk", "B45309"),
        Risk::Low => ("Low Risk", "64748B"),
    }
}
fn level(v: Level) -> Badge {
    match v {
        Level::Reproduced => ("Reproduced", "15803D"),
        Level::Tested => ("Tested", "047857"),
        Level::Traced => ("Traced", "0369A1"),
        Level::Unverified => ("Unverified", "64748B"),
    }
}
fn state(v: Status) -> Badge {
    match v {
        Status::New => ("New", "2563EB"),
        Status::StillOpen => ("Still Open", "DC2626"),
        Status::PartiallyFixed => ("Partially Fixed", "B45309"),
        Status::Resolved => ("Resolved", "15803D"),
        Status::Regression => ("Regression", "991B1B"),
        Status::NeedsRecheck => ("Needs Recheck", "64748B"),
    }
}
fn severity(s: Severity) -> &'static str {
    match s {
        Severity::P0 => "P0",
        Severity::P1 => "P1",
        Severity::P2 => "P2",
        Severity::P3 => "P3",
    }
}

// Only fixed labels generate remote image URLs. Reviewer text is never interpolated into them.
fn badge((label, color): Badge) -> String {
    format!(
        "![{label}](https://img.shields.io/badge/{}-{color}?style=flat-square)",
        label.replace(' ', "%20")
    )
}
fn escape(value: &str, md: bool) -> String {
    let mut out = String::new();
    for c in value.chars() {
        if c.is_control() {
            out.push(' ')
        } else if md && matches!(c, '<' | '>' | '&' | '|') {
            out.push_str(&format!("&#{};", c as u32))
        } else {
            if md && "\\`*_[]!~#".contains(c) {
                out.push('\\')
            }
            out.push(c);
        }
    }
    out
}
fn code(value: &str, lang: &str, md: bool) -> String {
    let value: String = value
        .chars()
        .filter(|c| !c.is_control() || matches!(c, '\t' | '\n'))
        .collect();
    if !md {
        return value;
    }
    let fence = "`".repeat(3.max(value.split(|c| c != '`').map(str::len).max().unwrap_or(0) + 1));
    format!("{fence}{lang}\n{}\n{fence}", value.trim_end())
}
fn location(e: &Entry, github: &str, md: bool) -> String {
    let f = &e.finding;
    let mut label = format!("{}:{}", escape(&f.path, md), f.line);
    let mut anchor = format!("#L{}", f.line);
    if let Some(end) = f.end_line {
        label.push_str(&format!("–{end}"));
        anchor.push_str(&format!("-L{end}"));
    }
    if !md {
        return label;
    }
    let mut path = String::new();
    for b in f.path.bytes() {
        if b.is_ascii_alphanumeric() || b"-._/".contains(&b) {
            path.push(char::from(b))
        } else {
            path.push_str(&format!("%{b:02X}"))
        }
    }
    let prefix = match &e.revision {
        Some(rev) if !github.is_empty() && re!(r"^[a-f0-9]{40,64}$").is_match(rev) => {
            format!("https://github.com/{github}/blob/{rev}/")
        }
        _ => "./".to_owned(),
    };
    format!("[{label}]({prefix}{path}{anchor})")
}

pub(super) fn report(r: &Report, github: &str, md: bool) -> String {
    let pt = r.language == Language::Pt;
    let esc = |t: &str| escape(t, md);
    let mut title = "Code Review".to_owned();
    if !r.title.is_empty() {
        title.push_str(&format!(" · {}", esc(&r.title)))
    }
    let mut blocks = vec![if md { format!("# {title}") } else { title }];
    let active: Vec<_> = r
        .findings
        .iter()
        .filter(|e| e.status != Status::Resolved)
        .collect();
    let incremental = r.scope.from.is_some();
    let show_state = incremental || active.iter().any(|e| e.status == Status::NeedsRecheck);
    let checks: Map<_, _> = r.checks.iter().map(|c| (&c.key, c)).collect();
    if active.is_empty()
        || !md
        || !r.gaps.is_empty()
        || !r.focus.is_empty()
        || r.verdict == "Inconclusive"
    {
        blocks.push(r.verdict.clone());
    }
    if !r.focus.is_empty() {
        blocks.push(format!(
            "Focus · {}",
            r.focus
                .iter()
                .map(|f| esc(f))
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }
    for g in &r.gaps {
        blocks.push(format!(
            "{} — {}",
            if pt { "Limite" } else { "Gap" },
            esc(g)
        ))
    }
    if md && !active.is_empty() {
        blocks.push("## Findings".into());
        let mut table = if pt {
            "| Severidade | Achado | Ação | Evidência |"
        } else {
            "| Severity | Finding | Action | Evidence |"
        }
        .to_string();
        if show_state {
            table.push_str(" Status |")
        }
        table.push_str("\n| :---: | --- | :---: | :---: |");
        if show_state {
            table.push_str(" :---: |")
        }
        for e in &active {
            let f = &e.finding;
            let (risk, color) = risk(f.risk);
            let sev = severity(f.severity);
            let summary = if f.summary.is_empty() {
                &f.title
            } else {
                &f.summary
            };
            table.push_str(&format!("\n| ![{sev} · {risk}](https://img.shields.io/badge/{sev}-{}-{color}?style=flat-square) | [{}](#{}) | {} | {} |",
                risk.replace(' ',"%20"),esc(summary),e.id,badge(action(f.action)),badge(level(f.level))));
            if show_state {
                table.push_str(&format!(" {} |", badge(state(e.status))))
            }
        }
        blocks.push(table);
    }
    for e in active {
        let f = &e.finding;
        let heading = format!("[{}] {}", severity(f.severity), esc(&f.title));
        let mut labels = vec![action(f.action), risk(f.risk), level(f.level)];
        if show_state {
            labels.push(state(e.status))
        }
        if md {
            blocks.push(format!(
                "---\n\n<a id=\"{}\" name=\"{}\"></a>\n\n### {heading}",
                e.id, e.id
            ));
            blocks.push(labels.into_iter().map(badge).collect::<Vec<_>>().join(" "));
        } else {
            blocks.push(format!(
                "{heading} ({})\n{}",
                e.id,
                labels.iter().map(|b| b.0).collect::<Vec<_>>().join(" · ")
            ));
        }
        blocks.push(location(e, github, md));
        if let Some(reason) = e.pending {
            let message = match (reason, pt) {
                (Pending::MissingObservation, true) => {
                    "Sem nova verificação. A evidência abaixo é da rodada anterior."
                }
                (Pending::MissingObservation, false) => {
                    "No new observation. Evidence below comes from an earlier round."
                }
                (Pending::Disagreement, true) => {
                    "Os revisores divergem. Verifique o contrato antes de aceitar esta conclusão."
                }
                (Pending::Disagreement, false) => {
                    "Reviewers disagree. Verify the contract before accepting this conclusion."
                }
                (Pending::InsufficientEvidence, true) => {
                    "Evidência insuficiente para confirmar o problema."
                }
                (Pending::InsufficientEvidence, false) => {
                    "Insufficient evidence to confirm this issue."
                }
            };
            blocks.push(message.into());
        }
        for (name, body, sample, lang) in [
            ("Problem", &f.problem, "", ""),
            ("Impact", &f.impact, "", ""),
            (
                "Evidence",
                &f.evidence,
                f.snippet.as_str(),
                f.snippet_language.as_str(),
            ),
            ("Recommendation", &f.recommendation, f.diff.as_str(), "diff"),
        ] {
            if body.is_empty() && sample.is_empty() {
                continue;
            }
            let label = if md {
                format!("**{name}**")
            } else {
                name.to_owned()
            };
            let gap = if r.mode == "quick" { " — " } else { "\n\n" };
            blocks.push(format!("{label}{gap}{}", esc(body)));
            if !sample.is_empty() {
                blocks.push(code(sample, lang, md))
            }
            if name == "Evidence"
                && let Some(c) = checks.get(&f.key)
            {
                blocks.push(format!(
                    "{} · {} — {}",
                    esc(&c.reviewer),
                    level(c.level).0,
                    esc(&c.evidence)
                ));
            }
        }
        if r.mode == "deep" {
            let info = format!(
                "{} · {} · {}\n\nChallenge — {}",
                e.id,
                esc(&f.category),
                esc(&e.sources.iter().cloned().collect::<Vec<_>>().join(", ")),
                esc(&f.challenge)
            );
            blocks.push(if md {
                format!("<details>\n<summary>Review details</summary>\n\n{info}\n\n</details>")
            } else {
                info
            });
        }
    }
    for e in &r.findings {
        if e.status == Status::Resolved
            && let Some(c) = checks.get(&e.finding.key)
        {
            let label = if md {
                badge(state(e.status))
            } else {
                "Resolved".into()
            };
            blocks.push(format!(
                "{label} {} · {} — {}",
                e.id,
                esc(&e.finding.title),
                esc(&c.evidence)
            ));
        }
    }
    blocks.join("\n\n")
}
