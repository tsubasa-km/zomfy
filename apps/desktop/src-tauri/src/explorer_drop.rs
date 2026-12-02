use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

struct NativeDrop {
    window: String,
    paths: Vec<PathBuf>,
    received: Instant,
}

/// A renderer can only copy the paths the OS just dropped on its own window.
#[derive(Default)]
pub struct ExplorerDrops(Mutex<DropState>);

#[derive(Default)]
struct DropState {
    native: Option<NativeDrop>,
    pending: HashMap<u32, (String, CopyPlan)>,
    next_id: u32,
}

#[derive(Debug, serde::Serialize)]
pub struct CopyError {
    key: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

impl CopyError {
    pub fn new(key: &'static str) -> Self {
        Self {
            key,
            name: None,
            reason: None,
        }
    }

    pub fn unavailable() -> Self {
        Self::new("The file drop is no longer available. Drop the files again.")
    }

    fn with_name(mut self, name: impl ToString) -> Self {
        self.name = Some(name.to_string());
        self
    }

    pub fn with_reason(mut self, reason: impl ToString) -> Self {
        self.reason = Some(reason.to_string());
        self
    }
}

impl ExplorerDrops {
    pub fn record(&self, window: &str, paths: &[PathBuf]) {
        self.0.lock().unwrap().native = Some(NativeDrop {
            window: window.to_owned(),
            paths: paths.to_vec(),
            received: Instant::now(),
        });
    }

    pub fn take(&self, window: &str, paths: &[PathBuf]) -> Result<Vec<PathBuf>, CopyError> {
        let mut state = self.0.lock().unwrap();
        let pending = &mut state.native;
        if pending.as_ref().is_none_or(|drop| {
            drop.window != window
                || drop.paths != paths
                || drop.received.elapsed() > Duration::from_secs(10)
        }) {
            return Err(CopyError::unavailable());
        }
        Ok(pending.take().unwrap().paths)
    }

    pub fn start_copy(&self, window: &str, plan: CopyPlan) -> Result<CopyStart, CopyError> {
        let names = plan.conflict_names();
        if names.is_empty() {
            return Ok(CopyStart::Complete {
                result: plan.copy()?,
            });
        }
        let mut state = self.0.lock().unwrap();
        state.next_id += 1;
        let id = state.next_id;
        state.pending.insert(id, (window.to_owned(), plan));
        Ok(CopyStart::Conflict { id, names })
    }

    pub fn take_copy(&self, window: &str, id: u32) -> Option<CopyPlan> {
        let mut state = self.0.lock().unwrap();
        if state.pending.get(&id)?.0 != window {
            return None;
        }
        state.pending.remove(&id).map(|(_, plan)| plan)
    }

    pub fn discard_window(&self, window: &str) {
        let mut state = self.0.lock().unwrap();
        if state
            .native
            .as_ref()
            .is_some_and(|drop| drop.window == window)
        {
            state.native = None;
        }
        state.pending.retain(|_, (label, _)| label != window);
    }
}

#[derive(serde::Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum CopyStart {
    Complete { result: CopyResult },
    Conflict { id: u32, names: Vec<String> },
}

#[derive(serde::Serialize)]
pub struct CopyResult {
    copied: usize,
    errors: Vec<CopyError>,
}

fn workspace_root(host: &str, path: &str) -> Result<PathBuf, CopyError> {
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
        return Err(CopyError::new(
            "Could not open the WSL workspace from Windows",
        ));
    }
    Err(CopyError::new(
        "This workspace cannot receive files from this computer",
    ))
}

fn destination(root: &Path, dir: &str) -> Result<PathBuf, CopyError> {
    let relative = Path::new(dir);
    if relative
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
        || (cfg!(windows) && dir.contains(['\\', ':']))
    {
        return Err(CopyError::new("Invalid destination folder"));
    }
    let folder_error =
        |e| CopyError::new("Could not open the destination folder: {reason}").with_reason(e);
    let root = root.canonicalize().map_err(folder_error)?;
    let dest = root.join(relative).canonicalize().map_err(folder_error)?;
    if !dest.starts_with(&root) || !dest.is_dir() {
        return Err(CopyError::new(
            "The destination must be a folder inside the workspace",
        ));
    }
    Ok(dest)
}

struct PlannedFile {
    source: PathBuf,
    name: OsString,
    existing: Option<PathBuf>,
}

