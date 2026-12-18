use super::*;
const MAX: i64 = 9007199254740991;
fn int(v: &V) -> Result<i64> {
    v.as_i64()
        .filter(|n| (-MAX..=MAX).contains(n))
        .context("Expected a safe integer")
}
fn pos(v: &V) -> Result<i64> {
    let n = int(v)?;
    ensure!(n > 0, "Expected positive integer");
    Ok(n)
}
fn name(v: &V) -> Result<&str> {
    let n = text(v)?;
    ensure!(
        !n.is_empty() && n.bytes().all(|b| (32..127).contains(&b)),
        "Expected ASCII name"
    );
    Ok(n)
}
fn rows(v: &V) -> Result<&[V]> {
    v.as_array().map(Vec::as_slice).context("Expected rows")
}
fn feed(i: &V, f: &str) -> Result<V> {
    let team = name(&i["team"])?;
    let limit = pos(&i["limit"])? as usize;
    ensure!(limit <= 100, "Invalid limit");
    let after = i.get("after").context("Missing cursor")?;
    let mut end = int(&i["through"])?;
    let key = |time: i64, id: &str| {
        (
            -time,
            if f == "locale-order" {
                id.to_ascii_lowercase()
            } else {
                id.into()
            },
            id.to_owned(),
        )
    };
    let cursor = if !after.is_null() {
        ensure!(arr(after).len() == 3, "Invalid cursor");
        let watermark = int(&after[0])?;
        if f != "live-watermark" {
            end = watermark
        }
        Some(key(int(&after[1])?, name(&after[2])?))
    } else {
        None
    };
    let mut seqs = Map::new();
    let mut latest = Map::new();
    for row in rows(&i["log"])? {
        ensure!(arr(row).len() == 5, "Invalid event");
        let owner = name(&row[0])?;
        let id = name(&row[1])?;
        let seq = pos(&row[2])?;
        let time = int(&row[3])?;
        let status = text(&row[4])?;
        ensure!(
            matches!(status, "open" | "closed")
                && seqs.insert((owner, seq), row).is_none_or(|r| r == row),
            "Invalid revision"
        );
        if owner != team && f != "cross-team"
            || seq > end && f != "ignore-cutoff"
            || status == "closed" && f == "filter-before-latest"
        {
            continue;
        }
        let rank = if f == "timestamp-version" { time } else { seq };
        if latest.get(id).is_none_or(|&(prev, _, _)| rank > prev) {
            latest.insert(id, (rank, time, status));
        }
    }
    let mut visible = vec![];
    for (id, (_, time, status)) in latest {
        let k = key(time, id);
        if status == "open"
            && cursor.as_ref().is_none_or(|c| match f {
                "skip-ties" => k.0 > c.0,
                "inclusive-cursor" => k >= *c,
                _ => k > *c,
            })
        {
            visible.push(k)
        }
    }
    visible.sort();
    let next = if visible.len() > limit {
        let last = &visible[limit - 1];
        json!([end, -last.0, last.2])
    } else {
        V::Null
    };
    Ok(json!({"ids":visible.into_iter().take(limit).map(|k|k.2).collect::<Vec<_>>(),"next":next}))
}
fn refunds(i: &V, f: &str) -> Result<V> {
    let shop = text(&i["shop"])?;
    let mut remaining = int(&i["paid"])?;
    ensure!(!shop.is_empty() && remaining >= 0, "Invalid shop");
    let mut events = rows(&i["events"])?.to_vec();
    let mut keys = Set::new();
    for r in &events {
        ensure!(
            arr(r).len() == 5
                && !text(&r[0])?.is_empty()
                && !text(&r[2])?.is_empty()
                && keys.insert((s(&r[0]), pos(&r[1])?)),
            "Invalid refund"
        );
        match s(&r[3]) {
            "refund" => {
                int(&r[4])?;
            }
            "void" => ensure!(!text(&r[4])?.is_empty(), "Missing target"),
            _ => bail!("Invalid event"),
        }
    }
    if f != "arrival-order" {
        events.sort_by_key(|r| r[1].as_i64())
    }
    let mut seen = Map::new();
    let mut amounts = Map::new();
    let mut active = vec![];
    let mut rejected = vec![];
    for r in &events {
        if r[0] != shop && f != "shared-ids" {
            continue;
        }
        let id = s(&r[2]);
        let value = &r[4];
        let payload = (&r[3], value);
        if let Some(prev) = seen.get(id) {
            if *prev != payload && f != "ignore-conflict" {
                rejected.push(json!([r[1], "conflict"]))
            }
            if f == "replace-first" {
                seen.insert(id, payload);
            }
            continue;
        }
        seen.insert(id, payload);
        let reason = if r[3] == "refund" {
            let amount = int(value)?;
            if amount < 0 || amount == 0 && f != "zero-refund" {
                "amount"
            } else if amount > remaining || amount == remaining && f == "reject-exact" {
                "limit"
            } else {
                amounts.insert(id, amount);
                active.push(id);
                remaining -= amount;
                continue;
            }
        } else {
            let target = s(value);
            if active.contains(&target) || f == "repeat-void" && amounts.contains_key(target) {
                remaining += amounts[target];
                active.retain(|&x| x != target);
                if f == "replay-voided" {
                    seen.remove(target);
                }
                continue;
            }
            "target"
        };
        rejected.push(json!([r[1], reason]));
        if f == "reuse-rejected" {
            seen.remove(id);
        }
    }
    if f == "sort-active" {
        active.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()))
    }
    Ok(json!({"remaining":remaining,"active":active,"rejected":rejected}))
}
fn capacity(i: &V, f: &str) -> Result<V> {
    let from = int(&i["from"])?;
    let to = int(&i["to"])?;
    let now = int(&i["now"])?;
    let cap = pos(&i["capacity"])?;
    let need = pos(&i["need"])?;
    let min = pos(&i["min"])?;
    ensure!(from < to, "Empty interval");
    let mut points = Set::from([from, to]);
    let mut holds = vec![];
    let mut closures = vec![];
    let mut seen = Set::new();
    for list in ["bookings", "closures"] {
        for r in rows(&i[list])? {
            let a = int(&r[0])?;
            let b = int(&r[1])?;
            ensure!(a < b, "Bad interval");
            if list == "bookings" {
                ensure!(arr(r).len() == 4, "Malformed booking");
                let units = pos(&r[2])?;
                let expires = if r[3].is_null() {
                    None
                } else {
                    Some(int(&r[3])?)
                };
                if f == "deduplicate" && !seen.insert((a, b, units, expires))
                    || f == "discard-overhang" && (a < from || b > to)
                    || expires.is_some_and(|e| {
                        f == "drop-holds" || e < now || e == now && f != "holds-at-expiry"
                    })
                {
                    continue;
                }
                holds.push((a, b, units))
            } else {
                ensure!(arr(r).len() == 2, "Malformed closure");
                closures.push((a, b))
            }
            for p in [a, b] {
                if p > from && p < to {
                    points.insert(p);
                }
            }
        }
    }
    let mut windows: Vec<[i64; 3]> = vec![];
    for pair in points.into_iter().collect::<Vec<_>>().windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let closed = closures.iter().filter(|&&(x, y)| x <= a && a < y).count();
        if f != "ignore-closures" && (closed == 1 || closed > 1 && f != "binary-closures") {
            continue;
        }
        let mut free = cap;
        for &(x, y, n) in &holds {
            if x <= a && a < y && (f != "ignore-overbooking" || n <= cap) {
                free = free.checked_sub(n).context("Overflow")?
            }
        }
        if free < need
            || f == "strict-capacity" && free == need
            || f == "early-duration" && b - a < min
        {
            continue;
        }
        if let Some(last) = windows.last_mut().filter(|w| w[1] == a) {
            last[1] = b;
            last[2] = last[2].min(free)
        } else {
            windows.push([a, b, free])
        }
    }
    windows.retain(|[a, b, _]| b - a > min || b - a == min && f != "strict-duration");
    Ok(json!(windows))
}
fn requirements(v: &V) -> Result<Vec<(&str, i64, i64)>> {
    rows(v)?
        .iter()
        .map(|r| {
            let lo = pos(&r[1])?;
            let hi = pos(&r[2])?;
            ensure!(arr(r).len() == 3 && lo <= hi, "Invalid requirement");
            Ok((name(&r[0])?, lo, hi))
        })
        .collect()
}
type Catalog<'a> = Map<&'a str, Map<i64, Vec<(&'a str, i64, i64)>>>;
fn resolver(i: &V, f: &str) -> Result<V> {
    let mut roots = requirements(&i["roots"])?;
    let mut pins = Map::new();
    let mut catalog = Catalog::new();
    for r in rows(&i["locked"])? {
        ensure!(
            arr(r).len() == 2 && pins.insert(name(&r[0])?, pos(&r[1])?).is_none(),
            "Invalid pin"
        )
    }
    for r in rows(&i["catalog"])? {
        let versions = catalog.entry(name(&r[0])?).or_default();
        ensure!(
            arr(r).len() == 3
                && versions.len() < 3
                && versions.insert(pos(&r[1])?, requirements(&r[2])?).is_none(),
            "Invalid release"
        );
    }
    ensure!(catalog.len() <= 6, "Catalog too large");
    let mut order = vec![];
    if f == "root-priority" {
        for &(n, _, _) in &roots {
            if !order.contains(&n) {
                order.push(n)
            }
        }
    }
    for &n in catalog.keys() {
        if !order.contains(&n) {
            order.push(n)
        }
    }
    if f == "last-root" {
        roots = roots.into_iter().rev().take(1).collect()
    } else if f == "no-repeated-root" {
        let mut seen = Set::new();
        roots.retain(|r| seen.insert(r.0))
    }
    let mut best = None;
    let mut rank = None;
    let count: usize = catalog.values().map(|v| v.len() + 1).product();
    for mut k in 0..count {
        let mut chosen = Map::new();
        for (&n, versions) in &catalog {
            let index = k % (versions.len() + 1);
            k /= versions.len() + 1;
            if index != 0 {
                chosen.insert(n, *versions.keys().nth(index - 1).unwrap());
            }
        }
        let mut seen = Set::new();
        let mut visiting = Set::new();
        let mut stack: Vec<_> = roots.iter().rev().map(|r| (*r, false)).collect();
        let mut valid = true;
        while let Some(((n, lo, hi), leave)) = stack.pop() {
            if leave {
                visiting.remove(n);
                continue;
            }
            if f == "forget-shared" && seen.contains(n) {
                continue;
            }
            let Some(&v) = chosen.get(n) else {
                valid = false;
                break;
            };
            if v < lo
                || v > hi
                || f == "greedy" && catalog[n].keys().any(|&r| r > v && r <= hi)
                || f == "reject-cycles" && visiting.contains(n)
            {
                valid = false;
                break;
            }
            if !seen.insert(n) {
                continue;
            }
            visiting.insert(n);
            stack.push(((n, lo, hi), true));
            stack.extend(catalog[n][&v].iter().rev().map(|r| (*r, false)))
        }
        if !valid || seen.len() != chosen.len() {
            continue;
        }
        let mut cost = chosen
            .iter()
            .filter(|&(n, v)| pins.get(n).map_or(f == "charge-addition", |p| p != v))
            .count();
        if f == "ignore-lock" {
            cost = 0
        }
        if f == "charge-removal" {
            cost += pins.keys().filter(|n| !chosen.contains_key(**n)).count()
        }
        let score = (
            std::cmp::Reverse(cost),
            order
                .iter()
                .map(|n| chosen.get(n).copied().unwrap_or(0))
                .collect::<Vec<_>>(),
        );
        if rank.as_ref().is_none_or(|v| *v < score) {
            rank = Some(score);
            best = Some(chosen)
        }
    }
    Ok(if let Some(b) = best {
        json!({"ok":true,"plan":b.into_iter().collect::<Vec<_>>()})
    } else {
        json!({"ok":false})
    })
}
pub fn solve(task: &str, i: &V, f: &str) -> Result<V> {
    match task {
        "feed" => feed(i, f),
        "refunds" => refunds(i, f),
        "capacity" => capacity(i, f),
        "resolver" => resolver(i, f),
        _ => bail!("Unknown task"),
    }
}
struct Random(u32);
impl Random {
    fn n(&mut self, n: u32) -> i64 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        ((u64::from(self.0) * u64::from(n)) >> 32) as i64
    }
    fn choose<'a>(&mut self, ids: &[&'a str]) -> &'a str {
        ids[self.n(ids.len() as u32) as usize]
    }
    fn span(&mut self) -> (i64, i64) {
        let a = self.n(30) - 6;
        (a, a + 1 + self.n(9))
    }
    fn dep(&mut self) -> V {
        json!([self.choose(&["a", "b", "c", "d", "e"]), 1 + self.n(2), 2])
    }
    fn generate(&mut self, task: &str) -> V {
        match task {
            "feed" => {
                let ids = ["a", "B", "c", "z", "9", "a-1", "toString"];
                let mut rows = vec![];
                for seq in 1..=24 {
                    let id = self.choose(&ids);
                    let time = self.n(5) - 2;
                    let status = if self.n(4) > 0 { "open" } else { "closed" };
                    let owner = if self.n(4) > 0 { "ops" } else { "sales" };
                    rows.push(json!([owner, id, seq, time, status]))
                }
                let after = if self.n(2) > 0 {
                    json!([10 + self.n(8), self.n(5) - 2, self.choose(&ids)])
                } else {
                    V::Null
                };
                rows.push(rows[4].clone());
                rows.reverse();
                json!({"team":"ops","log":rows,"through":20,"limit":1+self.n(4),"after":after})
            }
            "refunds" => {
                let ids = ["a", "b", "2", "__proto__", "A", "zz", "10", "v"];
                let mut rows = vec![];
                for seq in 1..=18 {
                    let refund = self.n(3) > 0;
                    let id = self.choose(&ids);
                    rows.push(if refund {
                        let cents = [-1, 0, 1, 20, 50, 70, 100][self.n(7) as usize];
                        json!([
                            if self.n(5) > 0 { "s" } else { "other" },
                            seq,
                            id,
                            "refund",
                            cents
                        ])
                    } else {
                        json!(["s", seq, id, "void", self.choose(&ids)])
                    })
                }
                rows.rotate_left(7);
                json!({"shop":"s","paid":100,"events":rows})
            }
            "capacity" => {
                let mut rows = vec![];
                for _ in 0..7 {
                    let (a, b) = self.span();
                    rows.push(json!([
                        a,
                        b,
                        1 + self.n(4),
                        ([None, None, Some(3), Some(4), Some(6)][self.n(5) as usize])
                    ]))
                }
                rows.push(rows[0].clone());
                let closures: Vec<_> = (0..self.n(4)).map(|_| self.span()).collect();
                json!({
                    "from": 0,
                    "to": 20,
                    "now": 4,
                    "capacity": 5,
                    "need": 1+self.n(4),
                    "min": 1+self.n(5),
                    "bookings": rows,
                    "closures": closures
                })
            }
            _ => {
                let names = ["a", "b", "c", "d", "e"];
                let mut catalog = vec![];
                for name in names {
                    for v in 1..=2 {
                        let deps: Vec<_> = (0..self.n(3)).map(|_| self.dep()).collect();
                        catalog.push(json!([name, v, deps]))
                    }
                }
                let pins: Vec<_> = names.into_iter().filter(|_| self.n(2) > 0).collect();
                let locks: Vec<_> = pins.iter().map(|n| json!([n, 1 + self.n(2)])).collect();
                catalog.reverse();
                json!({"catalog":catalog,"locked":locks,"roots":[self.dep(),self.dep()]})
            }
        }
    }
}
pub fn hidden(task: &str, spec: &V, iteration: u32) -> Result<Vec<V>> {
    let mut rng = Random(iteration);
    let mut cases = spec["probes"].as_object().context("No probes")?.clone();
    for k in 1..=48 {
        cases.insert(format!("mixed-{k}"), rng.generate(task));
    }
    cases
        .into_iter()
        .map(|(label, i)| Ok(json!([label, i, solve(task, &i, "")?])))
        .collect()
}
