// Native Android (Capacitor) + Web bridge for Microphone Voice Input & Camera Capture

interface NativeMediaPluginApi {
  listen(opts?: { lang?: string; prompt?: string }): Promise<{ text?: string; cancelled?: boolean }>;
  takePhoto(): Promise<{ dataUrl?: string; cancelled?: boolean }>;
}

interface CapWindow {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      NativeMedia?: NativeMediaPluginApi;
    };
  };
}

export function getNativeMediaPlugin(): NativeMediaPluginApi | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as CapWindow).Capacitor;
  if (cap?.isNativePlatform?.() && cap.Plugins?.NativeMedia) {
    return cap.Plugins.NativeMedia;
  }
  return null;
}

export function isNativeAndroid(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as unknown as CapWindow).Capacitor?.isNativePlatform?.());
}

/**
 * Triggers native Android camera (with runtime CAMERA permission prompt) when running in APK.
 * Returns dataUrl string, or null if cancelled, or throws on permission denied / error.
 */
export async function capturePhotoWithNativeCamera(): Promise<string | null> {
  const native = getNativeMediaPlugin();
  if (!native) return null;
  const res = await native.takePhoto();
  if (res?.cancelled || !res?.dataUrl) return null;
  return res.dataUrl;
}
