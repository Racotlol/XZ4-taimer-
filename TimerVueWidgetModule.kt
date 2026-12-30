package expo.modules.timervuewidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TimerVueWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TimerVueWidget")

    AsyncFunction("syncState") { presetsJson: String, timersJson: String, scheme: String ->
      val context = appContext.reactContext ?: return@AsyncFunction
      val preferences = context.getSharedPreferences(TimerWidgetProvider.PREFERENCES_NAME, Context.MODE_PRIVATE)
      preferences.edit()
        .putString(TimerWidgetProvider.PRESETS_KEY, presetsJson)
        .putString(TimerWidgetProvider.TIMERS_KEY, timersJson)
        .putString(TimerWidgetProvider.SCHEME_KEY, scheme)
        .apply()

      val manager = AppWidgetManager.getInstance(context)
      val component = ComponentName(context, TimerWidgetProvider::class.java)
      manager.getAppWidgetIds(component).forEach { widgetId ->
        TimerWidgetProvider.update(context, manager, widgetId)
      }
    }
  }
}
