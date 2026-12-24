use tauri::Url;

pub struct Service {
    pub id: &'static str,
    pub url: &'static str,
    /// Domaines du service : un lien « nouvel onglet » vers eux reste dans l'app.
    pub domains: &'static [&'static str],
    /// Page de recherche et nom du paramètre (vide : la recherche fait partie du chemin).
    pub search: Option<(&'static str, &'static str)>,
}

impl Service {
    /// Services de films et séries, qui choisissent seuls la définition (voir screen.js).
    /// YouTube et Twitch sont réglés par quality.js.
    pub fn fake_screen(&self) -> bool {
        !matches!(self.id, "youtube" | "twitch" | "tiktok" | "spotify")
    }

    /// Services aux vidéos non protégées, que la page peut agrandir (voir upscale.js).
    pub fn upscale(&self) -> bool {
        self.sound() || self.id == "tiktok"
    }

    /// Services aux vidéos non protégées, dont le son peut être réglé (voir audio.js).
    /// TikTok traite déjà le sien : deux traitements sur une même vidéo se bloquent.
    pub fn sound(&self) -> bool {
        matches!(self.id, "youtube" | "twitch" | "arte" | "francetv")
    }
}

/// Même liste que SERVICES dans ui/app.js.
pub const SERVICES: &[Service] = &[
    Service {
        id: "youtube",
        url: "https://www.youtube.com/",
        domains: &["youtube.com", "youtu.be"],
        search: Some(("https://www.youtube.com/results", "search_query")),
    },
    Service {
        id: "netflix",
        url: "https://www.netflix.com/browse",
        domains: &["netflix.com"],
        search: Some(("https://www.netflix.com/search", "q")),
    },
    Service {
        id: "crunchyroll",
        url: "https://www.crunchyroll.com/fr/",
        domains: &["crunchyroll.com"],
        search: Some(("https://www.crunchyroll.com/fr/search", "q")),
    },
    Service {
        id: "disney",
        url: "https://www.disneyplus.com/fr-fr/home",
        domains: &["disneyplus.com"],
        search: None,
    },
    Service {
        id: "prime",
        url: "https://www.primevideo.com/",
        domains: &["primevideo.com", "amazon.fr", "amazon.com"],
        search: Some(("https://www.primevideo.com/search", "phrase")),
    },
    Service {
        id: "tiktok",
        url: "https://www.tiktok.com/",
        domains: &["tiktok.com"],
        search: Some(("https://www.tiktok.com/search", "q")),
    },
    Service {
        id: "twitch",
        url: "https://www.twitch.tv/",
        domains: &["twitch.tv"],
        search: Some(("https://www.twitch.tv/search", "term")),
    },
    Service {
        id: "adn",
        url: "https://animationdigitalnetwork.com/",
        domains: &["animationdigitalnetwork.com", "animationdigitalnetwork.fr"],
        search: None,
    },
    Service {
        id: "arte",
        url: "https://www.arte.tv/fr/",
        domains: &["arte.tv"],
        search: Some(("https://www.arte.tv/fr/search/", "q")),
    },
    Service {
        id: "francetv",
        url: "https://www.france.tv/",
        domains: &["france.tv", "francetelevisions.fr"],
        search: Some(("https://www.france.tv/recherche/", "q")),
    },
    Service {
        id: "hbomax",
        url: "https://www.hbomax.com/fr/fr",
        domains: &["hbomax.com", "max.com"],
        search: None,
    },
    Service {
        id: "canal",
        url: "https://www.canalplus.com/",
        domains: &["canalplus.com", "canal-plus.com"],
        search: None,
    },
    Service {
        id: "spotify",
        url: "https://open.spotify.com/",
        domains: &["spotify.com"],
        search: Some(("https://open.spotify.com/search/", "")),
    },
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

/// Adresse des résultats de recherche. Le texte est encodé, jamais collé tel quel.
pub fn search_url(service: &Service, query: &str) -> Option<Url> {
    let query: String = query.trim().chars().take(200).collect();
    let (base, param) = service.search.filter(|_| !query.is_empty())?;
    let mut url = Url::parse(base).ok()?;
    if param.is_empty() {
        url.path_segments_mut().ok()?.pop_if_empty().push(&query);
    } else {
        url.query_pairs_mut().append_pair(param, &query);
    }
    Some(url)
}

/// Un favori ne peut rouvrir qu'une page https de son propre service.
pub fn own_page(service: &Service, url: &str) -> Option<Url> {
    let url = Url::parse(url).ok()?;
    let plain = url.scheme() == "https" && url.username().is_empty() && url.password().is_none();
    (plain && host_in(&url, service.domains)).then_some(url)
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
    fn searches_are_encoded() {
        let search = |id, q| search_url(find(id).unwrap(), q).map(String::from);
        assert_eq!(search("youtube", " l'été & #1 ").unwrap(), "https://www.youtube.com/results?search_query=l%27%C3%A9t%C3%A9+%26+%231");
        assert_eq!(search("spotify", "ac/dc ?").unwrap(), "https://open.spotify.com/search/ac%2Fdc%20%3F");
        assert_eq!(search("youtube", "   "), None);
        assert_eq!(search("disney", "loki"), None);
        for s in SERVICES.iter().filter(|s| s.search.is_some()) {
            assert!(own_page(s, search_url(s, "a").unwrap().as_str()).is_some(), "{}", s.id);
        }
    }

    #[test]
    fn favorites_stay_on_their_service() {
        let page = |url| own_page(find("youtube").unwrap(), url).is_some();
        assert!(page("https://www.youtube.com/watch?v=abc"));
        assert!(!page("http://www.youtube.com/watch?v=abc"));
        assert!(!page("https://evil.com/youtube.com"));
        assert!(!page("https://www.youtube.com@evil.com/"));
        assert!(!page("https://user:x@www.youtube.com/"));
        assert!(!page("javascript:alert(1)"));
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
