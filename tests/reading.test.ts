import { expect, test } from "vitest";
import { readingMessage } from "../src/web/reading";

test("a fresh read says the bill is being read", () => {
  expect(readingMessage(0)).toBe("Διαβάζεται ο λογαριασμός…");
  expect(readingMessage(14)).toBe("Διαβάζεται ο λογαριασμός…");
});

test("after 15 seconds it says the read is still going", () => {
  expect(readingMessage(15)).toBe("Διαβάζεται ακόμα ο λογαριασμός…");
  expect(readingMessage(59)).toBe("Διαβάζεται ακόμα ο λογαριασμός…");
});

test("after a minute it explains the longer wait", () => {
  expect(readingMessage(60)).toBe("Αργεί περισσότερο από το συνηθισμένο· μπορεί να γίνεται δεύτερος έλεγχος.");
});
