/**
 * Stand-in camera feeds for the prototype's video calls: free Mixkit stock clips of people talking to
 * their camera, until real calls (WebRTC, Phase 2) carry the other person's video. People without a
 * feed have their camera off, as plenty of people do on calls.
 */
const mixkit = (id: number) => `https://assets.mixkit.co/videos/${id}/${id}-360.mp4`;

const feeds: Record<string, string> = {
  amaka: mixkit(10449),
  zainab: mixkit(10444),
  ngozi: mixkit(39814),
  kemi: mixkit(10442),
  ada: mixkit(8745),
  chidi: mixkit(10457),
  dayo: mixkit(10441),
  femi: mixkit(10448),
};

/** The person's camera in a call, or undefined when it's off. */
export const feedFor = (personId?: string) => (personId ? feeds[personId] : undefined);

/** Joined muted — the speaking highlight skips them. */
export const mutedOnJoin = new Set(['seyi', 'tunde', 'kemi']);
