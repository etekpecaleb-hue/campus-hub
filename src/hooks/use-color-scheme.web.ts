import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

const subscribe = () => () => {};

/**
 * Static rendering has no colour scheme, so the server snapshot is 'light'. On the client every
 * component — including ones that mount late, e.g. inside measured grids — reads the real scheme
 * straight away instead of flashing the light theme.
 */
export function useColorScheme() {
  const isClient = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const colorScheme = useRNColorScheme();
  return isClient ? colorScheme : 'light';
}
