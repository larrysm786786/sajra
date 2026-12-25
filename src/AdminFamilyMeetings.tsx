import { useCallback, useEffect, useState } from "react";
import type { Language } from "./types";
import { deleteAllNonLiveFamilyMeetings, deleteFamilyMeeting, listFamilyMeetings, type FamilyMeeting } from "./familyFeatures";

function meetingTime(value: string, language: Language) {
  return new Intl.DateTimeFormat(language === "ur" ? "ur-PK" : "en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function AdminFamilyMeetings({ language }: { language: Language }) {
  const ur = language === "ur";
  const [meetings, setMeetings] = useState<FamilyMeeting[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    setError("");
    try { setMeetings(await listFamilyMeetings({})); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load family meetings."); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function removeOne(meeting: FamilyMeeting) {
    if (!window.confirm(ur ? `کیا آپ “${meeting.title}” کو حذف کرنا چاہتے ہیں؟` : `Delete “${meeting.title}” and its participant history?`)) return;
    setBusy(true); setError(""); setNotice("");
    try { await deleteFamilyMeeting(meeting.id, {}); setMeetings(current => current.filter(item => item.id !== meeting.id)); setNotice(ur ? "میٹنگ حذف کر دی گئی۔" : "Meeting deleted."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete this meeting."); }
    finally { setBusy(false); }
  }

  async function removeAll() {
    const count = meetings.filter(item => item.status !== "live").length;
    if (!count || !window.confirm(ur ? `${count} غیر جاری میٹنگز اور ان کی شرکت کی تاریخ حذف کریں؟` : `Delete all ${count} non-live meetings and their participant history? Live meetings will remain.`)) return;
    setBusy(true); setError(""); setNotice("");
    try { const deleted = await deleteAllNonLiveFamilyMeetings(); setMeetings(current => current.filter(item => item.status === "live")); setNotice(ur ? `${deleted} میٹنگز حذف ہو گئیں۔` : `${deleted} meetings deleted.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete the meetings."); }
    finally { setBusy(false); }
  }

  const nonLiveCount = meetings.filter(item => item.status !== "live").length;
  return <section className="admin-family-meetings card">
    <div className="admin-family-meetings-head"><div><h3>{ur ? "ویڈیو کال میٹنگز" : "Video call meetings"}</h3><p>{ur ? "ایڈمن زیرِ التوا اور مکمل شدہ میٹنگز دیکھ اور حذف کر سکتا ہے۔" : "Admins can review and delete pending or completed meetings."}</p></div><div className="actions-row"><button className="btn-ghost" type="button" disabled={busy} onClick={() => void refresh()}>{ur ? "تازہ کریں" : "Refresh"}</button><button className="btn-ghost danger" type="button" disabled={busy || !nonLiveCount} onClick={() => void removeAll()}>{ur ? "تمام زیرِ التوا اور مکمل میٹنگز حذف کریں" : "Delete all pending and completed meetings"} ({nonLiveCount})</button></div></div>
    {error ? <p className="family-call-error" role="alert">{error}</p> : null}{notice ? <p className="notice success" role="status">{notice}</p> : null}
    {meetings.length ? <div className="admin-family-meetings-list">{meetings.map(meeting => <article className="admin-family-meeting-row" key={meeting.id}><div><strong>{meeting.title}</strong><p>{meetingTime(meeting.startsAt, language)} · {meeting.hostName} · {meeting.status}</p><small>{ur ? "شرکاء" : "Participants"}: {meeting.participants.length}{meeting.invitedMemberUniqueIds.length ? ` · ${meeting.invitedMemberUniqueIds.join(", ")}` : ""}</small></div><button className="btn-ghost danger" type="button" disabled={busy || meeting.status === "live"} title={meeting.status === "live" ? (ur ? "جاری میٹنگ حذف نہیں کی جا سکتی" : "Live meetings cannot be deleted") : undefined} onClick={() => void removeOne(meeting)}>{meeting.status === "live" ? (ur ? "جاری" : "Live") : (ur ? "حذف کریں" : "Delete")}</button></article>)}</div> : <p className="family-call-empty">{ur ? "کوئی میٹنگ موجود نہیں۔" : "No family meetings found."}</p>}
  </section>;
}
