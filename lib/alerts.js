// Client-safe presentation data and pure helpers for the Hero demo.
//
// This module deliberately has no React, DOM or fetch dependency so the alert
// wording and the live/simulated decision can be unit-tested directly (#5).
// It also holds no risk or discharge values: those must come from the API
// response, so the UI can never invent a warning.

import { DISTRICTS as DISTRICT_GEO } from "./districts.js";

// Per-district copy used to compose warnings. `name` is read from the canonical
// geo config so the two definitions cannot drift apart.
export const DISTRICT_CONTENT = {
  nowshera: {
    river: "Kabul River",
    landmark: "the GT Road bypass",
    window: "by Maghrib, around 6pm",
  },
  charsadda: {
    river: "Kabul River",
    landmark: "the Peshawar road ridge",
    window: "within 6 to 12 hours",
  },
  peshawar: {
    river: "Bara River",
    landmark: "the Ring Road overpass",
    window: "within 6 to 12 hours",
  },
  swat: {
    river: "Swat River",
    landmark: "the Mingora ridge road",
    window: "within 12 to 24 hours",
  },
  mardan: {
    river: "Kalpani River",
    landmark: "the Swabi road",
    window: "within 12 to 24 hours",
  },
};

export const DEMO_DISTRICTS = Object.keys(DISTRICT_CONTENT);

export function districtName(key) {
  // Plain indexing would resolve inherited keys ("constructor", "toString") to
  // Object.prototype members and return their name, so guard with hasOwn like
  // isValidDistrict does.
  return Object.hasOwn(DISTRICT_GEO, key) ? DISTRICT_GEO[key].name : key;
}

export const RISK_META = {
  high: { color: "#ef4a3d", label: "High risk" },
  medium: { color: "#f2a93b", label: "Medium risk" },
  low: { color: "#35d399", label: "Low risk" },
};

// Shown before any reading exists. Muted and non-alarming on purpose: an
// unloaded district must not borrow a risk colour.
export const NEUTRAL_RISK = { color: "#5b6b7f", label: "Not checked yet" };

// Shown when a live reading arrives but its severity is unrecognised. Neutral,
// never green: an unknown risk must not read as an all-clear.
export const UNKNOWN_RISK = { color: "#5b6b7f", label: "Risk unknown" };

// `lang` is the BCP-47 tag applied to the document element for that UI language;
// `dir` is the direction of the language's *text*, used to scope bidi on the copy
// element only — the page itself always stays LTR (#104). Roman Pashto is Pashto
// written in Latin script, so it is `ps-Latn` and reads left-to-right; Pashto
// text itself is RTL.
export const LANGUAGES = [
  { key: "en", label: "EN", lang: "en" },
  { key: "roman", label: "Roman", lang: "ps-Latn" },
  { key: "ps", label: "پښتو", lang: "ps", dir: "rtl" },
];

/**
 * BCP-47 `lang` and text `dir` for the document element, per UI language, so the
 * page is not left claiming to be English while it shows Pashto (#39).
 *
 * The document direction is always `ltr`. Ailaan's chrome is a fixed left-to-right
 * layout, and mirroring the whole page when Pashto was selected made the controls
 * unfamiliar (#104). Pashto text that needs bidirectional handling is scoped with
 * `dir="rtl"` on the element that holds it, never on `<html>`.
 */
export function documentLanguage(langKey) {
  const entry = LANGUAGES.find((l) => l.key === langKey);
  return { lang: entry?.lang ?? "en", dir: "ltr" };
}

// Storage key for the visitor's language choice (#168). A flood warning implies
// repeat visits, and a non-literate user cannot re-read the toggle to find their
// own language again, so the choice is remembered between visits.
export const LANGUAGE_STORAGE_KEY = "ailaan.lang";

/**
 * The language to start in, given whatever was last stored. Anything that is not
 * a known `LANGUAGES` key — a corrupted value, a language that was removed, or an
 * inherited Object.prototype key such as "constructor" — falls back to English
 * rather than rendering a card with no labels.
 */
export function resolveLanguage(stored) {
  return LANGUAGES.some((language) => language.key === stored) ? stored : "en";
}

