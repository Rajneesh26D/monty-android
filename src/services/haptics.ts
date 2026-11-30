import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

const STORAGE_KEY = 'monty-haptics';

/** Reads whether tactile feedback on taps is enabled. Defaults to true. */
export function getHapticsEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** Persists the user's haptic feedback preference. */
export function setHapticsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

/** Triggers a subtle native impact haptic when enabled on Capacitor native platforms. */
export function triggerHaptic(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  if (!Capacitor.isNativePlatform() || !getHapticsEnabled()) return;
  const impact =
    style === 'heavy'
      ? ImpactStyle.Heavy
      : style === 'medium'
        ? ImpactStyle.Medium
        : ImpactStyle.Light;
  void Haptics.impact({ style: impact }).catch(() => {
    // Ignore devices without a vibrator or unsupported plugin calls.
  });
}
