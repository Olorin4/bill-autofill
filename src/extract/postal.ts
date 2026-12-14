/**
 * City ↔ postal code plausibility. Greek postal codes are grouped by area, so a
 * known city has a known set of ΤΚ prefixes. The table covers major cities only;
 * an unknown city is not flagged (absence of evidence is not an error).
 */
interface City {
  /** ΤΚ prefixes of the city's postal area. */
  prefixes: string[];
  /** Other forms a bill may print, mostly the genitive ("Δήμος Αθηναίων", "Θεσσαλονίκης"). */
  forms?: string[];
}

/** Keyed by the nominative, which is what the form wants. */
const CITIES: Record<string, City> = {
  "ΑΘΗΝΑ": { prefixes: ["10", "11"], forms: ["ΑΘΗΝΩΝ", "ΑΘΗΝΑΙΩΝ", "ΑΘΗΝΑΣ"] },
  "ΠΕΙΡΑΙΑΣ": { prefixes: ["185"], forms: ["ΠΕΙΡΑΙΩΣ", "ΠΕΙΡΑΙΑ"] },
  "ΘΕΣΣΑΛΟΝΙΚΗ": { prefixes: ["54", "55", "56"], forms: ["ΘΕΣΣΑΛΟΝΙΚΗΣ"] },
  "ΚΑΛΑΜΑΡΙΑ": { prefixes: ["551"], forms: ["ΚΑΛΑΜΑΡΙΑΣ"] },
  "ΠΑΤΡΑ": { prefixes: ["26"], forms: ["ΠΑΤΡΩΝ", "ΠΑΤΡΕΩΝ", "ΠΑΤΡΑΣ"] },
  "ΗΡΑΚΛΕΙΟ": { prefixes: ["71"], forms: ["ΗΡΑΚΛΕΙΟΥ"] },
  "ΛΑΡΙΣΑ": { prefixes: ["41"], forms: ["ΛΑΡΙΣΑΣ", "ΛΑΡΙΣΗΣ"] },
  "ΒΟΛΟΣ": { prefixes: ["38"], forms: ["ΒΟΛΟΥ"] },
  "ΙΩΑΝΝΙΝΑ": { prefixes: ["45"], forms: ["ΙΩΑΝΝΙΝΩΝ"] },
  "ΧΑΝΙΑ": { prefixes: ["73"], forms: ["ΧΑΝΙΩΝ"] },
  "ΚΑΤΕΡΙΝΗ": { prefixes: ["601"], forms: ["ΚΑΤΕΡΙΝΗΣ"] },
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

/** The nominative of a known city, from any form the table lists; undefined for other places. */
function knownCity(city: string): string | undefined {
  const name = normalizeGreek(city);
  if (CITIES[name]) return name;
  return Object.keys(CITIES).find((nominative) => CITIES[nominative]!.forms?.includes(name));
}

/**
 * A known city printed in another case (usually the genitive, as in "ΘΕΣΣΑΛΟΝΙΚΗΣ") becomes the
 * nominative the form wants. Anything else is returned unchanged.
 */
export function toNominative(city: string): string {
  const nominative = knownCity(city);
  return nominative && normalizeGreek(city) !== nominative ? nominative : city;
}

/** A warning when a known city's postal code prefix doesn't match, else null. */
export function checkCityPostalCode(city: string, postalCode: string): string | null {
  const known = knownCity(city);
  if (!known) return null;
  const { prefixes } = CITIES[known]!;
  if (prefixes.some((p) => postalCode.startsWith(p))) return null;
  return `Ο ΤΚ ${postalCode} δεν ταιριάζει με την πόλη ${city}.`;
}
