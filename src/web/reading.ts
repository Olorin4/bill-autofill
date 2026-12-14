/** Seconds after which the overlay says the read is still going. A normal read takes ~8 s. */
export const STILL_READING_AFTER = 15;
/** Seconds after which a second model is probably rereading the bill. */
export const SLOW_READ_AFTER = 60;

/** The overlay's message for a read that has been running for `seconds`. */
export function readingMessage(seconds: number): string {
  if (seconds >= SLOW_READ_AFTER) return "Αργεί περισσότερο από το συνηθισμένο· μπορεί να γίνεται δεύτερος έλεγχος.";
  if (seconds >= STILL_READING_AFTER) return "Διαβάζεται ακόμα ο λογαριασμός…";
  return "Διαβάζεται ο λογαριασμός…";
}
