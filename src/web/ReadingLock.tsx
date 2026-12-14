import { useEffect, useState, type ReactNode } from "react";
import { readingMessage } from "./reading";

interface Props {
  busy: boolean;
  children: ReactNode;
}

/**
 * Locks its contents while a bill is read and shows a spinner with a message that changes as
 * the wait grows. Ported from KelevoTMS's FleetCreateFormLock.
 */
export function ReadingLock({ busy, children }: Props) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  return (
    <fieldset className="reading-lock" disabled={busy} aria-busy={busy}>
      <div className={busy ? "locked" : undefined}>{children}</div>
      {busy && (
        <div className="reading-overlay">
          <span className="reading-pill">
            <span className="spinner" aria-hidden="true" />
            {/* Only the message is announced; the counter would be read out every second. */}
            <span role="status" aria-live="polite">
              {readingMessage(seconds)}
            </span>
            <span className="reading-seconds" aria-hidden="true">
              {seconds} δευτ.
            </span>
          </span>
        </div>
      )}
    </fieldset>
  );
}
