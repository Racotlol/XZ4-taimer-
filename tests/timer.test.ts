import { describe, expect, it } from "vitest";

import {
  formatCountdown,
  formatDurationLabel,
  getRemainingSeconds,
  partitionExpiredTimers,
  TIMER_PRESETS,
  toggleTimerForPreset,
  type ActiveTimer,
  type TimerPreset,
} from "../lib/timer";

function activeTimer(id: string, presetId: string, deadlineMs: number): ActiveTimer {
  return {
    id,
    presetId,
    label: id,
    seconds: 60,
    deadlineMs,
    notificationId: null,
  };
}

describe("timer presets", () => {
  it("starts with 30 seconds, 12 minutes, and 15 minutes", () => {
    expect(TIMER_PRESETS.map((preset) => preset.seconds)).toEqual([30, 720, 900]);
    expect(TIMER_PRESETS.every((preset) => preset.builtIn)).toBe(true);
  });

  it("labels custom durations clearly", () => {
    expect(formatDurationLabel(45)).toBe("45 секунд");
    expect(formatDurationLabel(60)).toBe("1 минута");
    expect(formatDurationLabel(150)).toBe("2 мин 30 с");
    expect(formatDurationLabel(3600)).toBe("1 ч");
  });
});

describe("getRemainingSeconds", () => {
  it("rounds a partial second up so it remains visible", () => {
    expect(getRemainingSeconds(12_000, 1_001)).toBe(11);
  });

  it("returns zero at and after the deadline", () => {
    expect(getRemainingSeconds(10_000, 10_000)).toBe(0);
    expect(getRemainingSeconds(10_000, 11_500)).toBe(0);
  });
});

describe("toggleTimerForPreset", () => {
  const shortPreset: TimerPreset = {
    id: "custom-short",
    seconds: 30,
    label: "30 секунд",
    builtIn: false,
  };
  const longPreset: TimerPreset = {
    id: "custom-long",
    seconds: 900,
    label: "15 минут",
    builtIn: false,
  };

  it("runs several presets concurrently with independent deadlines", () => {
    const first = toggleTimerForPreset([], shortPreset, 1_000, "timer-1");
    const second = toggleTimerForPreset(first.timers, longPreset, 2_000, "timer-2");

    expect(second.timers).toHaveLength(2);
    expect(second.timers.map((timer) => timer.deadlineMs)).toEqual([31_000, 902_000]);
  });

  it("repeatedly pressing one preset stops only its matching timer", () => {
    const timers = [activeTimer("timer-1", shortPreset.id, 31_000), activeTimer("timer-2", longPreset.id, 902_000)];
    const result = toggleTimerForPreset(timers, shortPreset, 5_000, "unused");

    expect(result.stopped?.id).toBe("timer-1");
    expect(result.timers.map((timer) => timer.id)).toEqual(["timer-2"]);
  });

  it("starts a timer if that button is not already running", () => {
    const result = toggleTimerForPreset([activeTimer("timer-1", shortPreset.id, 31_000)], longPreset, 2_000, "timer-2");
    expect(result.started?.id).toBe("timer-2");
    expect(result.timers).toHaveLength(2);
  });
});

describe("partitionExpiredTimers", () => {
  it("moves only timers whose independent deadlines have passed", () => {
    const result = partitionExpiredTimers(
      [activeTimer("done", "a", 10_000), activeTimer("later", "b", 20_000)],
      10_000,
    );
    expect(result.expired.map((timer) => timer.id)).toEqual(["done"]);
    expect(result.active.map((timer) => timer.id)).toEqual(["later"]);
  });
});

describe("formatCountdown", () => {
  it("formats full and partial minutes as MM:SS", () => {
    expect(formatCountdown(720)).toBe("12:00");
    expect(formatCountdown(61)).toBe("01:01");
    expect(formatCountdown(30)).toBe("00:30");
    expect(formatCountdown(9)).toBe("00:09");
  });

  it("uses an hour field for longer timers and never displays a negative duration", () => {
    expect(formatCountdown(3_661)).toBe("01:01:01");
    expect(formatCountdown(-5)).toBe("00:00");
  });
});
