import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sahebsoft.letterstrace',
  appName: 'Letters Trace',
  webDir: 'dist',
  backgroundColor: '#fbf8f1',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
  plugins: {
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#fbf8f1', showSpinner: false },
  },
};

export default config;
