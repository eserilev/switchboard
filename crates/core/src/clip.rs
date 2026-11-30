//! Copy from an agent pane to the clipboard of the computer you sit at (SPEC 29.14).
//! An agent copies with the tool it knows: `pbcopy`, `wl-copy`, `xclip` or `xsel`. In a
//! Switchboard pane those names come first in `PATH` and run `sb copy`, so the copy
//! goes to your window, also over ssh and on a server with no display. A read of the
//! clipboard (`xclip -o`, `xsel -o`) runs the real program, if there is one.

use std::path::{Path, PathBuf};

/// The copy programs that the shims stand in for.
pub const NAMES: [&str; 4] = ["pbcopy", "wl-copy", "xclip", "xsel"];

/// The shim for `name`: copy through `sb`, or run the real program to read.
pub fn script(sb: &Path, name: &str) -> String {
    let sb = sb.to_string_lossy().replace('\'', "'\\''");
    format!(
        r#"#!/bin/sh
# Switchboard (SPEC 29.14): a copy in an agent pane goes to your computer's clipboard.
me={name}
here=$(cd "$(dirname "$0")" && pwd)
real() {{
  # The next {name} in PATH that is not this one.
  IFS=:
  for d in $PATH; do
    [ "$d" = "$here" ] && continue
    [ -x "$d/$me" ] && exec "$d/$me" "$@"
  done
  echo "$me: Switchboard copies only; no real $me to read the clipboard" >&2
  exit 1
}}
case "$me" in
  xclip) for a in "$@"; do case "$a" in -o|-out|-ou) real "$@";; esac; done ;;
  xsel) for a in "$@"; do case "$a" in -o|--output|-x|--exchange|-c|--clear|-d|--delete) real "$@";; esac; done ;;
esac
# A file name instead of stdin: xclip takes one.
if [ "$me" = xclip ] && [ -t 0 ]; then
  for a in "$@"; do last=$a; done
  if [ -n "${{last:-}}" ] && [ -f "$last" ]; then exec '{sb}' copy < "$last"; fi
fi
exec '{sb}' copy
"#
    )
}

/// Writes the shims into `dir` when they are missing or differ. Gives `dir`.
pub fn install(dir: &Path, sb: &Path) -> std::io::Result<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(dir)?;
    for name in NAMES {
        let path = dir.join(name);
        let text = script(sb, name);
        if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            let tmp = dir.join(format!(".{name}.tmp"));
            std::fs::write(&tmp, &text)?;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))?;
            std::fs::rename(&tmp, &path)?;
        }
    }
    Ok(dir.to_path_buf())
}

/// `PATH` for a pane: the shims first, then the hub's own.
pub fn path_with(dir: &Path, path: Option<&str>) -> String {
    match path.filter(|p| !p.is_empty()) {
        Some(p) => format!("{}:{p}", dir.display()),
        None => format!("{}:/usr/local/bin:/usr/bin:/bin", dir.display()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    /// A stand-in `sb` that writes what `copy` got, and a real `xclip` that says it ran.
    fn setup(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("sb-clip-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let real = root.join("real");
        std::fs::create_dir_all(&real).unwrap();
        let sb = root.join("sb");
        std::fs::write(&sb, format!("#!/bin/sh\n[ \"$1\" = copy ] || exit 9\ncat > '{}'\n", root.join("copied").display())).unwrap();
        std::fs::write(real.join("xclip"), "#!/bin/sh\necho real-xclip \"$@\"\n").unwrap();
        for f in [&sb, &real.join("xclip")] {
            Command::new("chmod").arg("+x").arg(f).status().unwrap();
        }
        let shims = install(&root.join("bin"), &sb).unwrap();
        (root, shims, real)
    }

    fn run(shims: &Path, real: &Path, cmd: &str, input: &str) -> String {
        let mut c = Command::new("sh")
            .arg("-c")
            .arg(cmd)
            .env("PATH", path_with(shims, Some(&format!("{}:/usr/bin:/bin", real.display()))))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        std::io::Write::write_all(&mut c.stdin.take().unwrap(), input.as_bytes()).unwrap();
        String::from_utf8_lossy(&c.wait_with_output().unwrap().stdout).into_owned()
    }

    #[test]
    fn every_copy_program_copies_through_sb() {
        let (root, shims, real) = setup("copy");
        for cmd in ["pbcopy", "wl-copy", "xclip -selection clipboard", "xclip -sel c -i", "xsel -ib", "xsel --clipboard --input"] {
            let _ = std::fs::remove_file(root.join("copied"));
            run(&shims, &real, cmd, "it's \"quoted\"\nline 2");
            assert_eq!(std::fs::read_to_string(root.join("copied")).unwrap(), "it's \"quoted\"\nline 2", "{cmd}");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_read_runs_the_real_program_and_a_missing_one_says_so() {
        let (root, shims, real) = setup("read");
        assert_eq!(run(&shims, &real, "xclip -selection clipboard -o", "").trim(), "real-xclip -selection clipboard -o");
        assert!(!root.join("copied").exists(), "a read copies nothing");
        let out = Command::new("sh").arg("-c").arg("xsel -o 2>&1; echo code=$?").env("PATH", path_with(&shims, Some("/usr/bin:/bin"))).output().unwrap();
        let out = String::from_utf8_lossy(&out.stdout);
        assert!(out.contains("no real xsel") && out.contains("code=1"), "{out}");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn install_writes_once_and_keeps_a_path_with_the_shims_first() {
        let (root, shims, _) = setup("install");
        let t = std::fs::metadata(shims.join("pbcopy")).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        install(&shims, &root.join("sb")).unwrap();
        assert_eq!(std::fs::metadata(shims.join("pbcopy")).unwrap().modified().unwrap(), t, "no change, no write");
        assert_eq!(path_with(Path::new("/s"), Some("/a:/b")), "/s:/a:/b");
        assert!(path_with(Path::new("/s"), None).starts_with("/s:"));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
