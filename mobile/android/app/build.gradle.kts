import java.io.File
import java.io.FileInputStream
import java.util.Properties
import org.gradle.api.GradleException

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val keyProperties = Properties()
val keyPropertiesFile = rootProject.file("key.properties")
if (keyPropertiesFile.isFile) {
    FileInputStream(keyPropertiesFile).use { keyProperties.load(it) }
}

fun readSigningValue(envName: String, propName: String): String? {
    val fromEnv = System.getenv(envName)?.trim()
    if (!fromEnv.isNullOrEmpty()) return fromEnv
    val fromProp = keyProperties.getProperty(propName)?.trim()
    return fromProp?.takeIf { it.isNotEmpty() }
}

val releaseStoreFilePath = readSigningValue("OM_ANDROID_KEYSTORE_PATH", "storeFile")
val releaseStorePassword = readSigningValue("OM_ANDROID_KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = readSigningValue("OM_ANDROID_KEY_ALIAS", "keyAlias")
val releaseKeyPassword = readSigningValue("OM_ANDROID_KEY_PASSWORD", "keyPassword")

val releaseStoreFile = releaseStoreFilePath?.let { raw ->
    val rawFile = File(raw)
    when {
        rawFile.isAbsolute -> rawFile
        rootProject.file(raw).isFile -> rootProject.file(raw)
        else -> file(raw)
    }
}

val hasReleaseSigning = releaseStoreFile != null &&
    releaseStoreFile.isFile &&
    !releaseStorePassword.isNullOrEmpty() &&
    !releaseKeyAlias.isNullOrEmpty() &&
    !releaseKeyPassword.isNullOrEmpty()

val allowDebugReleaseSigning = (project.findProperty("allowDebugReleaseSigning") as? String)
    ?.equals("true", ignoreCase = true) == true ||
    System.getenv("OM_ALLOW_DEBUG_RELEASE_SIGNING")?.equals("true", ignoreCase = true) == true

val isReleaseTaskRequested = gradle.startParameter.taskNames.any {
    it.contains("Release", ignoreCase = true)
}

if (isReleaseTaskRequested && !hasReleaseSigning && !allowDebugReleaseSigning) {
    throw GradleException(
        "未检测到 Android 正式 Release 签名配置（mobile/android/key.properties 或 OM_ANDROID_KEYSTORE_* 环境变量）。\n" +
            "使用公共 debug.keystore 签名会被国产手机安全管家直接判定为高危木马且无法申诉白名单。\n" +
            "请先在 mobile/ 目录运行：node scripts/init-android-keystore.mjs 生成专属正式签名后再构建正式包；\n" +
            "若仅本机临时调试，可显式附加 -PallowDebugReleaseSigning=true。"
    )
}

android {
    namespace = "com.openmusic.app"
    compileSdk = 36
    ndkVersion = "28.2.13676358"

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.openmusic.app"
        minSdk = flutter.minSdkVersion
        targetSdk = 36
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = releaseStoreFile
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
