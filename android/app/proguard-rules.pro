-keep class com.salarycalc.app.widget.** { *; }
-keep class com.salarycalc.app.bridge.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
