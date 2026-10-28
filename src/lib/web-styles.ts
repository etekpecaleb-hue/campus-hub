import { Platform } from 'react-native';

/**
 * Browser-only CSS that React Native styles can't express. Every text input in the app sits
 * inside its own styled box, so Chrome's extra focus ring around the bare <input> just
 * draws a second, off-brand rectangle. Focus stays visible through the caret and the
 * box's own focus styling (see Field).
 */
const CSS = `
input:focus, textarea:focus { outline: none; }
`;

export function installWebStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('campus-hub-web')) return;
  const style = document.createElement('style');
  style.id = 'campus-hub-web';
  style.textContent = CSS;
  document.head.appendChild(style);
}
