use super::*;
#[cfg(unix)]
use std::os::unix::fs::MetadataExt;

pub fn git_bytes(dir: &Path, args: &[&str], different: bool) -> Result<Vec<u8>> {
    let mut c = Command::new("git");
    for (k, _) in env::vars_os() {
        if k.to_string_lossy().starts_with("GIT_") {
            c.env_remove(k);
        }
    }
    let o = c
        .current_dir(dir)
        .envs([
            ("GIT_OPTIONAL_LOCKS", "0"),
            ("GIT_NO_LAZY_FETCH", "1"),
            ("GIT_TERMINAL_PROMPT", "0"),
            ("GIT_CONFIG_NOSYSTEM", "1"),
            (
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            ),
        ])
        .args([
            "--no-pager",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
        ])
        .args(args)
        .output()?;
    ensure!(
        o.status.success() || (different && o.status.code() == Some(1) && !o.stdout.is_empty()),
        "Git {} failed. Check local history and paths.",
        args[0]
    );
    ensure!(o.stdout.len() <= 32 * 1024 * 1024, "Git output too large");
    Ok(o.stdout)
}
pub fn git(dir: &Path, args: &[&str]) -> Result<String> {
    Ok(String::from_utf8(git_bytes(dir, args, false)?)?)
}
pub fn names(v: &str) -> Vec<String> {
    v.split_terminator('\0')
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}
pub fn sensitive(p: &str) -> bool {
    re!(r"(?i)(^|/)(\.git|\.env[^/]*|\.npmrc|\.pypirc|id_(rsa|ed25519)|credentials(\.[^/]*)?|secrets?(\.[^/]*)?|[^/]+\.(key|pem|p12))(/|$)").is_match(p)
}
pub fn safe(root: &Path, path: &str) -> Result<PathBuf> {
    ensure!(
        !sensitive(path) && !path.contains(['\\', ':', '\0']),
        "Unsupported or sensitive task path {path:?}"
    );
    let mut f = root.to_owned();
    for part in path.split('/') {
        ensure!(
            !matches!(part, "" | "." | ".."),
            "Unsupported task path {path}"
        );
        f.push(part);
        match f.symlink_metadata() {
            Ok(m) => ensure!(!m.is_symlink(), "Symlink in task scope"),
            Err(e) if e.kind() == io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(f)
}
pub fn regular(m: &fs::Metadata) -> bool {
    #[cfg(unix)]
    if m.nlink() != 1 {
        return false;
    }
    m.is_file()
}
pub fn read(root: &Path, path: &str) -> Result<Option<String>> {
    let f = safe(root, path)?;
    if !f.try_exists()? {
        return Ok(None);
    }
    let m = f.symlink_metadata()?;
    ensure!(regular(&m) && m.len() <= 4194304, "Unsupported file");
    let t = fs::read_to_string(f)?;
    ensure!(!t.contains('\0'), "Cannot inspect binary changes");
    Ok(Some(t))
}
pub fn paths(dir: &Path) -> Result<Vec<String>> {
    Ok(names(&git(
        dir,
        &[
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ],
    )?)
    .into_iter()
    .filter(|x| !sensitive(x))
    .collect::<Set<_>>()
    .into_iter()
    .collect())
}
pub fn create(file: &Path, data: impl AsRef<[u8]>) -> Result<()> {
    fs::create_dir_all(file.parent().context("Missing parent")?)?;
    fs::File::create_new(file)?.write_all(data.as_ref())?;
    Ok(())
}
pub fn atomic(p: &Path, content: &[u8]) -> Result<()> {
    let mut tmp = NamedTempFile::new_in(p.parent().unwrap())?;
    tmp.write_all(content)?;
    if let Ok(m) = p.symlink_metadata() {
        ensure!(regular(&m), "Unsafe destination");
        tmp.as_file().set_permissions(m.permissions())?
    }
    tmp.persist(p)?;
    Ok(())
}
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Snapshot {
    pub files: Map<String, (String, bool)>,
    pub hash: String,
}
impl Snapshot {
    pub fn take(dir: &Path, scope: Option<&[String]>) -> Result<Self> {
        let mut files = Map::new();
        let mut all = vec![];
        if scope.is_none() {
            for item in walkdir::WalkDir::new(dir).min_depth(1) {
                let e = item?;
                if !e.file_type().is_dir() {
                    all.push(
                        e.path()
                            .strip_prefix(dir)?
                            .to_str()
                            .context("Invalid filename")?
                            .replace(std::path::MAIN_SEPARATOR, "/"),
                    )
                }
            }
        }
        for p in scope.unwrap_or(&all) {
            let f = safe(dir, p)?;
            if !f.try_exists()? {
                continue;
            }
            let m = f.symlink_metadata()?;
            ensure!(regular(&m), "Expected a regular, unlinked file {p}");
            #[cfg(unix)]
            let executable = m.mode() & 0o100 != 0;
            #[cfg(not(unix))]
            let executable = false;
            files.insert(p.clone(), (hash(fs::read(f)?), executable));
        }
        let hash = hash(serde_json::to_vec(&files)?);
        Ok(Self { files, hash })
    }
    pub fn check(&self, dir: &Path, scope: Option<&[String]>) -> Result<()> {
        ensure!(
            &Self::take(dir, scope)? == self,
            "Stale task snapshot. Changes require a new inspection."
        );
        Ok(())
    }
    pub fn copy(&self, src: &Path, dst: &Path) -> Result<()> {
        fs::create_dir(dst)?;
        for (p, (h, _executable)) in &self.files {
            let bytes = fs::read(safe(src, p)?)?;
            ensure!(hash(&bytes) == *h, "Source changed during snapshot");
            let f = safe(dst, p)?;
            create(&f, bytes)?;
            #[cfg(unix)]
            if *_executable {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(f, fs::Permissions::from_mode(0o755))?
            }
        }
        Ok(())
    }
}
pub fn diff(dir: &Path, flags: &[&str], a: &str, b: &str) -> Result<Vec<u8>> {
    let mut args = vec![
        "diff",
        "--no-index",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-indent-heuristic",
    ];
    args.extend_from_slice(flags);
    args.extend(["--", a, b]);
    git_bytes(dir, &args, true)
}
#[derive(Clone, Serialize, Deserialize, Default, Debug)]
pub struct Chunk {
    pub id: String,
    pub path: String,
    pub kind: String,
    pub start: usize,
    pub text: String,
    pub removed: usize,
    pub line: usize,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub original: String,
}
impl Chunk {
    pub fn new(path: &str, kind: &str) -> Self {
        Self {
            path: path.into(),
            kind: kind.into(),
            line: 1,
            ..Default::default()
        }
    }
    pub fn doc(&self) -> bool {
        re!(r"(?i)\.(md|rst|txt|adoc)$").is_match(&self.path)
    }
    pub fn payload(&self, stage: &str) -> V {
        let mut v = json!({"id":self.id,"path":self.path,"kind":self.kind,"text":self.text,"removed":self.removed});
        match stage {
            "antiSlop" => (),
            "validator" => v["start"] = json!(self.start),
            _ => v["line"] = json!(self.line),
        }
        v
    }
}
fn ranges(patch: &[u8]) -> Result<Vec<(usize, usize, usize, usize)>> {
    let mut v = vec![];
    for c in re!(r"(?m)^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")
        .captures_iter(std::str::from_utf8(patch)?)
    {
        let n: usize = c.get(2).map_or("1", |m| m.as_str()).parse()?;
        let m: usize = c.get(4).map_or("1", |m| m.as_str()).parse()?;
        v.push((
            c[1].parse::<usize>()? - usize::from(n > 0),
            n,
            c[3].parse::<usize>()? - usize::from(m > 0),
            m,
        ))
    }
    ensure!(!v.is_empty(), "Unable to attribute changed content");
    Ok(v)
}
fn offsets(t: &str, chars: bool) -> Vec<usize> {
    let mut v = if chars {
        t.char_indices().map(|x| x.0).collect()
    } else {
        let mut p = vec![0];
        p.extend(t.match_indices('\n').map(|x| x.0 + 1));
        p
    };
    if v.last() != Some(&t.len()) {
        v.push(t.len())
    }
    v
}
// Diff mixed lines by Unicode scalar. Internal offsets are UTF-8 byte offsets.
pub fn edits(path: &str, prior: Option<&str>, current: Option<&str>) -> Result<Vec<Chunk>> {
    if prior == current {
        return Ok(vec![]);
    }
    let (Some(old), Some(new)) = (prior, current) else {
        let mut c = Chunk::new(
            path,
            if current.is_some() {
                "create"
            } else {
                "delete"
            },
        );
        c.text = current.unwrap_or_default().into();
        c.original = prior.unwrap_or_default().into();
        return Ok(vec![c]);
    };
    let d = tempdir()?;
    let dir = d.path();
    let compare = |a: &str, b: &str| -> Result<_> {
        fs::write(dir.join("left"), a)?;
        fs::write(dir.join("right"), b)?;
        ranges(&diff(
            dir,
            &["-U0", "--text", "--minimal"],
            "left",
            "right",
        )?)
    };
    let left = offsets(old, false);
    let right = offsets(new, false);
    let mut out = vec![];
    let mut record = |start: usize, end: usize, orig: &str| {
        let mut c = Chunk::new(path, "edit");
        c.start = start;
        c.line = new[..start].matches('\n').count() + 1;
        c.text = new[start..end].into();
        c.original = orig.into();
        c.removed = orig.chars().count();
        out.push(c)
    };
    for (i, n, j, m) in compare(old, new)? {
        let a = &old[left[i]..left[i + n]];
        let start = right[j];
        let end = right[j + m];
        if n == 0 || m == 0 {
            record(start, end, a);
            continue;
        }
        let b = &new[start..end];
        ensure!(
            a.len() + b.len() <= 65536,
            "Mixed edit too large to attribute safely"
        );
        let encode = |s: &str| {
            s.chars()
                .map(|c| format!("{}\n", c as u32))
                .collect::<String>()
        };
        let l = offsets(a, true);
        let r = offsets(b, true);
        for (x, u, y, v) in compare(&encode(a), &encode(b))? {
            record(start + r[y], start + r[y + v], &a[l[x]..l[x + u]])
        }
    }
    Ok(out)
}
pub fn changes(dir: &Path) -> Result<Vec<Chunk>> {
    let list = names(std::str::from_utf8(&diff(
        dir,
        &["--name-status", "-z", "-M"],
        "before",
        "work",
    )?)?);
    ensure!(
        !(list.iter().any(|x| x == "A") && list.iter().any(|x| x == "D")),
        "Ambiguous move. Split unrelated additions and deletions"
    );
    let mut it = list.iter();
    let mut out = vec![];
    while let Some(status) = it.next() {
        let first = it.next().context("Missing path")?;
        let rename = status.starts_with('R');
        let last = if rename {
            it.next().context("Missing move")?
        } else {
            first
        };
        let path = last.split_once('/').context("Missing prefix")?.1;
        let old = if status == "A" {
            None
        } else {
            read(dir, first)?
        };
        let new = if status == "D" {
            None
        } else {
            read(&dir.join("work"), path)?
        };
        if rename {
            out.push(Chunk::new(path, "rename"))
        } else if old == new {
            out.push(Chunk::new(path, "mode"))
        }
        out.extend(edits(path, old.as_deref(), new.as_deref())?);
    }
    for (i, c) in out.iter_mut().enumerate() {
        c.id = (i + 1).to_string();
        c.original.clear()
    }
    Ok(out)
}
pub fn replace(root: &Path, chunks: &[Chunk], findings: &[V]) -> Result<()> {
    for c in chunks.iter().rev() {
        if let Some(f) = findings.iter().find(|f| f["id"] == c.id) {
            let r = text(&f["replacement"])?;
            ensure!(
                !r.contains('\0') && !c.text.is_empty() && c.text != r,
                "Invalid replacement"
            );
            let mut source = read(root, &c.path)?.context("Stale edit range")?;
            let end = c.start + c.text.len();
            ensure!(
                source.get(c.start..end) == Some(&c.text),
                "Stale edit range"
            );
            source.replace_range(c.start..end, r);
            atomic(&safe(root, &c.path)?, source.as_bytes())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_excludes_preexisting_text_on_utf8_lines() {
        let prefix = "private\n// usuário 🛠️ ";
        let old = format!("{prefix}β private\r\n");
        let new = format!("{prefix}🦀 private\r\n");
        let changes = edits("app.rs", Some(&old), Some(&new)).unwrap();
        assert_eq!(changes.len(), 1);
        let fragment = &changes[0];
        assert_eq!(
            (fragment.line, fragment.start, fragment.removed),
            (2, prefix.len(), 1)
        );
        for stage in ["antiSlop", "quality", "effectiveness", "validator"] {
            let sent = fragment.payload(stage);
            assert_eq!(sent["text"], "🦀");
            assert!(!sent.to_string().contains("private"));
            assert!(sent.get("original").is_none());
        }
        assert!(edits("app.rs", Some(&old), Some(&old)).unwrap().is_empty());
    }
}
