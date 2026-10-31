import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

import { toast } from '@/components/ui/toast';

/** Copies a link and says so. */
export function copyLink(url: string, what = 'Link') {
  Clipboard.setStringAsync(url);
  toast(`${what} copied`, '🔗');
}

/**
 * Opens the phone's share sheet — WhatsApp, Instagram, SMS and the rest. Browsers without one
 * (most desktops) copy the link instead.
 */
export async function shareLink({ title, text, url }: { title: string; text?: string; url: string }) {
  try {
    // Android shares one message, so the link goes inside it; iOS and the web take the link separately.
    await Share.share(Platform.OS === 'android' ? { title, message: [text, url].filter(Boolean).join('\n') } : { title, message: text ?? title, url });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return; // closed the share sheet
    copyLink(url);
  }
}
