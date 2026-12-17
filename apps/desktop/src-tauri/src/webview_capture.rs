//! A PNG of the calling window's page as it is on screen, for the feedback tool
//! (docs/specs/dev-feedback-overlay.md, "How a shot is taken"). The web view takes it itself, off
//! the page's thread, so its cost does not grow with what the page holds.

/// The page of the window that asks, so a pop-out gets its own picture. Windows only; elsewhere the
/// page draws its own shot.
#[tauri::command]
pub async fn capture_webview(window: tauri::WebviewWindow) -> Result<tauri::ipc::Response, String> {
    #[cfg(windows)]
    {
        use std::sync::mpsc;
        use std::time::Duration;

        // The page gives up sooner (model/capture-limits.ts); this ends the wait here too, as a
        // hidden or minimized web view may never answer.
        const GIVE_UP_AFTER: Duration = Duration::from_secs(4);

        let (done, picture) = mpsc::channel();
        window
            .with_webview(move |webview| {
                let failed = done.clone();
                if let Err(error) = windows_capture::start(&webview.controller(), done) {
                    let _ = failed.send(Err(error.to_string()));
                }
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || picture.recv_timeout(GIVE_UP_AFTER))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|_| "The web view did not give its picture in time".to_string())?
            .map(tauri::ipc::Response::new)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Err("Only the Windows app can capture its web view".into())
    }
}

#[cfg(windows)]
mod windows_capture {
    use std::sync::mpsc::Sender;
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, ICoreWebView2Controller,
    };
    use windows::Win32::Foundation::E_OUTOFMEMORY;
    use windows::Win32::System::Com::{IStream, STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    /// Asks for the picture; the answer comes later, on this (the window's) thread.
    pub fn start(
        controller: &ICoreWebView2Controller,
        done: Sender<Result<Vec<u8>, String>>,
    ) -> windows::core::Result<()> {
        let stream = unsafe { SHCreateMemStream(None) }.ok_or(E_OUTOFMEMORY)?;
        let written = stream.clone();
        let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
            let _ = done.send(result.and_then(|()| read_all(&written)).map_err(|e| e.to_string()));
            Ok(())
        }));
        unsafe {
            controller.CoreWebView2()?.CapturePreview(
                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                &stream,
                &handler,
            )
        }
    }

    pub(super) fn read_all(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        let mut stat = STATSTG::default();
        unsafe {
            stream.Stat(&mut stat, STATFLAG_NONAME)?;
            stream.Seek(0, STREAM_SEEK_SET, None)?;
        }
        let mut bytes = vec![0u8; stat.cbSize as usize];
        let mut filled = 0;
        while filled < bytes.len() {
            let rest = &mut bytes[filled..];
            let mut read = 0u32;
            unsafe { stream.Read(rest.as_mut_ptr().cast(), rest.len() as u32, Some(&mut read)) }.ok()?;
            if read == 0 {
                break;
            }
            filled += read as usize;
        }
        bytes.truncate(filled);
        Ok(bytes)
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::windows_capture::read_all;
    use windows::Win32::UI::Shell::SHCreateMemStream;

    #[test]
    fn reads_a_stream_from_its_start_to_its_end() {
        let picture: Vec<u8> = (0..200_000u32).map(|i| i as u8).collect();
        let stream = unsafe { SHCreateMemStream(None) }.unwrap();
        // Written as the web view writes it, which leaves the stream at its end.
        unsafe { stream.Write(picture.as_ptr().cast(), picture.len() as u32, None) }.ok().unwrap();
        assert_eq!(read_all(&stream).unwrap(), picture);
    }
}
