use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

struct NativeDrop {
    webview: String,
    paths: Vec<PathBuf>,
    received: Instant,
}

/// A renderer can only copy the paths the OS just dropped on its own webview.
#[derive(Default)]
pub struct ExplorerDrops(Mutex<Option<NativeDrop>>);

impl ExplorerDrops {
    pub fn record(&self, webview: &str, paths: &[PathBuf]) {
        *self.0.lock().unwrap() = Some(NativeDrop {
            webview: webview.to_owned(),
            paths: paths.to_vec(),
            received: Instant::now(),
        });
    }

    pub fn take(&self, webview: &str, paths: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
        let mut pending = self.0.lock().unwrap();
        if pending.as_ref().is_none_or(|drop| {
            drop.webview != webview
                || drop.paths != paths
                || drop.received.elapsed() > Duration::from_secs(10)
        }) {
            return Err("The file drop is no longer available. Drop the files again.".into());
        }
        Ok(pending.take().unwrap().paths)
    }
}

#[derive(serde::Serialize)]
pub struct CopyResult {
    copied: usize,
    errors: Vec<String>,
}

fn workspace_root(host: &str, path: &str) -> Result<PathBuf, String> {
    if host == "local" && Path::new(path).is_absolute() {
        return Ok(PathBuf::from(path));
    }
    if let Some(distro) = host.strip_prefix("wsl:") {
        if cfg!(windows)
            && !distro.is_empty()
            && !matches!(distro, "." | "..")
            && !distro.contains(['/', '\\', ':'])
            && path.starts_with('/')
            && !path.contains(['\\', ':'])
        {
            return Ok(PathBuf::from(crate::open_in::wsl_unc(distro, path)));
        }
        return Err("Could not open the WSL workspace from Windows".into());
    }
    Err("This workspace cannot receive files from this computer".into())
}

fn destination(root: &Path, dir: &str) -> Result<PathBuf, String> {
    let relative = Path::new(dir);
    if relative
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
        || (cfg!(windows) && dir.contains(['\\', ':']))
    {
        return Err("Invalid destination folder".into());
    }
    let folder_error = |e| format!("Could not open the destination folder: {e}");
    let root = root.canonicalize().map_err(folder_error)?;
    let dest = root.join(relative).canonicalize().map_err(folder_error)?;
    if !dest.starts_with(&root) || !dest.is_dir() {
        return Err("The destination must be a folder inside the workspace".into());
    }
    Ok(dest)
}

fn copy_file(source: &Path, dest: &Path) -> Result<(), String> {
    let name = source
        .file_name()
        .ok_or_else(|| format!("{} is not a file", source.display()))?;
    let error = |e| format!("Could not copy {}: {e}", name.to_string_lossy());
    if !source.is_absolute() || !fs::metadata(source).map_err(error)?.is_file() {
        return Err(format!("{} is not a file", name.to_string_lossy()));
    }
    if cfg!(windows) && name.to_string_lossy().contains(':') {
        return Err(format!(
            "{} is not a valid destination file name",
            name.to_string_lossy()
        ));
    }
    let mut input = File::open(source).map_err(error)?;
    let target = dest.join(name);
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| {
            if e.kind() == ErrorKind::AlreadyExists {
                format!("{} already exists", name.to_string_lossy())
            } else {
                error(e)
            }
        })?;
    let result = io::copy(&mut input, &mut output);
    drop(output);
    if let Err(e) = result {
        let _ = fs::remove_file(&target);
        return Err(error(e));
    }
    Ok(())
}

pub fn copy_files(
    host: &str,
    root: &str,
    dir: &str,
    paths: &[PathBuf],
) -> Result<CopyResult, String> {
    let dest = destination(&workspace_root(host, root)?, dir)?;
    let mut result = CopyResult {
        copied: 0,
        errors: Vec::new(),
    };
    for source in paths {
        match copy_file(source, &dest) {
            Ok(()) => result.copied += 1,
            Err(error) => result.errors.push(error),
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_binary_files_without_replacing_existing_entries() {
        let scratch =
            std::env::temp_dir().join(format!("zomfy-explorer-drop-{}", std::process::id()));
        fs::create_dir(&scratch).unwrap();
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(scratch.clone());
        let root = scratch.join("workspace");
        let target = root.join("nested folder");
        fs::create_dir_all(&target).unwrap();
        let original = scratch.join("same.txt");
        let binary = scratch.join("資料.bin");
        fs::write(&original, b"source").unwrap();
        fs::write(target.join("same.txt"), b"existing").unwrap();
        fs::write(&binary, [0, 1, 255]).unwrap();

        let copied = copy_files(
            "local",
            root.to_str().unwrap(),
            "nested folder",
            &[original.clone(), binary.clone()],
        )
        .unwrap();
        assert_eq!(copied.copied, 1);
        assert_eq!(copied.errors, ["same.txt already exists"]);
        assert_eq!(fs::read(&original).unwrap(), b"source");
        assert_eq!(fs::read(&binary).unwrap(), [0, 1, 255]);
        assert_eq!(fs::read(target.join("same.txt")).unwrap(), b"existing");
        assert_eq!(fs::read(target.join("資料.bin")).unwrap(), [0, 1, 255]);
        assert!(destination(&root, "../").is_err());
    }

    #[test]
    fn a_native_drop_is_consumed_by_its_own_webview_only() {
        let drops = ExplorerDrops::default();
        let paths = [PathBuf::from("dropped.txt")];
        drops.record("main", &paths);
        assert!(drops.take("another-window", &paths).is_err());
        assert!(
            drops
                .take("main", &[PathBuf::from("unrelated.txt")])
                .is_err()
        );
        assert_eq!(drops.take("main", &paths).unwrap(), paths);
        assert!(drops.take("main", &paths).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn wsl_workspace_uses_the_selected_distros_share() {
        assert_eq!(
            workspace_root("wsl:Ubuntu-24.04", "/home/me/my project").unwrap(),
            PathBuf::from(r"\\wsl.localhost\Ubuntu-24.04\home\me\my project")
        );
    }
}
