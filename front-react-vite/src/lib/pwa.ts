export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let swRegistration: ServiceWorkerRegistration | null = null;

export async function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    swRegistration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return swRegistration;
  } catch {
    return null;
  }
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestPushPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!("Notification" in window)) return "unsupported";
  const perm = await Notification.requestPermission();
  return perm;
}

/**
 * Triggers a local notification through the active Service Worker (or Notification API)
 * so multisig signature requests work immediately and mirror future Web Push payloads.
 */
export async function showVaultNotification(title: string, body: string, url = "/"): Promise<boolean> {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try {
    const reg = swRegistration ?? (await navigator.serviceWorker?.getRegistration());
    if (reg) {
      await reg.showNotification(title, {
        body,
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "citax-vault-alert",
        data: { url },
      });
      return true;
    }
    new Notification(title, { body, icon: "/icon.svg" });
    return true;
  } catch {
    return false;
  }
}
