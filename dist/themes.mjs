// LibreSuite themes match the established LibreLog palettes.
export const THEMES = [
  {
    id: "lauds",
    name: "Lauds",
    description: "Light",
    background: "#f0efeb",
    accent: "#6f6237",
    border: "#c4bfb5",
  },
  {
    id: "compline",
    name: "Compline",
    description: "Dark",
    background: "#1a1d21",
    accent: "#d4ccb4",
    border: "#454b54",
  },
  {
    id: "vigil",
    name: "Vigil",
    description: "True black",
    background: "#000000",
    accent: "#d4ccb4",
    border: "#3f454d",
  },
];
export function resolveTheme(settings = {}) {
  if (THEMES.some((theme) => theme.id === settings.theme))
    return settings.theme;
  if (typeof settings.dark === "boolean")
    return settings.dark ? "compline" : "lauds";
  return "compline";
}
