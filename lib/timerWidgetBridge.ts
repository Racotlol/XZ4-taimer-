import { Platform } from "react-native";
import { requireNativeModule } from "expo-modules-core";

import type { ActiveTimer, TimerPreset } from "@/lib/timer";

type TimerWidgetNativeModule = {
  syncState(presetsJson: string, timersJson: string, scheme: string): Promise<void>;
};

let nativeModule: TimerWidgetNativeModule | null | undefined;

function getNativeModule(): TimerWidgetNativeModule | null {
  if (Platform.OS !== "android") return null;
  if (nativeModule !== undefined) return nativeModule;
  try {
    nativeModule = requireNativeModule<TimerWidgetNativeModule>("TimerVueWidget");
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

export async function syncAndroidTimerWidgets(
  presets: readonly TimerPreset[],
  timers: readonly ActiveTimer[],
  scheme: string,
): Promise<void> {
  const module = getNativeModule();
  if (!module) return;
  await module.syncState(JSON.stringify(presets), JSON.stringify(timers), scheme);
}