// Accessible names for the WhatsApp subscribe form, per UI language. The phone
// input has no visible <label> (it is a compact pill), so it needs an
// aria-label; without one a screen-reader user hears only "edit text". The
// validation message is announced with role="alert" rather than silently
// dropping the submit, which is invisible to a non-literate user.
export const SUBSCRIBE_COPY = {
  en: {
    input: "WhatsApp number",
    invalid: "Enter a WhatsApp number with at least 10 digits.",
    submit: "Subscribe to flood alerts on WhatsApp",
    demo: "Demo only - this form does not send anything yet. A real WhatsApp sign-up is coming soon.",
  },
  roman: {
    input: "WhatsApp number",
    invalid: "Kam az kam 10 hindse lika - da WhatsApp number de.",
    submit: "WhatsApp par flood alert rakhla",
    demo: "Demo yawazi - da form hich na lezi. Asli WhatsApp signup rawan da.",
  },
  ps: {
    input: "د واټساپ شمېره",
    invalid: "لږ تر لږه 10 عددونه ولیکئ — دا ستاسو د واټساپ شمېره ده.",
    submit: "د سېلاب خبرداری د واټساپ پر مخ ترلاسه کړئ",
    demo: "یوازې بېلګه — دا فورم هېڅ نه لېږي. ریښتینی د واټساپ نوم لیکنه ژر راځي.",
  },
};

// Speech-synthesis locale per UI language. Pashto TTS voices are rare, so `ps`
// falls back to Urdu (`ur-PK`), which shares the Perso-Arabic script and
// pronunciation for most flood vocabulary. Roman Pashto is Latin script, so the
// English voice reads it acceptably.
export function speechLang(langKey) {
  return langKey === "ps" ? "ur-PK" : "en-US";
}

/**
 * Whether this window can actually speak text.
 *
 * The play control is the audio path for non-literate users, so a browser
 * without the Web Speech API must not be offered a button that silently does
 * nothing: it is disabled and the card says audio is unavailable (#164). Takes
 * the window-like object so the check is unit-testable without a DOM.
 */
export function speechSupported(win) {
  return Boolean(win && typeof win.speechSynthesis?.speak === "function");
}

// Accessible names for the district chips and the play button, per UI language.
// Both controls are glyphs (a status dot, a speaker), so the aria-label is the
// only name a screen-reader user gets; a hardcoded English label would speak
// English to a Pashto user. `{name}` is replaced with the district name.
export const CONTROL_COPY = {
  en: {
    district: "Read the warning for {name}",
    speak: "Speak the warning aloud",
  },
  roman: {
    district: "{name} lapara khabardari wawayast",
    speak: "Khabardari zhor awaz wawayast",
  },
  ps: {
    district: "د {name} لپاره خبرداری ولولئ",
    speak: "خبرداری په زور واورئ",
  },
};

/** Accessible name for a control, with the district name substituted in. */
export function controlLabel(langKey, field, district) {
  // hasOwn on both reads like the other copy helpers: an inherited language key
  // ("constructor") or an unknown field would otherwise throw on `.replace`,
  // unmounting the component instead of degrading to the English label.
  const copy = Object.hasOwn(CONTROL_COPY, langKey)
    ? CONTROL_COPY[langKey]
    : CONTROL_COPY.en;
  const template = Object.hasOwn(copy, field) ? copy[field] : CONTROL_COPY.en[field];
  return typeof template === "string"
    ? template.replace("{name}", district ?? "")
    : "";
}

/**
 * Choose the best available voice for `target`. Prefers an exact locale match
 * (e.g. "en-US"), then a same-language match (e.g. "en-GB" for "en-US"), and
 * returns null when nothing matches so the browser default is used.
 */
export function pickVoice(voices, target) {
  if (!Array.isArray(voices) || !target) return null;
  const norm = (value) => (value || "").toLowerCase().replaceAll("_", "-");
  const wanted = norm(target);
  const exact = voices.find((voice) => norm(voice.lang) === wanted);
  if (exact) return exact;
  const base = wanted.split("-")[0];
  return (
    voices.find((voice) => norm(voice.lang).split("-")[0] === base) || null
  );
}

// Spoken and shown whenever data is illustrative. A non-literate user hears
// only this audio, so the caveat has to be part of the warning itself.
export const SIMULATED_NOTICE = {
  en: "Sample demo — not a live warning.",
  roman: "Sample demo - da asli khabardari na da.",
  ps: "بېلګه — دا ریښتینې خبرداری نه دی.",
};

