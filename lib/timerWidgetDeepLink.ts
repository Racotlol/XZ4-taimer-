export function parseTimerWidgetPresetId(url: string): string | null {
  if (!url.includes("://widget/")) return null;
  const query = url.split("?")[1]?.split("#")[0];
  if (!query) return null;
  for (const parameter of query.split("&")) {
    const separator = parameter.indexOf("=");
    if (separator < 0 || parameter.slice(0, separator) !== "presetId") continue;
    try {
      const value = decodeURIComponent(parameter.slice(separator + 1).replace(/\+/g, "%20"));
      return value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}
