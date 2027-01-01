import { useEffect, useRef } from "react";

/** Calls onFrame(dtMs) on every display frame while the component is mounted. */
export function useFrameLoop(onFrame) {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  useEffect(() => {
    let last = performance.now();
    let frameId = requestAnimationFrame(function tick(now) {
      // Capped so returning from the background doesn't cause a leap.
      const dtMs = Math.min(100, Math.max(0, now - last));
      last = now;
      onFrameRef.current(dtMs);
      frameId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frameId);
  }, []);
}
