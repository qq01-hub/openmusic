# OpenMusic Android Release R8 / ProGuard 规则
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# 保留本机入口与前台媒体播放服务
-keep class com.openmusic.app.MainActivity { *; }
-keep class com.openmusic.app.NativePlaybackService { *; }
-keep class com.openmusic.app.NativePlaybackService$* { *; }
-keep class com.openmusic.app.NativePlaybackBridge { *; }

# 保留 Flutter 引擎与插件注册器
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.plugins.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.embedding.** { *; }

# 保留 WebView JavascriptInterface 及 flutter_inappwebview 必要反射类，防止 JS 桥接被裁剪
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.pichillilorenzo.flutter_inappwebview_android.** { *; }
-dontwarn com.pichillilorenzo.flutter_inappwebview_android.**
-dontwarn androidx.webkit.**
-dontwarn javax.annotation.**
# Flutter embedding 内置的 PlayStoreDeferredComponentManager 对可选 Play Core 类的弱引用
-dontwarn com.google.android.play.core.**
