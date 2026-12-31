import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

const CHANNEL_ID = "timer-alarm-v1";
const CATEGORY_ID = "timer_alarm";
export const STOP_ALARM_ACTION = "stop_timer_alarm";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      priority: Notifications.AndroidNotificationPriority.MAX,
    }),
  });
}

/** Creates the high-priority lock-screen channel and its independent stop action. */
export async function prepareAlarmNotifications(): Promise<void> {
  if (Platform.OS === "web") return;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Сигнал таймера",
      description: "Сигналы завершившихся таймеров",
      importance: Notifications.AndroidImportance.MAX,
      sound: "default",
      vibrationPattern: [0, 550, 300, 550],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      showBadge: false,
    });
  }

  await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
    {
      identifier: STOP_ALARM_ACTION,
      buttonTitle: "Отключить",
      options: {
        opensAppToForeground: true,
        isDestructive: true,
        isAuthenticationRequired: false,
      },
    },
  ]);
}

/** Returns whether Android allows scheduling exact alarm-clock notifications. */
export async function hasExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  try {
    const permission = await Notifications.getExactAlarmPermissionsAsync();
    return permission.granted;
  } catch {
    return false;
  }
}

/** Opens Android's special access screen when the user explicitly asks for exact timers. */
export async function requestExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  const permission = await Notifications.requestExactAlarmPermissionsAsync();
  return permission.granted;
}

/** Schedules one lock-screen notification per timer, using exact alarm delivery when allowed. */
export async function scheduleAlarmNotification(
  deadlineMs: number,
  timerId: string,
  presetId: string,
  durationLabel: string,
): Promise<string | null> {
  if (Platform.OS === "web") return null;

  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return null;

  return Notifications.scheduleNotificationAsync({
    content: {
      title: "Время вышло",
      body: `Таймер «${durationLabel}» завершён. Нажми «Отключить», чтобы закрыть сигнал.`,
      categoryIdentifier: CATEGORY_ID,
      sound: "default",
      priority: Notifications.AndroidNotificationPriority.MAX,
      sticky: true,
      autoDismiss: false,
      data: { kind: "timer-alarm", timerId, presetId, durationLabel },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(deadlineMs),
      ...(Platform.OS === "android" ? { channelId: CHANNEL_ID, delivery: "alarmClock" as const } : {}),
    },
  });
}

export async function clearAlarmNotification(identifier: string | null): Promise<void> {
  if (Platform.OS === "web" || !identifier) return;
  await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => undefined);
  await Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
}

export async function dismissAlarmNotification(identifier: string): Promise<void> {
  if (Platform.OS === "web") return;
  await Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
}
