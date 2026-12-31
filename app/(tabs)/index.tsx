import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { useAudioPlayer } from "expo-audio";
import * as Notifications from "expo-notifications";
import Svg, { Circle } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  formatCountdown,
  formatDurationLabel,
  getRemainingSeconds,
  partitionExpiredTimers,
  TIMER_PRESETS,
  toggleTimerForPreset,
  type ActiveTimer,
  type TimerPreset,
} from "@/lib/timer";
import {
  clearAlarmNotification,
  dismissAlarmNotification,
  hasExactAlarmPermission,
  prepareAlarmNotifications,
  requestExactAlarmPermission,
  scheduleAlarmNotification,
  STOP_ALARM_ACTION,
} from "@/lib/notifications";
import { primeWebAlarmSound, startWebAlarmSound, stopWebAlarmSound } from "@/lib/webAlarmSound";
import { parseTimerWidgetPresetId } from "@/lib/timerWidgetDeepLink";
import { syncAndroidTimerWidgets } from "@/lib/timerWidgetBridge";

const STROKE_WIDTH = 5;
const TRACK_COLOR = "#3B3D40";
const ACCENT_COLOR = "#F2A900";
const SYSTEM_ALARM_URI = "content://settings/system/alarm_alert";
const PRESETS_KEY = "timer.presets.v2";
const TIMERS_KEY = "timer.active.v2";
const AUDIO_KEY = "timer.alarm-audio.v1";

type AlarmRecord = { id: string; label: string; notificationId: string | null };
type AlarmAudio = { uri: string; name: string };

function isPreset(value: unknown): value is TimerPreset {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<TimerPreset>;
  return typeof item.id === "string" && typeof item.label === "string" &&
    Number.isInteger(item.seconds) && (item.seconds ?? 0) > 0 && typeof item.builtIn === "boolean";
}