// Shown when a live reading arrives with a severity we do not recognise. It must
// never read as reassurance — the honest message is that the risk is unknown.
export const UNKNOWN_NOTICE = {
  en: `Risk unknown — we could not read a recognised level for this area. Do not treat this as an all-clear; check official channels.`,
  roman: `Khatar maluma na da - da sime level mo wanuway shwa. Da da aaram wali ma zanai; rasmi khabar wasta.`,
  ps: `خطر نامعلوم دی — د دې سیمې کچه مو ونه لوستل شوه. دا د آرامۍ نښه مه ګڼئ؛ رسمي سرچینې وګورئ.`,
};

// Shown when the only reading we have is too old to trust (#74). Neutral, never
// a fresh risk colour: an out-of-date reading is not a current warning.
export const STALE_RISK = { color: "#5b6b7f", label: "Out of date" };

// Spoken when the warning service could not be reached. A non-literate user
// hears only this audio, so it must say the reading is unavailable AND that it
// is not an all-clear: silence is indistinguishable from "no warning".
export const UNAVAILABLE_NOTICE = {
  en: `We could not reach the warning service, so nothing has been read for this area. This is not an all-clear — check official channels.`,
  roman: `Khabardari service ta rasa na shwa, no da sime khabar na lwastel shwa. Da da aaram nishana na da - rasmi khabar wasta.`,
  ps: `د خبرداری خدمت ته لاسرسی ونه شو، نو د دې سیمې لپاره هېڅ نه دی لوستل شوی. دا د آرامۍ نښه نه ده — رسمي سرچینې وګورئ.`,
};

// Spoken and shown when the caller is throttled (HTTP 429). The service is
// reachable and the reading exists, so this must not borrow the "unreachable"
// copy — that claims an outage. It still says "not an all-clear": no reading was
// returned for this area, and silence would read as reassurance.
export const RATE_LIMIT_NOTICE = {
  en: "Too many checks in a short time — please wait a minute and try again. Nothing has been read for this area yet; this is not an all-clear.",
  roman: "Der zyad checkuna pa lr zamane ki - lutfan yawa daqiqa wait wakai aw bia try wakai. Da sime khabar la os na lwastel shwa; da da aaram nishana na da.",
  ps: "په لنډ وخت کې ډېرې غوښتنې — مهرباني وکړئ یوه دقیقه انتظار وکړئ او بیا هڅه وکړئ. د دې سیمې هېڅ نه دی لوستل شوی؛ دا د آرامۍ نښه نه ده.",
};

// Visible retry affordance for the unreachable and throttled states. Those
// states already explain themselves in the user's language, so an English-only
// button label would be the only untranslated word left in the card (#146).
// Roman Pashto stays ASCII like the other spoken/visible copy.
export const RETRY_COPY = {
  en: "Try again",
  roman: "Bia try wakai",
  ps: "بیا هڅه وکړئ",
};

export function retryLabel(langKey) {
  return Object.hasOwn(RETRY_COPY, langKey) ? RETRY_COPY[langKey] : RETRY_COPY.en;
}

/**
 * The line to speak for the current view state, or null when there is nothing
 * to say. Extracted so the "unreachable" state speaks an honest warning instead
 * of leaving a non-literate user with silence (#67).
 */
export function alertSpeech(status, alert, lang) {
  if (status === "ready" && alert) return alert[lang] ?? alert.en ?? null;
  if (status === "rate-limited") return RATE_LIMIT_NOTICE[lang] ?? RATE_LIMIT_NOTICE.en;
  if (status === "error") return UNAVAILABLE_NOTICE[lang] ?? UNAVAILABLE_NOTICE.en;
  return null;
}

// The reading line sits next to the translated badge and banner, so its words
// follow the same language (#154). English stays the default for callers that
// pass no language. The Pashto/Roman wording is reused from buildAlert() and
// RISK_LABELS so the two definitions cannot drift.
const TREND_LABELS = {
  en: { RISING: "Rising", STEADY: "Steady", FALLING: "Falling" },
  roman: { RISING: "Lwaregi", STEADY: "Sam dy", FALLING: "Kamegi" },
  ps: { RISING: "لوړېږي", STEADY: "ثابت دی", FALLING: "کمېږي" },
};

export function trendLabel(trend, lang = "en") {
  if (!trend) return null;
  const table = Object.hasOwn(TREND_LABELS, lang) ? TREND_LABELS[lang] : TREND_LABELS.en;
  // hasOwn like the other lookup tables: an inherited key ("constructor")
  // would otherwise return an Object.prototype member and be rendered.
  return Object.hasOwn(table, trend) ? table[trend] : trend;
}

