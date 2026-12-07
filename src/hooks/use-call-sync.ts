import { useEffect } from 'react';

import { isLive } from '@/lib/backend/config';
import { startCallSync } from '@/lib/calls/sync';

/**
 * Live mode: listens for calls ringing for the signed-in accounts (lib/calls/sync) so the
 * incoming-call screen can show them. Mock mode: does nothing (calls are the prototype's).
 */
export function useCallSync() {
  useEffect(() => {
    if (!isLive) return;
    return startCallSync();
  }, []);
}
