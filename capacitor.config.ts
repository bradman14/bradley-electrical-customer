import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.boelectrical.solutions',
  appName: 'B.O Electrical Solutions',
  webDir: 'dist',
  server: {
    // Dedicated WebView origin so stale PWA caches from https://localhost cannot
    // keep serving an old JS bundle after an APK update.
    androidScheme: 'https',
    hostname: 'app.boelectrical',
  },
}

export default config
