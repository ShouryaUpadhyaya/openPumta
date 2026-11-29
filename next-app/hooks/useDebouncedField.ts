import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import debounce from 'lodash/debounce';
import type { DebouncedFunc } from 'lodash';

/**
 * State for a text field that reports its value once typing pauses.
 *
 * Unreported text is never dropped: it is reported right away when the field loses focus or
 * unmounts, and when the tab is hidden or closed.
 */
export function useDebouncedField(
  initialValue: string,
  onChange: (val: string) => void,
  delay = 1000,
) {
  const [value, setValue] = useState(initialValue);
  const isFocused = useRef(false);
  const typedSinceFocus = useRef(false);

  // The latest callback, so re-rendering the parent doesn't restart the debounce
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const reportRef = useRef<DebouncedFunc<(val: string) => void> | null>(null);

  // Follow outside changes, but never replace text under the user's cursor
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!isFocused.current) setValue(initialValue);
  }, [initialValue]);

  // Layout effect: the field must be able to report from the moment it is on screen
  useLayoutEffect(() => {
    const report = debounce((val: string) => onChangeRef.current(val), delay);
    reportRef.current = report;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') report.flush();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      report.flush();
    };
  }, [delay]);

  return {
    value,
    onFocus: () => {
      isFocused.current = true;
      typedSinceFocus.current = false;
    },
    onBlur: () => {
      isFocused.current = false;
      if (typedSinceFocus.current) reportRef.current?.flush();
      else setValue(initialValue);
    },
    onChange: (e: { target: { value: string } }) => {
      typedSinceFocus.current = true;
      setValue(e.target.value);
      reportRef.current?.(e.target.value);
    },
  };
}
