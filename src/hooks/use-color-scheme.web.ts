import { useEffect, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

/** Flips once for the whole app after the first client render. */
let hydrated = false;

/**
 * To support static rendering, this value needs to be re-calculated on the client side for web.
 * The hydrated flag is shared, so components that mount later (e.g. inside measured grids)
 * read the real scheme straight away instead of flashing the light theme.
 */
export function useColorScheme() {
  const [hasHydrated, setHasHydrated] = useState(hydrated);

  useEffect(() => {
    hydrated = true;
    setHasHydrated(true);
  }, []);

  const colorScheme = useRNColorScheme();

  if (hasHydrated) {
    return colorScheme;
  }

  return 'light';
}
