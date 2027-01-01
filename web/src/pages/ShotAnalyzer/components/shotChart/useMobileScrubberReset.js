import { useEffect } from 'preact/hooks';

export function useMobileScrubberReset({ enabled, hasActiveScrubValue, scrubberRef, onReset }) {
  useEffect(() => {
    if (!enabled || !hasActiveScrubValue) return undefined;
    const browserWindow = globalThis.window;
    const browserDocument = globalThis.document;
    if (!browserWindow || !browserDocument) return undefined;

    // Cursor stays after release (owner request); only an outside tap closes it.
    const handlePointerDown = event => {
      if (scrubberRef.current?.contains(event.target)) return;
      onReset();
    };
    browserDocument.addEventListener('pointerdown', handlePointerDown, true);

    return () => {
      browserDocument.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [enabled, hasActiveScrubValue, onReset, scrubberRef]);
}