function isActiveTimer(value: unknown): value is ActiveTimer {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ActiveTimer>;
  return typeof item.id === "string" && typeof item.presetId === "string" &&
    typeof item.label === "string" && Number.isFinite(item.seconds) &&
    Number.isFinite(item.deadlineMs) && (item.notificationId === null || typeof item.notificationId === "string");
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function HomeScreen() {
  const { width } = useWindowDimensions();
  const ringSize = Math.min(260, Math.max(216, width - 76));
  const center = ringSize / 2;
  const radius = center - 8;
  const circumference = 2 * Math.PI * radius;

  const [presets, setPresets] = useState<TimerPreset[]>([...TIMER_PRESETS]);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [nowMs, setNowMs] = useState(Date.now());
  const [hydrated, setHydrated] = useState(false);
  const [widgetPresetRequest, setWidgetPresetRequest] = useState<string | null>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("5");
  const [seconds, setSeconds] = useState("0");
  const [formError, setFormError] = useState("");
  const [alarmAudio, setAlarmAudio] = useState<AlarmAudio | null>(null);
  const [exactAlarmAllowed, setExactAlarmAllowed] = useState(false);
  const [notificationsAllowed, setNotificationsAllowed] = useState<boolean | null>(null);
  const [notificationWarning, setNotificationWarning] = useState("");
  const timersRef = useRef(timers);
  const handledWidgetUrlsRef = useRef(new Map<string, number>());
  timersRef.current = timers;

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [savedPresets, savedTimers, savedAudio] = await Promise.all([
          AsyncStorage.getItem(PRESETS_KEY), AsyncStorage.getItem(TIMERS_KEY), AsyncStorage.getItem(AUDIO_KEY),
        ]);
        const parsedPresets: unknown = savedPresets ? JSON.parse(savedPresets) : null;
        const loadedPresets = Array.isArray(parsedPresets) && parsedPresets.every(isPreset)
          ? parsedPresets as TimerPreset[] : [...TIMER_PRESETS];
        const parsedTimers: unknown = savedTimers ? JSON.parse(savedTimers) : [];
        const loadedTimers = Array.isArray(parsedTimers) ? parsedTimers.filter(isActiveTimer) : [];
        const split = partitionExpiredTimers(loadedTimers, Date.now());
        const parsedAudio: unknown = savedAudio ? JSON.parse(savedAudio) : null;
        if (!mounted) return;
        setPresets(loadedPresets);
        setTimers(split.active);
        setAlarms(split.expired.map((timer) => ({ id: timer.id, label: timer.label, notificationId: timer.notificationId })));
        if (parsedAudio && typeof parsedAudio === "object" && typeof (parsedAudio as AlarmAudio).uri === "string") {
          setAlarmAudio(parsedAudio as AlarmAudio);
        }
      } catch {
        if (mounted) setPresets([...TIMER_PRESETS]);
      } finally {
        if (mounted) setHydrated(true);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void AsyncStorage.setItem(PRESETS_KEY, JSON.stringify(presets)).catch(() => undefined);
  }, [hydrated, presets]);
  useEffect(() => {
    if (!hydrated) return;
    void AsyncStorage.setItem(TIMERS_KEY, JSON.stringify(timers)).catch(() => undefined);
  }, [hydrated, timers]);
  useEffect(() => {
    if (!hydrated || Platform.OS !== "android") return;
    const configuredScheme = Constants.expoConfig?.scheme;
    const scheme = Array.isArray(configuredScheme) ? configuredScheme[0] : configuredScheme;
    if (!scheme) return;
    void syncAndroidTimerWidgets(presets, timers, scheme).catch(() => undefined);
  }, [hydrated, presets, timers]);
  useEffect(() => {
    if (!hydrated) return;
    if (alarmAudio) void AsyncStorage.setItem(AUDIO_KEY, JSON.stringify(alarmAudio)).catch(() => undefined);
    else void AsyncStorage.removeItem(AUDIO_KEY).catch(() => undefined);
  }, [alarmAudio, hydrated]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    void prepareAlarmNotifications().catch(() => undefined);
    void Notifications.getPermissionsAsync().then((status) => setNotificationsAllowed(status.granted)).catch(() => undefined);
    void hasExactAlarmPermission().then(setExactAlarmAllowed);
    const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data ?? {};
      const timerId = typeof data.timerId === "string" ? data.timerId : null;
      const notificationId = response.notification.request.identifier;
      if (response.actionIdentifier === STOP_ALARM_ACTION) {
        if (timerId) setAlarms((current) => current.filter((alarm) => alarm.id !== timerId));
        void dismissAlarmNotification(notificationId);
      } else if (data.kind === "timer-alarm" && timerId) {
        const label = typeof data.durationLabel === "string" ? data.durationLabel : "Таймер";
        setTimers((current) => current.filter((timer) => timer.id !== timerId));
        setAlarms((current) => current.some((alarm) => alarm.id === timerId)
          ? current : [...current, { id: timerId, label, notificationId }]);
      }
    });
    return () => responseSubscription.remove();
  }, []);

  useEffect(() => {
    if (timers.length === 0) return;
    const interval = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(interval);
  }, [timers.length]);

  useEffect(() => {
    const split = partitionExpiredTimers(timers, nowMs);
    if (!split.expired.length) return;
    const newlyExpired = new Set(split.expired.map((timer) => timer.id));
    setTimers((current) => current.filter((timer) => !newlyExpired.has(timer.id)));
    setAlarms((current) => {
      const seen = new Set(current.map((alarm) => alarm.id));
      return [...current, ...split.expired.filter((timer) => !seen.has(timer.id))
        .map((timer) => ({ id: timer.id, label: timer.label, notificationId: timer.notificationId }))];
    });
  }, [nowMs, timers]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (alarms.length > 0) startWebAlarmSound();
    else stopWebAlarmSound();
    return () => stopWebAlarmSound();
  }, [alarms.length]);

  const stopTimer = (timerId: string) => {
    const timer = timersRef.current.find((entry) => entry.id === timerId);
    if (timer) void clearAlarmNotification(timer.notificationId);
    setTimers((current) => current.filter((entry) => entry.id !== timerId));
  };

  const stopAlarm = (alarmId: string) => {
    const alarm = alarms.find((entry) => entry.id === alarmId);
    if (alarm?.notificationId) void clearAlarmNotification(alarm.notificationId);
    setAlarms((current) => current.filter((entry) => entry.id !== alarmId));
  };

  const startTimer = (preset: TimerPreset) => {
    if (Platform.OS === "web") primeWebAlarmSound();
    const result = toggleTimerForPreset(timersRef.current, preset, Date.now(), makeId(preset.id));
    if (result.stopped) {
      stopTimer(result.stopped.id);
      return;
    }
    const started = result.started;
    if (!started) return;
    setTimers(result.timers);
    setNotificationWarning("");
    void scheduleAlarmNotification(started.deadlineMs, started.id, preset.id, preset.label)
      .then((notificationId) => {
        if (!notificationId) {
          if (Platform.OS !== "web") {
            setNotificationsAllowed(false);
            setNotificationWarning("Разрешите уведомления, чтобы видеть завершение таймера на экране блокировки.");
          }
          return;
        }
        if (timersRef.current.some((timer) => timer.id === started.id)) {
          setTimers((current) => current.map((timer) => timer.id === started.id ? { ...timer, notificationId } : timer));
        } else {
          void clearAlarmNotification(notificationId);
        }
      })
      .catch(() => setNotificationWarning("Не удалось запланировать системное уведомление."));
  };

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const receiveWidgetUrl = (url: string) => {
      const now = Date.now();
      const previousTime = handledWidgetUrlsRef.current.get(url);
      if (previousTime && now - previousTime < 1500) return;
      handledWidgetUrlsRef.current.set(url, now);
      for (const [handledUrl, handledAt] of handledWidgetUrlsRef.current) {
        if (now - handledAt > 5000) handledWidgetUrlsRef.current.delete(handledUrl);
      }
      const presetId = parseTimerWidgetPresetId(url);
      if (presetId) setWidgetPresetRequest(presetId);
    };
    const subscription = Linking.addEventListener("url", ({ url }) => receiveWidgetUrl(url));
    void Linking.getInitialURL().then((url) => { if (url) receiveWidgetUrl(url); }).catch(() => undefined);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!hydrated || !widgetPresetRequest) return;
    const preset = presets.find((item) => item.id === widgetPresetRequest);
    if (preset) startTimer(preset);
    else {
      const activeTimer = timersRef.current.find((timer) => timer.presetId === widgetPresetRequest);
      if (activeTimer) stopTimer(activeTimer.id);
    }
    setWidgetPresetRequest(null);
  }, [hydrated, presets, timers, widgetPresetRequest]);

  const addCustomPreset = () => {
    const h = Number(hours || 0);
    const m = Number(minutes || 0);
    const s = Number(seconds || 0);
    if (m > 59 || s > 59 || h > 99 || h * 3600 + m * 60 + s === 0) {
      setFormError("Укажи время от 1 секунды; минуты и секунды — от 0 до 59.");
      return;
    }
    const duration = h * 3600 + m * 60 + s;
    const preset: TimerPreset = { id: makeId("custom"), seconds: duration, label: formatDurationLabel(duration), builtIn: false };
    setPresets((current) => [...current, preset]);
    setFormError("");
    setSettingsVisible(false);
  };

  const removePreset = (preset: TimerPreset) => {
    const remove = () => setPresets((current) => current.filter((item) => item.id !== preset.id));
    const message = `Удалить кнопку «${preset.label}»? Уже запущенный таймер продолжит работу.`;
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(message)) remove();
      return;
    }
    Alert.alert("Удалить кнопку?", message, [
      { text: "Оставить", style: "cancel" },
      { text: "Удалить", style: "destructive", onPress: remove },
    ]);
  };

  const chooseAlarmAudio = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "audio/mpeg", copyToCacheDirectory: true, multiple: false });
      if (result.canceled || !result.assets.length) return;
      const file = result.assets[0];
      if (!/\.mp3$/i.test(file.name) && file.mimeType !== "audio/mpeg") {
        Alert.alert("Нужен MP3-файл", "Выбери Carbone ace.mp3 или другой файл формата MP3.");
        return;
      }
      if (!FileSystem.documentDirectory) throw new Error("Хранилище приложения недоступно");
      const destination = `${FileSystem.documentDirectory}timer-alarm-${Date.now()}.mp3`;
      await FileSystem.copyAsync({ from: file.uri, to: destination });
      const oldUri = alarmAudio?.uri;
      setAlarmAudio({ uri: destination, name: file.name });
      if (oldUri && oldUri !== destination) void FileSystem.deleteAsync(oldUri, { idempotent: true }).catch(() => undefined);
    } catch {
      Alert.alert("Не удалось сохранить звук", "Попробуй выбрать MP3 ещё раз.");
    }
  };

  const requestExactAccess = async () => {
    try { setExactAlarmAllowed(await requestExactAlarmPermission()); }
    catch { setExactAlarmAllowed(false); }
  };

  const sortedTimers = [...timers].sort((a, b) => a.deadlineMs - b.deadlineMs);
  const featured = sortedTimers[0] ?? null;
  const remainingSeconds = featured ? getRemainingSeconds(featured.deadlineMs, nowMs) : 0;
  const remainingFraction = featured ? remainingSeconds / featured.seconds : 0;
  const dashOffset = circumference * (1 - remainingFraction);
  const status = featured ? `${timers.length} ${timers.length === 1 ? "ТАЙМЕР ИДЁТ" : "ТАЙМЕРА ИДУТ"}` : "ГОТОВ К СТАРТУ";

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View style={styles.brandMark}><Text style={styles.brandDigits}>12</Text><View style={styles.brandDot} /></View>
          <View style={styles.headerCopy}><Text style={styles.brandTitle}>ХЗ4-ТАЙМЕР</Text><Text style={styles.brandSubtitle}>ТАЙМЕР ФОКУСА</Text></View>
          <Pressable accessibilityRole="button" onPress={() => setSettingsVisible(true)} style={styles.settingsButton}><Text style={styles.settingsButtonText}>НАСТРОЙКИ</Text></Pressable>
        </View>

        <View style={styles.main}>
          <Text style={styles.status}>{status}</Text>
          <View style={[styles.timerFace, { width: ringSize, height: ringSize }]}>
            <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
              <Circle cx={center} cy={center} r={radius} stroke={TRACK_COLOR} strokeWidth={STROKE_WIDTH} fill="none" />
              <Circle cx={center} cy={center} r={radius} stroke={ACCENT_COLOR} strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={dashOffset} fill="none" transform={`rotate(-90 ${center} ${center})`} />
            </Svg>
            <View style={styles.timerReadout}>
              <Text style={styles.timeDigits}>{featured ? formatCountdown(remainingSeconds) : "--:--"}</Text>
              <Text style={styles.readoutLabel}>{featured ? featured.label.toUpperCase() : "ВЫБЕРИ ДЛИТЕЛЬНОСТЬ"}</Text>
            </View>
          </View>
          <Text style={styles.hint}>{featured ? "Большой круг — ближайший сигнал" : "Каждая кнопка запускает свой отсчёт"}</Text>
        </View>

        {sortedTimers.length > 0 && <View style={styles.activeSection}>
          <Text style={styles.sectionTitle}>АКТИВНЫЕ ТАЙМЕРЫ</Text>
          {sortedTimers.map((timer) => <View key={timer.id} style={styles.activeRow}>
            <View style={styles.activeCopy}><Text style={styles.activeLabel}>{timer.label}</Text><Text style={styles.activeTime}>{formatCountdown(getRemainingSeconds(timer.deadlineMs, nowMs))}</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Остановить таймер ${timer.label}`} onPress={() => stopTimer(timer.id)} style={styles.smallAction}><Text style={styles.smallActionText}>СТОП</Text></Pressable>
          </View>)}
        </View>}

        <View style={styles.controls}>
          <Text style={styles.sectionTitle}>КНОПКИ ТАЙМЕРА</Text>
          <View style={styles.presetGrid}>
            {presets.map((preset) => {
              const active = timers.some((timer) => timer.presetId === preset.id);
              return <TimerButton key={preset.id} preset={preset} active={active} onPress={() => startTimer(preset)} />;
            })}
            <Pressable accessibilityRole="button" onPress={() => setSettingsVisible(true)} style={[styles.button, styles.addButton]}>
              <Text style={styles.addSymbol}>＋</Text><Text style={styles.addText}>СОЗДАТЬ КНОПКУ</Text>
            </Pressable>
          </View>
          <Text style={styles.repeatHint}>НАЖМИ АКТИВНУЮ КНОПКУ ЕЩЁ РАЗ, ЧТОБЫ ОСТАНОВИТЬ</Text>
          {notificationWarning ? <Text style={styles.warning}>{notificationWarning}</Text> : null}
        </View>

        <View style={styles.footer}><View style={styles.footerLine} /><Text style={styles.footerText}>ВЫБЕРИ ВРЕМЯ И СОСРЕДОТОЧЬСЯ</Text><View style={styles.footerLine} /></View>
      </ScrollView>

      <Modal visible={settingsVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSettingsVisible(false)}>
        <SafeAreaView style={styles.settingsPage}>
          <ScrollView contentContainerStyle={styles.settingsContent}>
            <View style={styles.settingsHeader}><View><Text style={styles.settingsTitle}>Настройки</Text><Text style={styles.settingsSubtitle}>Кнопки и сигнал таймера</Text></View><Pressable onPress={() => setSettingsVisible(false)}><Text style={styles.closeText}>ГОТОВО</Text></Pressable></View>
            <Text style={styles.settingsSection}>НОВАЯ КНОПКА</Text>
            <Text style={styles.settingsHint}>Задай часы, минуты и секунды</Text>
            <View style={styles.durationInputs}>
              <TimeInput label="ЧАСЫ" value={hours} max={2} onChange={setHours} />
              <Text style={styles.colon}>:</Text>
              <TimeInput label="МИНУТЫ" value={minutes} max={2} onChange={setMinutes} />
              <Text style={styles.colon}>:</Text>
              <TimeInput label="СЕКУНДЫ" value={seconds} max={2} onChange={setSeconds} />
            </View>
            {formError ? <Text style={styles.warning}>{formError}</Text> : null}
            <Pressable onPress={addCustomPreset} style={styles.addPresetButton}><Text style={styles.addPresetText}>＋ ДОБАВИТЬ КНОПКУ</Text></Pressable>

            <Text style={styles.settingsSection}>МОИ КНОПКИ</Text>
            {presets.length === 0 ? <Text style={styles.settingsHint}>Пока нет кнопок. Добавь нужную длительность выше.</Text> : presets.map((preset) => <View key={preset.id} style={styles.presetSettingRow}>
              <Text style={styles.presetSettingText}>{preset.label}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Удалить кнопку ${preset.label}`} onPress={() => removePreset(preset)} style={styles.deleteButton}><Text style={styles.deleteText}>УДАЛИТЬ</Text></Pressable>
            </View>)}

            <Text style={styles.settingsSection}>ЗВУК СИГНАЛА</Text>
            <Text style={styles.settingsHint}>{alarmAudio ? `Выбран: ${alarmAudio.name}` : "Пока используется системный сигнал."}</Text>
            <Pressable onPress={() => void chooseAlarmAudio()} style={styles.secondaryAction}><Text style={styles.secondaryActionText}>{alarmAudio ? "ВЫБРАТЬ ДРУГОЙ MP3" : "ВЫБРАТЬ CARBONE ACE.MP3"}</Text></Pressable>
            <Text style={styles.smallNote}>Файл будет зациклен, пока приложение активно. Для звука уведомления на экране блокировки Android использует звук системного канала.</Text>

            {Platform.OS === "android" ? <>
              <Text style={styles.settingsSection}>УВЕДОМЛЕНИЯ ANDROID</Text>
              <Text style={styles.settingsHint}>{notificationsAllowed === false ? "Уведомления отключены — разреши их в настройках приложения." : "Уведомления могут отображаться на экране блокировки, если это разрешено системой."}</Text>
              {notificationsAllowed === false && <Pressable onPress={() => void Linking.openSettings()} style={styles.secondaryAction}><Text style={styles.secondaryActionText}>НАСТРОЙКИ УВЕДОМЛЕНИЙ</Text></Pressable>}
              <Text style={styles.settingsHint}>{exactAlarmAllowed ? "Точный режим будильника разрешён." : "Без точного доступа Android может задержать уведомление."}</Text>
              {!exactAlarmAllowed && <Pressable onPress={() => void requestExactAccess()} style={styles.secondaryAction}><Text style={styles.secondaryActionText}>РАЗРЕШИТЬ ТОЧНЫЕ БУДИЛЬНИКИ</Text></Pressable>}
            </> : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal visible={alarms.length > 0} animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={() => undefined}>
        <SafeAreaView style={styles.alarmScreen}>
          <Text style={styles.alarmEyebrow}>ТАЙМЕР ЗАВЕРШЁН</Text><Text style={styles.alarmTitle}>Время вышло</Text>
          <ScrollView style={styles.alarmList} contentContainerStyle={styles.alarmListContent}>
            {alarms.map((alarm) => <View key={alarm.id} style={styles.alarmCard}>
              <Text style={styles.alarmDetail}>{alarm.label}</Text>
              <Pressable accessibilityRole="button" onPress={() => stopAlarm(alarm.id)} style={styles.stopAlarmButton}><Text style={styles.stopAlarmButtonText}>ОТКЛЮЧИТЬ СИГНАЛ</Text></Pressable>
            </View>)}
          </ScrollView>
          <Text style={styles.alarmFootnote}>Отключение одного сигнала не затронет остальные</Text>
        </SafeAreaView>
      </Modal>
      {Platform.OS !== "web" ? <NativeAlarmPlayback active={alarms.length > 0} sourceUri={alarmAudio?.uri ?? null} /> : null}
    </SafeAreaView>
  );
}

