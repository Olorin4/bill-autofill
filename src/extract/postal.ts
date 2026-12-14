/**
 * City ↔ postal code plausibility. Greek postal codes are grouped by area, so a
 * known city has a known set of ΤΚ prefixes. The table covers major cities only;
 * an unknown city is not flagged (absence of evidence is not an error).
 */
const CITY_PREFIXES: Record<string, string[]> = {
  "ΑΘΗΝΑ": ["10", "11"],
  "ΠΕΙΡΑΙΑΣ": ["185"],
  "ΘΕΣΣΑΛΟΝΙΚΗ": ["54", "55", "56"],
  "ΚΑΛΑΜΑΡΙΑ": ["551"],
  "ΠΑΤΡΑ": ["26"],
  "ΗΡΑΚΛΕΙΟ": ["71"],
  "ΛΑΡΙΣΑ": ["41"],
  "ΒΟΛΟΣ": ["38"],
  "ΙΩΑΝΝΙΝΑ": ["45"],
  "ΧΑΝΙΑ": ["73"],
  "ΚΑΤΕΡΙΝΗ": ["601"],
};

/** Uppercase, accents stripped, final sigma folded, whitespace collapsed. */
export function normalizeGreek(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/ς/g, "Σ")
    .replace(/\s+/g, " ")
    .trim();
}

function prefixesFor(city: string): string[] | undefined {
  const name = normalizeGreek(city);
  return CITY_PREFIXES[name] ?? (name.endsWith("Σ") ? CITY_PREFIXES[name.slice(0, -1)] : undefined);
}

/** A warning when a known city's postal code prefix doesn't match, else null. */
export function checkCityPostalCode(city: string, postalCode: string): string | null {
  const prefixes = prefixesFor(city);
  if (!prefixes) return null;
  if (prefixes.some((p) => postalCode.startsWith(p))) return null;
  return `Ο ΤΚ ${postalCode} δεν ταιριάζει με την πόλη ${city}.`;
}