// "out of date" (stale reading) and "not read yet" (no reading), per language.
const READING_DETAIL = {
  en: { stale: "out of date", notRead: "not read yet" },
  roman: { stale: "Zorghar", notRead: "La na de katal shway" },
  ps: { stale: "پخواني", notRead: "لا نه دی کتل شوی" },
};

/** The `stale` / `notRead` wording for the reading line, in `langKey`. */
export function readingDetail(kind, langKey = "en") {
  const table = Object.hasOwn(READING_DETAIL, langKey)
    ? READING_DETAIL[langKey]
    : READING_DETAIL.en;
  return Object.hasOwn(table, kind) ? table[kind] : READING_DETAIL.en.stale;
}

/**
 * The single line under the district name. Live readings show the forecast
 * trend (Google exposes no discharge figure); simulated readings keep their
 * illustrative cusecs, which the sample pill above flags as not live.
 */
export function readingLine(content, statusBody, tier, lang = "en") {
  const river = content?.river;
  let detail = null;
  if (tier === "live") {
    detail = trendLabel(statusBody?.forecastTrend, lang);
  } else if (tier === "stale") {
    detail = readingDetail("stale", lang);
  } else if (statusBody?.discharge != null) {
    detail = `${statusBody.discharge.toLocaleString()} cusecs`;
  }
  return [river, detail].filter(Boolean).join(" · ");
}

/** Valid risk key from a status body, or null when absent/unrecognised. */
export function riskFromStatus(status) {
  const risk = status?.risk;
  return Object.hasOwn(RISK_META, risk) ? risk : null;
}

/**
 * Whether a response is live or illustrative. Anything unrecognised is treated
 * as simulated: an unknown source must never be presented as a live warning.
 *
 * The contract carries two independent labels (`source` and `simulated`). Either
 * one saying "not live" wins, because a reading that is labelled simulated in one
 * field must never be spoken as a live flood warning on the strength of the other.
 */
export function dataTier(status) {
  if (status?.simulated === true) return "simulated";
  return status?.source === "google-flood-forecasting" ? "live" : "simulated";
}

// A live reading older than this is not a current warning. Google's flood feed
// can carry an `issuedTime` far older than the cache window, and a reading that
// is hours old must never be spoken as if it were happening now.
export const MAX_READING_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * True when a reading cannot be trusted as current: a missing or unparseable
 * `issuedTime` gives no evidence of freshness, so it counts as stale too.
 */
export function isStale(issuedTime, now = Date.now(), maxAgeMs = MAX_READING_AGE_MS) {
  if (!issuedTime) return true;
  const issued = Date.parse(issuedTime);
  if (!Number.isFinite(issued)) return true;
  return now - issued > maxAgeMs;
}

/**
 * Milliseconds until a reading crosses `MAX_READING_AGE_MS`, or null when it is
 * already stale or its age cannot be established (nothing to schedule).
 *
 * The tier is only recomputed on a render, so the UI schedules one for the
 * moment the current reading ages out; without it a tab left open keeps
 * presenting an ageing reading as a live warning (#159).
 */
export function msUntilStale(issuedTime, now = Date.now(), maxAgeMs = MAX_READING_AGE_MS) {
  if (!issuedTime) return null;
  const issued = Date.parse(issuedTime);
  if (!Number.isFinite(issued)) return null;
  const remaining = issued + maxAgeMs - now;
  return remaining > 0 ? remaining : null;
}

/**
 * The tier the UI should present: "live", "simulated" or "stale". A live
 * reading whose age cannot be established, or that is older than
 * `MAX_READING_AGE_MS`, is "stale" and must not be shown or spoken as a live
 * warning (#74).
 */
export function presentationTier(status, now = Date.now()) {
  if (dataTier(status) !== "live") return "simulated";
  return isStale(status?.issuedTime, now) ? "stale" : "live";
}

