# Embedded Tailscale Go/gomobile JNI bindings
-keep class tsbridge.** { *; }
-keep interface tsbridge.** { *; }
-keep class go.** { *; }

# WebView @JavascriptInterface bridge (keep class & all annotated methods)
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.homelab.app.ui.HomelabJsBridge { *; }

# Android Health Connect SDK & Protobuf records
-keep class androidx.health.connect.** { *; }
-keep class androidx.health.platform.** { *; }
-keep class com.google.protobuf.** { *; }

# Bluetooth reflection (BluetoothDevice.isConnected) & SystemProperties
-dontwarn android.os.SystemProperties

# OkHttp / Okio / Conscrypt optional refs
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# Security Crypto / Tink (let Tink's consumer rules keep used primitives; ignore unused server KeysDownloader refs)
-keep class com.google.crypto.tink.proto.** { *; }
-dontwarn com.google.api.client.**
-dontwarn org.joda.time.**

# Keep Kotlin coroutines & Parcelables
-keepnames class kotlinx.coroutines.internal.MainDispatcherFactory {}
-keepnames class kotlinx.coroutines.CoroutineExceptionHandler {}
-keepclassmembers class * implements android.os.Parcelable {
    public static final ** CREATOR;
}
