import { useEffect } from 'react';

import { isLive } from '@/lib/backend/config';
import { startNotifySync } from '@/lib/notify/sync';

/**
 * Live mode: keeps the inbox in step with the database and this phone registered for pushes
 * (lib/notify/sync). `enabled` waits for the app to be on screen, so a tapped push can open its
 * screen. Mock mode: does nothing.
 */
export function useNotifySync(enabled: boolean) {
  useEffect(() => {
    if (!isLive || !enabled) return;
    return startNotifySync();
  }, [enabled]);
}
