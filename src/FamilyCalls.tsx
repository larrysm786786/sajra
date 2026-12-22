import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import type { Language } from "./types";
import "./FamilyCalls.css";

type JitsiApi = {
  addEventListener: (event: string, callback: () => void) => void;
  dispose: () => void;
};

type JitsiConstructor = new (domain: string, options: Record<string, unknown>) => JitsiApi;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiConstructor;
  }
}

function makeRoomCode() {
  const random = new Uint8Array(20);
  crypto.getRandomValues(random);
  return `sajra-${Array.from(random, value => value.toString(16).padStart(2, "0")).join("")}`;
}

function readRoomCode(value: string) {
  const trimmed = value.trim();
  const linkMatch = trimmed.match(/#\/call\/([A-Za-z0-9_-]{6,96})/);
  const code = linkMatch?.[1] ?? trimmed;
  return /^[A-Za-z0-9_-]{6,96}$/.test(code) ? code : "";
}

export function FamilyCallsPage({ language, roomCode, onJoin, onLeave }: {
  language: Language;
  roomCode?: string;
  onJoin: (room: string) => void;
  onLeave: () => void;
}) {
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [copied, setCopied] = useState(false);
  const [callState, setCallState] = useState<"loading" | "ready" | "error">("loading");
  const meetingHost = useRef<HTMLDivElement>(null);
  const onLeaveRef = useRef(onLeave);
  const ur = language === "ur";
  const room = roomCode?.trim() ?? "";
  const inviteUrl = room ? `${window.location.origin}${window.location.pathname}#/call/${encodeURIComponent(room)}` : "";

  useEffect(() => { onLeaveRef.current = onLeave; }, [onLeave]);

  useEffect(() => {
    if (!room || !meetingHost.current) return;

    let disposed = false;
    let api: JitsiApi | undefined;
    let script = document.querySelector<HTMLScriptElement>('script[data-sajra-jitsi="true"]');
    const initialize = () => {
      if (disposed || !meetingHost.current || !window.JitsiMeetExternalAPI) return;
      try {
        api = new window.JitsiMeetExternalAPI("meet.jit.si", {
          roomName: room,
          parentNode: meetingHost.current,
          width: "100%",
          height: "100%",
          configOverwrite: {
            prejoinPageEnabled: true,
            startWithAudioMuted: true,
            startWithVideoMuted: true,
            disableDeepLinking: true,
          },
          interfaceConfigOverwrite: {
            MOBILE_APP_PROMO: false,
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
          },
        });
        api.addEventListener("videoConferenceJoined", () => setCallState("ready"));
        api.addEventListener("videoConferenceLeft", () => onLeaveRef.current());
        api.addEventListener("readyToClose", () => onLeaveRef.current());
      } catch {
        setCallState("error");
      }
    };

    if (window.JitsiMeetExternalAPI) initialize();
    else {
      if (!script) {
        script = document.createElement("script");
        script.src = "https://meet.jit.si/external_api.js";
        script.async = true;
        script.dataset.sajraJitsi = "true";
        document.head.appendChild(script);
      }
      script.addEventListener("load", initialize, { once: true });
      script.addEventListener("error", () => setCallState("error"), { once: true });
    }

    return () => {
      disposed = true;
      api?.dispose();
    };
  }, [room]);

  async function shareInvite() {
    if (!inviteUrl) return;
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: "Apna Sajra family call", text: "Join our Apna Sajra family video call", url: inviteUrl, dialogTitle: "Share family call" });
      } else if (navigator.share) {
        await navigator.share({ title: "Apna Sajra family call", text: "Join our Apna Sajra family video call", url: inviteUrl });
      } else {
        await navigator.clipboard.writeText(inviteUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      }
    } catch {
      // Dismissing the system share sheet is expected and needs no error state.
    }
  }

  function joinCall() {
    const code = readRoomCode(joinCode);
    if (!code) {
      setJoinError(ur ? "درست کال کوڈ یا دعوتی لنک درج کریں۔" : "Enter a valid call code or invite link.");
      return;
    }
    setJoinError("");
    onJoin(code);
  }

  if (room) return <section className="section family-call-page family-call-active">
    <div className="section-head family-call-heading">
      <div>
        <span className="eyebrow">APNA SAJRA</span>
        <h1 className="section-title" style={{ marginTop: 12 }}>{ur ? "خاندانی ویڈیو کال" : "Family video call"}</h1>
        <p className="section-subtitle">{ur ? "دعوت کا لنک اپنے خاندان کے ساتھ شیئر کریں۔" : "Share the invite link with your family to join this call."}</p>
      </div>
      <div className="family-call-actions">
        <button className="btn-ghost" type="button" onClick={() => void shareInvite()}>{copied ? (ur ? "کاپی ہو گیا" : "Link copied") : (ur ? "دعوت شیئر کریں" : "Share invite")}</button>
        <button className="btn-ghost danger" type="button" onClick={onLeave}>{ur ? "کال بند کریں" : "Leave call"}</button>
      </div>
    </div>
    <div className="family-call-frame-wrap">
      {callState !== "ready" && <div className="family-call-status" role="status">{callState === "error" ? (ur ? "کال لوڈ نہیں ہو سکی۔ اپنا انٹرنیٹ چیک کرکے دوبارہ کوشش کریں۔" : "Could not load the call. Check your connection and try again.") : (ur ? "کال تیار ہو رہی ہے…" : "Preparing your call…")}</div>}
      <div className="family-call-frame" ref={meetingHost} />
    </div>
    <p className="family-call-privacy">{ur ? "یہ کال Jitsi Meet پر چلتی ہے۔ دعوت کا لنک رکھنے والا کوئی بھی شخص شامل ہو سکتا ہے، اس لیے اسے صرف اپنے خاندان کے ساتھ شیئر کریں۔" : "Calls run on Jitsi Meet. Anyone with the invite link can join, so share it only with your family."}</p>
  </section>;

  return <section className="section family-call-page">
    <div className="family-call-intro">
      <span className="eyebrow">APNA SAJRA</span>
      <h1 className="section-title" style={{ marginTop: 12 }}>{ur ? "خاندانی ویڈیو کال" : "Family video call"}</h1>
      <p className="section-subtitle">{ur ? "اپنے خاندان کے ساتھ آڈیو اور ویڈیو کال شروع کریں۔" : "Start an audio and video call with your family."}</p>
    </div>
    <div className="family-call-options">
      <article className="family-call-option">
        <span className="family-call-option-icon" aria-hidden="true">◉</span>
        <h2>{ur ? "نئی کال شروع کریں" : "Start a new call"}</h2>
        <p>{ur ? "نیا دعوتی لنک بنائیں اور اسے اپنے خاندان کے ساتھ شیئر کریں۔" : "Create a new invite link and share it with your family."}</p>
        <button className="btn" type="button" onClick={() => onJoin(makeRoomCode())}>{ur ? "خاندانی کال شروع کریں" : "Start family call"}</button>
      </article>
      <article className="family-call-option">
        <span className="family-call-option-icon" aria-hidden="true">↗</span>
        <h2>{ur ? "کال میں شامل ہوں" : "Join a call"}</h2>
        <p>{ur ? "خاندان سے ملا ہوا کال کوڈ یا دعوتی لنک درج کریں۔" : "Enter the call code or invite link shared by your family."}</p>
        <label className="family-call-code-label" htmlFor="family-call-code">{ur ? "کال کوڈ یا دعوتی لنک" : "Call code or invite link"}</label>
        <input id="family-call-code" className="field" value={joinCode} onChange={event => { setJoinCode(event.target.value); setJoinError(""); }} onKeyDown={event => { if (event.key === "Enter") joinCall(); }} placeholder="sajra-…" autoComplete="off" />
        {joinError && <p className="family-call-error" role="alert">{joinError}</p>}
        <button className="btn-ghost" type="button" disabled={!joinCode.trim()} onClick={joinCall}>{ur ? "کال میں شامل ہوں" : "Join call"}</button>
      </article>
    </div>
    <p className="family-call-privacy">{ur ? "یہ کال Jitsi Meet پر چلتی ہے۔ دعوت کا لنک رکھنے والا کوئی بھی شخص شامل ہو سکتا ہے، اس لیے لنک صرف خاندان کے ساتھ شیئر کریں۔" : "Calls run on Jitsi Meet. Anyone with the invite link can join, so share it only with your family."}</p>
  </section>;
}