function NativeAlarmPlayback({ active, sourceUri }: { active: boolean; sourceUri: string | null }) {
  const source = sourceUri ? { uri: sourceUri } : Platform.OS === "android" ? { uri: SYSTEM_ALARM_URI } : null;
  const player = useAudioPlayer(source);
  useEffect(() => {
    player.loop = true;
    if (active) player.play();
    else { player.pause(); void player.seekTo(0); }
  }, [active, player]);
  return null;
}

function TimerButton({ preset, active, onPress }: { preset: TimerPreset; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${active ? "Остановить" : "Запустить"} таймер ${preset.label}`} onPress={onPress} style={({ pressed }) => [styles.button, styles.timerButton, active ? styles.activeButton : preset.builtIn ? styles.primaryButton : styles.secondaryButton, pressed && styles.buttonPressed]}>
    <View><Text style={[styles.buttonTitle, active ? styles.primaryButtonTitle : preset.builtIn ? styles.primaryButtonTitle : styles.secondaryButtonTitle]}>{preset.label}</Text><Text style={[styles.buttonCaption, active ? styles.primaryButtonCaption : preset.builtIn ? styles.primaryButtonCaption : styles.secondaryButtonCaption]}>{active ? "НАЖМИ, ЧТОБЫ СБРОСИТЬ" : "ЗАПУСТИТЬ ТАЙМЕР"}</Text></View>
    <Text style={[styles.buttonArrow, active || preset.builtIn ? styles.primaryButtonTitle : styles.secondaryButtonTitle]}>{active ? "×" : "↗"}</Text>
  </Pressable>;
}

function TimeInput({ label, value, max, onChange }: { label: string; value: string; max: number; onChange: (value: string) => void }) {
  return <View style={styles.timeInputWrap}><Text style={styles.timeInputLabel}>{label}</Text><TextInput value={value} onChangeText={(text) => onChange(text.replace(/\D/g, "").slice(0, max))} keyboardType="number-pad" maxLength={max} selectTextOnFocus style={styles.timeInput} /></View>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#202124" },
  container: { width: "100%", maxWidth: 560, alignSelf: "center", paddingHorizontal: 22, paddingTop: 12, paddingBottom: 16 },
  header: { minHeight: 50, flexDirection: "row", alignItems: "center", marginBottom: 5 },
  brandMark: { width: 42, height: 42, borderWidth: 1, borderColor: "#66521F", borderRadius: 11, alignItems: "center", justifyContent: "center", flexDirection: "row" },
  brandDigits: { color: ACCENT_COLOR, fontFamily: "monospace", fontSize: 18, fontWeight: "800", letterSpacing: -2 },
  brandDot: { width: 3, height: 3, marginLeft: 2, marginTop: 12, borderRadius: 2, backgroundColor: ACCENT_COLOR },
  headerCopy: { marginLeft: 12, flex: 1 },
  brandTitle: { color: "#F3F0E8", fontSize: 11, fontWeight: "800", letterSpacing: 1.5 },
  brandSubtitle: { color: "#86898D", fontSize: 9, fontWeight: "600", letterSpacing: 1.6, marginTop: 4 },
  settingsButton: { borderWidth: 1, borderColor: "#66521F", paddingHorizontal: 10, paddingVertical: 9, borderRadius: 12 },
  settingsButtonText: { color: ACCENT_COLOR, fontSize: 8, fontWeight: "800", letterSpacing: 1 },
  main: { alignItems: "center", justifyContent: "center", paddingVertical: 10 },
  status: { color: ACCENT_COLOR, fontSize: 10, fontWeight: "800", letterSpacing: 2, marginBottom: 10 },
  timerFace: { alignItems: "center", justifyContent: "center" },
  timerReadout: { alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  timeDigits: { color: "#F3F0E8", fontFamily: "monospace", fontVariant: ["tabular-nums"], fontSize: 56, fontWeight: "600", letterSpacing: -3, lineHeight: 68 },
  readoutLabel: { color: "#93969A", fontSize: 9, fontWeight: "700", letterSpacing: 1.5, marginTop: 4, textAlign: "center" },
  hint: { color: "#A5A7AA", fontSize: 12, marginTop: 4, textAlign: "center" },
  activeSection: { marginTop: 5, marginBottom: 14, gap: 7 },
  sectionTitle: { color: ACCENT_COLOR, fontSize: 9, fontWeight: "800", letterSpacing: 1.5, marginBottom: 3 },
  activeRow: { minHeight: 56, borderWidth: 1, borderColor: "#494B4E", backgroundColor: "#292B2E", borderRadius: 13, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  activeCopy: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 12 },
  activeLabel: { color: "#F3F0E8", fontSize: 13, fontWeight: "700", flexShrink: 1 },
  activeTime: { color: ACCENT_COLOR, fontFamily: "monospace", fontSize: 18, fontWeight: "700", marginLeft: 10 },
  smallAction: { borderWidth: 1, borderColor: "#805E15", borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8 },
  smallActionText: { color: ACCENT_COLOR, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  controls: { marginTop: 8, gap: 9 },
  presetGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  button: { borderRadius: 14, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1 },
  timerButton: { width: "48.5%", minHeight: 62 },
  primaryButton: { backgroundColor: ACCENT_COLOR, borderColor: ACCENT_COLOR },
  activeButton: { backgroundColor: "#F2A900", borderColor: "#F2A900" },
  secondaryButton: { backgroundColor: "#292B2E", borderColor: "#66521F" },
  addButton: { width: "48.5%", minHeight: 62, backgroundColor: "#292B2E", borderColor: "#494B4E", justifyContent: "center", gap: 7 },
  addSymbol: { color: ACCENT_COLOR, fontSize: 19, fontWeight: "700" },
  addText: { color: "#D0C9B7", fontSize: 8, fontWeight: "800", letterSpacing: 1 },
  buttonPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  buttonTitle: { fontSize: 14, fontWeight: "800", letterSpacing: 0.1 },
  primaryButtonTitle: { color: "#202124" },
  secondaryButtonTitle: { color: "#F3F0E8" },
  buttonCaption: { fontSize: 6, fontWeight: "800", letterSpacing: 0.8, marginTop: 5 },
  primaryButtonCaption: { color: "#5C4300" },
  secondaryButtonCaption: { color: "#A5A7AA" },
  buttonArrow: { fontSize: 20, fontWeight: "500", marginLeft: 5 },
  repeatHint: { color: "#85888B", fontSize: 7, fontWeight: "700", letterSpacing: 0.8, textAlign: "center" },
  warning: { color: "#FFD479", fontSize: 11, lineHeight: 16, textAlign: "center", marginTop: 6 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingTop: 15 },
  footerLine: { height: 1, width: 18, backgroundColor: "#494B4E" },
  footerText: { color: "#777A7D", fontSize: 7, fontWeight: "700", letterSpacing: 1.1 },
  settingsPage: { flex: 1, backgroundColor: "#202124" },
  settingsContent: { padding: 22, paddingBottom: 36 },
  settingsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24 },
  settingsTitle: { color: "#F3F0E8", fontSize: 26, fontWeight: "800" },
  settingsSubtitle: { color: "#9A9C9F", fontSize: 12, marginTop: 5 },
  closeText: { color: ACCENT_COLOR, fontSize: 10, fontWeight: "800", letterSpacing: 1.1 },
  settingsSection: { color: ACCENT_COLOR, fontSize: 10, fontWeight: "800", letterSpacing: 1.3, marginTop: 20, marginBottom: 8 },
  settingsHint: { color: "#A5A7AA", fontSize: 12, lineHeight: 18, marginBottom: 9 },
  durationInputs: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, marginVertical: 10, paddingHorizontal: 2 },
  timeInputWrap: { flex: 1, minWidth: 0, alignItems: "stretch" },
  timeInputLabel: { color: "#85888B", fontSize: 7, fontWeight: "800", letterSpacing: 0.5, marginBottom: 5, textAlign: "center" },
  timeInput: { width: "100%", minWidth: 0, height: 52, paddingHorizontal: 3, borderRadius: 12, borderWidth: 1, borderColor: "#66521F", color: "#F3F0E8", textAlign: "center", fontFamily: "monospace", fontSize: 20, backgroundColor: "#292B2E" },
  colon: { width: 12, color: ACCENT_COLOR, fontSize: 20, textAlign: "center", marginTop: 10 },
  addPresetButton: { minHeight: 50, borderRadius: 12, backgroundColor: ACCENT_COLOR, alignItems: "center", justifyContent: "center", marginTop: 8 },
  addPresetText: { color: "#202124", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  presetSettingRow: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#3B3D40" },
  presetSettingText: { color: "#F3F0E8", fontSize: 14, fontWeight: "700" },
  deleteButton: { borderWidth: 1, borderColor: "#71433B", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  deleteText: { color: "#E58A75", fontSize: 8, fontWeight: "800", letterSpacing: 1 },
  secondaryAction: { minHeight: 46, borderRadius: 11, borderWidth: 1, borderColor: "#66521F", alignItems: "center", justifyContent: "center", paddingHorizontal: 12, marginTop: 5, marginBottom: 7 },
  secondaryActionText: { color: ACCENT_COLOR, fontSize: 9, fontWeight: "800", letterSpacing: 0.8, textAlign: "center" },
  smallNote: { color: "#777A7D", fontSize: 10, lineHeight: 15, marginTop: 2 },
  alarmScreen: { flex: 1, backgroundColor: "#202124", alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 32 },
  alarmEyebrow: { color: ACCENT_COLOR, fontSize: 10, fontWeight: "800", letterSpacing: 2.3 },
  alarmTitle: { color: "#F3F0E8", fontSize: 35, fontWeight: "800", marginTop: 12, textAlign: "center" },
  alarmList: { width: "100%", maxWidth: 400, marginTop: 22, flexGrow: 0, maxHeight: "60%" },
  alarmListContent: { gap: 12, paddingBottom: 6 },
  alarmCard: { borderRadius: 16, borderWidth: 1, borderColor: "#66521F", backgroundColor: "#292B2E", padding: 15, alignItems: "center" },
  alarmDetail: { color: "#A5A7AA", fontSize: 16, marginTop: 4, textAlign: "center" },
  stopAlarmButton: { width: "100%", minHeight: 56, borderRadius: 13, backgroundColor: ACCENT_COLOR, alignItems: "center", justifyContent: "center", marginTop: 15 },
  stopAlarmButtonText: { color: "#202124", fontSize: 11, fontWeight: "900", letterSpacing: 1.2 },
  alarmFootnote: { color: "#85888B", fontSize: 11, textAlign: "center", marginTop: 16 },
});
