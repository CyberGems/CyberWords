//! About view helpers: allowlisted external links and build facts.
//!
//! The renderer never supplies a URL. Each control sends a target key and this
//! module resolves it against a fixed allowlist, so the About footer and suite
//! strip cannot become a generic browser opener. The capability keeps the
//! frontend out of the opener plugin entirely, the same as the release page.

use tauri::AppHandle;

/// Every destination the About view may open. Keep the `app:<slug>` keys in
/// sync with `frontend/src/data/suiteApps.ts`.
pub fn resolve_link(target: &str) -> Option<&'static str> {
    match target {
        "website" => Some("https://cybergems.org"),
        "apps" => Some("https://cybergems.org/#apps"),
        "wiki" => Some("https://github.com/CyberGems/CyberWords/wiki"),
        "faq" => Some("https://github.com/CyberGems/CyberWords/wiki/FAQ"),
        "changelog" => Some("https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md"),
        "repo" => Some("https://github.com/CyberGems/CyberWords"),
        "issues" => Some("https://github.com/CyberGems/CyberWords/issues"),
        "releases" => Some("https://github.com/CyberGems/CyberWords/releases"),
        "donate" => Some("https://github.com/CyberGems/CyberWords#%EF%B8%8F-donate"),
        "app:cyberclock" => Some("https://cybergems.org/apps/cyberclock/"),
        "app:cyberfeeds" => Some("https://cybergems.org/apps/cyberfeeds/"),
        "app:cyberlauncher" => Some("https://cybergems.org/apps/cyberlauncher/"),
        "app:cybermanager" => Some("https://cybergems.org/apps/cybermanager/"),
        "app:cybernotes" => Some("https://cybergems.org/apps/cybernotes/"),
        "app:cyberpaste" => Some("https://cybergems.org/apps/cyberpaste/"),
        "app:cyberpdf" => Some("https://cybergems.org/apps/cyberpdf/"),
        "app:cybersnap" => Some("https://cybergems.org/apps/cybersnap/"),
        "app:cybertray" => Some("https://cybergems.org/apps/cybertray/"),
        "app:cyberviewer" => Some("https://cybergems.org/apps/cyberviewer/"),
        "app:cyberwall" => Some("https://cybergems.org/apps/cyberwall/"),
        _ => None,
    }
}

#[tauri::command]
pub fn open_about_link(app: AppHandle, target: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = resolve_link(&target).ok_or_else(|| format!("Unknown about link: {target}"))?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn is_portable_build() -> bool {
    cfg!(feature = "portable")
}

#[cfg(test)]
mod tests {
    use super::resolve_link;

    const SUITE_APPS: [&str; 11] = [
        "cyberclock",
        "cyberfeeds",
        "cyberlauncher",
        "cybermanager",
        "cybernotes",
        "cyberpaste",
        "cyberpdf",
        "cybersnap",
        "cybertray",
        "cyberviewer",
        "cyberwall",
    ];

    #[test]
    fn every_about_target_resolves_to_https() {
        for target in [
            "website",
            "apps",
            "wiki",
            "faq",
            "changelog",
            "repo",
            "issues",
            "releases",
            "donate",
            "app:cyberclock",
            "app:cyberfeeds",
            "app:cyberlauncher",
            "app:cybermanager",
            "app:cybernotes",
            "app:cyberpaste",
            "app:cyberpdf",
            "app:cybersnap",
            "app:cybertray",
            "app:cyberviewer",
            "app:cyberwall",
        ] {
            let url = resolve_link(target).unwrap_or_else(|| panic!("{target} has no URL"));
            assert!(url.starts_with("https://"), "{target} is not https: {url}");
        }
    }

    #[test]
    fn unknown_targets_and_raw_urls_are_rejected() {
        for target in [
            "",
            "https://example.com",
            "app:cyberwords",
            "app:unknown",
            "javascript:alert(1)",
        ] {
            assert!(
                resolve_link(target).is_none(),
                "{target} should not resolve"
            );
        }
    }

    #[test]
    fn suite_apps_point_at_their_website_cards() {
        for slug in SUITE_APPS {
            let target = format!("app:{slug}");
            let expected = format!("https://cybergems.org/apps/{slug}/");
            assert_eq!(resolve_link(&target), Some(expected.as_str()));
        }
    }
}
