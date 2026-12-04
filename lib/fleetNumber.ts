/**
 * Normalizes fleet registration plates based on vehicle type and user input:
 * - Coaches (`bus`) or inputs starting with `NC` / `NL-NC` -> `NC-XXX`
 * - Trucks / others -> `NL-XXX`
 */
export function formatFleetNumber(
  rawInput: string,
  vehicleType?: string | null,
): string {
  const cleaned = String(rawInput || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");

  if (!cleaned) return "";

  const isCoach =
    String(vehicleType || "").toLowerCase() === "bus" ||
    /^(NL-?)?NC-?/.test(cleaned);

  if (isCoach) {
    const body = cleaned.replace(/^(NL-?)?NC-?/, "");
    return body ? `NC-${body}` : "NC-";
  }

  const body = cleaned.replace(/^NL-?/, "");
  return body ? `NL-${body}` : "NL-";
}
