// Native Android (Capacitor) bridge for Microphone Voice Input

interface NativeMediaPluginApi {
  listen(opts?: { lang?: string; prompt?: string }): Promise<{ text?: string; cancelled?: boolean }>;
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
