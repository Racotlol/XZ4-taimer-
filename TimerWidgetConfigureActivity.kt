package expo.modules.timervuewidget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray

class TimerWidgetConfigureActivity : Activity() {
  private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setResult(RESULT_CANCELED)
    widgetId = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
      ?: AppWidgetManager.INVALID_APPWIDGET_ID
    if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
      finish()
      return
    }

    val background = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24), dp(24), dp(24), dp(24))
      setBackgroundColor(Color.rgb(32, 33, 36))
    }
    background.addView(TextView(this).apply {
      text = "Выбери кнопку таймера"
      textSize = 22f
      setTextColor(Color.WHITE)
      setPadding(0, 0, 0, dp(12))
    })

    val presets = loadPresets()
    if (presets.isEmpty()) {
      background.addView(TextView(this).apply {
        text = "Сначала открой приложение, чтобы синхронизировать кнопки. Затем добавь виджет ещё раз."
        textSize = 16f
        setTextColor(Color.LTGRAY)
      })
    } else {
      val scroll = ScrollView(this)
      val choices = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
      presets.forEach { preset ->
        choices.addView(Button(this).apply {
          text = preset.second
          textSize = 17f
          setOnClickListener { finishConfiguration(preset.first) }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56)).apply {
          bottomMargin = dp(8)
        })
      }
      scroll.addView(choices)
      background.addView(scroll, LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        0,
      ).apply { weight = 1f })
    }

    setContentView(ScrollView(this).apply { addView(background) })
  }

  private fun loadPresets(): List<Pair<String, String>> {
    val json = getSharedPreferences(TimerWidgetProvider.PREFERENCES_NAME, Context.MODE_PRIVATE)
      .getString(TimerWidgetProvider.PRESETS_KEY, null) ?: return emptyList()
    return try {
      val array = JSONArray(json)
      (0 until array.length()).mapNotNull { index ->
        val item = array.optJSONObject(index) ?: return@mapNotNull null
        val id = item.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
        val label = item.optString("label").takeIf { it.isNotBlank() } ?: return@mapNotNull null
        id to label
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun finishConfiguration(presetId: String) {
    TimerWidgetProvider.setPreset(this, widgetId, presetId)
    val manager = AppWidgetManager.getInstance(this)
    TimerWidgetProvider.update(this, manager, widgetId)
    setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
    finish()
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
