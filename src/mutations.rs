use super::*;
pub fn candidates(root: &Path, chunks: &[Chunk]) -> Result<Vec<V>> {
    let mut files = Map::<&str, Vec<&Chunk>>::new();
    for c in chunks {
        let test_file = re!(
            r"(?i)(^|/)(__tests__|tests?|specs?|fixtures?|mocks?|e2e)/|(^|[./_-])(tests?|specs?|mocks?|fixtures?)[._-]"
        );
        if !matches!(c.kind.as_str(), "create" | "edit")
            || c.text.is_empty()
            || !re!(r"\.(mjs|cjs|js)$").is_match(&c.path)
            || test_file.is_match(&c.path)
        {
            continue;
        }
        files.entry(&c.path).or_default().push(c)
    }
    let mut locations = vec![];
    let ops = re!(
        r#"(?s)//[^\n]*|/\*.*?(?:\*/|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|`(?:\\.|[^`\\])*(?:`|$)|=>|>>>?=?|<<=?|>=|<=|!==|===|&&|\|\||<|>|\bMath\.(?:min|max)\b|/"#
    );
    'files: for (path, spans) in files {
        let source = read(root, path)?.context("Missing mutation target")?;
        for c in &spans {
            ensure!(
                source.get(c.start..c.start + c.text.len()) == Some(&c.text),
                "Stale mutation range"
            )
        }
        let mut skip = 0;
        for hit in ops.find_iter(&source) {
            let at = hit.start();
            let from = hit.as_str();
            if at < skip {
                continue;
            }
            let to = match from {
                "/" => {
                    skip = source[at..].find('\n').map_or(source.len(), |x| x + at);
                    continue;
                }
                ">=" => ">",
                ">" => ">=",
                "<=" => "<",
                "<" => "<=",
                "===" => "!==",
                "!==" => "===",
                "&&" => "||",
                "||" => "&&",
                "Math.min" => "Math.max",
                "Math.max" => "Math.min",
                _ => continue,
            };
            if source[hit.end()..].starts_with('=')
                || re!(r"\b(for|while)\s*\(").is_match(source[..at].rsplit('\n').next().unwrap())
            {
                continue;
            }
            if let Some(c) = spans
                .iter()
                .find(|c| at >= c.start && hit.end() <= c.start + c.text.len())
            {
                locations.push(json!({"id":c.id,"offset":at-c.start,"from":from,"to":to}));
                if locations.len() >= 512 {
                    break 'files;
                }
            }
        }
    }
    let count = 10.min(locations.len());
    Ok((0..count)
        .map(|i| locations[i * locations.len() / count].clone())
        .collect())
}
pub fn probe(
    root: &Path,
    state: &Snapshot,
    chunks: &[Chunk],
    verify: Option<&[String]>,
    timeout: u64,
    workers: usize,
) -> Result<V> {
    let Some(args) = verify else {
        return Ok(json!({"status":"not run","probes":[]}));
    };
    let mut probes = candidates(root, chunks)?;
    let until = Instant::now() + Duration::from_millis(timeout.min(45000));
    let trial = |v: &mut V| -> Result<()> {
        let c = chunks.iter().find(|c| c.id == v["id"]).unwrap();
        let temp = tempdir()?;
        let dir = temp.path().join("trial");
        state.copy(root, &dir)?;
        let mut source =
            read(&dir, &c.path)?.context("Mutation target missing from verification snapshot")?;
        let pos = c.start + v["offset"].as_u64().unwrap() as usize;
        let end = pos + s(&v["from"]).len();
        ensure!(
            source.get(pos..end) == Some(s(&v["from"])),
            "Stale mutation range"
        );
        source.replace_range(pos..end, s(&v["to"]));
        fs::write(safe(&dir, &c.path)?, source)?;
        let mutated = Snapshot::take(&dir, None)?;
        if let Err(e) = runner::syntax(&dir, std::slice::from_ref(c)) {
            ensure!(
                e.to_string() == "JavaScript syntax check failed",
                "Mutation syntax unavailable"
            );
            v["outcome"] = json!("invalid");
            return Ok(());
        }
        let remaining = until.saturating_duration_since(Instant::now()).as_millis() as u64;
        let status = runner::invoke(args, &dir, "", remaining.min(10000))?.0;
        v["outcome"] = json!(match status {
            Some(0) => "survived",
            Some(1) => "rejected",
            _ => bail!("Mutation verifier failed"),
        });
        mutated.check(&dir, None)
    };
    for (i, v) in probes.iter_mut().enumerate() {
        v["probe"] = json!((i + 1).to_string())
    }
    for batch in probes.chunks_mut(workers) {
        thread::scope(|scope| -> Result<()> {
            let handles: Vec<_> = batch
                .iter_mut()
                .map(|v| scope.spawn(move || trial(v)))
                .collect();
            for h in handles {
                h.join().map_err(|_| anyhow!("Mutation worker failed"))??;
            }
            Ok(())
        })?;
        ensure!(Instant::now() < until, "Mutation budget exhausted")
    }
    Ok(
        json!({"status":if probes.is_empty(){"no eligible operators"}else{"executed"},"probes":probes}),
    )
}
