fn main() {
    // Déclarer les commandes active les permissions : seule l'interface locale
    // peut les appeler, jamais les sites chargés dans l'application.
    let commands = &[
        "get_state",
        "open_service",
        "go_home",
        "close_service",
        "navigate",
        "toggle_fullscreen",
        "set_pause_on_switch",
        "set_sleep",
        "set_panel",
        "player_state",
        "player_apply",
        "link_start",
        "link_friends",
        "link_connect",
        "link_send",
        "set_saver",
        "search_service",
        "open_page",
        "current_page",
        "set_page_options",
        "set_order",
        "set_mini",
        "set_timer",
        "set_adblock",
        "set_theme",
        "set_quality",
        "set_sound",
        "set_upscale",
        "set_always_on_top",
        "get_autostart",
        "set_autostart",
        "get_gpu",
        "set_gpu",
        "restart",
        "ui_ready",
        "check_update",
        "install_update",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("échec de tauri-build");
}
