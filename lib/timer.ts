export interface TimerPreset {
  id: string;
  seconds: number;
  label: string;
  builtIn: boolean;
}

export interface ActiveTimer {
  id: string;
  presetId: string;
  label: string;
  seconds: number;
  deadlineMs: number;
  notificationId: string | null;
}

export const MIN_TIMER_SECONDS = 1;
export const MAX_TIMER_SECONDS = 99 * 60 * 60 + 59 * 60 + 59;

export const TIMER_PRESETS: readonly TimerPreset[] = [
  { id: "default-30s", seconds: 30, label: "30 секунд", builtIn: true },
  { id: "default-12m", seconds: 12 * 60, label: "12 минут", builtIn: true },
  { id: "default-15m", seconds: 15 * 60, label: "15 минут", builtIn: true },
];

function pluralize(value: number, forms: [string, string, string]): string {
  const lastTwo = value % 100;
  const last = value % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

export function formatDurationLabel(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    const parts = [`${hours} ч`];
    if (minutes > 0) parts.push(`${minutes} мин`);
    if (seconds > 0) parts.push(`${seconds} с`);
    return parts.join(" ");
  }
  if (minutes > 0 && seconds > 0) return `${minutes} мин ${seconds} с`;
  if (minutes > 0) return `${minutes} ${pluralize(minutes, ["минута", "минуты", "минут"])}`;
  return `${seconds} ${pluralize(seconds, ["секунда", "секунды", "секунд"])}`;
}

/** Starts one timer per preset, or removes only the timer toggled by the same preset. */
export function toggleTimerForPreset(
  timers: readonly ActiveTimer[],
  preset: TimerPreset,
  nowMs: number,
  timerId: string,
): { timers: ActiveTimer[]; started?: ActiveTimer; stopped?: ActiveTimer } {
  const existing = timers.find((timer) => timer.presetId === preset.id);
  if (existing) {
    return {
      timers: timers.filter((timer) => timer.id !== existing.id),
      stopped: existing,
    };
  }

  const started: ActiveTimer = {
    id: timerId,
    presetId: preset.id,
    label: preset.label,
    seconds: preset.seconds,
    deadlineMs: nowMs + preset.seconds * 1000,
    notificationId: null,
  };
  return { timers: [...timers, started], started };
}

export function partitionExpiredTimers(
  timers: readonly ActiveTimer[],
  nowMs: number,
): { active: ActiveTimer[]; expired: ActiveTimer[] } {
  const active: ActiveTimer[] = [];
  const expired: ActiveTimer[] = [];
  for (const timer of timers) {
    (timer.deadlineMs <= nowMs ? expired : active).push(timer);
  }
  return { active, expired };
}

/** Returns the remaining whole seconds, rounded up so a partial second stays visible. */
export function getRemainingSeconds(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

/** Formats a non-negative duration as MM:SS, or HH:MM:SS for timers over one hour. */
export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hoursPart = Math.floor(seconds / 3600);
  const minutesPart = Math.floor((seconds % 3600) / 60);
  const secondsPart = seconds % 60;
  const minutes = hoursPart > 0 ? minutesPart : Math.floor(seconds / 60);

  if (hoursPart > 0) {
    return `${String(hoursPart).padStart(2, "0")}:${String(minutesPart).padStart(2, "0")}:${String(secondsPart).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secondsPart).padStart(2, "0")}`;
}
