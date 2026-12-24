import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { publicPageUrl } from "./lib";
import type { Language } from "./types";
import { cancelFamilyMeeting, createFamilyMeeting, deleteFamilyMeeting, endFamilyMeeting, joinFamilyMeeting, leaveFamilyMeeting, listFamilyMeetings, type FamilyMeeting, type FamilyMeetingParticipant } from "./familyFeatures";
import "./FamilyCalls.css";

type JitsiParticipant = { participantId: string; displayName?: string };
type JitsiApi = {
  addEventListener: (event: string, callback: (data?: any) => void) => void;
  executeCommand: (command: string, ...args: unknown[]) => void;
  getParticipantsInfo: () => Promise<JitsiParticipant[]>;
  dispose: () => void;
};
type JitsiConstructor = new (domain: string, options: Record<string, unknown>) => JitsiApi;
declare global { interface Window { JitsiMeetExternalAPI?: JitsiConstructor } }

function dateInput(minutesAhead = 15) {
  const date = new Date(Date.now() + minutesAhead * 60000);
  date.setSeconds(0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function roomCode(value: string) {
  const match = value.trim().match(/(?:#\/call\/)?(sajra-[a-f0-9]{48})$/i);
  return match?.[1] ?? "";
}
function authFor(memberId?: number, memberToken?: string) { return memberId && memberToken ? { memberId, memberToken } : {}; }
function time(value: string, language: Language) { return new Intl.DateTimeFormat(language === "ur" ? "ur-PK" : "en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }

export function FamilyCallsPage({ language, roomCode: routeRoom, isAuthenticated, memberId, memberToken, userName, onJoin, onRequireLogin, onLeave }: {
  language: Language; roomCode?: string; isAuthenticated: boolean; memberId?: number; memberToken?: string; userName: string;
  onJoin: (room: string) => void; onRequireLogin: () => void; onLeave: () => void;
}) {
  const [meetings, setMeetings] = useState<FamilyMeeting[]>([]);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(dateInput());
  const [duration, setDuration] = useState(60);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState<FamilyMeeting | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [attendees, setAttendees] = useState<FamilyMeetingParticipant[]>([]);
  const [live, setLive] = useState<JitsiParticipant[]>([]);
  const [callLoading, setCallLoading] = useState(true);
  const apiRef = useRef<JitsiApi | null>(null);
  const meetingRef = useRef<FamilyMeeting | null>(null);
  const hostNode = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const onLeaveRef = useRef(onLeave);
  const ur = language === "ur";
  const auth = authFor(memberId, memberToken);
  const room = routeRoom ? roomCode(routeRoom) : "";

  useEffect(() => { onLeaveRef.current = onLeave; }, [onLeave]);
  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;
    try { setMeetings(await listFamilyMeetings(auth)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load meeting history."); }
  }, [isAuthenticated, memberId, memberToken]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function leaveCall() {
    if (leaving.current) return;
    leaving.current = true;
    const currentMeeting = meetingRef.current;
    if (currentMeeting) await leaveFamilyMeeting(currentMeeting.id, auth).catch(() => undefined);
    onLeaveRef.current();
  }

  useEffect(() => {
    if (!room || !isAuthenticated) return;
    let cancelled = false;
    let api: JitsiApi | undefined;
    leaving.current = false;
    setError(""); setCallLoading(true); setLive([]);
    void joinFamilyMeeting(room, auth).then((result) => {
      if (cancelled) return;
      meetingRef.current = result.meeting; setMeeting(result.meeting); setIsHost(result.isHost); setAttendees(result.participants);
      let script = document.querySelector<HTMLScriptElement>('script[data-sajra-jitsi="true"]');
      const mount = () => {
        if (cancelled || !hostNode.current || !window.JitsiMeetExternalAPI) return;
        try {
          api = new window.JitsiMeetExternalAPI("meet.jit.si", {
            roomName: result.meeting.roomCode, parentNode: hostNode.current, width: "100%", height: "100%",
            userInfo: { displayName: userName || "Sajra member" },
            configOverwrite: { prejoinPageEnabled: true, startWithAudioMuted: true, startWithVideoMuted: true, disableDeepLinking: true },
            interfaceConfigOverwrite: { MOBILE_APP_PROMO: false, SHOW_JITSI_WATERMARK: false, SHOW_WATERMARK_FOR_GUESTS: false }
          });
          apiRef.current = api;
          const sync = () => { void api?.getParticipantsInfo().then(setLive).catch(() => undefined); };
          api.addEventListener("videoConferenceJoined", () => { setCallLoading(false); sync(); });
          api.addEventListener("participantJoined", (p) => { if (p?.id) setLive(current => current.some(x => x.participantId === p.id) ? current : [...current, { participantId: p.id, displayName: p.displayName }]); });
          api.addEventListener("participantLeft", (p) => { if (p?.id) setLive(current => current.filter(x => x.participantId !== p.id)); });
          api.addEventListener("videoConferenceLeft", () => { void leaveCall(); });
          api.addEventListener("readyToClose", () => { void leaveCall(); });
        } catch { setError("Could not load the meeting. Try again."); setCallLoading(false); }
      };
      if (window.JitsiMeetExternalAPI) mount();
      else {
        if (!script) { script = document.createElement("script"); script.src = "https://meet.jit.si/external_api.js"; script.async = true; script.dataset.sajraJitsi = "true"; document.head.appendChild(script); }
        script.addEventListener("load", mount, { once: true });
        script.addEventListener("error", () => { if (!cancelled) { setError("Could not connect to the meeting service."); setCallLoading(false); } }, { once: true });
      }
    }).catch(e => { if (!cancelled) { setError(e instanceof Error ? e.message : "Could not join this meeting."); setCallLoading(false); } });
    return () => { cancelled = true; api?.dispose(); apiRef.current = null; };
  }, [room, isAuthenticated, memberId, memberToken, userName]);

  async function share(room = "") {
    const target = roomCode(room) || roomCode(routeRoom || "");
    if (!target) return;
    const url = publicPageUrl(`/call/${encodeURIComponent(target)}`);
    try {
      if (Capacitor.isNativePlatform()) await Share.share({ title: "Apna Sajra family meeting", text: "Join our Apna Sajra family meeting", url, dialogTitle: "Share family meeting" });
      else if (navigator.share) await navigator.share({ title: "Apna Sajra family meeting", text: "Join our Apna Sajra family meeting", url });
      else { await navigator.clipboard.writeText(url); setMessage(ur ? "دعوتی لنک کاپی ہو گیا۔" : "Invite link copied."); window.setTimeout(() => setMessage(""), 2500); }
    } catch { /* The user may dismiss the share sheet. */ }
  }

  async function schedule(now = false) {
    if (!title.trim()) { setError(ur ? "میٹنگ کا نام درج کریں۔" : "Enter a meeting title."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const created = await createFamilyMeeting({ ...auth, title: title.trim(), startsAt: now ? new Date().toISOString() : new Date(start).toISOString(), durationMinutes: duration });
      setTitle(""); await refresh();
      if (now) onJoin(created.roomCode);
      else setMessage(ur ? "میٹنگ شیڈول ہو گئی۔" : "Meeting scheduled.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not schedule the meeting."); }
    finally { setBusy(false); }
  }
  async function cancel(item: FamilyMeeting) {
    if (!window.confirm(ur ? "اس میٹنگ کو منسوخ کریں؟" : "Cancel this scheduled meeting?")) return;
    setBusy(true);
    try { await cancelFamilyMeeting(item.id, auth); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not cancel the meeting."); }
    finally { setBusy(false); }
  }
  async function removeHistory(item: FamilyMeeting) {
    if (!window.confirm(ur ? "میٹنگ اور شرکاء کی ہسٹری حذف کریں؟" : "Delete this meeting and its participant history?")) return;
    setBusy(true);
    try { await deleteFamilyMeeting(item.id, auth); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not delete meeting history."); }
    finally { setBusy(false); }
  }
  async function endMeeting() {
    if (!meeting) return;
    setBusy(true); setError("");
    try {
      await endFamilyMeeting(meeting.id, auth);
      await leaveFamilyMeeting(meeting.id, auth).catch(() => undefined);
      apiRef.current?.executeCommand("hangup");
      onLeaveRef.current();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not end the meeting."); }
    finally { setBusy(false); }
  }

  if (!isAuthenticated) return <section className="section family-call-page"><div className="family-call-intro"><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{ur ? "خاندانی ویڈیو میٹنگ" : "Family video meeting"}</h1><p className="section-subtitle">{ur ? "میٹنگ شیڈول کرنے یا شامل ہونے کے لیے سجرہ میں لاگ اِن کریں۔" : "Sign in with your Sajra account to schedule or join a family meeting."}</p></div><button className="btn" type="button" onClick={onRequireLogin}>{ur ? "لاگ اِن کریں" : "Sign in to Sajra"}</button></section>;

  if (room) return <section className="section family-call-page family-call-active">
    <div className="section-head family-call-heading"><div><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{meeting?.title || (ur ? "خاندانی ویڈیو میٹنگ" : "Family video meeting")}</h1><p className="section-subtitle">{meeting ? (ur ? "میزبان: " : "Host: ") + meeting.hostName : ur ? "آپ کے اکاؤنٹ کی تصدیق ہو رہی ہے۔" : "Verifying your Sajra account…"}</p></div><div className="family-call-actions"><button className="btn-ghost" type="button" onClick={() => void share(room)}>{ur ? "دعوت شیئر کریں" : "Share invite"}</button>{isHost ? <button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void endMeeting()}>{ur ? "میٹنگ ختم کریں" : "End meeting"}</button> : <button className="btn-ghost" type="button" onClick={() => void leaveCall()}>{ur ? "میٹنگ چھوڑیں" : "Leave meeting"}</button>}</div></div>
    {error && <p className="family-call-error" role="alert">{error}</p>}
    <div className="family-call-frame-wrap">{callLoading && <div className="family-call-status" role="status">{ur ? "میٹنگ تیار ہو رہی ہے…" : "Preparing your meeting…"}</div>}<div className="family-call-frame" ref={hostNode} /></div>
    {isHost && <section className="family-call-controls"><div className="family-call-controls-head"><div><h2>{ur ? "میزبان کنٹرول" : "Host controls"}</h2><p>{ur ? "شرکاء کو خاموش کریں یا ہٹائیں۔" : "Mute or remove a participant."}</p></div><button className="btn-ghost" disabled={!live.length} type="button" onClick={() => apiRef.current?.executeCommand("muteEveryone", "audio")}>{ur ? "سب کو خاموش کریں" : "Mute everyone"}</button></div>{live.length ? <ul className="family-call-live-list">{live.map(p => <li key={p.participantId}><span>{p.displayName || (ur ? "شرکاء" : "Participant")}</span><div><button className="btn-ghost" type="button" onClick={() => apiRef.current?.executeCommand("muteRemoteParticipant", p.participantId, "audio")}>{ur ? "خاموش کریں" : "Mute"}</button><button className="btn-ghost danger" type="button" onClick={() => apiRef.current?.executeCommand("kickParticipant", p.participantId)}>{ur ? "ہٹائیں" : "Remove"}</button></div></li>)}</ul> : <p className="family-call-empty">{ur ? "شرکاء کے شامل ہونے پر وہ یہاں نظر آئیں گے۔" : "Participants appear here when they join."}</p>}</section>}
  </section>;

  const upcoming = meetings.filter(m => m.status === "scheduled" || m.status === "live");
  const history = meetings.filter(m => m.status === "ended" || m.status === "cancelled");
  return <section className="section family-call-page">
    <div className="family-call-intro"><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{ur ? "خاندانی ویڈیو میٹنگ" : "Family video meeting"}</h1><p className="section-subtitle">{ur ? "میٹنگ شیڈول کریں یا اپنے خاندان کے دعوتی لنک سے شامل ہوں۔" : "Schedule a meeting or join using your family's invite link."}</p></div>
    <div className="family-call-options">
      <article className="family-call-option"><span className="family-call-option-icon" aria-hidden="true">◉</span><h2>{ur ? "میٹنگ شیڈول کریں" : "Schedule a meeting"}</h2><label className="family-call-code-label" htmlFor="family-call-title">{ur ? "میٹنگ کا نام" : "Meeting title"}</label><input id="family-call-title" className="field" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={ur ? "مثال: خاندانی ملاقات" : "For example: Family get-together"} /><label className="family-call-code-label" htmlFor="family-call-start">{ur ? "شروع ہونے کا وقت" : "Starts at"}</label><input id="family-call-start" className="field" type="datetime-local" min={dateInput(0)} value={start} onChange={e => setStart(e.target.value)} /><label className="family-call-code-label" htmlFor="family-call-duration">{ur ? "دورانیہ" : "Duration"}</label><select id="family-call-duration" className="field" value={duration} onChange={e => setDuration(Number(e.target.value))}><option value={30}>{ur ? "30 منٹ" : "30 minutes"}</option><option value={60}>{ur ? "1 گھنٹہ" : "1 hour"}</option><option value={90}>{ur ? "90 منٹ" : "90 minutes"}</option><option value={120}>{ur ? "2 گھنٹے" : "2 hours"}</option><option value={240}>{ur ? "4 گھنٹے" : "4 hours"}</option></select><div className="family-call-actions"><button className="btn" disabled={busy || !title.trim()} type="button" onClick={() => void schedule()}>{busy ? (ur ? "محفوظ ہو رہا ہے…" : "Scheduling…") : ur ? "میٹنگ شیڈول کریں" : "Schedule meeting"}</button><button className="btn-ghost" disabled={busy || !title.trim()} type="button" onClick={() => void schedule(true)}>{ur ? "ابھی شروع کریں" : "Start now"}</button></div></article>
      <article className="family-call-option"><span className="family-call-option-icon" aria-hidden="true">↗</span><h2>{ur ? "میٹنگ میں شامل ہوں" : "Join a meeting"}</h2><p>{ur ? "دعوتی لنک یا کوڈ درج کریں۔ سجرہ لاگ اِن ضروری ہے۔" : "Enter an invite link or code. Sajra sign-in is required."}</p><label className="family-call-code-label" htmlFor="family-call-code">{ur ? "دعوتی لنک یا کوڈ" : "Invite link or code"}</label><input id="family-call-code" className="field" value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && roomCode(code)) onJoin(roomCode(code)); }} placeholder="Paste a Sajra meeting link" autoComplete="off" /><button className="btn-ghost" disabled={!roomCode(code)} type="button" onClick={() => onJoin(roomCode(code))}>{ur ? "شامل ہوں" : "Join meeting"}</button></article>
    </div>
    {error && <p className="family-call-error" role="alert">{error}</p>}{message && <p className="notice success family-call-message" role="status">{message}</p>}
    <section className="family-call-list-section"><h2>{ur ? "آنے والی میٹنگز" : "Upcoming meetings"}</h2>{upcoming.length ? <div className="family-call-meeting-list">{upcoming.map(m => { const canJoin = m.status === "live" || Date.now() >= Date.parse(m.startsAt) - 15 * 60000; return <article className="family-call-meeting-card" key={m.id}><div className="family-call-meeting-main"><h3>{m.title}</h3><p>{time(m.startsAt, language)} · {Math.round((Date.parse(m.endsAt) - Date.parse(m.startsAt)) / 60000)} {ur ? "منٹ" : "min"}</p><p>{ur ? "میزبان: " : "Host: "}{m.hostName} · {m.participants.length} {ur ? "شرکاء" : "participants"}</p></div><div className="family-call-actions"><button className="btn" disabled={busy} type="button" onClick={() => canJoin ? onJoin(m.roomCode) : void share(m.roomCode)}>{canJoin ? (ur ? "میٹنگ میں شامل ہوں" : "Join meeting") : (ur ? "دعوت شیئر کریں" : "Share invite")}</button>{m.status === "scheduled" && m.isHost && <button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void cancel(m)}>{ur ? "منسوخ کریں" : "Cancel"}</button>}</div><details className="family-call-participant-history"><summary>{ur ? "شرکاء کی فہرست" : "Participant list"} ({m.participants.length})</summary>{m.participants.length ? <ul>{m.participants.map((p, i) => <li key={p.name + i}>{p.name}{p.memberUniqueId ? " · " + p.memberUniqueId : ""}</li>)}</ul> : <p>{ur ? "ابھی کوئی شرکاء نہیں۔" : "No participants yet."}</p>}</details></article>; })}</div> : <p className="family-call-empty">{ur ? "ابھی کوئی آنے والی میٹنگ نہیں۔" : "No upcoming meetings."}</p>}</section>
    <section className="family-call-list-section"><h2>{ur ? "میٹنگ ہسٹری" : "Meeting history"}</h2>{history.length ? <div className="family-call-meeting-list">{history.map(m => <article className="family-call-meeting-card" key={m.id}><div className="family-call-meeting-main"><h3>{m.title}</h3><p>{time(m.startsAt, language)} · {m.status}</p><p>{ur ? "میزبان: " : "Host: "}{m.hostName} · {m.participants.length} {ur ? "شرکاء" : "participants"}</p></div><details className="family-call-participant-history"><summary>{ur ? "شرکاء کی فہرست" : "Participant list"} ({m.participants.length})</summary>{m.participants.length ? <ul>{m.participants.map((p, i) => <li key={p.name + i}>{p.name}{p.memberUniqueId ? " · " + p.memberUniqueId : ""}</li>)}</ul> : <p>{ur ? "کوئی ریکارڈ نہیں۔" : "No participant record."}</p>}</details>{m.isHost && <button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void removeHistory(m)}>{ur ? "ہسٹری حذف کریں" : "Delete history"}</button>}</article>)}</div> : <p className="family-call-empty">{ur ? "ابھی کوئی میٹنگ ہسٹری نہیں۔" : "No meeting history yet."}</p>}</section>
  </section>;
}
