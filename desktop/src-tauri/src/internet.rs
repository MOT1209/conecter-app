//! Sending over the internet: Wasl's web version in a window of its own, so the
//! app reaches every device the site does and never falls behind its protocol.
//!
//! The window is not in any capability, and Tauri refuses commands from remote
//! pages, so the site can do no more here than in a browser.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

const SITE: &str = "https://conecter-app.onrender.com";
const LABEL: &str = "internet";

/// The site's pages, and the `blob:` addresses it saves received files from.
fn is_site(url: &Url) -> bool {
    Url::parse(SITE).is_ok_and(|site| site.origin() == url.origin())
}

/// A link someone sent belongs in the browser.
fn open_in_browser(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("[internet] could not open a link: {e}");
        }
    }
}

// Async, because creating a window in a synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn open_internet(app: AppHandle, theme: String) -> Result<(), String> {
    // Closing only hides it (see on_window_event), so transfers carry on.
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        return window.set_focus().map_err(|e| e.to_string());
    }
    let mut site = Url::parse(SITE).map_err(|e| e.to_string())?;
    // The site hides its download section in here and starts in the app's theme.
    site.query_pairs_mut()
        .append_pair("app", "windows")
        .append_pair("theme", if theme == "light" { "light" } else { "dark" });
    let (for_links, for_windows) = (app.clone(), app.clone());
    WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(site))
        .title("وصل عبر الإنترنت")
        .inner_size(520.0, 820.0)
        .min_inner_size(360.0, 480.0)
        // Tauri would otherwise swallow files dropped on the page.
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            let ours = is_site(url);
            if !ours {
                open_in_browser(&for_links, url);
            }
            ours
        })
        .on_new_window(move |url, _| {
            open_in_browser(&for_windows, &url);
            NewWindowResponse::Deny
        })
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_site_stays_in_the_window() {
        let ours = |url: &str| is_site(&Url::parse(url).unwrap());
        assert!(ours("https://conecter-app.onrender.com/#abc"));
        assert!(ours("blob:https://conecter-app.onrender.com/0b9c"));
        assert!(!ours("http://conecter-app.onrender.com/"));
        assert!(!ours("https://conecter-app.onrender.com.evil.example/"));
        assert!(!ours("https://example.com/conecter-app.onrender.com"));
        assert!(!ours("blob:https://example.com/0b9c"));
        assert!(!ours("file:///C:/Windows"));
    }
}