fn plan_file(source: PathBuf, dest: &Path) -> Result<PlannedFile, CopyError> {
    let name = source
        .file_name()
        .ok_or_else(|| CopyError::new("{name} is not a file").with_name(source.display()))?
        .to_owned();
    let error = |e| {
        CopyError::new("Could not copy {name}: {reason}")
            .with_name(name.to_string_lossy())
            .with_reason(e)
    };
    if !source.is_absolute() || !fs::metadata(&source).map_err(error)?.is_file() {
        return Err(CopyError::new("{name} is not a file").with_name(name.to_string_lossy()));
    }
    if cfg!(windows) && name.to_string_lossy().contains(':') {
        return Err(
            CopyError::new("{name} is not a valid destination file name")
                .with_name(name.to_string_lossy()),
        );
    }
    let target = dest.join(&name);
    let existing = match fs::symlink_metadata(&target) {
        Ok(info) if info.is_file() => Some(target.canonicalize().map_err(error)?),
        Ok(_) => {
            return Err(
                CopyError::new("{name} already exists and is not a regular file")
                    .with_name(name.to_string_lossy()),
            );
        }
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(error(e)),
    };
    Ok(PlannedFile {
        source,
        name,
        existing,
    })
}

fn write_new_file(input: &mut File, path: &Path) -> io::Result<()> {
    let mut output = OpenOptions::new().write(true).create_new(true).open(path)?;
    let result = io::copy(input, &mut output);
    drop(output);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result.map(|_| ())
}

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn replace_file(input: &mut File, destination: &Path, expected: &Path) -> io::Result<()> {
    let temporary = destination.with_file_name(format!(
        ".zomfy-copy-{}-{}.tmp",
        std::process::id(),
        TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ));
    write_new_file(input, &temporary)?;
    let replace = || {
        let current = fs::symlink_metadata(destination)?;
        if !current.is_file() || destination.canonicalize()? != expected {
            return Err(io::Error::other(
                "The destination file changed during the copy",
            ));
        }
        #[cfg(unix)]
        fs::set_permissions(&temporary, current.permissions())?;
        fs::rename(&temporary, destination)
    };
    let result = replace();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

impl PlannedFile {
    fn copy(&self, dest: &Path) -> Result<(), CopyError> {
        let error = |e| {
            CopyError::new("Could not copy {name}: {reason}")
                .with_name(self.name.to_string_lossy())
                .with_reason(e)
        };
        let mut input = File::open(&self.source).map_err(error)?;
        if !input.metadata().map_err(error)?.is_file() {
            return Err(
                CopyError::new("{name} is not a file").with_name(self.name.to_string_lossy())
            );
        }
        let target = dest.join(&self.name);
        match &self.existing {
            Some(expected) => replace_file(&mut input, &target, expected),
            None => write_new_file(&mut input, &target),
        }
        .map_err(error)
    }
}

pub struct CopyPlan {
    root: PathBuf,
    dir: String,
    destination: PathBuf,
    files: Vec<PlannedFile>,
    errors: Vec<CopyError>,
}

impl CopyPlan {
    pub fn prepare(
        host: &str,
        root: &str,
        dir: String,
        paths: Vec<PathBuf>,
    ) -> Result<Self, CopyError> {
        let root = workspace_root(host, root)?;
        let dest = destination(&root, &dir)?;
        let mut files = Vec::new();
        let mut errors = Vec::new();
        let mut targets = HashSet::new();
        for source in paths {
            match plan_file(source, &dest) {
                Ok(file) => {
                    let target = file
                        .existing
                        .clone()
                        .unwrap_or_else(|| dest.join(&file.name));
                    if targets.insert(target) {
                        files.push(file);
                    } else {
                        errors.push(
                            CopyError::new("More than one dropped file is named {name}")
                                .with_name(file.name.to_string_lossy()),
                        );
                    }
                }
                Err(error) => errors.push(error),
            }
        }
        Ok(Self {
            root,
            dir,
            destination: dest,
            files,
            errors,
        })
    }

    fn conflict_names(&self) -> Vec<String> {
        self.files
            .iter()
            .filter(|file| file.existing.is_some())
            .map(|file| file.name.to_string_lossy().into_owned())
            .collect()
    }

    pub fn copy(self) -> Result<CopyResult, CopyError> {
        let dest = destination(&self.root, &self.dir)?;
        if dest != self.destination {
            return Err(CopyError::new(
                "The destination folder changed. Drop the files again.",
            ));
        }
        let mut result = CopyResult {
            copied: 0,
            errors: self.errors,
        };
        for file in self.files {
            match file.copy(&dest) {
                Ok(()) => result.copied += 1,
                Err(error) => result.errors.push(error),
            }
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch(PathBuf);

    impl Scratch {
        fn new() -> Self {
            let directory = std::env::temp_dir().join(format!(
                "zomfy-explorer-drop-{}-{}",
                std::process::id(),
                TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&directory).unwrap();
            Self(directory)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_conflicting_batch_waits_for_cancel_or_overwrite() {
        let scratch = Scratch::new();
        let root = scratch.0.join("workspace");
        let target = root.join("nested folder");
        fs::create_dir_all(&target).unwrap();
        let original = scratch.0.join("same.txt");
        let binary = scratch.0.join("café.bin");
        fs::write(&original, b"source").unwrap();
        fs::write(target.join("same.txt"), b"existing").unwrap();
        fs::write(&binary, [0, 1, 255]).unwrap();

        let drops = ExplorerDrops::default();
        let begin = || {
            let plan = CopyPlan::prepare(
                "local",
                root.to_str().unwrap(),
                "nested folder".into(),
                vec![binary.clone(), original.clone()],
            )
            .unwrap();
            let CopyStart::Conflict { id, names } = drops.start_copy("main", plan).unwrap() else {
                panic!("The batch should wait for confirmation")
            };
            assert_eq!(names, ["same.txt"]);
            id
        };
        let check_unchanged = || {
            assert_eq!(fs::read(target.join("same.txt")).unwrap(), b"existing");
            assert!(!target.join("café.bin").exists());
        };
        let id = begin();
        check_unchanged();
        assert!(drops.take_copy("another-window", id).is_none());
        assert!(drops.take_copy("main", id).is_some());
        assert!(drops.take_copy("main", id).is_none());
        check_unchanged();

        let copied = drops.take_copy("main", begin()).unwrap().copy().unwrap();
        assert_eq!(copied.copied, 2);
        assert!(copied.errors.is_empty());
        assert_eq!(fs::read(&original).unwrap(), b"source");
        assert_eq!(fs::read(&binary).unwrap(), [0, 1, 255]);
        assert_eq!(fs::read(target.join("same.txt")).unwrap(), b"source");
        assert_eq!(fs::read(target.join("café.bin")).unwrap(), [0, 1, 255]);
        assert!(destination(&root, "../").is_err());
    }

    #[test]
    fn a_late_collision_and_a_failed_replacement_keep_existing_files() {
        let scratch = Scratch::new();
        let root = scratch.0.join("workspace");
        fs::create_dir(&root).unwrap();
        let replaced = scratch.0.join("replace.txt");
        let arriving = scratch.0.join("arriving.txt");
        let directory = scratch.0.join("folder.txt");
        let changed = scratch.0.join("changed.txt");
        for source in [&replaced, &arriving, &directory, &changed] {
            fs::write(source, b"source").unwrap();
        }
        fs::write(root.join("replace.txt"), b"original").unwrap();
        let changing_target = root.join("changed.txt");
        fs::write(&changing_target, b"original").unwrap();
        fs::create_dir(root.join("folder.txt")).unwrap();
        let plan = CopyPlan::prepare(
            "local",
            root.to_str().unwrap(),
            String::new(),
            vec![replaced.clone(), arriving, directory, changed],
        )
        .unwrap();
        assert_eq!(plan.conflict_names(), ["replace.txt", "changed.txt"]);
        fs::remove_file(replaced).unwrap();
        fs::write(root.join("arriving.txt"), b"arrived later").unwrap();
        fs::remove_file(&changing_target).unwrap();
        fs::create_dir(&changing_target).unwrap();

        let copied = plan.copy().unwrap();
        assert_eq!(copied.copied, 0);
        assert_eq!(copied.errors.len(), 4);
        assert_eq!(
            serde_json::to_value(&copied.errors[0]).unwrap(),
            serde_json::json!({
                "key": "{name} already exists and is not a regular file",
                "name": "folder.txt"
            })
        );
        assert_eq!(
            serde_json::to_value(&copied.errors[3]).unwrap(),
            serde_json::json!({
                "key": "Could not copy {name}: {reason}",
                "name": "changed.txt",
                "reason": "The destination file changed during the copy"
            })
        );
        assert_eq!(fs::read(root.join("replace.txt")).unwrap(), b"original");
        assert_eq!(
            fs::read(root.join("arriving.txt")).unwrap(),
            b"arrived later"
        );
        assert!(root.join("folder.txt").is_dir());
        assert!(changing_target.is_dir());
        assert_eq!(fs::read_dir(root).unwrap().count(), 4);
    }

    #[test]
    fn a_native_drop_is_consumed_by_its_own_window_only() {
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
