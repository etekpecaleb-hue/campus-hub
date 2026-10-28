import { useState } from 'react';

/**
 * Calls `onChange` during render when `value` changes — React's "adjusting state when a prop
 * changes" pattern. Use it to copy URL params into local state instead of an effect, which would
 * render once with stale state and then again.
 */
export function useOnChange<T>(value: T, onChange: (value: T) => void) {
  const [previous, setPrevious] = useState(value);
  if (!Object.is(previous, value)) {
    setPrevious(value);
    onChange(value);
  }
}
