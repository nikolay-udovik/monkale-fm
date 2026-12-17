// A test-only media client (never shipped): it connects to the app's RadioService the way Android Auto does, through
// the platform MediaBrowser, so `task android:test:auto` can browse, search and play without a car.
plugins {
    id("com.android.application")
}

android {
    namespace = "io.monkale.fm.autotest"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.monkale.fm.autotest"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // MediaBrowserCompat: the platform MediaBrowser has no search(), which Android Auto uses.
    implementation("androidx.media:media:1.7.1")
}
