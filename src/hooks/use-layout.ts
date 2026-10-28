import { Platform, useWindowDimensions } from 'react-native';

import { useSettings } from '@/store/settings';

/** Floating mobile tab bar clearance (see tab-bar.tsx). */
const MOBILE_TAB_BAR_SPACE = 112;

/**
 * Responsive breakpoints for the web build.
 * Phones (and narrow browser windows) keep the mobile app layout;
 * wider web screens get the desktop website shell with a sidebar.
 */
export function useLayout() {
  const { width, height } = useWindowDimensions();
  const sidebar = useSettings((s) => s.sidebar);
  const isDesktop = Platform.OS === 'web' && width >= 900;
  const autoExpanded = width >= 1200;
  return {
    width,
    height,
    isDesktop,
    /** Sidebar shows labels; collapsed it becomes an icon rail. Students can override the width-based default. */
    sidebarExpanded: isDesktop && (sidebar === 'auto' ? autoExpanded : sidebar === 'expanded'),
    /** Room for a right-hand rail next to the main column. */
    isWide: isDesktop && width >= 1320,
    /** Bottom padding for scrolling pages so content clears the mobile tab bar. */
    bottomSpace: isDesktop ? 48 : MOBILE_TAB_BAR_SPACE,
  };
}
