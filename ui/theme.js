// Chargé avant l'affichage : la page se dessine directement dans le bon thème.
const systemLight = matchMedia("(prefers-color-scheme: light)");
const readPrefs = () => JSON.parse(localStorage.getItem("prefs") ?? "{}");
function paintTheme(theme, color) {
  const light = theme === "auto" ? systemLight.matches : theme === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  document.documentElement.dataset.color = color;
  return light;
}
paintTheme(readPrefs().theme ?? "dark", readPrefs().color ?? "violet");
