use tauri::Url;

pub struct Service {
    pub id: &'static str,
    pub url: &'static str,
    /// Domaines du service : un lien « nouvel onglet » vers eux reste dans l'app.
    pub domains: &'static [&'static str],
}

/// L'ordre définit aussi les raccourcis Ctrl+1 à Ctrl+7.
pub const SERVICES: &[Service] = &[
    Service { id: "youtube", url: "https://www.youtube.com/", domains: &["youtube.com", "youtu.be"] },
    Service { id: "netflix", url: "https://www.netflix.com/browse", domains: &["netflix.com"] },
    Service { id: "crunchyroll", url: "https://www.crunchyroll.com/fr/", domains: &["crunchyroll.com"] },
    Service { id: "disney", url: "https://www.disneyplus.com/fr-fr/home", domains: &["disneyplus.com"] },
    Service { id: "prime", url: "https://www.primevideo.com/", domains: &["primevideo.com", "amazon.fr", "amazon.com"] },
    Service { id: "tiktok", url: "https://www.tiktok.com/", domains: &["tiktok.com"] },
    Service { id: "twitch", url: "https://www.twitch.tv/", domains: &["twitch.tv"] },
];

/// Pages de connexion tierces : elles doivent s'ouvrir dans une vraie popup
/// pour pouvoir renvoyer la session au service.
const LOGIN_DOMAINS: &[&str] = &[
    "accounts.google.com",
    "appleid.apple.com",
    "facebook.com",
    "x.com",
    "twitter.com",
    "discord.com",
    "login.live.com",
];

pub fn find(id: &str) -> Option<&'static Service> {
    SERVICES.iter().find(|s| s.id == id)
}

fn host_in(url: &Url, domains: &[&str]) -> bool {
    url.host_str().is_some_and(|host| {
        domains
            .iter()
            .any(|d| host == *d || host.strip_suffix(d).is_some_and(|rest| rest.ends_with('.')))
    })
}

#[derive(Debug, PartialEq)]
pub enum NewWindow {
    Popup,
    SameView,
    SystemBrowser,
    Block,
}

/// Décide où ouvrir une nouvelle fenêtre demandée par un service.
pub fn route_new_window(service: &Service, url: &Url, has_size: bool) -> NewWindow {
    let is_web = matches!(url.scheme(), "http" | "https");
    if url.as_str() == "about:blank" || (is_web && (has_size || host_in(url, LOGIN_DOMAINS))) {
        NewWindow::Popup
    } else if !is_web {
        NewWindow::Block
    } else if host_in(url, service.domains) {
        NewWindow::SameView
    } else {
        NewWindow::SystemBrowser
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn route(id: &str, url: &str, has_size: bool) -> NewWindow {
        route_new_window(find(id).unwrap(), &Url::parse(url).unwrap(), has_size)
    }

    #[test]
    fn every_service_url_is_valid_and_in_its_domains() {
        for s in SERVICES {
            assert!(host_in(&Url::parse(s.url).unwrap(), s.domains), "{}", s.id);
        }
    }

    #[test]
    fn new_windows_are_routed() {
        assert_eq!(route("twitch", "https://accounts.google.com/o/oauth2", false), NewWindow::Popup);
        assert_eq!(route("tiktok", "https://example.com/login", true), NewWindow::Popup);
        assert_eq!(route("twitch", "https://dashboard.twitch.tv/", false), NewWindow::SameView);
        assert_eq!(route("youtube", "https://example.com/", false), NewWindow::SystemBrowser);
        assert_eq!(route("youtube", "https://notyoutube.com/", false), NewWindow::SystemBrowser);
        assert_eq!(route("youtube", "file:///C:/Windows", true), NewWindow::Block);
    }
}
