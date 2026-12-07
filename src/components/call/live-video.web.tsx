import { createElement, useEffect, useState } from 'react';

/**
 * Someone's camera in a live call (a LiveKit video track), in the browser: the track attached to
 * a <video> that fills its tile.
 */
type Attachable = { attach: (el: HTMLMediaElement) => HTMLMediaElement; detach: (el: HTMLMediaElement) => HTMLMediaElement };

export function LiveVideo({ track, mirror }: { track: unknown; mirror?: boolean; style?: unknown }) {
  const [el, setEl] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    const t = track as Attachable | undefined;
    if (!el || !t?.attach) return;
    t.attach(el);
    return () => {
      t.detach(el);
    };
  }, [el, track]);
  return createElement('video', {
    ref: setEl,
    autoPlay: true,
    playsInline: true,
    muted: true,
    style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: mirror ? 'scaleX(-1)' : undefined },
  });
}
