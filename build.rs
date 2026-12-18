use std::{env, fs, path::Path};

fn collect(root: &Path, out: &mut Vec<String>) {
    for entry in fs::read_dir(root).unwrap() {
        let path = entry.unwrap().path();
        assert!(!path.is_symlink());
        if path.is_dir() {
            collect(&path, out)
        } else if matches!(
            path.extension().and_then(|s| s.to_str()),
            Some("md" | "json")
        ) {
            let name = path.to_str().unwrap().replace('\\', "/");
            out.push(format!(
                "({name:?}, include_str!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/\", {name:?})))"
            ));
        }
    }
}

fn main() {
    let mut assets = vec![];
    for dir in [
        "adapters",
        "agents",
        "principles",
        "protocols",
        "skills",
        "templates",
        "validation",
        "workflows",
    ] {
        println!("cargo:rerun-if-changed={dir}");
        collect(Path::new(dir), &mut assets)
    }
    assets.sort();
    fs::write(
        Path::new(&env::var_os("OUT_DIR").unwrap()).join("assets.rs"),
        format!("&[{}]", assets.join(",\n")),
    )
    .unwrap();
}
