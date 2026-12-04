import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Lock MainActivity to sensorLandscape in AndroidManifest.xml
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android:screenOrientation=')) {
    manifest = manifest.replace(
      /<activity([\s\S]*?android:name="[^"]*MainActivity")/,
      '<activity$1\n            android:screenOrientation="sensorLandscape"'
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('Configured AndroidManifest.xml: sensorLandscape orientation');
  }
}

// 2. Enable immersive fullscreen style (hide status bar + API 28+ shortEdges notch fill)
const stylesPath = path.join(androidDir, 'app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
      `$1
        <item name="android:windowFullscreen">true</item>`
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Configured styles.xml: fullscreen mode');
  }
}

const v28Dir = path.join(androidDir, 'app/src/main/res/values-v28');
const v28StylesPath = path.join(v28Dir, 'styles.xml');
fs.mkdirSync(v28Dir, { recursive: true });
fs.writeFileSync(
  v28StylesPath,
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
    </style>
</resources>
`,
  'utf8'
);
console.log('Configured values-v28/styles.xml: display cutout shortEdges');

// 3. Configure optional CI release signing + versionCode/versionName in android/app/build.gradle
const appGradlePath = path.join(androidDir, 'app/build.gradle');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');

  // Allow overriding versionCode / versionName from GitHub Actions env vars
  if (!gradle.includes('APP_VERSION_CODE')) {
    gradle = gradle.replace(
      /versionCode\s+\d+/,
      'versionCode = Integer.parseInt(System.getenv("APP_VERSION_CODE") ?: "1")'
    );
    gradle = gradle.replace(
      /versionName\s+"[^"]+"/,
      'versionName = (System.getenv("APP_VERSION_NAME") ?: "1.0.0")'
    );
  }

  // Inject env-driven release signingConfig without hardcoding any credentials
  if (!gradle.includes('ANDROID_KEYSTORE_PATH')) {
    const signingBlock = `
    signingConfigs {
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;

    gradle = gradle.replace(/\bbuildTypes\s*\{/, signingBlock);
    gradle = gradle.replace(
      /(release\s*\{[\s\S]*?minifyEnabled\s+false)/,
      `$1
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                signingConfig signingConfigs.release
            }`
    );
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log('Configured android/app/build.gradle: CI versioning & optional release signing');
}
