import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const distDir = path.join(rootDir, 'dist');
const capConfigPath = path.join(rootDir, 'capacitor.config.json');

const capConfig = fs.existsSync(capConfigPath)
  ? JSON.parse(fs.readFileSync(capConfigPath, 'utf8'))
  : { appId: 'ir.demahyar.jamshidmotori', appName: 'جمشید موتوری' };

const appId = capConfig.appId || 'ir.demahyar.jamshidmotori';

function pruneUnusedRuntimeAssets(basePublicDir) {
  if (!fs.existsSync(basePublicDir)) return;
  const bloatDirs = [
    path.join(basePublicDir, 'assets', 'aistudio'),
    path.join(basePublicDir, 'Jamshid_Character_Assets'),
    path.join(basePublicDir, 'Jamshid_Rig'),
  ];
  for (const dir of bloatDirs) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`Pruned unused bundle directory: ${path.relative(rootDir, dir)}`);
    }
  }
}

// Prune dist/ before Capacitor sync copies web assets into android/
pruneUnusedRuntimeAssets(distDir);

function writeStrictCordovaConfigXml() {
  const xmlDir = path.join(androidDir, 'app/src/main/res/xml');
  if (!fs.existsSync(xmlDir)) return;
  fs.writeFileSync(
    path.join(xmlDir, 'config.xml'),
    `<?xml version='1.0' encoding='utf-8'?>
<widget version="1.0.0" xmlns="http://www.w3.org/ns/widgets" xmlns:cdv="http://cordova.apache.org/ns/1.0">
  <access origin="https://localhost/*" />
</widget>
`,
    'utf8'
  );
}

if (process.argv.includes('--prune-only')) {
  pruneUnusedRuntimeAssets(path.join(androidDir, 'app/src/main/assets/public'));
  writeStrictCordovaConfigXml();
  process.exit(0);
}

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Generate custom Myket/Android launcher icons, adaptive icons & splash screens
execFileSync(process.execPath, [path.join(rootDir, 'scripts/generate-android-assets.mjs')], {
  stdio: 'inherit',
});

// 2. Prune unused assets inside android/ if already synced
pruneUnusedRuntimeAssets(path.join(androidDir, 'app/src/main/assets/public'));

// 3. Configure AndroidManifest.xml (sensorLandscape + disallow cleartext HTTP + disable backup + networkSecurityConfig)
const xmlDir = path.join(androidDir, 'app/src/main/res/xml');
fs.mkdirSync(xmlDir, { recursive: true });
fs.writeFileSync(
  path.join(xmlDir, 'network_security_config.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`,
  'utf8'
);
fs.writeFileSync(
  path.join(xmlDir, 'file_paths.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="my_cache_images" path="." />
</paths>
`,
  'utf8'
);
writeStrictCordovaConfigXml();
console.log('Configured res/xml/{network_security_config,file_paths,config}.xml');

const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  manifest = manifest.replace(/android:allowBackup="true"/g, 'android:allowBackup="false"');
  if (!manifest.includes('android:allowBackup=')) {
    manifest = manifest.replace(/<application\b/, '<application\n        android:allowBackup="false"');
  }
  if (!manifest.includes('android:screenOrientation=')) {
    manifest = manifest.replace(
      /<activity([\s\S]*?android:name="[^"]*MainActivity")/,
      '<activity$1\n            android:screenOrientation="sensorLandscape"'
    );
  }
  if (!manifest.includes('android:usesCleartextTraffic=')) {
    manifest = manifest.replace(
      /<application\b/,
      '<application\n        android:usesCleartextTraffic="false"'
    );
  }
  if (!manifest.includes('android:networkSecurityConfig=')) {
    manifest = manifest.replace(
      /<application\b/,
      '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
    );
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Configured AndroidManifest.xml: sensorLandscape, allowBackup=false, networkSecurityConfig, usesCleartextTraffic=false');
}

// 4. Enable immersive fullscreen style + dark launch background + API 28+ shortEdges cutout fill
const stylesPath = path.join(androidDir, 'app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
      `$1
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">@color/ic_launcher_background</item>`
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Configured styles.xml: fullscreen mode + dark windowBackground');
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
        <item name="android:windowBackground">@color/ic_launcher_background</item>
    </style>
</resources>
`,
  'utf8'
);
console.log('Configured values-v28/styles.xml: display cutout shortEdges');

// 5. Write MainActivity.java with sticky immersive fullscreen, WebView audio unlock & Back button bridge
const pkgRelPath = appId.replace(/\./g, '/');
const mainActivityPath = path.join(androidDir, 'app/src/main/java', pkgRelPath, 'MainActivity.java');
fs.mkdirSync(path.dirname(mainActivityPath), { recursive: true });
fs.writeFileSync(
  mainActivityPath,
  `package ${appId};

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveFullscreen();

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.clearCache(true);
            WebSettings settings = webView.getSettings();
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setGeolocationEnabled(false);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "(function(){return typeof window.__onJamshidBackPress==='function'&&window.__onJamshidBackPress();})()",
                        value -> {
                            if (!"true".equals(value)) {
                                setEnabled(false);
                                getOnBackPressedDispatcher().onBackPressed();
                                setEnabled(true);
                            }
                        }
                    );
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    private void applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
`,
  'utf8'
);
console.log(`Configured MainActivity.java (${appId}): immersive mode, audio & back button`);

// 6. Configure CI release signing (v1+v2+v3) + versionCode/versionName in android/app/build.gradle
const appGradlePath = path.join(androidDir, 'app/build.gradle');
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');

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

  if (!gradle.includes('ANDROID_KEYSTORE_PATH')) {
    const signingBlock = `
    signingConfigs {
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
                enableV1Signing true
                enableV2Signing true
                enableV3Signing true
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
  console.log('Configured android/app/build.gradle: CI versioning & Myket release signing (v1+v2+v3)');
}
