plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val supabaseUrl = providers.gradleProperty("SUPABASE_URL")
    .orElse(providers.environmentVariable("SUPABASE_URL"))
    .orElse("")
val supabaseAnonKey = providers.gradleProperty("SUPABASE_ANON_KEY")
    .orElse(providers.environmentVariable("SUPABASE_ANON_KEY"))
    .orElse("")
val nightersApiUrl = providers.gradleProperty("NIGHTERS_API_URL")
    .orElse(providers.environmentVariable("NIGHTERS_API_URL"))
    .orElse("")

android {
    namespace = "in.nighters.nativeapps.shared"
    compileSdk = 35

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    defaultConfig {
        minSdk = 26
        buildConfigField("String", "SUPABASE_URL", "\"${supabaseUrl.get().escapeBuildConfig()}\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"${supabaseAnonKey.get().escapeBuildConfig()}\"")
        buildConfigField("String", "NIGHTERS_API_URL", "\"${nightersApiUrl.get().escapeBuildConfig()}\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

fun String.escapeBuildConfig(): String = replace("\\", "\\\\").replace("\"", "\\\"")

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
