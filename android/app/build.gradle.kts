plugins {
    id("com.android.application")
}

// versionCode N and versionName rN come from -PversionCode=N -PversionName=rN; by default N is the commit count.
fun gitCount(): Int = try {
    providers.exec {
        commandLine("git", "rev-list", "--count", "HEAD")
        isIgnoreExitValue = true
    }.standardOutput.asText.get().trim().toInt()
} catch (_: Exception) {
    1
}

val releaseNumber: Int = (findProperty("versionCode") as String?)?.toInt() ?: gitCount()
val releaseName: String = (findProperty("versionName") as String?) ?: "r$releaseNumber"

// The web build to package: -PwebDir=<abs path> (task android:web writes it). Copied into assets/www/, git-ignored.
val webDir: String? = findProperty("webDir") as String?
val wwwDir = layout.projectDirectory.dir("src/main/assets/www")

// Debug builds only: where the updater looks for "the latest Release" (a local server in tests).
val updateUrl: String = (findProperty("updateUrl") as String?) ?: ""

// Release signing comes from the environment; without it the APK is signed with the debug key and is not releasable.
val keystorePath: String? = System.getenv("ANDROID_KEYSTORE")?.takeIf { it.isNotBlank() }

android {
    namespace = "io.monkale.fm"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.monkale.fm"
        minSdk = 26
        targetSdk = 36
        versionCode = releaseNumber
        versionName = releaseName
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "UPDATE_URL", "\"$updateUrl\"")
        }
        release {
            buildConfigField("String", "UPDATE_URL", "\"\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (keystorePath != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        // Version nags: the pins are deliberate (androidx.core 1.20 needs compileSdk 37, which is not installed).
        disable += listOf("GradleDependency", "NewerVersionAvailable", "OldTargetApi", "ObsoleteSdkInt")
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.core:core:1.17.0")
    // The car: ExoPlayer plays, the Media3 session serves Android Auto (browse tree, search, voice).
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.11.1")
    implementation("androidx.media3:media3-session:1.11.1")

    testImplementation("junit:junit:4.13.2")
    // Android's own org.json is a stub on the JVM.
    testImplementation("org.json:json:20250517")
}

val syncWeb = tasks.register<Sync>("syncWeb") {
    description = "Copies the web build (-PwebDir) into src/main/assets/www"
    onlyIf { webDir != null }
    from(webDir ?: ".")
    into(wwwDir)
}

tasks.named("preBuild") { dependsOn(syncWeb) }

tasks.matching { it.name.startsWith("merge") && it.name.endsWith("Assets") }.configureEach {
    doFirst {
        check(wwwDir.file("index.html").asFile.exists()) {
            "src/main/assets/www/index.html is missing: pass -PwebDir=<web build> (task android:web builds one)"
        }
    }
}

gradle.taskGraph.whenReady {
    if (keystorePath == null && allTasks.any { it.name == "assembleRelease" || it.name == "packageRelease" }) {
        logger.lifecycle(
            """
            |
            |==========================================================================
            |  NOT RELEASABLE: ANDROID_KEYSTORE is not set.
            |  This APK is signed with the DEBUG key. Updating from it to a properly
            |  signed APK later is impossible (the signatures differ). Do not publish it.
            |==========================================================================
            """.trimMargin()
        )
    }
}
