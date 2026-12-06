import { useEffect, useState } from 'react';

import { toast } from '@/components/ui/toast';
import { isLive } from '@/lib/backend/config';
import { notifyApi, type LivePrefKey, type LivePrefs } from '@/lib/notify/api';
import { useSession } from '@/store/session';

/**
 * Live mode: the shared app's account's alert settings (orders, notices, events, chats, quiet
 * hours), saved on the server as they change. `prefs` is null while loading, and in mock mode.
 */
export function useLivePrefs() {
  const portal = useSession((s) => (s[s.as] ? s.as : null));
  const [prefs, setPrefs] = useState<LivePrefs | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isLive || !portal) return;
    let alive = true;
    notifyApi.prefs(portal).then(
      (p) => {
        if (!alive) return;
        setPrefs(p);
        setFailed(false);
      },
      () => {
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [portal]);

  const set = (key: LivePrefKey, value: boolean) => {
    if (!portal || !prefs) return;
    setPrefs({ ...prefs, [key]: value });
    notifyApi.savePrefs(portal, { [key]: value }).catch(() => {
      setPrefs((p) => (p ? { ...p, [key]: !value } : p));
      toast('Couldn’t save that setting — check your connection', '⚠️');
    });
  };

  return { prefs, failed, set };
}
