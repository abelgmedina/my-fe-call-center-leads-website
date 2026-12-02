/**
 * Lead-local timezone resolution for the dialing guard.
 *
 * Resolution order: state → ZIP prefix → NANP area code. When a state spans
 * several zones and the ZIP prefix does not clearly resolve it, every zone of
 * the state is returned and callers must satisfy the calling window in all of
 * them (conservative). Unknown inputs return [] so callers fail closed.
 */

const ET = "America/New_York";
const CT = "America/Chicago";
const MT = "America/Denver";
const PT = "America/Los_Angeles";

export const STATE_ZONES: Record<string, string[]> = {
  AL: [CT], AK: ["America/Anchorage", "America/Adak"], AZ: ["America/Phoenix", MT], AR: [CT], CA: [PT], CO: [MT],
  CT: [ET], DE: [ET], DC: [ET], FL: [ET, CT], GA: [ET], HI: ["Pacific/Honolulu"], ID: ["America/Boise", PT],
  IL: [CT], IN: ["America/Indiana/Indianapolis", CT], IA: [CT], KS: [CT, MT], KY: [ET, CT], LA: [CT], ME: [ET],
  MD: [ET], MA: [ET], MI: ["America/Detroit", CT], MN: [CT], MS: [CT], MO: [CT], MT: [MT], NE: [CT, MT],
  NV: [PT, MT], NH: [ET], NJ: [ET], NM: [MT], NY: [ET], NC: [ET], ND: [CT, MT], OH: [ET], OK: [CT],
  OR: [PT, "America/Boise"], PA: [ET], RI: [ET], SC: [ET], SD: [CT, MT], TN: [CT, ET], TX: [CT, MT], UT: [MT],
  VT: [ET], VA: [ET], WA: [PT], WV: [ET], WI: [CT], WY: [MT],
  PR: ["America/Puerto_Rico"], VI: ["America/St_Thomas"], GU: ["Pacific/Guam"], MP: ["Pacific/Saipan"],
  AS: ["Pacific/Pago_Pago"],
};

