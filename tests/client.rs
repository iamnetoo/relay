//! Self-contained CLI doubles. Only a temporary PATH can select these clients.
use serde_json::{Value as V, json};
use std::{
    env, fs,
    io::{self, BufRead, Write},
    path::Path,
    process::{Command, Stdio},
};
fn main() {
    let args: Vec<_> = env::args().collect();
    let host = Path::new(&args[0]).file_name().unwrap().to_str().unwrap();
    if !matches!(host, "codex" | "claude") {
        #[cfg(unix)]
        simulate();
        return;
    }
    let codex = host == "codex";
    if args[1] == "--version" {
        println!("test 1.2.3");
        return;
    }
    if env::var_os("RELAY_RUNTIME_CHILD").is_some() {
        assert!(
            args.iter()
                .any(|s| s == if codex { "read-only" } else { "dontAsk" })
        );
        let req: V = serde_json::from_reader(io::stdin()).unwrap();
        let result = if let Some(candidates) = req["candidates"].as_array() {
            json!(
                candidates
                    .iter()
                    .map(|c| {
                        assert_eq!(c.as_object().unwrap().len(), 3);
                        json!({"id":c["id"],"architecture":4,"simplicity":4,"tests":4})
                    })
                    .collect::<Vec<_>>()
            )
        } else {
            let changes = req["changes"].as_array().unwrap();
            let mut out = json!({
                "reviewId": req["reviewId"],
                "findings": [],
                "reviewed": changes.iter().map(|v|&v["id"]).collect::<Vec<_>>()
            });
            if req["dimensions"].is_array() {
                for d in req["dimensions"].as_array().unwrap() {
                    out["assessments"][d.as_str().unwrap()] = json!("pass")
                }
            } else if req["mutations"].is_object() {
                out["challenges"] = json!([{"id":changes[0]["id"],"invariant":"value","fault":"wrong value","example":"wrong constant","verdict":"covered"}])
            } else {
                for c in changes {
                    if c["text"]
                        .as_str()
                        .unwrap()
                        .contains("// Return the job label.")
                    {
                        out["findings"] =
                            json!([{"id":c["id"],"reason":"Remove redundant comment"}])
                    }
                }
            }
            out
        };
        if !args.iter().any(|v| v == "--json" || v == "--output-format") {
            println!("{result}");
            return;
        }
        if codex {
            println!(
                "{}",
                json!({"type":"item.completed","item":{"type":"agent_message","text":result.to_string()}})
            );
            println!(
                "{}",
                json!({"type":"turn.completed","usage":{"input_tokens":2,"output_tokens":3}})
            )
        } else {
            println!(
                "{}",
                json!({"result":result.to_string(),"usage":{"input_tokens":2,"output_tokens":3}})
            )
        }
        return;
    }
    let dir = env::current_dir().unwrap();
    let settings = dir.join(if codex {
        ".codex/hooks.json"
    } else {
        ".claude/settings.json"
    });
    let config: V = fs::read(settings.clone())
        .ok()
        .map(|raw| serde_json::from_slice(&raw).unwrap())
        .unwrap_or(V::Null);
    if args[1] == "app-server" {
        for line in io::stdin().lock().lines() {
            let request: V = serde_json::from_str(&line.unwrap()).unwrap();
            if request["id"] == 1 {
                println!("{}", json!({"id":1,"result":{}}))
            }
            if request["id"] == 2 {
                let hooks: Vec<_> = config["hooks"]
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(event, g)| {
                        json!({
                            "sourcePath": settings,
                            "source": "project",
                            "key": format!("{}:{event}",settings.display()),
                            "enabled": true,
                            "currentHash": format!("sha256:{}","a".repeat(64)),
                            "matcher": g[0]["matcher"],
                            "command": g[0]["hooks"][0]["command"],
                            "eventName": event[..1].to_lowercase()+&event[1..]
                        })
                    })
                    .collect();
                println!("{}", json!({"id":2,"result":{"data":[{"hooks":hooks}]}}));
                break;
            }
        }
        return;
    }
    let prompt = args.last().unwrap();
    if !config.is_null() {
        assert!(prompt.starts_with(if codex { "$relay " } else { "/relay " }))
    }
    let send = |event: &str, data: V| -> V {
        if config.is_null() {
            return json!({});
        }
        let mut input =
            json!({"hook_event_name":event,"session_id":"test","cwd":dir,"model":"mock"});
        input
            .as_object_mut()
            .unwrap()
            .extend(data.as_object().unwrap().clone());
        let mut child = Command::new("sh")
            .args([
                "-c",
                config["hooks"][event][0]["hooks"][0]["command"]
                    .as_str()
                    .unwrap(),
            ])
            .env("CLAUDE_PROJECT_DIR", &dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.to_string().as_bytes())
            .unwrap();
        let raw = child.wait_with_output().unwrap();
        assert!(raw.status.success());
        serde_json::from_slice(&raw.stdout).unwrap()
    };
    send("UserPromptSubmit", json!({"prompt":prompt}));
    if !codex {
        send(
            "UserPromptExpansion",
            json!({"command_name":"relay","expansion_type":"slash_command"}),
        );
    }
    let edit = |file: &str, content: &str| {
        let tool = json!({"tool_name":"Write","tool_use_id":file,"tool_input":{"file_path":dir.join(file),"content":content}});
        send("PreToolUse", tool.clone());
        fs::write(file, content).unwrap();
        send("PostToolUse", tool);
    };
    if prompt.contains("policy.json") {
        for (file, extra) in [
            ("policy.json", json!([{"when":"isFinal","action":"keep"}])),
            (
                "cases.json",
                json!([{"state":"completed","current":1,"incoming":2,"expect":"keep"},{"state":"cancelled","current":1,"incoming":2,"expect":"keep"}]),
            ),
        ] {
            let mut rows: Vec<V> = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
            rows.splice(0..0, extra.as_array().unwrap().clone());
            edit(file, &(serde_json::to_string_pretty(&rows).unwrap() + "\n"))
        }
        send("Stop", json!({}));
    } else {
        let skill = fs::read_to_string(if codex {
            ".agents/skills/relay/SKILL.md"
        } else {
            ".claude/skills/relay/SKILL.md"
        })
        .unwrap();
        let tag = skill
            .split("identifier NAME is `")
            .nth(1)
            .unwrap()
            .split('`')
            .next()
            .unwrap();
        let prefix = fs::read_to_string("fixture.mjs").unwrap();
        let clean = format!("export const {tag} = job => job.label\n");
        let draft = prompt.contains("two lines");
        if draft {
            edit(
                "fixture.mjs",
                &format!("{prefix}// Return the job label.\n{clean}"),
            );
            assert_eq!(send("Stop", json!({}))["decision"], "block")
        }
        edit("fixture.mjs", &(prefix + &clean));
        send("Stop", json!({}));
    }
    println!(
        "{}",
        json!({
            "type": if codex{"turn.completed"}else{"result"},
            "result": "done",
            "model": "mock",
            "usage": {"input_tokens":10,
            "output_tokens": 5}
        })
    )
}
#[cfg(unix)]
fn simulate() {
    use std::os::unix::fs::symlink;
    let temp = tempfile::tempdir().unwrap();
    for name in ["codex", "claude"] {
        symlink(env::current_exe().unwrap(), temp.path().join(name)).unwrap()
    }
    for name in ["git", "sh"] {
        symlink(
            format!("/usr/bin/{name}").replace("/usr/bin/sh", "/bin/sh"),
            temp.path().join(name),
        )
        .unwrap()
    }
    for args in [
        &[
            "live",
            "--scenario",
            "clean",
            "--scenario",
            "reinspect",
            "--scenario",
            "hooks-off",
            "--scenario",
            "concurrent",
            "--scenario",
            "reviewer-failure",
        ][..],
        &["quality", "--task", "policy"][..],
    ] {
        let raw = Command::new(env!("CARGO_BIN_EXE_relay"))
            .arg("eval")
            .args(args)
            .args(["--host", "all", "--live", "--model", "mock"])
            .env_clear()
            .env("PATH", temp.path())
            .env("HOME", temp.path())
            .output()
            .unwrap();
        let report: V = serde_json::from_slice(&raw.stdout)
            .unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&raw.stderr)));
        if !raw.status.success() {
            for row in report["rows"].as_array().unwrap() {
                if row["pass"] == false {
                    eprintln!(
                        "Failure {} {} {}",
                        row["host"], row["scenario"], row["events"]
                    )
                }
            }
            panic!("Mock session failed {}", report["groups"])
        }
        assert!(report["sessions"].as_u64().unwrap() >= 2)
    }
}
