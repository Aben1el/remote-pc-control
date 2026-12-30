pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

// Auto-configure local.properties on fresh GitHub downloads when SDK env vars aren't set
val relayLocalProps = java.io.File(settingsDir, "local.properties")
val relayHasEnvSdk = !System.getenv("ANDROID_HOME").isNullOrBlank() ||
    !System.getenv("ANDROID_SDK_ROOT").isNullOrBlank()
val relayHasSdkDir = relayLocalProps.exists() &&
    relayLocalProps.readLines().any { it.trim().startsWith("sdk.dir=") }

if (!relayHasSdkDir && !relayHasEnvSdk) {
    val home = System.getProperty("user.home").orEmpty()
    val localAppData = System.getenv("LOCALAPPDATA").orEmpty()
    val sdkCandidates = listOfNotNull(
        if (localAppData.isNotBlank()) java.io.File(localAppData, "Android/Sdk") else null,
        if (home.isNotBlank()) java.io.File(home, "AppData/Local/Android/Sdk") else null,
        if (home.isNotBlank()) java.io.File(home, "Library/Android/sdk") else null,
        if (home.isNotBlank()) java.io.File(home, "Android/Sdk") else null
    )
    val detectedSdk = sdkCandidates.firstOrNull { it.isDirectory }
    if (detectedSdk != null) {
        val normalized = detectedSdk.absolutePath.replace("\\", "/")
        if (relayLocalProps.exists()) {
            relayLocalProps.appendText("\nsdk.dir=$normalized\n")
        } else {
            relayLocalProps.writeText("sdk.dir=$normalized\n")
        }
    }
}

rootProject.name = "Relay"
include(":app")