/** USPS 3-digit ZIP prefix ranges → state (military/APO prefixes intentionally omitted). */
const ZIP_STATE_RANGES: Array<[number, number, string]> = [
  [5, 5, "NY"], [6, 7, "PR"], [8, 8, "VI"], [9, 9, "PR"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"],
  [39, 49, "ME"], [50, 54, "VT"], [55, 55, "MA"], [56, 59, "VT"], [60, 69, "CT"], [70, 89, "NJ"],
  [100, 149, "NY"], [150, 196, "PA"], [197, 199, "DE"], [200, 200, "DC"], [201, 201, "VA"], [202, 205, "DC"],
  [206, 219, "MD"], [220, 246, "VA"], [247, 268, "WV"], [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"],
  [320, 339, "FL"], [341, 349, "FL"], [350, 369, "AL"], [370, 385, "TN"], [386, 397, "MS"], [398, 399, "GA"],
  [400, 427, "KY"], [430, 459, "OH"], [460, 479, "IN"], [480, 499, "MI"], [500, 528, "IA"], [530, 549, "WI"],
  [550, 567, "MN"], [569, 569, "DC"], [570, 577, "SD"], [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"],
  [630, 658, "MO"], [660, 679, "KS"], [680, 693, "NE"], [700, 714, "LA"], [716, 729, "AR"], [730, 749, "OK"],
  [750, 799, "TX"], [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"], [850, 865, "AZ"],
  [870, 884, "NM"], [885, 885, "TX"], [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"], [969, 969, "GU"],
  [970, 979, "OR"], [980, 994, "WA"], [995, 999, "AK"],
];

/**
 * ZIP-prefix resolution inside multi-zone states. Prefixes listed map to one
 * zone; "*" is the state's default for any unlisted prefix; prefixes mapped to
 * null stay ambiguous (all state zones apply).
 */
const MULTI_ZONE_ZIPS: Record<string, Record<string, string | null>> = {
  TX: { "798": MT, "799": MT, "885": MT, "*": CT },
  FL: { "324": null, "325": CT, "*": ET },
  TN: { "373": ET, "374": ET, "376": ET, "377": ET, "378": ET, "379": ET, "*": CT },
  KY: { "420": CT, "421": CT, "422": CT, "423": CT, "424": CT, "*": ET },
  IN: { "463": CT, "464": CT, "476": CT, "477": CT, "*": "America/Indiana/Indianapolis" },
  MI: { "498": null, "499": null, "*": "America/Detroit" },
  KS: { "677": null, "678": null, "679": null, "*": CT },
  NE: { "690": null, "691": null, "692": null, "693": null, "*": CT },
  SD: { "575": null, "576": null, "577": MT, "*": CT },
  ND: { "586": null, "587": null, "588": null, "*": CT },
  ID: { "835": PT, "838": PT, "*": "America/Boise" },
  OR: { "979": null, "*": PT },
  NV: { "898": null, "*": PT },
  AZ: { "865": null, "*": "America/Phoenix" },
};

/** Curated area codes used only when neither state nor ZIP is known. */
const AREA_CODE_ZONES: Record<string, string> = {
  "202": ET, "305": ET, "310": PT, "415": PT, "713": CT, "808": "Pacific/Honolulu",
  "671": "Pacific/Guam", "670": "Pacific/Saipan", "684": "Pacific/Pago_Pago", "787": "America/Puerto_Rico",
  "939": "America/Puerto_Rico", "340": "America/St_Thomas",
};

export function stateForZip(zip?: string | null): string | null {
  const digits = String(zip || "").replace(/\D/g, "");
  if (digits.length < 3) return null;
  const prefix = Number(digits.slice(0, 3));
  const hit = ZIP_STATE_RANGES.find(([lo, hi]) => prefix >= lo && prefix <= hi);
  return hit ? hit[2] : null;
}

export function resolveLeadTimezones(state?: string | null, zip?: string | null, phone?: string | null): string[] {
  const zipDigits = String(zip || "").replace(/\D/g, "");
  const prefix = zipDigits.length >= 3 ? zipDigits.slice(0, 3) : "";
  const st = String(state || "").trim().toUpperCase() || stateForZip(zipDigits) || "";
  const zones = STATE_ZONES[st];
  if (zones) {
    if (zones.length === 1) return [...zones];
    const rules = MULTI_ZONE_ZIPS[st];
    if (rules && prefix && stateForZip(prefix) === st) {
      const resolved = prefix in rules ? rules[prefix] : rules["*"];
      if (resolved) return [resolved];
    }
    return [...zones];
  }
  const area = String(phone || "").replace(/\D/g, "").slice(-10, -7);
  return AREA_CODE_ZONES[area] ? [AREA_CODE_ZONES[area]] : [];
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    formatters.set(zone, f);
  }
  return f;
}

export function localClock(zone: string, at: Date) {
  const parts = formatter(zone).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "0";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24, minute: Number(get("minute")) };
}

export const CALLING_WINDOW = { startHour: 8, endHour: 21 } as const;

export function inCallingWindow(zone: string, at: Date) {
  const { hour } = localClock(zone, at);
  return hour >= CALLING_WINDOW.startHour && hour < CALLING_WINDOW.endHour;
}

export function inWindowEverywhere(zones: string[], at: Date) {
  return zones.length > 0 && zones.every((zone) => inCallingWindow(zone, at));
}

/**
 * Earliest instant at or after `from` when every zone is inside the calling
 * window. With `nextLocalDay`, the instant must also fall on a later local date
 * (in the first zone) than `from`. Steps in 5-minute increments, max 4 days.
 */
export function nextCallingWindowOpen(zones: string[], from: Date, options: { nextLocalDay?: boolean } = {}): Date | null {
  if (!zones.length) return null;
  const step = 5 * 60_000;
  const startDate = localClock(zones[0], from).date;
  let t = Math.ceil(from.valueOf() / step) * step;
  for (let i = 0; i < (4 * 24 * 60) / 5; i++, t += step) {
    const at = new Date(t);
    if (options.nextLocalDay && localClock(zones[0], at).date === startDate) continue;
    if (inWindowEverywhere(zones, at)) return at;
  }
  return null;
}