// Badge labels per UI language. The badge carries the flood decision, so leaving
// it in English while the warning around it is Pashto strands the one word a
// reading user depends on (#121). English is derived from the constants above so
// the two definitions cannot drift.
export const RISK_LABELS = {
  en: {
    high: RISK_META.high.label,
    medium: RISK_META.medium.label,
    low: RISK_META.low.label,
    unknown: UNKNOWN_RISK.label,
    neutral: NEUTRAL_RISK.label,
    stale: STALE_RISK.label,
  },
  roman: {
    high: "Loy khatar",
    medium: "Manzani khatar",
    low: "Kam khatar",
    unknown: "Khatar maluma na da",
    neutral: "La na de katal shway",
    stale: "Zorghar malumat",
  },
  ps: {
    high: "لوړ خطر",
    medium: "منځنی خطر",
    low: "کم خطر",
    unknown: "خطر نامعلوم دی",
    neutral: "لا نه دی کتل شوی",
    stale: "پخواني معلومات",
  },
};

// "Sample:" prefix for a simulated reading, in the same languages.
export const SAMPLE_PREFIX = {
  en: "Sample:",
  roman: "Belga:",
  ps: "بېلګه:",
};

/** Badge label for `key` in `langKey`, falling back to English. */
export function riskLabel(langKey, key) {
  const table = Object.hasOwn(RISK_LABELS, langKey) ? RISK_LABELS[langKey] : RISK_LABELS.en;
  if (Object.hasOwn(table, key)) return table[key];
  // Same hasOwn guard on the fallback: a plain read of an inherited key would
  // return an Object.prototype member and render it into the badge.
  return Object.hasOwn(RISK_LABELS.en, key) ? RISK_LABELS.en[key] : undefined;
}

/** The "Sample:" prefix for `langKey`, falling back to English. */
export function samplePrefix(langKey) {
  return Object.hasOwn(SAMPLE_PREFIX, langKey) ? SAMPLE_PREFIX[langKey] : SAMPLE_PREFIX.en;
}

// Keep the shared constant when the label is unchanged, so an English badge is
// still the exported object (tests and callers can compare by identity).
function withLabel(base, label) {
  return label === base.label ? base : { ...base, label };
}

/**
 * Whether a reading may use the live-only alarm affordances: the pulsing ring
 * and a risk-coloured district chip. Colour and motion are the message for a
 * non-literate user, so a simulated or stale reading must not borrow them even
 * though its card text says "sample" (#118).
 */
export function liveAlarm(tier) {
  return tier === "live";
}

/**
 * How a reading should be presented: the risk meta to show, which icon key to
 * use (null means the neutral info icon), and the visible label.
 *
 * A stale reading is neutral and never carries a risk colour (#74); a ready
 * reading with no recognised risk is "unknown", never a green all-clear.
 * `tier` is null before any reading has arrived. `lang` selects the badge label
 * language and defaults to English.
 */
export function riskPresentation(tier, riskKey, lang = "en") {
  if (tier === "stale") {
    return { risk: withLabel(STALE_RISK, riskLabel(lang, "stale")), iconKey: null };
  }
  if (riskKey) {
    const risk = RISK_META[riskKey];
    const label = riskLabel(lang, riskKey);
    return {
      risk: { ...risk, label: tier === "simulated" ? `${samplePrefix(lang)} ${label}` : label },
      iconKey: riskKey,
    };
  }
  if (tier) return { risk: withLabel(UNKNOWN_RISK, riskLabel(lang, "unknown")), iconKey: null };
  return { risk: withLabel(NEUTRAL_RISK, riskLabel(lang, "neutral")), iconKey: null };
}

// Visible one-line caveats for the demo card, per UI language (#124). The spoken
// notices above are full sentences; these are the compact versions the fixed-height
// card can show. English matches the wording that was already on screen.
export const BANNER_COPY = {
  simulated: {
    en: "Sample data — not a live warning.",
    roman: "Belga malumat - da asli khabardari na da.",
    ps: "بېلګه معلومات — دا ریښتینې خبرداری نه دی.",
  },
  stale: {
    en: "This reading is out of date — not a current warning.",
    roman: "Da malumat zorghar de - da osni khabardari na da.",
    ps: "دا معلومات پخواني دي — دا اوسنی خبرداری نه دی.",
  },
  unavailable: {
    en: "Couldn't reach the warning service. Nothing has been read for this district — this is not an all-clear.",
    roman: "Khabardari service ta rasa na shwa - hich na lwastel shwa. Da aaram nishana na da.",
    ps: "د خبرداری خدمت ته لاسرسی ونه شو — هېڅ نه دی لوستل شوی. دا د آرامۍ نښه نه ده.",
  },
};

/** The banner for `kind` in `langKey`, falling back to English. */
export function bannerText(kind, langKey) {
  const table = Object.hasOwn(BANNER_COPY, kind) ? BANNER_COPY[kind] : BANNER_COPY.simulated;
  return Object.hasOwn(table, langKey) ? table[langKey] : table.en;
}

