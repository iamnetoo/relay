use super::*;

// The coordinator assigns a semantic key, not a line number or a paraphrase of the title.
pub(super) fn identity(key: &str) -> String {
    format!("F-{}", &hash(format!("relay-review/v1/{key}"))[..16])
}

fn nonblank(t: &str) -> bool {
    !t.trim().is_empty()
        && !t
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
}

pub(super) fn validate(f: &Candidate) -> Result<()> {
    ensure!(
        re!(r"^[a-z0-9][a-z0-9._/-]{0,159}$").is_match(&f.key),
        "Use a stable lowercase cause key"
    );
    ensure!(
        !sensitive(&f.path)
            && !f.path.contains(['\\', ':', '\n', '\r', '\t'])
            && !f.path.split('/').any(|p| matches!(p, "" | "." | ".."))
            && f.line > 0
            && f.end_line.is_none_or(|end| end >= f.line),
        "Invalid review anchor"
    );
    ensure!(
        re!(r"^[a-zA-Z0-9_+-]{0,32}$").is_match(&f.snippet_language),
        "Invalid code language"
    );
    ensure!(
        [
            &f.reviewer,
            &f.title,
            &f.category,
            &f.path,
            &f.problem,
            &f.impact,
            &f.evidence,
            &f.challenge
        ]
        .iter()
        .all(|v| nonblank(v)),
        "Missing finding evidence or challenge for {}",
        f.key
    );
    ensure!(
        !f.title.contains('\n') && f.title.len() <= 256 && !f.reviewer.contains('\n'),
        "Use a short single-line title and reviewer"
    );
    ensure!(
        !matches!(
            f.action,
            Action::RequestChange | Action::BreakingChange | Action::Suggestion
        ) || nonblank(&f.recommendation),
        "Missing recommendation"
    );
    ensure!(
        !matches!(f.action, Action::Praise | Action::Note | Action::Question)
            || (!f.required && f.severity >= Severity::P2),
        "Non-defect actions cannot be blockers"
    );
    Ok(())
}

impl Entry {
    fn confirmed_defect(&self) -> bool {
        !matches!(self.status, Status::Resolved | Status::NeedsRecheck)
            && !matches!(
                self.finding.action,
                Action::Praise | Action::Note | Action::Question
            )
    }
}

pub(super) fn verdict(r: &Report) -> &'static str {
    if r.findings.iter().any(|e| {
        e.confirmed_defect()
            && (e.finding.severity <= Severity::P1
                || e.finding.required
                || matches!(
                    e.finding.action,
                    Action::RequestChange | Action::BreakingChange
                ))
    }) {
        "Request changes"
    } else if !r.gaps.is_empty()
        || r.findings.iter().any(|e| {
            e.status == Status::NeedsRecheck
                || (e.status != Status::Resolved && e.finding.action == Action::Question)
        })
    {
        "Inconclusive"
    } else if r.findings.iter().any(Entry::confirmed_defect) {
        "Comments"
    } else {
        "No verified blockers"
    }
}

fn current_entry(
    mut group: Vec<Candidate>,
    prior: Option<Entry>,
    check: Option<&Check>,
    scope: &Scope,
) -> Result<Option<Entry>> {
    // Sort before choosing the lead so parallel return order cannot change the report.
    group.sort_by(|a, b| {
        (
            a.confidence == Confidence::Low,
            a.level,
            a.confidence,
            a.severity,
            &a.reviewer,
        )
            .cmp(&(
                b.confidence == Confidence::Low,
                b.level,
                b.confidence,
                b.severity,
                &b.reviewer,
            ))
    });
    let mut sources = prior
        .as_ref()
        .map(|e| e.sources.clone())
        .unwrap_or_default();
    let mut seen = Set::new();
    for f in &group {
        ensure!(
            seen.insert(&f.reviewer),
            "Each reviewer must group its own duplicate causes"
        );
        sources.insert(f.reviewer.clone());
    }
    if let Some(c) = check {
        ensure!(
            nonblank(&c.reviewer) && nonblank(&c.evidence) && c.level != Level::Unverified,
            "Verification requires evidence"
        );
        ensure!(
            !c.independent || !sources.contains(&c.reviewer),
            "A reviewer cannot independently verify its own claim"
        );
        if c.decision == Decision::Reject {
            ensure!(
                prior.is_none() && !group.is_empty() && c.select.is_none(),
                "Reject only new candidates. Recheck prior findings explicitly."
            );
            return Ok(None);
        }
    }
    if group.is_empty() {
        let mut e = prior.context("Verification references an unknown cause")?;
        if let Some(c) = check {
            ensure!(
                c.decision == Decision::Resolved && c.select.is_none(),
                "Supply the current finding to confirm or partially fix it"
            );
            e.status = Status::Resolved;
            e.pending = None;
        } else if e.status != Status::Resolved {
            // A missing observation may simply reflect the narrower incremental scope.
            e.status = Status::NeedsRecheck;
            e.pending = Some(Pending::MissingObservation);
        }
        return Ok(Some(e));
    }
    let disputed = group.iter().any(|f| {
        f.action != group[0].action
            || f.severity != group[0].severity
            || f.required != group[0].required
            || f.risk != group[0].risk
    });
    let selected = check.and_then(|c| c.select.as_deref());
    let index = match selected {
        Some(name) => group
            .iter()
            .position(|f| f.reviewer == name)
            .context("Selected reviewer did not submit this cause")?,
        None => 0,
    };
    let f = group.remove(index);
    let decision = check.map(|c| c.decision);
    ensure!(
        decision != Some(Decision::Resolved),
        "A resolved cause cannot have current findings"
    );
    ensure!(
        decision != Some(Decision::Partial)
            || prior.as_ref().is_some_and(|e| e.status != Status::Resolved),
        "Partial requires a previously open finding"
    );
    let pending = if disputed && selected.is_none() {
        Some(Pending::Disagreement)
    } else if f.confidence == Confidence::Low || f.level == Level::Unverified {
        Some(Pending::InsufficientEvidence)
    } else {
        None
    };
    let status = if pending.is_some() {
        Status::NeedsRecheck
    } else if decision == Some(Decision::Partial) {
        Status::PartiallyFixed
    } else {
        match prior.map(|e| e.status) {
            Some(Status::Resolved) => Status::Regression,
            Some(_) => Status::StillOpen,
            None => Status::New,
        }
    };
    let revision = match f.side {
        Side::Base => Some(scope.from.as_ref().unwrap_or(&scope.base).clone()),
        Side::Head if scope.includes_local_changes => None,
        Side::Head => scope.head.clone(),
    };
    Ok(Some(Entry {
        id: identity(&f.key),
        status,
        revision,
        finding: f,
        sources,
        corroboration: group,
        pending,
    }))
}

