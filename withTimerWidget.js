const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("@expo/config-plugins");

const PROVIDER = "expo.modules.timervuewidget.TimerWidgetProvider";
const CONFIG_ACTIVITY = "expo.modules.timervuewidget.TimerWidgetConfigureActivity";

function ensureEntry(entries, name, makeEntry) {
  const existing = entries.find((entry) => entry.$?.["android:name"] === name);
  if (existing) return existing;
  const entry = makeEntry();
  entries.push(entry);
  return entry;
}

function withTimerWidget(config) {
  config = withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error("Timer widget plugin: Android application element was not found");

    application.receiver ??= [];
    const provider = ensureEntry(application.receiver, PROVIDER, () => ({
      $: {
        "android:name": PROVIDER,
        "android:label": "ХЗ4-таймер",
        "android:exported": "true",
      },
    }));
    provider["intent-filter"] ??= [];
    if (!provider["intent-filter"].some((filter) =>
      filter.action?.some((action) => action.$?.["android:name"] === "android.appwidget.action.APPWIDGET_UPDATE"),
    )) {
      provider["intent-filter"].push({
        action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_UPDATE" } }],
      });
    }
    provider["meta-data"] ??= [];
    if (!provider["meta-data"].some((item) => item.$?.["android:name"] === "android.appwidget.provider")) {
      provider["meta-data"].push({
        $: {
          "android:name": "android.appwidget.provider",
          "android:resource": "@xml/timer_widget_info",
        },
      });
    }

    application.activity ??= [];
    ensureEntry(application.activity, CONFIG_ACTIVITY, () => ({
      $: {
        "android:name": CONFIG_ACTIVITY,
        "android:label": "Выбрать таймер",
        "android:exported": "true",
        "android:theme": "@android:style/Theme.Material.Light.NoActionBar",
      },
      "intent-filter": [{
        action: [{ $: { "android:name": "android.appwidget.action.APPWIDGET_CONFIGURE" } }],
        category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
      }],
    }));
    return mod;
  });

  return withDangerousMod(config, ["android", async (mod) => {
    const xmlDirectory = path.join(mod.modRequest.platformProjectRoot, "app/src/main/res/xml");
    fs.mkdirSync(xmlDirectory, { recursive: true });
    fs.writeFileSync(path.join(xmlDirectory, "timer_widget_info.xml"), `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="170dp"
    android:minHeight="78dp"
    android:minResizeWidth="150dp"
    android:minResizeHeight="72dp"
    android:updatePeriodMillis="0"
    android:initialLayout="@layout/timer_widget"
    android:configure="${CONFIG_ACTIVITY}"
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen" />
`);
    return mod;
  }]);
}

module.exports = withTimerWidget;
