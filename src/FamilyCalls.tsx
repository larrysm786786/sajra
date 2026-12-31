import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { publicPageUrl } from "./lib";
import type { Language } from "./types";
import type { Member } from "./types";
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
function time(value: string, language: Language) { return new Intl.DateTimeFormat(language === "ur" ? "ur-PK" : "en-IN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(value)); }
function durationLabel(minutes: number, ur: boolean) {
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  if (!hours) return ur ? `${minutes} منٹ` : `${minutes} min`;
  if (!remainder) return ur ? `${hours} گھنٹے` : `${hours} hr`;
  return ur ? `${hours} گھنٹے ${remainder} منٹ` : `${hours} hr ${remainder} min`;
}

export function FamilyCallsPage({ language, members, roomCode: routeRoom, isAuthenticated, memberId, memberToken, userName, onJoin, onRequireLogin, onLeave }: {
  language: Language; members: Member[]; roomCode?: string; isAuthenticated: boolean; memberId?: number; memberToken?: string; userName: string;
  onJoin: (room: string) => void; onRequireLogin: () => void; onLeave: () => void;
}) {
  const [meetings, setMeetings] = useState<FamilyMeeting[]>([]);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(dateInput());
  const [duration, setDuration] = useState(60);
  const [inviteeSearch, setInviteeSearch] = useState("");
  const [invitedMemberUniqueIds, setInvitedMemberUniqueIds] = useState<string[]>([]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState<FamilyMeeting | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [attendees, setAttendees] = useState<FamilyMeetingParticipant[]>([]);
  const [live, setLive] = useState<JitsiParticipant[]>([]);
  const [callLoading, setCallLoading] = useState(true);
  const [reminderIds, setReminderIds] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("sajra-meeting-reminder-ids") || "[]") as string[]; } catch { return []; } });
  const apiRef = useRef<JitsiApi | null>(null);
  const meetingRef = useRef<FamilyMeeting | null>(null);
  const hostNode = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const onLeaveRef = useRef(onLeave);
  const ur = language === "ur";
  const copy = ur ? {
    title: "خاندانی ویڈیو کال",
    memberSignIn: "ویڈیو کال شیڈول کرنے یا شامل ہونے کے لیے فیملی ممبر کے اکاؤنٹ سے لاگ اِن کریں۔",
    signIn: "فیملی ممبر لاگ اِن",
    schedule: "فیملی کال شیڈول کریں",
    scheduleHelp: "عنوان، وقت اور دورانیہ منتخب کریں۔ شیڈول کرنے کے بعد آنے والی کالز سے دعوتی لنک شیئر کریں۔",
    meetingTitle: "کال کا عنوان",
    startsAt: "شروع ہونے کا وقت",
    duration: "دورانیہ",
    scheduleButton: "میٹنگ شیڈول کریں",
    scheduling: "شیڈول ہو رہی ہے…",
    startNow: "ابھی شروع کریں",
    join: "دعوتی لنک سے شامل ہوں",
    joinHelp: "فیملی ممبر کی طرف سے بھیجا گیا دعوتی لنک یا کوڈ درج کریں۔ فیملی ممبر لاگ اِن ضروری ہے۔",
    invite: "دعوتی لنک یا کوڈ",
    joinButton: "کال میں شامل ہوں",
    upcoming: "آنے والی کالز",
    past: "پچھلی کالز",
    noUpcoming: "ابھی کوئی فیملی کال شیڈول نہیں ہے۔",
    noPast: "ابھی کوئی پچھلی کال موجود نہیں ہے۔",
    host: "میزبان: ",
    participants: "شرکاء",
    participantList: "شرکاء کی فہرست",
    noParticipants: "ابھی کوئی شریک شامل نہیں ہوا۔",
    meetingDeleted: "اس کال اور اس کے شرکاء کی ہسٹری حذف کریں؟",
    deleteMeeting: "کال حذف کریں",
    deleteHistory: "ہسٹری حذف کریں",
    addMeeting: "ویڈیو میٹنگ شامل کریں",
    dialogTitle: "میٹنگ شیڈول کریں",
    searchMember: "سجرہ آئی ڈی تلاش کریں",
    idExample: "مثال: S00128، S00129، S00130",
    noMatches: "اس سجرہ آئی ڈی سے کوئی ممبر نہیں ملا۔",
    invitees: "دعوت دیے گئے سجرہ آئی ڈیز",
    inviteCode: "دعوتی لنک یا سجرہ کوڈ",
    noInvitees: "کوئی سجرہ آئی ڈی منتخب نہیں کی گئی۔",
    joinOpensSoon: "کال شروع ہونے سے 15 منٹ پہلے شامل ہو سکتے ہیں۔",
    scheduled: "شیڈول ہے",
    live: "جاری ہے",
    startAt: "شروع ہونے کا وقت:",
    sajraIds: "سجرہ آئی ڈی:",
    callDuration: "دورانیہ:",
    shareInvite: "دعوت شیئر کریں"
  } : {
    title: "Family video call",
    memberSignIn: "Sign in with your family member account to schedule or join a call.",
    signIn: "Family member sign in",
    schedule: "Schedule a family call",
    scheduleHelp: "Choose a title, time and duration. After scheduling, share the invite link from Upcoming calls.",
    meetingTitle: "Meeting title",
    startsAt: "Start at",
    duration: "Duration",
    scheduleButton: "Schedule meeting",
    scheduling: "Scheduling…",
    startNow: "Start now",
    join: "Join with an invite",
    joinHelp: "Paste the invite link or code shared by a family member. Family member sign-in is required.",
    invite: "Invite link or code",
    joinButton: "Join meeting",
    upcoming: "Upcoming calls",
    past: "Past calls",
    noUpcoming: "No family calls are scheduled yet.",
    noPast: "There are no past calls yet.",
    host: "Hosted by: ",
    participants: "participants",
    participantList: "Participant list",
    noParticipants: "No one has joined yet.",
    meetingDeleted: "Delete this call and its participant history?",
    deleteMeeting: "Delete call",
    deleteHistory: "Delete history",
    addMeeting: "Add video meeting",
    dialogTitle: "Schedule a Meeting",
    searchMember: "Search Sajra ID",
    idExample: "Type a Sajra ID",
    noMatches: "No family member found for that Sajra ID.",
    invitees: "Invited Sajra IDs",
    inviteCode: "Invite link or Sajra code",
    noInvitees: "No Sajra IDs selected.",
    joinOpensSoon: "You can join 15 minutes before the call starts.",
    scheduled: "Scheduled",
    live: "Live",
    startAt: "Start at:",
    sajraIds: "Sajra ID:",
    callDuration: "Duration:",
    shareInvite: "Share invite",
    remindMe: "Remind me 15 minutes before",
    cancelReminder: "Reminder set · cancel",
    reminderSet: "Reminder set for 15 minutes before the meeting. Keep Sajra open for the reminder.",
    reminderUnavailable: "Notifications are unavailable or blocked in this browser."
  };
  const auth = authFor(memberId, memberToken);
  const room = routeRoom ? roomCode(routeRoom) : "";
  const matchingMembers = inviteeSearch.trim() ? members.filter((member) => member.uniqueId?.toLowerCase().includes(inviteeSearch.trim().toLowerCase()) && !invitedMemberUniqueIds.includes(member.uniqueId!)).slice(0, 8) : [];

  useEffect(() => { onLeaveRef.current = onLeave; }, [onLeave]);
  useEffect(() => {
    if (!scheduleOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) setScheduleOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [scheduleOpen, busy]);
  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;
    try { setMeetings(await listFamilyMeetings(auth)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load meeting history."); }
  }, [isAuthenticated, memberId, memberToken]);
  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const timers: number[] = [];
    for (const id of reminderIds) {
      const item = meetings.find((candidate) => candidate.id === id && candidate.status === "scheduled");
      if (!item) continue;
      const delay = Math.max(0, Date.parse(item.startsAt) - 15 * 60_000 - Date.now());
      timers.push(window.setTimeout(() => {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Apna Sajra meeting reminder", { body: `${item.title} starts at ${time(item.startsAt, language)}.` });
        setMessage(`${item.title}: ${copy.reminderSet || "Reminder set for 15 minutes before the meeting."}`);
        setReminderIds((current) => { const next = current.filter((value) => value !== id); try { localStorage.setItem("sajra-meeting-reminder-ids", JSON.stringify(next)); } catch { /* Best-effort reminder state. */ } return next; });
      }, Math.min(delay, 2_147_000_000)));
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [meetings, reminderIds, language]);

  async function toggleReminder(item: FamilyMeeting) {
    if (reminderIds.includes(item.id)) {
      setReminderIds((current) => { const next = current.filter((value) => value !== item.id); try { localStorage.setItem("sajra-meeting-reminder-ids", JSON.stringify(next)); } catch { /* Best effort. */ } return next; });
      setMessage(ur ? "یاد دہانی منسوخ کر دی گئی۔" : "Meeting reminder cancelled.");
      return;
    }
    if (typeof Notification === "undefined") { setError(copy.reminderUnavailable || "Notifications are unavailable or blocked in this browser."); return; }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") { setError(copy.reminderUnavailable || "Notifications are unavailable or blocked in this browser."); return; }
    setError("");
    setReminderIds((current) => { const next = [...new Set([...current, item.id])]; try { localStorage.setItem("sajra-meeting-reminder-ids", JSON.stringify(next)); } catch { /* Best effort. */ } return next; });
    setMessage(copy.reminderSet || "Reminder set for 15 minutes before the meeting.");
  }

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
      const result = await createFamilyMeeting({ ...auth, title: title.trim(), startsAt: now ? new Date().toISOString() : new Date(start).toISOString(), durationMinutes: duration, invitedMemberUniqueIds });
      const created = result.meeting;
      setTitle(""); setInviteeSearch(""); setInvitedMemberUniqueIds([]); setScheduleOpen(false); await refresh();
      if (now) onJoin(created.roomCode);
      else if (!invitedMemberUniqueIds.length) setMessage(ur ? "میٹنگ شیڈول ہو گئی۔" : "Meeting scheduled.");
      else if (!result.inviteNotifications?.deliveryConfigured) setMessage(ur ? "میٹنگ شیڈول ہو گئی، لیکن فون پر دعوت بھیجنے کی سرور ترتیب ابھی مکمل نہیں ہے۔" : "Meeting scheduled, but the server is not configured to send phone invitations yet.");
      else if (!result.inviteNotifications.eligibleDevices) setMessage(ur ? "میٹنگ شیڈول ہو گئی۔ مدعو ممبران میں سے کسی کے رجسٹرڈ Android فون پر میٹنگ اطلاعات فعال نہیں ہیں۔" : "Meeting scheduled, but none of the invited members has a registered Android app with meeting notifications enabled.");
      else if (!result.inviteNotifications.sent) setMessage(ur ? "میٹنگ شیڈول ہو گئی، لیکن دعوتی اطلاع فون پر نہیں بھیجی جا سکی۔" : "Meeting scheduled, but the invite notification could not be delivered. Please try again later.");
      else setMessage(ur ? "میٹنگ شیڈول ہو گئی۔ منتخب سجرا ممبران کے فون پر اطلاع بھیج دی گئی۔" : `Meeting scheduled. Invite notification sent to ${result.inviteNotifications.sent} device${result.inviteNotifications.sent === 1 ? "" : "s"} belonging to the selected Sajra IDs.`);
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
    if (!window.confirm(copy.meetingDeleted)) return;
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

  if (!isAuthenticated) return <section className="section family-call-page"><div className="family-call-intro"><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{copy.title}</h1><p className="section-subtitle">{copy.memberSignIn}</p></div><button className="btn" type="button" onClick={onRequireLogin}>{copy.signIn}</button></section>;

  if (room) return <section className="section family-call-page family-call-active">
    <div className="section-head family-call-heading"><div><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{meeting?.title || (ur ? "خاندانی ویڈیو میٹنگ" : "Family video meeting")}</h1><p className="section-subtitle">{meeting ? (ur ? "میزبان: " : "Host: ") + meeting.hostName : ur ? "آپ کے اکاؤنٹ کی تصدیق ہو رہی ہے۔" : "Verifying your Sajra account…"}</p></div><div className="family-call-actions"><button className="btn-ghost" type="button" onClick={() => void share(room)}>{ur ? "دعوت شیئر کریں" : "Share invite"}</button>{isHost ? <button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void endMeeting()}>{ur ? "میٹنگ ختم کریں" : "End meeting"}</button> : <button className="btn-ghost" type="button" onClick={() => void leaveCall()}>{ur ? "میٹنگ چھوڑیں" : "Leave meeting"}</button>}</div></div>
    {error && <p className="family-call-error" role="alert">{error}</p>}
    <div className="family-call-frame-wrap">{callLoading && <div className="family-call-status loading-shimmer" role="status">{ur ? "میٹنگ تیار ہو رہی ہے…" : "Preparing your meeting…"}</div>}<div className="family-call-frame" ref={hostNode} /></div>
    {isHost && <section className="family-call-controls"><div className="family-call-controls-head"><div><h2>{ur ? "میزبان کنٹرول" : "Host controls"}</h2><p>{ur ? "شرکاء کو خاموش کریں یا ہٹائیں۔" : "Mute or remove a participant."}</p></div><button className="btn-ghost" disabled={!live.length} type="button" onClick={() => apiRef.current?.executeCommand("muteEveryone", "audio")}>{ur ? "سب کو خاموش کریں" : "Mute everyone"}</button></div>{live.length ? <ul className="family-call-live-list">{live.map(p => <li key={p.participantId}><span>{p.displayName || (ur ? "شرکاء" : "Participant")}</span><div><button className="btn-ghost" type="button" onClick={() => apiRef.current?.executeCommand("muteRemoteParticipant", p.participantId, "audio")}>{ur ? "خاموش کریں" : "Mute"}</button><button className="btn-ghost danger" type="button" onClick={() => apiRef.current?.executeCommand("kickParticipant", p.participantId)}>{ur ? "ہٹائیں" : "Remove"}</button></div></li>)}</ul> : <p className="family-call-empty">{ur ? "شرکاء کے شامل ہونے پر وہ یہاں نظر آئیں گے۔" : "Participants appear here when they join."}</p>}</section>}
  </section>;

  const upcoming = meetings.filter(m => m.status === "scheduled" || m.status === "live");
  const history = meetings.filter(m => m.status === "ended" || m.status === "cancelled");
  return <section className="section family-call-page">
    <div className="family-call-intro"><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{copy.title}</h1><p className="section-subtitle">{ur ? "اپنے خاندان کے لیے ویڈیو کال شیڈول کریں یا دعوتی لنک سے شامل ہوں۔" : "Schedule a video call for your family or join with an invite link."}</p></div>
    <button className="btn family-call-add-button" type="button" onClick={() => { setError(""); setStart(dateInput()); setScheduleOpen(true); }}>{copy.addMeeting}</button>
    {scheduleOpen ? createPortal(<div className="modal-backdrop family-call-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setScheduleOpen(false); }}><section className="modal-card family-call-modal" role="dialog" aria-modal="true" aria-labelledby="family-call-dialog-title" dir={ur ? "rtl" : "ltr"}>
      <header className="modal-head family-call-modal-heading"><div><h2 className="section-title" id="family-call-dialog-title">{copy.dialogTitle}</h2><p className="section-subtitle">{ur ? "عنوان، وقت، دورانیہ اور مدعو کیے گئے سجرا ممبرز منتخب کریں۔" : "Set the meeting details and choose which Sajra members to invite."}</p></div><button className="close-btn popup-close-button" type="button" disabled={busy} aria-label={ur ? "بند کریں" : "Close"} onClick={() => setScheduleOpen(false)}>×</button></header>
      <form className="family-call-form" onSubmit={(event) => { event.preventDefault(); void schedule(); }}>
        <label className="family-call-form-field family-call-form-title" htmlFor="family-call-title"><span>{copy.meetingTitle} <b aria-hidden="true">*</b></span><input id="family-call-title" className="field" required value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={ur ? "مثال: خاندانی ملاقات" : "For example: Family get-together"} /></label>
        <div className="family-call-form-row">
          <label className="family-call-form-field" htmlFor="family-call-start"><span>{copy.startsAt} <b aria-hidden="true">*</b></span><input id="family-call-start" className="field" type="datetime-local" required min={dateInput(0)} value={start} onChange={e => setStart(e.target.value)} /></label>
          <label className="family-call-form-field" htmlFor="family-call-duration"><span>{copy.duration}</span><select id="family-call-duration" className="field" value={duration} onChange={e => setDuration(Number(e.target.value))}><option value={30}>{ur ? "30 منٹ" : "30 minutes"}</option><option value={60}>{ur ? "1 گھنٹہ" : "1 hour"}</option><option value={90}>{ur ? "90 منٹ" : "90 minutes"}</option><option value={120}>{ur ? "2 گھنٹے" : "2 hours"}</option><option value={240}>{ur ? "4 گھنٹے" : "4 hours"}</option></select></label>
        </div>
        <label className="family-call-form-field" htmlFor="family-call-invitees"><span>{copy.searchMember}</span><input id="family-call-invitees" className="field" value={inviteeSearch} onChange={e => setInviteeSearch(e.target.value)} placeholder={ur ? "Sajra ID" : copy.idExample} autoComplete="off" /></label>
        {inviteeSearch.trim() ? <div className="family-call-member-results">{matchingMembers.length ? matchingMembers.map((member) => <button key={member.id} type="button" onClick={() => { if (member.uniqueId) setInvitedMemberUniqueIds(current => [...current, member.uniqueId!]); setInviteeSearch(""); }}><strong>{member.uniqueId}</strong><span>{member.name}</span></button>) : <p>{copy.noMatches}</p>}</div> : null}
        <div className="family-call-selected-invitees"><strong>{copy.invitees} ({invitedMemberUniqueIds.length})</strong>{invitedMemberUniqueIds.length ? <div className="family-call-invitee-chips">{invitedMemberUniqueIds.map((uniqueId) => <button key={uniqueId} type="button" aria-label={`${ur ? "إزالة" : "Remove"} ${uniqueId}`} onClick={() => setInvitedMemberUniqueIds(current => current.filter(id => id !== uniqueId))}>{uniqueId} <span aria-hidden="true">×</span></button>)}</div> : <small>{copy.noInvitees}</small>}</div>
        {error && <p className="family-call-error" role="alert">{error}</p>}
        <footer className="family-call-form-actions"><button className="btn-ghost" disabled={busy} type="button" onClick={() => setScheduleOpen(false)}>{ur ? "منسوخ کریں" : "Cancel"}</button><button className="btn-ghost" disabled={busy || !title.trim()} type="button" onClick={() => void schedule(true)}>{copy.startNow}</button><button className="btn" disabled={busy || !title.trim()} type="submit">{busy ? copy.scheduling : copy.scheduleButton}</button></footer>
      </form>
    </section></div>, document.body) : null}    {message && <p className="notice success family-call-message" role="status">{message}</p>}
    <section className="family-call-list-section"><h2>{copy.upcoming}</h2>{upcoming.length ? <div className="family-call-meeting-list">{upcoming.map(m => { const canJoin = m.status === "live" || Date.now() >= Date.parse(m.startsAt) - 15 * 60000; const minutes = Math.round((Date.parse(m.endsAt) - Date.parse(m.startsAt)) / 60000); return <article className="family-call-meeting-card" key={m.id}><div className="family-call-meeting-main"><h3>{m.title}</h3><p>{copy.startAt} {time(m.startsAt, language)}</p><p>{copy.sajraIds} {m.invitedMemberUniqueIds?.length ? m.invitedMemberUniqueIds.join(", ") : copy.noInvitees}</p><p>{copy.callDuration} {durationLabel(minutes, ur)}</p><p>{copy.inviteCode} <code className="family-call-room-code">{m.roomCode}</code></p><p>{copy.host}{m.hostName} · {m.participants.length} {copy.participants}</p></div><div className="family-call-actions"><button className="btn" disabled={busy || !canJoin} type="button" onClick={() => onJoin(m.roomCode)}>{copy.joinButton}</button><button className="btn-ghost" disabled={busy} type="button" onClick={() => void share(m.roomCode)}>{copy.shareInvite}</button>{m.status === "scheduled" && <button className="btn-ghost" disabled={busy} type="button" onClick={() => void toggleReminder(m)}>{reminderIds.includes(m.id) ? (copy.cancelReminder || "Cancel reminder") : (copy.remindMe || "Remind me 15 minutes before")}</button>}{m.status === "scheduled" && m.isHost && <><button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void cancel(m)}>{ur ? "منسوخ کریں" : "Cancel"}</button><button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void removeHistory(m)}>{copy.deleteMeeting}</button></>}</div>{!canJoin ? <small className="family-call-field-help">{copy.joinOpensSoon}</small> : null}<details className="family-call-participant-history"><summary>{copy.participantList} ({m.participants.length})</summary>{m.participants.length ? <ul>{m.participants.map((p, i) => <li key={p.name + i}>{p.name}{p.memberUniqueId ? " · " + p.memberUniqueId : ""}</li>)}</ul> : <p>{copy.noParticipants}</p>}</details></article>; })}</div> : <p className="family-call-empty">{copy.noUpcoming}</p>}</section>
    <section className="family-call-list-section"><h2>{copy.past}</h2>{history.length ? <div className="family-call-meeting-list">{history.map(m => <article className="family-call-meeting-card" key={m.id}><div className="family-call-meeting-main"><h3>{m.title}</h3><p>{copy.startAt} {time(m.startsAt, language)}</p><p>{copy.sajraIds} {m.invitedMemberUniqueIds?.length ? m.invitedMemberUniqueIds.join(", ") : copy.noInvitees}</p><p>{copy.callDuration} {durationLabel(Math.round((Date.parse(m.endsAt) - Date.parse(m.startsAt)) / 60000), ur)}</p><p>{ur ? "حالت: " : "Status: "}{m.status === "ended" ? (ur ? "ختم ہو گئی" : "Ended") : (ur ? "منسوخ" : "Cancelled")}</p></div><details className="family-call-participant-history"><summary>{copy.participantList} ({m.participants.length})</summary>{m.participants.length ? <ul>{m.participants.map((p, i) => <li key={p.name + i}>{p.name}{p.memberUniqueId ? " · " + p.memberUniqueId : ""}</li>)}</ul> : <p>{copy.noParticipants}</p>}</details>{m.isHost && <button className="btn-ghost danger" disabled={busy} type="button" onClick={() => void removeHistory(m)}>{copy.deleteHistory}</button>}</article>)}</div> : <p className="family-call-empty">{copy.noPast}</p>}</section>
  </section>;
}
