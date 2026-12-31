import { describe, expect, it } from "vitest";

import { parseTimerWidgetPresetId } from "./timerWidgetDeepLink";

describe("parseTimerWidgetPresetId", () => {
  it("извлекает ID preset из Android app widget deep link", () => {
    expect(parseTimerWidgetPresetId("manus123://widget/?presetId=default-12m")).toBe("default-12m");
  });

  it("декодирует пользовательские ID и дополнительные query-параметры", () => {
    expect(parseTimerWidgetPresetId("manus123://widget/?source=home&presetId=custom%20timer")).toBe("custom timer");
  });

  it("игнорирует ссылки других маршрутов и отсутствующий ID", () => {
    expect(parseTimerWidgetPresetId("manus123://settings/?presetId=custom-1")).toBeNull();
    expect(parseTimerWidgetPresetId("manus123://widget/")).toBeNull();
  });
});
