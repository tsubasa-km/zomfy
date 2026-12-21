//! Ending the app: when the user quits, and when Windows ends the session (a restart, a shutdown, a
//! sign-out). Windows asks every window with WM_QUERYENDSESSION, then sends WM_ENDSESSION, on which
//! tao runs `RunEvent::Exit` and exits; an app still busy about five seconds later is reported as
//! keeping Windows from restarting. So stopping the daemons runs in parallel and is waited for only
//! up to `STOP_LIMIT`: the stop commands it started (taskkill, wsl.exe, ssh) carry on by themselves.
//! When the session ends, the daemons on this computer and in WSL end with Windows, so nothing is
//! started for them (a wsl.exe then can boot the distro's VM, or wait on a WSL service shutting down).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// How long quitting waits for the daemons to stop.
pub const STOP_LIMIT: Duration = Duration::from_secs(3);

static SESSION_ENDING: AtomicBool = AtomicBool::new(false);

/// Whether Windows is ending the session (set by the main window's WM_QUERYENDSESSION).
pub fn session_ending() -> bool {
    SESSION_ENDING.load(Ordering::SeqCst)
}

/// Runs every stop at once and waits until all are done or `limit` has passed; true when all were done.
pub fn run_within(stops: Vec<Box<dyn FnOnce() + Send>>, limit: Duration) -> bool {
    let deadline = Instant::now() + limit;
    let (done, finished) = mpsc::channel();
    let count = stops.len();
    for stop in stops {
        let done = done.clone();
        std::thread::spawn(move || {
            stop();
            let _ = done.send(());
        });
    }
    (0..count).all(|_| finished.recv_timeout(deadline.saturating_duration_since(Instant::now())).is_ok())
}

/// Stops the daemons this app runs, as the app quits.
pub fn stop_daemons() {
    let stops: Vec<Box<dyn FnOnce() + Send>> = if session_ending() {
        // The remote daemons only: Windows ends this computer's and WSL's.
        vec![Box::new(crate::ssh_daemon::shutdown)]
    } else {
        vec![
            Box::new(crate::local_daemon::shutdown),
            Box::new(crate::wsl_daemon::shutdown),
            Box::new(crate::ssh_daemon::shutdown),
        ]
    };
    run_within(stops, STOP_LIMIT);
}

/// Watches the main window for Windows ending the session. The messages still go on to tao, which
/// answers the query with yes and exits on WM_ENDSESSION.
#[cfg(windows)]
pub fn watch_session_end<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) -> Result<(), String> {
    use windows::Win32::UI::Shell::SetWindowSubclass;

    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    // SetWindowSubclass must run on the window's own thread: setup runs on the main thread.
    // SAFETY: the window is alive (setup holds it) and `session_end_proc` matches SUBCLASSPROC.
    unsafe { SetWindowSubclass(hwnd, Some(session_end_proc), SUBCLASS_ID, 0) }
        .ok()
        .map_err(|e| format!("watching for the session's end: {e}"))
}

#[cfg(windows)]
const SUBCLASS_ID: usize = 0x5a6f_6d66; // "Zomf"

#[cfg(windows)]
const WM_QUERYENDSESSION: u32 = 0x0011;
#[cfg(windows)]
const WM_ENDSESSION: u32 = 0x0016;
/// In lParam: the Restart Manager (an installer) asks this app to close; the session goes on.
#[cfg(windows)]
const ENDSESSION_CLOSEAPP: isize = 0x0000_0001;

/// What a session-end message means for the stop: the query sets it (unless only this app is asked
/// to close), and a WM_ENDSESSION with FALSE means the restart was called off.
#[cfg(windows)]
fn session_end_message(msg: u32, wparam: usize, lparam: isize) -> Option<bool> {
    match msg {
        WM_QUERYENDSESSION => Some(lparam & ENDSESSION_CLOSEAPP == 0),
        WM_ENDSESSION if wparam == 0 => Some(false),
        _ => None,
    }
}

#[cfg(windows)]
unsafe extern "system" fn session_end_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _id: usize,
    _data: usize,
) -> windows::Win32::Foundation::LRESULT {
    if let Some(ending) = session_end_message(msg, wparam.0, lparam.0) {
        SESSION_ENDING.store(ending, Ordering::SeqCst);
    }
    // SAFETY: passes the message on unchanged, as a subclass procedure must.
    unsafe { windows::Win32::UI::Shell::DefSubclassProc(hwnd, msg, wparam, lparam) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stop_that_hangs_does_not_hold_the_exit_past_the_limit() {
        let started = Instant::now();
        let hangs: Box<dyn FnOnce() + Send> = Box::new(|| std::thread::sleep(Duration::from_secs(30)));
        let quick: Box<dyn FnOnce() + Send> = Box::new(|| {});
        assert!(!run_within(vec![quick, hangs], Duration::from_millis(300)));
        assert!(started.elapsed() < Duration::from_secs(2), "waited {:?}", started.elapsed());
    }

    #[test]
    fn stops_run_at_once_and_all_finishing_is_reported() {
        let started = Instant::now();
        let stops: Vec<Box<dyn FnOnce() + Send>> =
            (0..3).map(|_| Box::new(|| std::thread::sleep(Duration::from_millis(400))) as Box<dyn FnOnce() + Send>).collect();
        assert!(run_within(stops, Duration::from_secs(5)));
        // One after another would take 1.2 s.
        assert!(started.elapsed() < Duration::from_millis(1100), "took {:?}", started.elapsed());
    }

    #[cfg(windows)]
    #[test]
    fn a_restart_or_shutdown_is_told_from_an_installer_closing_the_app() {
        assert_eq!(session_end_message(WM_QUERYENDSESSION, 0, 0), Some(true));
        assert_eq!(session_end_message(WM_QUERYENDSESSION, 0, ENDSESSION_CLOSEAPP), Some(false));
        // Called off: back to a plain quit.
        assert_eq!(session_end_message(WM_ENDSESSION, 0, 0), Some(false));
        assert_eq!(session_end_message(WM_ENDSESSION, 1, 0), None);
        assert_eq!(session_end_message(0x0010, 0, 0), None);
    }
}
