import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { getSupabaseClient } from "./supabase";
import type { Language } from "./types";

type DailyKind = "quiz" | "poll";
type DailyItem = {
  id: string; kind: DailyKind; title: string; prompt: string; options: string[]; explanation: string | null;
  reference: string | null; startsAt: string; endsAt: string; createdAt: string; responseCount: number;
  counts: number[]; answered: boolean; answerIndex?: number | null; correctIndex?: number | null; correct?: boolean | null;
};
const TOKEN_KEY = "sajra-daily-participant-v1";
function participantToken() {
  try {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) { token = `${crypto.randomUUID()}${crypto.randomUUID()}`; localStorage.setItem(TOKEN_KEY, token); }
    return token;
  } catch { return `${crypto.randomUUID()}${crypto.randomUUID()}`; }
}
async function callDaily(action: string, payload: Record<string, unknown> = {}) {
  const client = getSupabaseClient();
  if (!client) throw new Error("Sajra Daily needs an online connection.");
  const { data, error } = await client.functions.invoke("sajra-family-features", { body: { action, participantToken: participantToken(), ...payload } });
  if (error) {
    const response = (error as { context?: Response }).context;
    const body = response?.json ? await response.json().catch(() => null) : null;
    throw new Error(body?.error ? String(body.error) : error.message);
  }
  if (!data || typeof data !== "object") throw new Error("Sajra Daily returned an unreadable response.");
  if (data.error) throw new Error(String(data.error));
  return data as Record<string, unknown>;
}
const localDateTime = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export function SajraDaily({ isStaff, language }: { isStaff: boolean; language: Language }) {
  const ur = language === "ur";
  const [items, setItems] = useState<DailyItem[]>([]);
  const [kind, setKind] = useState<DailyKind>("quiz");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [optionsText, setOptionsText] = useState("");
  const [correctIndex, setCorrectIndex] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [reference, setReference] = useState("");
  const now = new Date();
  const [endsAt, setEndsAt] = useState(() => { const end = new Date(now.getTime() + 24 * 60 * 60 * 1000); return localDateTime(end); });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [actionId, setActionId] = useState("");
  const [tick, setTick] = useState(Date.now());
  const labels = useMemo(() => ur ? {
    eyebrow: "روزانہ سرگرمی", title: "سجرا ڈیلی", intro: "خاندان کی تاریخ کے مختصر سوالات اور دلچسپ پول میں حصہ لیں۔", dailyQuiz: "آج کا سوال", poll: "خاندانی پول", quiz: "روزانہ کوئز", familyPoll: "خاندانی پول", titleLabel: "عنوان", question: "سوال", pollQuestion: "پول کا سوال", choices: "جواب کے اختیارات (ہر سطر میں ایک)", correct: "درست جواب", explanation: "مختصر وضاحت", reference: "حوالہ یا پس منظر (اختیاری)", closes: "جواب دینے کی آخری تاریخ", publish: "شائع کریں", publishing: "شائع ہو رہا ہے…", answered: "آپ کا جواب محفوظ ہو گیا۔", voted: "آپ کا ووٹ محفوظ ہو گیا۔", result: "نتائج", right: "درست جواب!", wrong: "اگلی بار بہتر ہوگا۔", expired: "مدت ختم", closesAt: "آخری وقت", delete: "حذف کریں", deleteConfirm: "اس روزانہ سرگرمی اور اس کے نتائج کو مستقل حذف کریں؟", noItems: "ابھی کوئی روزانہ سرگرمی دستیاب نہیں۔", submit: "جواب جمع کریں", pollSubmit: "ووٹ دیں", remaining: "باقی وقت", referenceLabel: "حوالہ", loadError: "روزانہ سرگرمی لوڈ نہیں ہو سکی۔", optionsError: "2 سے 5 اختیارات درج کریں۔", sourceHelp: "اسلامی معلومات والے سوالات کے لیے معتبر حوالہ ضرور درج کریں۔"
  } : {
    eyebrow: "DAILY FAMILY ACTIVITY", title: "Sajra Daily", intro: "Join a quick family-history question or share your opinion in a family poll.", dailyQuiz: "TODAY'S QUESTION", poll: "FAMILY POLL", quiz: "Daily quiz", familyPoll: "Family poll", titleLabel: "Short title", question: "Question", pollQuestion: "Poll question", choices: "Answer options (one per line)", correct: "Correct answer", explanation: "Short explanation", reference: "Source or context (optional)", closes: "Response deadline", publish: "Publish activity", publishing: "Publishing…", answered: "Your answer has been saved.", voted: "Your vote has been saved.", result: "Results", right: "Correct answer!", wrong: "Good try—learn something new today.", expired: "Closed", closesAt: "Closes", delete: "Delete", deleteConfirm: "Permanently delete this daily activity and its results?", noItems: "No daily activities are open right now. Check back soon.", submit: "Submit answer", pollSubmit: "Vote", remaining: "Time left", referenceLabel: "Reference", loadError: "Could not load Sajra Daily.", optionsError: "Enter 2 to 5 answer options.", sourceHelp: "Add a reliable reference when publishing Islamic knowledge questions."
  }, [ur]);
  const refresh = useCallback(async () => {
    const data = await callDaily("list_daily_activities");
    setItems(Array.isArray(data.activities) ? data.activities as DailyItem[] : []);
  }, []);
  useEffect(() => { void refresh().catch((reason) => setError(reason instanceof Error ? reason.message : labels.loadError)); }, [refresh, labels.loadError]);
  useEffect(() => { const interval = window.setInterval(() => setTick(Date.now()), 30_000); return () => window.clearInterval(interval); }, []);

  async function publish(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const choices = optionsText.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (choices.length < 2 || choices.length > 5) { setBusy(false); setError(labels.optionsError); return; }
    const end = new Date(endsAt);
    if (Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) { setBusy(false); setError("Choose a future response deadline."); return; }
    try {
      await callDaily("create_daily_activity", { kind, title, prompt, options: choices, correctIndex: kind === "quiz" ? correctIndex : null, explanation, reference, endsAt: end.toISOString() });
      setTitle(""); setPrompt(""); setOptionsText(""); setExplanation(""); setReference(""); setNotice("Activity published. Visitors can answer until the deadline.");
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not publish this activity."); }
    finally { setBusy(false); }
  }
  async function answer(item: DailyItem) {
    const answerIndex = answers[item.id];
    if (!Number.isInteger(answerIndex)) return;
    setBusy(true); setError(""); setNotice(""); setActionId(item.id);
    try {
      await callDaily("submit_daily_response", { activityId: item.id, answerIndex });
      await refresh(); setNotice(item.kind === "poll" ? labels.voted : labels.answered);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save your response."); }
    finally { setBusy(false); setActionId(""); }
  }
  async function remove(item: DailyItem) {
    if (!window.confirm(labels.deleteConfirm)) return;
    setBusy(true); setError(""); setActionId(`delete-${item.id}`);
    try { await callDaily("delete_daily_activity", { activityId: item.id }); await refresh(); setNotice("Daily activity deleted."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete this activity."); }
    finally { setBusy(false); setActionId(""); }
  }

  return <section className="section sajra-daily-page" dir={ur ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">{labels.eyebrow}</span><h2 className="section-title" style={{ marginTop: 12 }}>{labels.title}</h2><p className="section-subtitle">{labels.intro}</p></div></div>
    {error ? <p className="notice danger" role="alert">{error}</p> : null}{notice ? <p className="notice success" role="status">{notice}</p> : null}
    {isStaff ? <form className="feature-form sajra-daily-create" onSubmit={(event) => void publish(event)}>
      <h2>{ur ? "روزانہ سرگرمی شائع کریں" : "Create a daily activity"}</h2>
      <label>{ur ? "سرگرمی کی قسم" : "Activity type"}<select value={kind} onChange={(event) => setKind(event.target.value as DailyKind)}><option value="quiz">{labels.quiz}</option><option value="poll">{labels.familyPoll}</option></select></label>
      <label>{labels.titleLabel}<input required maxLength={90} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={ur ? "مثلاً آج کا خاندانی سوال" : "For example: Today's family question"} /></label>
      <label>{kind === "quiz" ? labels.question : labels.pollQuestion}<textarea required maxLength={500} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={ur ? "سوال لکھیں" : "Write a clear, short question"} /></label>
      <label>{labels.choices}<textarea required value={optionsText} onChange={(event) => setOptionsText(event.target.value)} placeholder={ur ? "پہلا جواب\nدوسرا جواب" : "First answer\nSecond answer\nThird answer"} /></label>
      {kind === "quiz" ? <>
      <label>{labels.correct}<select value={correctIndex} onChange={(event) => setCorrectIndex(Number(event.target.value))}>{optionsText.split(/\r?\n/).map((option) => option.trim()).filter(Boolean).map((option, index) => <option key={`${index}-${option}`} value={index}>{option}</option>)}</select></label>
        <label>{labels.explanation}<textarea maxLength={500} value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder={ur ? "جواب کی مختصر وضاحت" : "Explain the answer in one or two lines"} /></label>
        <p className="hint sajra-daily-source-help">{labels.sourceHelp}</p>
      </> : null}
      <label>{labels.reference}<input maxLength={240} value={reference} onChange={(event) => setReference(event.target.value)} placeholder={ur ? "مثلاً کتاب یا خاندانی ریکارڈ" : "For example: family archive or book title"} /></label>
      <label>{labels.closes}<input required type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label>
      <div className="feature-action-stack"><button className="btn" type="submit" disabled={busy}>{busy ? labels.publishing : labels.publish}</button></div>
    </form> : null}
    <div className="sajra-daily-list">
      {items.length ? items.map((item) => {
        const closed = Date.parse(item.endsAt) <= tick;
        const answered = item.answered || closed;
        const counts = item.counts ?? item.options.map(() => 0);
        const total = item.responseCount || counts.reduce((sum, count) => sum + count, 0);
        const deadline = new Date(item.endsAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" });
        return <article className="card sajra-daily-card" key={item.id}>
          <div className="sajra-daily-card-head"><div><span className="eyebrow">{item.kind === "quiz" ? labels.dailyQuiz : labels.poll}</span><h3>{item.title}</h3></div>{isStaff ? <button className="btn-ghost" type="button" disabled={busy} onClick={() => void remove(item)}>{actionId === `delete-${item.id}` ? "Deleting…" : labels.delete}</button> : null}</div>
          <p className="sajra-daily-prompt">{item.prompt}</p>
          <fieldset className="sajra-daily-options" disabled={answered || busy}><legend className="sr-only">{item.prompt}</legend>{item.options.map((option, index) => <label className={`sajra-daily-option${item.correctIndex === index && item.answered ? " is-correct" : ""}`} key={`${item.id}-${index}`}><input type="radio" name={`daily-${item.id}`} checked={answers[item.id] === index || item.answerIndex === index} onChange={() => setAnswers((current) => ({ ...current, [item.id]: index }))} /><span>{option}</span>{answered && item.kind === "poll" ? <strong>{total ? Math.round((counts[index] / total) * 100) : 0}%</strong> : null}</label>)}</fieldset>
          <div className="sajra-daily-meta"><span>{closed ? labels.expired : `${labels.closesAt}: ${deadline}`}</span>{item.reference ? <span>{labels.reference}: {item.reference}</span> : null}</div>
          {item.kind === "quiz" && item.answered ? <div className={`sajra-daily-feedback${item.correct ? " is-correct" : ""}`}><strong>{item.correct ? labels.right : labels.wrong}</strong>{item.explanation ? <p>{item.explanation}</p> : null}{item.reference ? <small>{labels.reference}: {item.reference}</small> : null}</div> : null}
          {item.kind === "poll" && answered ? <p className="sajra-daily-result">{labels.result}: {total} {ur ? "ووٹ" : total === 1 ? "vote" : "votes"}</p> : null}
          {!answered ? <button className="btn sajra-daily-submit" type="button" disabled={busy || !Number.isInteger(answers[item.id])} onClick={() => void answer(item)}>{busy && actionId === item.id ? "Saving…" : item.kind === "quiz" ? labels.submit : labels.pollSubmit}</button> : null}
        </article>;
      }) : <div className="empty">{labels.noItems}</div>}
    </div>
  </section>;
}

export function SajraDailyPreview({ language, onOpen }: { language: Language; onOpen: () => void }) {
  const [activity, setActivity] = useState<DailyItem | null>(null);
  useEffect(() => {
    let active = true;
    void callDaily("list_daily_activities").then((data) => {
      const list = Array.isArray(data.activities) ? data.activities as DailyItem[] : [];
      const current = list.find((item) => Date.parse(item.startsAt) <= Date.now() && Date.parse(item.endsAt) > Date.now());
      if (active) setActivity(current ?? null);
    }).catch(() => { if (active) setActivity(null); });
    return () => { active = false; };
  }, []);
  if (!activity) return null;
  const ur = language === "ur";
  return <section className="section sajra-daily-preview-section">
    <article className="card sajra-daily-preview">
      <div><span className="eyebrow">{ur ? "آج کا سجرا چیلنج" : "TODAY'S SAJRA CHALLENGE"}</span><h2>{activity.title}</h2><p>{activity.prompt}</p></div>
      <button className="btn" type="button" onClick={onOpen}>{ur ? "حصہ لیں" : "Take part"}</button>
    </article>
  </section>;
}
