package expo.modules.timervuewidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.widget.RemoteViews
import org.json.JSONArray

class TimerWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, widgetIds: IntArray) {
    widgetIds.forEach { update(context, manager, it) }
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    preferences.edit().apply {
      appWidgetIds.forEach { remove(presetKey(it)) }
    }.apply()
  }

  companion object {
    const val PREFERENCES_NAME = "timervue_widget"
    const val PRESETS_KEY = "presets_json"
    const val TIMERS_KEY = "timers_json"
    const val SCHEME_KEY = "deep_link_scheme"
    private const val PREFS_PREFIX = "preset_for_widget_"

    fun presetKey(widgetId: Int) = "$PREFS_PREFIX$widgetId"

    fun setPreset(context: Context, widgetId: Int, presetId: String) {
      context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
        .edit().putString(presetKey(widgetId), presetId).apply()
    }

    fun update(context: Context, manager: AppWidgetManager, widgetId: Int) {
      val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
      val presetId = preferences.getString(presetKey(widgetId), null)
      val preset = findPreset(preferences.getString(PRESETS_KEY, null), presetId)
      val activeTimer = presetId?.let { findActiveTimer(preferences.getString(TIMERS_KEY, null), it) }
      val views = RemoteViews(context.packageName, R.layout.timer_widget)

      if (preset == null) {
        if (activeTimer != null) {
          setRunningTimer(views, activeTimer)
        } else {
          views.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime(), null, false)
          views.setTextViewText(R.id.widget_title, "Кнопка удалена")
          views.setTextViewText(R.id.widget_status, "Удалите виджет с экрана")
          views.setTextViewText(R.id.widget_countdown, "--:--")
        }
      } else {
        views.setTextViewText(R.id.widget_title, preset.label)
        if (activeTimer != null) {
          setRunningTimer(views, activeTimer)
        } else {
          views.setChronometer(R.id.widget_countdown, SystemClock.elapsedRealtime(), null, false)
          views.setTextViewText(R.id.widget_status, "ГОТОВ · нажмите, чтобы запустить")
          views.setTextViewText(R.id.widget_countdown, "--:--")
        }
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val selectedPresetId = preset?.id ?: activeTimer?.presetId
      if (launchIntent != null && selectedPresetId != null) {
        val scheme = preferences.getString(SCHEME_KEY, null)?.takeIf { it.isNotBlank() } ?: "timervue"
        launchIntent.action = Intent.ACTION_VIEW
        launchIntent.data = Uri.parse("$scheme://widget/?presetId=${Uri.encode(selectedPresetId)}")
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val clickIntent = PendingIntent.getActivity(
          context,
          widgetId,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        views.setOnClickPendingIntent(R.id.widget_root, clickIntent)
      }

      manager.updateAppWidget(widgetId, views)
    }

    private data class Preset(val id: String, val label: String)
    private data class RunningTimer(val presetId: String, val label: String, val deadlineMs: Long)

    private fun setRunningTimer(views: RemoteViews, activeTimer: RunningTimer) {
      val remainingMs = (activeTimer.deadlineMs - System.currentTimeMillis()).coerceAtLeast(0L)
      val elapsedRealtimeBase = SystemClock.elapsedRealtime() + remainingMs
      views.setTextViewText(R.id.widget_title, activeTimer.label)
      views.setTextViewText(R.id.widget_status, if (remainingMs > 0L) "ИДЁТ · нажмите, чтобы сбросить" else "ВРЕМЯ ВЫШЛО")
      views.setChronometer(R.id.widget_countdown, elapsedRealtimeBase, null, remainingMs > 0L)
      views.setChronometerCountDown(R.id.widget_countdown, true)
    }

    private fun findPreset(json: String?, wantedId: String?): Preset? {
      if (json == null || wantedId == null) return null
      return try {
        val array = JSONArray(json)
        (0 until array.length()).firstNotNullOfOrNull { index ->
          val item = array.optJSONObject(index) ?: return@firstNotNullOfOrNull null
          if (item.optString("id") == wantedId) Preset(item.optString("id"), item.optString("label")) else null
        }
      } catch (_: Exception) {
        null
      }
    }

    private fun findActiveTimer(json: String?, presetId: String): RunningTimer? {
      if (json == null) return null
      return try {
        val array = JSONArray(json)
        (0 until array.length()).firstNotNullOfOrNull { index ->
          val item = array.optJSONObject(index) ?: return@firstNotNullOfOrNull null
          if (item.optString("presetId") == presetId) {
            RunningTimer(item.optString("presetId"), item.optString("label", "Таймер"), item.optLong("deadlineMs", 0L))
          } else null
        }
      } catch (_: Exception) {
        null
      }
    }
  }
}