// The demo card's guidance before a reading exists, and the note beside the play
// button. These are the first words a new user sees and the only instruction for
// the audio control, so they follow the selected UI language like every other
// string in the card (#161).
export const DEMO_HELPER_COPY = {
  loading: {
    en: "Reading the river…",
    roman: "Sind lwalai...",
    ps: "سیند لوستل کېږي…",
  },
  idle: {
    en: "Pick a district above, then press play — you'll hear the warning out loud.",
    roman: "Pase la por yaw district watsakai, bia play wakai - khabardari ba pa awaz wawayast.",
    ps: "په پورته برخه کې یوه ولسوالي وټاکئ، بیا play کېکاږئ — خبرداری به په لوړ غږ واورئ.",
  },
  play: {
    en: "Works even if you can't read — press play to listen.",
    roman: "Ka lwalai na shai, play wakai aw waware.",
    ps: "که لوستل نشئ، play کېکاږئ او واورئ.",
  },
  // Shown instead of the play hint when the browser has no speech synthesis
  // (#164): the button is disabled, so the card has to say why.
  noSpeech: {
    en: "This browser can't play audio. Open this page in another browser to hear the warning.",
    roman: "Da browser ke awaz nishta. Da pase pa bal browser ke wazakai, bia play wakai.",
    ps: "دې براوزر کې غږ نشته. دا پاڼه په بل براوزر کې پرانیزئ.",
  },
};

/** The demo-helper copy for `kind` in `langKey`, falling back to English. */
export function demoHelperText(kind, langKey) {
  const table = Object.hasOwn(DEMO_HELPER_COPY, kind)
    ? DEMO_HELPER_COPY[kind]
    : DEMO_HELPER_COPY.loading;
  return Object.hasOwn(table, langKey) ? table[langKey] : table.en;
}

// Spoken and shown in place of a live warning when the only reading we have is
// too old to trust. It must not read as a fresh all-clear or a fresh alarm.
export const STALE_NOTICE = {
  en: "This reading is out of date — we cannot confirm the current river level. Check official channels before relying on it.",
  roman: "Da malumat zorghar de - da obo osni kacha mo tasdiq kawalai na shi. Rasmi khabar wasta.",
  ps: "دا معلومات پخواني دي — د اوبو اوسنۍ کچه مو تاییدولای نشي. رسمي سرچینې وګورئ.",
};

const STALE_READING_COPY = {
  en: "Previous Google reading: {risk} - issued {time} PKT",
  roman: "Da Google akhiri malumat: {risk} - pa {time} PKT",
  ps: "د ګوګل پخوانی لوستل: {risk} - د {time} PKT خپور شوی",
};

/**
 * Describe the last known risk and issue time without implying it is current.
 * The UI only shows this alongside the prominent stale-data notice.
 */
export function staleReadingSummary(statusBody, langKey = "en") {
  if (
    typeof statusBody !== "object" ||
    statusBody === null ||
    typeof statusBody.issuedTime !== "string"
  ) {
    return null;
  }

  const issuedAt = Date.parse(statusBody.issuedTime);
  if (!Number.isFinite(issuedAt)) return null;

  const locales = { en: "en-PK", roman: "en-PK", ps: "ps-PK" };
  const locale = Object.hasOwn(locales, langKey) ? locales[langKey] : locales.en;
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  }).format(issuedAt);
  const copy = Object.hasOwn(STALE_READING_COPY, langKey)
    ? STALE_READING_COPY[langKey]
    : STALE_READING_COPY.en;
  const risk = riskLabel(langKey, riskFromStatus(statusBody) ?? "unknown");

  return copy.replace("{risk}", risk).replace("{time}", time);
}

/**
 * What the headline CTA should do for the current view state. `replay` when a
 * reading is already on screen — pressing the button must always produce audio
 * for non-literate users, so it cannot route through the load path, which is a
 * no-op once the district is current. `load` otherwise (arms speak-on-arrival).
 */
export function ctaAction({ status, hasAlert } = {}) {
  return status === "ready" && hasAlert ? "replay" : "load";
}