pub(super) fn run(plan: &V, previous: Option<Report>, input: Submission) -> Result<Report> {
    ensure!(
        input.review_id == plan["reviewId"],
        "Stale review. Replan the exact scope."
    );
    let scope: Scope = serde_json::from_value(plan["scope"].clone())?;
    let paths: Set<String> = arr(&plan["changes"])
        .iter()
        .map(|v| s(&v["path"]).into())
        .collect();
    ensure!(
        input.reviewed.is_subset(&paths),
        "Reviewed paths outside the comparison"
    );
    ensure!(
        !input.roles.is_empty()
            && input.roles.iter().all(|r| nonblank(r))
            && input.gaps.iter().all(|g| nonblank(g)),
        "Name actual roles and material gaps"
    );
    let mut gaps = input.gaps;
    if scope.includes_local_changes {
        for p in arr(&plan["plan"]["contentNotScanned"]) {
            gaps.insert(format!("Unpinned content outside the scan — {}", s(p)));
        }
    }
    for p in paths.difference(&input.reviewed) {
        gaps.insert(format!("Not reviewed — {p}"));
    }
    if paths.is_empty() && previous.is_none() {
        gaps.insert("Empty comparison".into());
    }
    let mut prior = Map::new();
    if let Some(r) = previous {
        for e in r.findings {
            prior.insert(e.finding.key.clone(), e);
        }
    }
    let mut groups: Map<String, Vec<Candidate>> = Map::new();
    for f in input.findings {
        validate(&f)?;
        ensure!(
            input.reviewed.contains(&f.path)
                || prior
                    .get(&f.key)
                    .is_some_and(|e: &Entry| e.finding.path == f.path),
            "Finding outside reviewed scope"
        );
        groups.entry(f.key.clone()).or_default().push(f);
    }
    let mut checks = Map::new();
    for c in input.checks {
        ensure!(
            checks.insert(c.key.clone(), c).is_none(),
            "Duplicate verification"
        );
    }
    let keys: Set<_> = groups.keys().chain(prior.keys()).cloned().collect();
    ensure!(
        checks.keys().all(|k| keys.contains(k)),
        "Unknown verification key"
    );
    let mut findings = vec![];
    for key in keys {
        if let Some(entry) = current_entry(
            groups.remove(&key).unwrap_or_default(),
            prior.remove(&key),
            checks.get(&key),
            &scope,
        )? {
            findings.push(entry);
        }
    }
    findings.sort_by_key(|e| {
        (
            e.status == Status::Resolved,
            e.finding.severity,
            e.finding.confidence,
            e.id.clone(),
        )
    });
    let mut report = Report {
        kind: "relay-review/v1".into(),
        review_id: input.review_id,
        title: input.title,
        language: input.language,
        scope,
        mode: text(&plan["plan"]["mode"])?.into(),
        focus: serde_json::from_value(plan["plan"]["focus"].clone())?,
        roles: input.roles,
        reviewed: input.reviewed,
        gaps,
        findings,
        checks: checks.into_values().collect(),
        verdict: String::new(),
    };
    report.verdict = verdict(&report).into();
    Ok(report)
}
