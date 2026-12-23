"use client";

import Image from "next/image";
import { createElement, useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import {
  Volume2,
  Send,
  Phone,
  Droplets,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Languages,
  Info,
  RefreshCw,
} from "lucide-react";
import {
  DEMO_DISTRICTS,
  DISTRICT_CONTENT,
  LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  NEUTRAL_RISK,
  RATE_LIMIT_NOTICE,
  RISK_META,
  SUBSCRIBE_COPY,
  alertSpeech,
  bannerText,
  controlLabel,
  ctaAction,
  currentAlert,
  demoHelperText,
  districtName,
  documentLanguage,
  liveAlarm,
  msUntilStale,
  parseStatusResponse,
  pickVoice,
  presentationTier,
  readingDetail,
  readingLine,
  resolveLanguage,
  retryLabel,
  riskFromStatus,
  riskPresentation,
  speechLang,
  speechSupported,
  staleReadingSummary,
} from "@/lib/alerts";
import { statusRequestSignal } from "@/lib/statusRequest";

function GithubMark(props) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 .5C5.73.5.98 5.24.98 11.52c0 5.02 3.26 9.28 7.78 10.78.57.1.78-.25.78-.55v-2.15c-3.16.69-3.83-1.35-3.83-1.35-.52-1.31-1.26-1.66-1.26-1.66-1.03-.71.08-.69.08-.69 1.14.08 1.74 1.17 1.74 1.17 1.01 1.74 2.65 1.24 3.3.95.1-.73.4-1.24.72-1.53-2.52-.29-5.17-1.26-5.17-5.62 0-1.24.44-2.26 1.17-3.05-.12-.29-.51-1.45.11-3.02 0 0 .96-.31 3.14 1.16.91-.25 1.89-.38 2.86-.39.97.01 1.95.14 2.86.39 2.18-1.47 3.14-1.16 3.14-1.16.62 1.57.23 2.73.11 3.02.73.79 1.17 1.81 1.17 3.05 0 4.37-2.66 5.33-5.19 5.61.41.36.77 1.06.77 2.14v3.17c0 .3.21.66.79.55A11.03 11.03 0 0 0 23.02 11.5C23.02 5.24 18.27.5 12 .5Z" />
    </svg>
  );
}

const RISK_ICONS = {
  high: AlertTriangle,
  medium: Droplets,
  low: CheckCircle2,
};

// Reading the stored language is a browser-only read, so it goes through
// `useSyncExternalStore`: React hydrates with the server snapshot (English) and
// only then switches to the stored value, which avoids both a hydration mismatch
// and a state update inside an effect (#168). Nothing else changes the value, so
// the subscription is a no-op.
const noSubscribe = () => () => {};

function readStoredLanguage() {
  try {
    return resolveLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    // Storage unavailable (private mode, disabled) — stay in English.
    return "en";
  }
}