/**
 * Interpret a `/api/flood-status` response body into the demo's view state.
 *
 * Two cases must not be conflated (#53):
 *  - a body we cannot read at all (not an object) -> `{ ok: false }`, so the UI
 *    shows the "unreachable" state rather than a fabricated warning;
 *  - a readable body whose severity we do not recognise -> `{ ok: true }` with a
 *    null risk, which renders the honest "risk unknown" state — never simulated
 *    and never an all-clear.
 *
 * Accepts both the flat route shape and the legacy `{ status }` wrapper.
 */
export function parseStatusResponse(districtKey, responseData, now = Date.now()) {
  const body = Object.hasOwn(responseData ?? {}, "risk")
    ? responseData
    : responseData?.status;
  if (typeof body !== "object" || body === null) return { ok: false };
  const tier = presentationTier(body, now);
  // A stale live reading is not a current warning: speak/show the honest
  // out-of-date notice instead of a warning built from old numbers (#74).
  const alert =
    tier === "stale"
      ? STALE_NOTICE
      : buildAlert(districtKey, riskFromStatus(body), tier === "simulated");
  return { ok: true, status: "ready", tier, alert, statusBody: body };
}

/**
 * The alert to show and speak for the tier currently being presented.
 *
 * The tier is re-derived on every render, but the alert text is built once when
 * the response is parsed. A live reading that ages past `MAX_READING_AGE_MS`
 * while the page is open therefore keeps its fetch-time warning unless the text
 * is resolved against the current tier too — otherwise the badge and pill say
 * "out of date" while the sentence and the audio say "move now" (#110).
 */
export function currentAlert(alert, tier) {
  return tier === "stale" ? STALE_NOTICE : (alert ?? null);
}

export function buildAlert(districtKey, riskKey, sample = false) {
  // hasOwn, not indexing: an inherited key ("constructor") would otherwise yield
  // an object with no river/landmark and compose a bogus high-risk warning.
  const content = Object.hasOwn(DISTRICT_CONTENT, districtKey)
    ? DISTRICT_CONTENT[districtKey]
    : null;
  if (!content) return null;

  const d = {
    name: districtName(districtKey),
    river: content.river,
    landmark: content.landmark,
    window: content.window,
  };

  let base;
  if (riskKey === "high") {
    base = {
      en: `Urgent — ${d.name}: the ${d.river} is rising fast. Water will reach knee to waist depth ${d.window}. Move your family and animals to ${d.landmark} now.`,
      roman: `${d.name} ta khatarnak khabardari: ${d.river} dera ghrandai loredzi. Obah ${d.window} kamar-jag lware wi. Khpal koranai aw tsarwi ${d.landmark} ta osa olegday.`,
      ps: `${d.name} ته خطرناک خبرداری: ${d.river} ډېره ګړندۍ لوړېږي. اوبه به ${d.window} د زنګون تر کمر پورې لوړې وي. خپل کورنۍ او څاروي اوس مهال ${d.landmark} ته ولیږدئ.`,
    };
  } else if (riskKey === "medium") {
    base = {
      en: `Watch — ${d.name}: the ${d.river} is rising. Low-lying streets may flood ${d.window}. Keep essentials packed and stay near ${d.landmark}.`,
      roman: `${d.name} lapara khabardari: ${d.river} lwaregi. Teto sarakuna ${d.window} tar obo lande kedai shi. Zaroori shai chmatawali wasata.`,
      ps: `${d.name} لپاره خبرداری: ${d.river} لوړېږي. ټیټې سړکونه ${d.window} تر اوبو لاندې کېدای شي. اړین توکي چمتو وساتئ.`,
    };
  } else if (riskKey === "low") {
    base = {
      en: `Calm — ${d.name}: the ${d.river} is steady today. Risk is low, no action needed. We are still watching for you.`,
      roman: `${d.name} nan aaram day: ${d.river} sam dy. Khatar kam dy, os hits kar pakar na dy. Mung ba mudam goro.`,
      ps: `${d.name} نن آرام دی: ${d.river} ثابت دی. خطر کم دی، اوس هېڅ کار پکار نه دی. موږ به مو تعقیب کوو.`,
    };
  } else {
    // Unknown/absent risk must never fall back to the reassuring "calm" copy.
    base = UNKNOWN_NOTICE;
  }

  if (!sample) return base;
  return {
    en: `${SIMULATED_NOTICE.en} ${base.en}`,
    roman: `${SIMULATED_NOTICE.roman} ${base.roman}`,
    ps: `${SIMULATED_NOTICE.ps} ${base.ps}`,
  };
}