export default function Hero() {
  const [selected, setSelected] = useState("nowshera");
  // `null` until the visitor picks a language in this session; until then the
  // language last stored on this device wins (#168).
  const [chosenLang, setChosenLang] = useState(null);
  const storedLang = useSyncExternalStore(noSubscribe, readStoredLanguage, () => "en");
  const lang = chosenLang ?? storedLang;
  // Whether this browser can speak at all. Capability only exists on the client,
  // so it is read the same way as the stored language: the server snapshot is
  // optimistic and the real answer arrives after hydration (#164).
  const canSpeak = useSyncExternalStore(
    noSubscribe,
    () => speechSupported(window),
    () => true,
  );
  const [demo, setDemo] = useState({ status: "idle", alert: null });
  const [speaking, setSpeaking] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const subscribeCopy = SUBSCRIBE_COPY[lang] || SUBSCRIBE_COPY.en;
  // Risk key per district, learned as readings arrive, so a chip only shows a
  // real colour once that district has actually been read.
  const [risks, setRisks] = useState({});
  // Bumped once, when the current reading ages out, to force a render so the
  // tier flips to "stale" without waiting for an unrelated interaction (#159).
  const [, forceRender] = useReducer((n) => n + 1, 0);

  const autoSpeakRef = useRef(false);
  const timerRef = useRef(null);
  const requestIdRef = useRef(0);
  // Mirrors `selected` for asynchronous callbacks that must not read stale
  // closure state.
  const selectedRef = useRef("nowshera");

  const isReady = demo.status === "ready";
  // Undefined until a reading arrives, so the card stays neutral on idle/error
  // instead of borrowing a hardcoded risk colour.
  const riskKey = isReady ? riskFromStatus(demo.statusBody) : null;
  // "live" only when the reading is genuinely current; a stale live reading is
  // its own tier so it can never render as a fresh warning (#74).
  const tier = isReady ? presentationTier(demo.statusBody) : null;
  // Resolve the text against the tier being presented right now, not the tier at
  // fetch time: a live reading that ages out while the page is open must stop
  // being shown and spoken as a current warning (#110).
  const alert = isReady ? currentAlert(demo.alert, tier) : demo.alert;
  // Whether pressing play produces audio. The error state now speaks the
  // "unreachable" warning, so it must not leave the audio control disabled.
  // A browser with no speech synthesis gets no audio either, so the control is
  // disabled there too and the card explains why (#164).
  const hasSpeechText = alertSpeech(demo.status, alert, lang) !== null;
  const speakable = hasSpeechText && canSpeak;
  // A ready reading with no recognised risk is "unknown", not "not checked yet".
  // A stale reading is neutral and labelled "out of date" — never a risk colour.
  const { risk, iconKey } = riskPresentation(tier, riskKey, lang);
  // Built with createElement rather than a capitalised local, so no component is
  // defined during render (react-hooks/static-components).
  const riskIcon = createElement(iconKey ? RISK_ICONS[iconKey] : Info, {
    size: 20,
    color: risk.color,
  });

  const content = DISTRICT_CONTENT[selected];
  const reading = isReady
    ? readingLine(content, demo.statusBody, tier, lang)
    : null;
  const staleSummary =
    isReady && tier === "stale"
      ? staleReadingSummary(demo.statusBody, lang)
      : null;

  const fetchFloodStatus = async (key) => {
    const response = await fetch("/api/flood-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ district: key }),
      // A stalled connection must not leave the card on its loading message
      // forever with the play button disabled: aborting lands in the honest
      // "unavailable" state, which speaks and offers a retry (#163).
      signal: statusRequestSignal(),
    });
    const responseData = await response.json();
    if (!response.ok) {
      // Carry the status into the view state: a 429 means "slow down", not "the
      // warning service is down", and the two must not share the outage copy.
      const error = new Error(responseData?.error || "Request failed");
      error.status = response.status;
      throw error;
    }
    // Distinguishes "unreadable body" (fail safe) from "readable body with an
    // unrecognised risk" (render the honest unknown-risk state) — see #53.
    const parsed = parseStatusResponse(key, responseData);
    if (!parsed.ok) throw new Error("Unrecognised response");
    return parsed;
  };

  const load = useCallback(async (key) => {
    const requestId = ++requestIdRef.current;
    setDemo({ status: "loading", alert: null });
    // Apply a response only if it is still the newest request *and* that
    // request is for the district currently on screen — otherwise a slow reply
    // for an earlier district could render its numbers under the new name.
    const isCurrent = () =>
      requestId === requestIdRef.current && key === selectedRef.current;
    try {
      const result = await fetchFloodStatus(key);
      if (!isCurrent()) return;
      setDemo(result);
      setRisks((prev) => ({
        ...prev,
        // Only a live reading may paint the chip: a stale or simulated reading
        // must not leave a risk-coloured dot with no "sample" marker next to it.
        [key]: liveAlarm(result.tier) ? riskFromStatus(result.statusBody) : null,
      }));
    } catch (error) {
      // Never fall back to a fabricated warning — the card stays neutral and
      // the box explains that nothing was read. A 429 is its own state: the
      // service answered, the caller was throttled (#120).
      if (!isCurrent()) return;
      // Clear the chip colour too: nothing was read this time, so the previous
      // reading's risk colour must not keep painting the chip (#133).
      setRisks((prev) => ({ ...prev, [key]: null }));
      setDemo({
        status: error?.status === 429 ? "rate-limited" : "error",
        alert: null,
      });
    }
  }, []);

  const checkStatus = useCallback(
    (key) => {
      const isCurrent =
        key === selected && (demo.status === "ready" || demo.status === "loading");
      if (isCurrent) return;
      selectedRef.current = key;
      setSelected(key);
      // Drop the previous district's reading before the 550 ms debounce runs.
      // Otherwise the card renders the new district's name over the old
      // district's alert text and reading line (#150).
      setDemo((prev) =>
        prev.status === "ready" ? { status: "loading", alert: null } : prev,
      );
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => load(key), 550);
    },
    [selected, demo.status, load],
  );

  const speak = () => {
    const text = alertSpeech(demo.status, alert, lang);
    if (!text || typeof window === "undefined") return;
    if (!speechSupported(window)) return;
    // Cancel any in-flight utterance so a second press does not queue audio
    // behind the first.
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const target = speechLang(lang);
    const voice = pickVoice(window.speechSynthesis.getVoices?.(), target);
    if (voice) utter.voice = voice;
    utter.lang = target;
    utter.rate = 0.92;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  useEffect(() => {
    // Speak on arrival of a reading, and also when a CTA-triggered load fails:
    // the CTA is the audio path for non-literate users, so it must not end in
    // silence (#67, #120).
    const speakableState =
      demo.status === "ready" ||
      demo.status === "error" ||
      demo.status === "rate-limited";
    if (speakableState && autoSpeakRef.current) {
      autoSpeakRef.current = false;
      speak();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo.status]);

  // A reading that ages past MAX_READING_AGE_MS must stop being shown and spoken
  // as a current warning. The tier is only recomputed on a render, so schedule
  // one for that moment; otherwise a tab left open keeps the live alarm (#159).
  useEffect(() => {
    const wait = msUntilStale(demo.statusBody?.issuedTime);
    if (wait === null) return;
    // setTimeout overflows above 2^31-1 ms and would then fire immediately.
    const id = window.setTimeout(
      () => forceRender(),
      Math.min(wait + 1000, 2 ** 31 - 1),
    );
    return () => window.clearTimeout(id);
  }, [demo.statusBody]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Reflect the selected language on the document element so assistive tech and
  // the browser's text handling are told the right language/direction (#39).
  useEffect(() => {
    const { lang: htmlLang, dir } = documentLanguage(lang);
    document.documentElement.lang = htmlLang;
    document.documentElement.dir = dir;
  }, [lang]);

  // Restore the language the visitor chose last time (#168). This runs in an
  // effect rather than the `useState` initialiser on purpose: the server always
  // renders English, so reading storage during the first render would hydrate
  // Pashto over English markup.
  useEffect(() => {
    try {
      const restored = resolveLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
      if (restored !== "en") setLang(restored);
    } catch {
      // Storage unavailable (private mode, disabled) — stay in English.
    }
  }, []);

  const selectLang = (key) => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      // Stop any utterance in the previous language before switching.
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
    setChosenLang(key);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, key);
    } catch {
      // Remembering the choice is best-effort; never break switching for it.
    }
  };

  const handleCtaClick = () => {
    // The headline CTA is the audio path for non-literate users, so it must
    // always (re)play. When a reading is already on screen for the selected
    // district, checkStatus() is a no-op and the speak-on-ready effect never
    // fires again — replay it directly instead of silently doing nothing.
    if (ctaAction({ status: demo.status, hasAlert: Boolean(alert) }) === "replay") {
      speak();
      return;
    }
    autoSpeakRef.current = true;
    checkStatus(selected);
  };

  // Demo only: validates the number and shows the confirmation, but does not
  // send anything anywhere yet. A real WhatsApp sign-up needs a backend (#8).
  const handleSubscribe = (e) => {
    e.preventDefault();
    if (phone.replace(/\D/g, "").length < 10) {
      // Surface the rejection instead of silently ignoring the submit.
      setPhoneError(true);
      return;
    }
    setPhoneError(false);
    setSubscribed(true);
  };

  return (
    <section className="relative h-dvh w-full overflow-hidden font-sans">
      {/* Background */}
      <div className="absolute inset-0">
        <Image
          src="/hero-bg.webp"
          alt="Aerial view of flood-damaged river valley in Khyber Pakhtunkhwa"
          fill
          priority
          className="object-cover"
        />
        <div className="absolute inset-0 bg-linear-to-b md:bg-linear-to-r from-ink via-ink/85 to-ink/40" />
        <div className="absolute inset-0 bg-linear-to-t from-ink via-transparent to-ink/50" />
      </div>

      <div className="relative z-10 flex h-full flex-col">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between px-4 py-2.5 sm:px-8 sm:py-5">
          <div className="flex items-center gap-2.5">
            <Image
              src="/logo.webp"
              alt="Ailaan logo"
              width={36}
              height={36}
              className="h-7 w-7 object-contain sm:h-9 sm:w-9"
              priority
            />
            <div className="flex flex-col leading-none">
              <span className="text-lg font-bold tracking-tight text-mist sm:text-xl">
                Ailaan
              </span>
              <span className="hidden text-[11px] font-medium text-mist/55 sm:block">
                Flood alerts for KPK
              </span>
            </div>
          </div>

          <nav className="flex items-center gap-2">
            <a
              href="https://github.com/juwwad/ailaan"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/6 px-3 py-2 text-xs font-semibold text-mist/90 backdrop-blur-xl transition hover:bg-white/12 sm:text-sm"
            >
              <GithubMark className="h-4 w-4" />
              <span className="hidden sm:inline">Source</span>
            </a>
            <a
              href="https://github.com/juwwad"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/6 px-3 py-2 text-xs font-semibold text-mist/90 backdrop-blur-xl transition hover:bg-white/12 sm:text-sm"
            >
              <span className="hidden text-mist/55 sm:inline">By</span>{" "}
              Jawad Ahmad
            </a>
          </nav>
        </header>

        {/* Content */}
        <main className="no-scrollbar flex min-h-0 flex-1 flex-col items-center justify-start gap-3 overflow-y-auto px-4 pb-3 sm:justify-center sm:gap-5 sm:px-8 sm:pb-8 md:flex-row md:gap-10">
          {/* Left: pitch */}
          <div className="flex w-full flex-col gap-2 sm:gap-4 md:w-[52%] lg:w-[55%]">
            <span className="hidden text-[11px] font-semibold uppercase tracking-[0.22em] text-signal-soft sm:block sm:text-xs">
              Khyber Pakhtunkhwa · Early warning
            </span>
            <h1 className="text-[clamp(1.35rem,5.6vw,3.1rem)] font-extrabold leading-[1.08] tracking-tight text-mist">
              &ldquo;450,000 cusecs&rdquo; means nothing.{" "}
              <span className="text-signal-soft">
                &ldquo;Makham pore tar khpo khpo oba&rdquo;
              </span>{" "}
              means everything.
            </h1>
            <p className="hidden max-w-md text-sm text-mist/70 sm:block sm:text-base">
              Ailaan turns satellite flood data into a warning anyone can
              hear — in Pashto, Roman Pashto or English. No reading
              required, no app to install.
            </p>

            <div className="mt-0.5 flex flex-wrap items-center gap-3 sm:mt-1">
              <button
                onClick={handleCtaClick}
                className="rounded-full bg-signal px-5 py-2.5 text-sm font-bold text-ink shadow-[0_0_45px_rgba(63,198,240,0.4)] transition hover:scale-[1.03] active:scale-95 sm:px-6 sm:py-3 sm:text-base"
              >
                Hear a warning
              </button>
              <span className="hidden text-xs text-mist/55 sm:inline sm:text-sm">
                Try the demo — pick any district on the right →
              </span>
            </div>

            <div className="hidden flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-mist/55 sm:mt-1 sm:flex sm:text-xs">
              <span className="flex items-center gap-1.5">
                <MapPin size={13} /> 5 districts watched
              </span>
              <span className="flex items-center gap-1.5">
                <Languages size={13} /> 3 languages
              </span>
              <span className="flex items-center gap-1.5">
                <Phone size={13} /> Delivered on WhatsApp
              </span>
            </div>
          </div>

          {/* Right: interactive glass demo */}
          <div className="flex w-full max-w-lg shrink-0 flex-col gap-2.5 rounded-3xl border border-white/15 bg-white/[0.07] p-3.5 shadow-2xl backdrop-blur-2xl sm:gap-4 sm:p-6 md:w-[46%] lg:w-[40%]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.15em] text-mist/55">
                Try it — tap a district
              </span>
            </div>

            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              {DEMO_DISTRICTS.map((key) => {
                const isActive = key === selected;
                const chipRisk = risks[key];
                return (
                  <button
                    key={key}
                    onClick={() => checkStatus(key)}
                    aria-pressed={isActive}
                    aria-label={controlLabel(lang, "district", districtName(key))}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition sm:text-xs ${
                      isActive
                        ? "border-signal/70 bg-signal/15 text-mist"
                        : "border-white/10 bg-white/4 text-mist/60 hover:bg-white/9"
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        background: chipRisk
                          ? RISK_META[chipRisk].color
                          : NEUTRAL_RISK.color,
                      }}
                    />
                    {districtName(key)}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full sm:h-20 sm:w-20 ${
                  liveAlarm(tier) ? "risk-pulse" : ""
                }`}
                style={{
                  background: `${risk.color}26`,
                  border: `2px solid ${risk.color}`,
                  "--ring-color": risk.color,
                }}
              >
                {riskIcon}
              </div>
              <div className="flex flex-col gap-0.5 sm:gap-1">
                <span className="text-sm font-bold text-mist sm:text-lg">
                  {districtName(selected)}
                </span>
                <span className="font-mono text-[10px] text-mist/55 sm:text-[11px]">
                  {reading || `${content?.river} · ${readingDetail("notRead", lang)}`}
                </span>
                <span
                  className="w-fit rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{ background: `${risk.color}22`, color: risk.color }}
                >
                  {risk.label}
                </span>
              </div>
            </div>

            {tier === "simulated" && (
              <p className="flex items-start gap-1.5 rounded-lg border border-risk-medium/40 bg-risk-medium/10 px-2.5 py-1.5 text-[11px] font-semibold text-risk-medium">
                <Info size={13} className="mt-px shrink-0" />
                {bannerText("simulated", lang)}
              </p>
            )}

            {tier === "stale" && (
              <>
                <p className="flex items-start gap-1.5 rounded-lg border border-white/20 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-mist/70">
                  <Info size={13} className="mt-px shrink-0" />
                  {bannerText("stale", lang)}
                </p>
                {staleSummary && (
                  <p
                    className="border-l-2 border-white/25 pl-2 text-[11px] leading-snug text-mist/65"
                    dir={LANGUAGES.find((l) => l.key === lang)?.dir || "ltr"}
                  >
                    {staleSummary}
                  </p>
                )}
              </>
            )}

            <div className="flex gap-1.5">
              {LANGUAGES.map((l) => (
                <button
                  key={l.key}
                  onClick={() => selectLang(l.key)}
                  aria-pressed={lang === l.key}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    lang === l.key
                      ? "bg-white/20 text-mist"
                      : "bg-white/4 text-mist/55 hover:bg-white/10"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <div
                role="status"
                aria-live="polite"
                className="min-h-[3.2rem] rounded-xl border border-white/10 bg-ink/40 p-2.5 text-[12.5px] leading-snug text-mist/85 sm:min-h-[4.2rem] sm:p-3 sm:text-[13px]"
              dir={LANGUAGES.find((l) => l.key === lang)?.dir || "ltr"}
            >
              {demo.status === "loading" && (
                <span className="text-mist/55">{demoHelperText("loading", lang)}</span>
              )}
              {demo.status === "idle" && (
                <span className="text-mist/55">{demoHelperText("idle", lang)}</span>
              )}
              {demo.status === "error" && (
                <span className="flex flex-col items-start gap-1.5">
                  <span className="flex items-start gap-1.5 text-mist/70">
                    <AlertTriangle size={14} className="mt-px shrink-0 text-risk-medium" />
                    <span>{bannerText("unavailable", lang)}</span>
                  </span>
                  <button
                    onClick={() => load(selected)}
                    className="flex items-center gap-1 font-semibold text-signal-soft hover:text-mist"
                  >
                    <RefreshCw size={12} /> {retryLabel(lang)}
                  </button>
                </span>
              )}
              {demo.status === "rate-limited" && (
                <span className="flex flex-col items-start gap-1.5">
                  <span className="flex items-start gap-1.5 text-mist/70">
                    <AlertTriangle size={14} className="mt-px shrink-0 text-risk-medium" />
                    <span>{RATE_LIMIT_NOTICE[lang] ?? RATE_LIMIT_NOTICE.en}</span>
                  </span>
                  <button
                    onClick={() => load(selected)}
                    className="flex items-center gap-1 font-semibold text-signal-soft hover:text-mist"
                  >
                    <RefreshCw size={12} /> {retryLabel(lang)}
                  </button>
                </span>
              )}
              {demo.status === "ready" && (
                <span className="animate-rise">
                  {alert?.[lang]}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={speak}
                disabled={!speakable}
                aria-label={controlLabel(lang, "speak")}
                aria-describedby={canSpeak ? undefined : "audio-unavailable"}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-30 sm:h-11 sm:w-11 ${
                  speaking
                    ? "risk-pulse bg-signal text-ink"
                    : "bg-white/10 text-mist hover:bg-white/18"
                }`}
                style={{ "--ring-color": "#3fc6f0" }}
              >
                <Volume2 size={18} />
              </button>
              <p
                id="audio-unavailable"
                className="text-[11px] text-mist/55"
              >
                {hasSpeechText && !canSpeak
                  ? demoHelperText("noSpeech", lang)
                  : demoHelperText("play", lang)}
              </p>
            </div>

            <div className="border-t border-white/10 pt-2.5 sm:pt-3">
              {!subscribeOpen && !subscribed && (
                <button
                  onClick={() => setSubscribeOpen(true)}
                  aria-expanded={subscribeOpen}
                  aria-controls="subscribe-form"
                  className="flex items-center gap-1.5 text-xs font-semibold text-signal-soft hover:text-mist"
                >
                  <Phone size={13} /> Get this on WhatsApp
                </button>
              )}
              {subscribeOpen && !subscribed && (
                <form
                  id="subscribe-form"
                  onSubmit={handleSubscribe}
                  className="flex gap-2"
                >
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (phoneError) setPhoneError(false);
                    }}
                    placeholder="03XX-XXXXXXX"
                    aria-label={subscribeCopy.input}
                    aria-invalid={phoneError}
                    aria-describedby={phoneError ? "subscribe-error" : undefined}
                    className={`min-w-0 flex-1 rounded-full border bg-white/5 px-3 py-1.5 text-xs text-mist placeholder:text-mist/55 focus:border-signal/60 ${
                      phoneError ? "border-risk-high/70" : "border-white/15"
                    }`}
                  />
                  <button
                    type="submit"
                    aria-label={subscribeCopy.submit}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal text-ink transition hover:scale-105"
                  >
                    <Send size={14} />
                  </button>
                </form>
              )}
              {phoneError && (
                <p
                  id="subscribe-error"
                  role="alert"
                  className="flex items-start gap-1.5 text-xs font-semibold text-risk-high"
                >
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  <span>{subscribeCopy.invalid}</span>
                </p>
              )}
              {subscribed && (
                <p
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-1.5 text-xs font-semibold text-risk-low"
                >
                  <CheckCircle2 size={14} className="mt-px shrink-0" />
                  <span>{subscribeCopy.demo}</span>
                </p>
              )}
            </div>
          </div>
        </main>
      </div>
    </section>
  );
}
