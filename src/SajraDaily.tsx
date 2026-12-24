import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getSupabaseClient } from "./supabase";
import { FeatureModal } from "./Modal";
import type { Language } from "./types";

type DailyKind = "quiz" | "poll";
type DailyMemberIdentity = { memberId: number; memberToken: string };
type DailyParticipant = {
  id: string; participantType: "guest" | "sajra_member"; displayName: string; uniqueId: string | null;
  score: number; questionCount: number; completedAt: string;
};
type DailyItem = {
  id: string; kind: DailyKind; title: string; prompt: string; options: string[]; explanation: string | null;
  reference: string | null; startsAt: string; endsAt: string; createdAt: string; responseCount: number;
  counts: number[]; answered: boolean; answerIndex?: number | null; correctIndex?: number | null; correct?: boolean | null;
  questions?: Array<{ prompt: string; options: string[]; correctIndex?: number; batchDay?: number }>;
  myAnswers?: Array<{ questionIndex: number; answerIndex: number; correct: boolean; cycleNumber?: number }>;
  participants?: DailyParticipant[]; myParticipant?: DailyParticipant | null;
  dailyCycleNumber?: number; dailyBatchDay?: number; dailyQuestionIndices?: number[]; durationDays?: number | null; isFinal?: boolean;
};
const TOKEN_KEY = "sajra-daily-participant-v1";
const GUEST_NAME_KEY = "sajra-daily-guest-name-v1";
const DAILY_QUESTION_BATCH_SIZE = 5;
const DAILY_CACHE_TTL_MS = 5 * 60_000;
const dailyRequests = new Map<string, Promise<DailyItem[]>>();
let volatileParticipantToken = "";
function readGuestName() {
  try { return localStorage.getItem(GUEST_NAME_KEY) ?? ""; } catch { return ""; }
}
function indiaDayNumber(value: string | number) {
  const shifted = new Date(new Date(value).getTime() + 330 * 60 * 1000);
  return Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86400000);
}
function dailyBatchInfo(questionCount: number, startsAt: string, durationDays?: number | null, now = Date.now(), questionDays?: number[]) {
  const configuredDays = typeof durationDays === "number" && Number.isInteger(durationDays) && durationDays > 0 ? durationDays : null;
  const daysPerCycle = configuredDays ?? Math.max(1, Math.ceil(questionCount / DAILY_QUESTION_BATCH_SIZE));
  const daysSinceStart = Math.max(0, indiaDayNumber(now) - indiaDayNumber(startsAt));
  const dayInCycle = Math.min(daysSinceStart, daysPerCycle - 1);
  const cycleNumber = 0;
  const isFinal = daysSinceStart >= daysPerCycle;
  const scheduled = questionDays?.length === questionCount && questionDays.every((day) => Number.isInteger(day) && day >= 0 && day < daysPerCycle);
  const startIndex = configuredDays ? Math.floor(dayInCycle * questionCount / daysPerCycle) : dayInCycle * DAILY_QUESTION_BATCH_SIZE;
  const endIndex = configuredDays ? Math.floor((dayInCycle + 1) * questionCount / daysPerCycle) : Math.min(questionCount, startIndex + DAILY_QUESTION_BATCH_SIZE);
  const questionIndices = isFinal ? [] : scheduled ? questionDays.flatMap((day, index) => day === dayInCycle ? [index] : []) : Array.from({ length: Math.max(0, endIndex - startIndex) }, (_, index) => startIndex + index);
  return { cycleNumber, dayInCycle, questionIndices, isFinal };
}
function activityBatchInfo(activity: DailyItem, questionCount: number) {
  const fallback = dailyBatchInfo(questionCount, activity.startsAt, activity.durationDays, Date.now(), activity.questions?.map((question) => question.batchDay ?? -1));
  return {
    cycleNumber: activity.dailyCycleNumber ?? fallback.cycleNumber,
    dayInCycle: activity.dailyBatchDay ?? fallback.dayInCycle,
    questionIndices: activity.dailyQuestionIndices ?? fallback.questionIndices,
    isFinal: activity.isFinal ?? fallback.isFinal
  };
}
function participantToken() {
  try {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) { token = `${crypto.randomUUID()}${crypto.randomUUID()}`; localStorage.setItem(TOKEN_KEY, token); }
    return token;
  } catch {
    if (!volatileParticipantToken) volatileParticipantToken = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    return volatileParticipantToken;
  }
}
async function callDaily(action: string, payload: Record<string, unknown> = {}, member?: DailyMemberIdentity) {
  const client = getSupabaseClient();
  if (!client) throw new Error("Daily Challenge needs an online connection.");
  const { data, error } = await client.functions.invoke("sajra-family-features", { body: { action, participantToken: participantToken(), ...(member ? { memberId: member.memberId, memberToken: member.memberToken } : {}), ...payload } });
  if (error) {
    const response = (error as { context?: Response }).context;
    const body = response?.json ? await response.json().catch(() => null) : null;
    throw new Error(body?.error ? String(body.error) : error.message);
  }
  if (!data || typeof data !== "object") throw new Error("Daily Challenge returned an unreadable response.");
  if (data.error) throw new Error(String(data.error));
  return data as Record<string, unknown>;
}
function dailyCacheKey(member?: DailyMemberIdentity, isAdminEditor = false) {
  const identity = member ? `member-${member.memberId}` : `guest-${participantToken()}`;
  return `sajra-daily-cache-v1:${isAdminEditor ? "editor" : "public"}:${identity}`;
}
function readDailyCache(key: string): { activities: DailyItem[]; fetchedAt: number } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { activities?: unknown; fetchedAt?: unknown };
    if (!Array.isArray(parsed.activities) || typeof parsed.fetchedAt !== "number") return null;
    return { activities: parsed.activities as DailyItem[], fetchedAt: parsed.fetchedAt };
  } catch { return null; }
}
function writeDailyCache(key: string, activities: DailyItem[]) {
  try { localStorage.setItem(key, JSON.stringify({ activities, fetchedAt: Date.now() })); } catch { /* cache is best-effort */ }
}
async function loadDailyActivities(member?: DailyMemberIdentity, isAdminEditor = false, force = false) {
  const key = dailyCacheKey(member, isAdminEditor);
  const cached = readDailyCache(key);
  if (!force && cached && Date.now() - cached.fetchedAt < DAILY_CACHE_TTL_MS) return cached.activities;
  const inFlight = dailyRequests.get(key);
  if (inFlight) return inFlight;
  const request = callDaily("list_daily_activities", {}, member).then((data) => {
    const activities = Array.isArray(data.activities) ? data.activities as DailyItem[] : [];
    writeDailyCache(key, activities);
    return activities;
  }).catch((error) => {
    if (cached) return cached.activities;
    throw error;
  }).finally(() => dailyRequests.delete(key));
  dailyRequests.set(key, request);
  return request;
}
function currentDailyActivity(activities: DailyItem[]) {
  const current = activities.filter((item) => Date.parse(item.startsAt) <= Date.now() && Date.parse(item.endsAt) > Date.now());
  return current.find((item) => item.kind === "quiz") ?? current[0] ?? null;
}
const localDateTime = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export function SajraDaily({ isStaff, isAdminEditor = isStaff, language, member }: { isStaff: boolean; isAdminEditor?: boolean; language: Language; member?: DailyMemberIdentity }) {
  const ur = language === "ur";
  const [setupOpen, setSetupOpen] = useState(false);
  const cacheKey = dailyCacheKey(member, isAdminEditor);
  const [items, setItems] = useState<DailyItem[]>(() => readDailyCache(cacheKey)?.activities ?? []);
  useEffect(() => { setItems(readDailyCache(cacheKey)?.activities ?? []); }, [cacheKey]);
  const [kind, setKind] = useState<DailyKind>("quiz");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [quizQuestionLine, setQuizQuestionLine] = useState("");
  const [durationDays, setDurationDays] = useState("");
  const [optionsText, setOptionsText] = useState("");
  const now = new Date();
  const [endsAt, setEndsAt] = useState(() => { const end = new Date(now.getTime() + 24 * 60 * 60 * 1000); return localDateTime(end); });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [publishError, setPublishError] = useState("");
  const [publishNotice, setPublishNotice] = useState("");
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [actionId, setActionId] = useState("");
  const [tick, setTick] = useState(Date.now());
  const [editingQuestion, setEditingQuestion] = useState<{ activityId: string; index: number; prompt: string; optionsText: string; correctIndex: number } | null>(null);
  const [addingQuestions, setAddingQuestions] = useState<{ activityId: string; text: string } | null>(null);
  const quizLineCount = quizQuestionLine.split(/\r?\n/).filter((line) => line.trim()).length;
  const defaultDurationDays = Math.max(1, Math.ceil(quizLineCount / DAILY_QUESTION_BATCH_SIZE));
  const selectedDurationDays = Math.min(Number(durationDays) || defaultDurationDays, Math.max(1, quizLineCount));
  const labels = useMemo(() => ur ? {
    eyebrow: "روزانہ چیلنج", title: "روزانہ چیلنج", intro: "خاندان کی تاریخ کے مختصر سوالات اور دلچسپ پول میں حصہ لیں۔", poll: "خاندانی پول", quiz: "روزانہ کوئز", familyPoll: "خاندانی پول", titleLabel: "عنوان", question: "سوال", pollQuestion: "پول کا سوال", choices: "جواب کے اختیارات (ہر سطر میں ایک)", correct: "درست جواب", explanation: "مختصر وضاحت", reference: "حوالہ یا پس منظر (اختیاری)", closes: "جواب دینے کی آخری تاریخ", publish: "شائع کریں", publishing: "شائع ہو رہا ہے…", answered: "آپ کا جواب محفوظ ہو گیا۔", voted: "آپ کا ووٹ محفوظ ہو گیا۔", result: "نتائج", right: "درست جواب!", wrong: "اگلی بار بہتر ہوگا۔", expired: "مدت ختم", closesAt: "آخری وقت", delete: "حذف کریں", deleteConfirm: "اس روزانہ سرگرمی اور اس کے نتائج کو مستقل حذف کریں؟", noItems: "ابھی کوئی روزانہ سرگرمی دستیاب نہیں۔", submit: "جواب جمع کریں", pollSubmit: "ووٹ دیں", remaining: "باقی وقت", referenceLabel: "حوالہ", loadError: "روزانہ سرگرمی لوڈ نہیں ہو سکی۔", optionsError: "2 سے 5 اختیارات درج کریں۔", sourceHelp: "اسلامی معلومات والے سوالات کے لیے معتبر حوالہ ضرور درج کریں۔"
  } : {
    eyebrow: "روزانہ چیلنج", title: "روزانہ چیلنج", intro: "Join a quick family-history question or share your opinion in a family poll.", poll: "FAMILY POLL", quiz: "Daily quiz", familyPoll: "Family poll", titleLabel: "Short title", question: "Question", pollQuestion: "Poll question", choices: "Answer options (one per line)", correct: "Correct answer", explanation: "Short explanation", reference: "Source or context (optional)", closes: "Response deadline", publish: "Publish activity", publishing: "Publishing…", answered: "Your answer has been saved.", voted: "Your vote has been saved.", result: "Results", right: "Correct answer!", wrong: "Good try—learn something new today.", expired: "Closed", closesAt: "Closes", delete: "Delete", deleteConfirm: "Permanently delete this daily activity and its results?", noItems: "No daily activities are open right now. Check back soon.", submit: "Submit answer", pollSubmit: "Vote", remaining: "Time left", referenceLabel: "Reference", loadError: "Could not load Daily Challenge.", optionsError: "Enter 2 to 5 answer options.", sourceHelp: "Add a reliable reference when publishing Islamic knowledge questions."
  }, [ur]);
  const refresh = useCallback(async (force = true) => {
    const activities = await loadDailyActivities(member, isAdminEditor, force);
    setItems(activities);
  }, [member?.memberId, member?.memberToken, isAdminEditor]);
  useEffect(() => { void refresh(false).catch((reason) => setError(reason instanceof Error ? reason.message : labels.loadError)); }, [refresh, labels.loadError]);
  useEffect(() => {
    const clock = window.setInterval(() => setTick(Date.now()), 30_000);
    const refreshIfStale = () => { if (document.visibilityState === "visible") void refresh(false).catch(() => {}); };
    const interval = window.setInterval(refreshIfStale, DAILY_CACHE_TTL_MS);
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => { window.clearInterval(clock); window.clearInterval(interval); window.removeEventListener("focus", refreshIfStale); document.removeEventListener("visibilitychange", refreshIfStale); };
  }, [refresh]);

  async function publish(event: FormEvent) {
    event.preventDefault(); setBusy(true); setPublishError(""); setPublishNotice("");
    if (challengeLocked) { setBusy(false); setPublishError("Finish the current Daily Challenge and wait for its final results before adding another activity."); return; }
    let activityPrompt = prompt.trim();
    let choices = optionsText.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    let activityCorrectIndex: number | null = null;
    let quizQuestions: Array<{ prompt: string; options: string[]; correctIndex: number }> = [];
    if (kind === "quiz") {
      const lines = quizQuestionLine.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (!lines.length || lines.length > 50) { setBusy(false); setPublishError("Enter 1 to 50 questions, one question per line."); return; }
      for (const line of lines) {
        const parts = line.split("|").map((value) => value.trim());
        const correctNumber = Number(parts[parts.length - 1]);
        const questionPrompt = parts[0] ?? "";
        const questionOptions = parts.slice(1, -1);
        if (!questionPrompt || questionOptions.length < 2 || questionOptions.length > 5 || !Number.isInteger(correctNumber) || correctNumber < 1 || correctNumber > questionOptions.length || questionOptions.some((choice) => !choice)) {
          setBusy(false); setPublishError("Each line: Question | Option 1 | Option 2 | Correct # (use the correct option number)."); return;
        }
        quizQuestions.push({ prompt: questionPrompt, options: questionOptions, correctIndex: correctNumber - 1 });
      }
      activityPrompt = quizQuestions[0].prompt; choices = quizQuestions[0].options; activityCorrectIndex = quizQuestions[0].correctIndex;
    } else if (choices.length < 2 || choices.length > 5) { setBusy(false); setPublishError(labels.optionsError); return; }
    if (kind === "quiz" && (!Number.isInteger(selectedDurationDays) || selectedDurationDays < 1 || selectedDurationDays > quizQuestions.length)) { setBusy(false); setPublishError("Choose a duration from 1 day up to the number of questions."); return; }
    const end = kind === "quiz" ? new Date(Date.now() + 24 * 60 * 60 * 1000) : new Date(endsAt);
    if (Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) { setBusy(false); setPublishError("Choose a future response deadline."); return; }
    try {
      await callDaily("create_daily_activity", { kind, title, prompt: activityPrompt, options: choices, correctIndex: activityCorrectIndex, questions: quizQuestions, durationDays: kind === "quiz" && durationDays ? selectedDurationDays : null, explanation: "", reference: "", endsAt: end.toISOString() }, member);
      setTitle(""); setPrompt(""); setQuizQuestionLine(""); setOptionsText(""); setDurationDays(""); setPublishNotice(kind === "quiz" ? "Quiz published. Visitors will get questions each day for the selected duration." : "Activity published. Visitors can answer until the deadline.");
      await refresh();
    } catch (reason) { setPublishError(reason instanceof Error ? reason.message : "Could not publish this activity."); }
    finally { setBusy(false); }
  }
  async function answer(item: DailyItem) {
    const answerIndex = answers[item.id];
    if (!Number.isInteger(answerIndex)) return;
    setBusy(true); setError(""); setNotice(""); setActionId(item.id);
    try {
      await callDaily("submit_daily_response", { activityId: item.id, answerIndex }, member);
      await refresh(); setNotice(item.kind === "poll" ? labels.voted : labels.answered);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save your response."); }
    finally { setBusy(false); setActionId(""); }
  }
  async function remove(item: DailyItem) {
    if (!window.confirm(labels.deleteConfirm)) return;
    setBusy(true); setError(""); setActionId(`delete-${item.id}`);
    try { await callDaily("delete_daily_activity", { activityId: item.id }, member); await refresh(); setNotice("Daily activity deleted."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete this activity."); }
    finally { setBusy(false); setActionId(""); }
  }

  function editQuestion(item: DailyItem, index: number) {
    const question = item.questions?.[index];
    if (!question) return;
    setEditingQuestion({ activityId: item.id, index, prompt: question.prompt, optionsText: question.options.join("\n"), correctIndex: (question.correctIndex ?? 0) + 1 });
  }
  async function saveQuestion(item: DailyItem) {
    if (!editingQuestion || editingQuestion.activityId !== item.id) return;
    const options = editingQuestion.optionsText.split(/\r?\n/).map((option) => option.trim()).filter(Boolean);
    setBusy(true); setError(""); setActionId(`question-edit-${item.id}-${editingQuestion.index}`);
    try {
      await callDaily("update_daily_question", { activityId: item.id, questionIndex: editingQuestion.index, prompt: editingQuestion.prompt, options, correctIndex: editingQuestion.correctIndex - 1 }, member);
      setEditingQuestion(null); await refresh(); setNotice("Question updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update this question."); }
    finally { setBusy(false); setActionId(""); }
  }
  async function deleteQuestion(item: DailyItem, index: number) {
    if (!window.confirm(`Delete question ${index + 1}?`)) return;
    setBusy(true); setError(""); setActionId(`question-delete-${item.id}-${index}`);
    try { await callDaily("delete_daily_question", { activityId: item.id, questionIndex: index }, member); await refresh(); setNotice("Question deleted."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete this question."); }
    finally { setBusy(false); setActionId(""); }
  }

  async function appendQuestions(item: DailyItem) {
    if (!addingQuestions || addingQuestions.activityId !== item.id) return;
    const lines = addingQuestions.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const currentCount = item.questions?.length ?? 1;
    if (!lines.length) { setError("Add at least one question."); return; }
    if (currentCount + lines.length > 50) { setError(`This challenge can contain up to 50 questions. You can add ${Math.max(0, 50 - currentCount)} more.`); return; }
    const questions: Array<{ prompt: string; options: string[]; correctIndex: number }> = [];
    for (const line of lines) {
      const parts = line.split("|").map((value) => value.trim());
      const correctNumber = Number(parts[parts.length - 1]);
      const questionPrompt = parts[0] ?? "";
      const options = parts.slice(1, -1);
      if (!questionPrompt || options.length < 2 || options.length > 5 || !Number.isInteger(correctNumber) || correctNumber < 1 || correctNumber > options.length || options.some((option) => !option)) {
        setError("Each line: Question | Option 1 | Option 2 | Correct # (use the correct option number)."); return;
      }
      questions.push({ prompt: questionPrompt, options, correctIndex: correctNumber - 1 });
    }
    setBusy(true); setError(""); setNotice(""); setActionId(`question-add-${item.id}`);
    try {
      await callDaily("append_daily_questions", { activityId: item.id, questions }, member);
      setAddingQuestions(null); await refresh(); setNotice(`${questions.length} question${questions.length === 1 ? "" : "s"} added to the Daily Challenge.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not add these questions."); }
    finally { setBusy(false); setActionId(""); }
  }

  async function removeParticipant(item: DailyItem, participant: DailyParticipant) {
    if (!window.confirm(`Remove ${participant.displayName} from the Daily Challenge public list and clear their answers?`)) return;
    setBusy(true); setError(""); setActionId(`participant-${participant.id}`);
    try {
      await callDaily("delete_daily_participant", { participantId: participant.id }, member);
      await refresh(); setNotice("Participant removed.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not remove this participant."); }
    finally { setBusy(false); setActionId(""); }
  }

  const quizItems = items.filter((item) => item.kind === "quiz");
  const pollItems = items.filter((item) => item.kind === "poll");
  const latestQuiz = [...quizItems].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0];
  const challengeLocked = Boolean(isStaff && latestQuiz && !activityBatchInfo(latestQuiz, latestQuiz.questions?.length ?? 1).isFinal);

  return <section className={`section family-feature-page sajra-daily-page${isAdminEditor ? " is-admin-editor" : ""}`} dir={ur ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">{ur ? "روزانہ چیلنج" : "DAILY CHALLENGE"}</span><h2 className="section-title" style={{ marginTop: 12 }}>{ur ? "روزانہ چیلنج" : "Daily Challenge"}</h2>{!isAdminEditor ? <p className="section-subtitle">{labels.intro}</p> : null}</div></div>
    {challengeLocked?<p className="hint sajra-daily-lock-note">Finish the current Daily Challenge and wait for its final results before adding another activity.</p>:null}
    {isStaff ? <div className="sajra-daily-add-actions"><button className="btn" type="button" disabled={challengeLocked} title={challengeLocked ? "Complete all questions and publish final results before adding a new activity." : undefined} onClick={() => { setSetupOpen(true); setPublishError(""); setPublishNotice(""); }}>{ur ? "سرگرمی شامل کریں" : "Add Activity"}</button></div> : null}
    {error ? <p className="notice danger" role="alert">{error}</p> : null}{notice ? <p className="notice success" role="status">{notice}</p> : null}
    {isStaff && setupOpen ? <FeatureModal title={ur ? "روزانہ سرگرمی بنائیں" : "Create a daily activity"} onClose={() => setSetupOpen(false)}><form className="notice feature-form quiz-setup-form sajra-daily-create" onSubmit={(event) => void publish(event)}>
      <strong className="feature-form-title">{ur ? "روزانہ سرگرمی شائع کریں" : "Create a daily activity"}</strong>
      <div className="form-grid feature-form-grid">
        <label className="span-12"><span className="sr-only">Activity type</span><select className="field" value={kind} onChange={(event) => setKind(event.target.value as DailyKind)}><option value="quiz">{labels.quiz}</option><option value="poll">{labels.familyPoll}</option></select></label>
        <label className="span-12"><span className="sr-only">{labels.titleLabel}</span><input className="field" required maxLength={90} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="For example: Today's family question" /></label>
        {kind === "quiz" ? <>
          <label className="span-12"><span className="sr-only">Question, options and correct answer</span><textarea className="field textarea" required rows={5} maxLength={60000} value={quizQuestionLine} onChange={(event) => setQuizQuestionLine(event.target.value)} placeholder={"Question 1 | Option 1 | Option 2 | Option 3 | Correct #\nQuestion 2 | Option 1 | Option 2 | Option 3 | Correct #\nQuestion 3 | Option 1 | Option 2 | Option 3 | Correct #"} /></label>
          <label className="span-12 sajra-daily-duration-field">{ur ? "چیلنج کتنے دن چلے؟" : "Challenge duration (days)"}<input className="field" type="number" min={1} max={Math.max(1, quizLineCount)} step={1} required value={selectedDurationDays} onChange={(event) => setDurationDays(event.target.value)} disabled={!quizLineCount} /><small>{ur ? `سوال منتخب دنوں میں تقسیم ہوں گے۔ پہلے سے طے شدہ مدت ${defaultDurationDays} دن ہے۔` : `Questions are split as evenly as possible. Default: ${defaultDurationDays} day${defaultDurationDays === 1 ? "" : "s"} (five questions per day).`}</small></label>
        </> : <>
          <label className="span-12"><span className="sr-only">{labels.pollQuestion}</span><textarea className="field textarea" required maxLength={500} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Briefly describe today's poll question" /></label>
          <label className="span-12"><span className="sr-only">{labels.choices}</span><textarea className="field textarea" required rows={4} value={optionsText} onChange={(event) => setOptionsText(event.target.value)} placeholder={"First answer\nSecond answer\nThird answer"} /></label>
        </>}
        {kind === "poll" ? <label className="span-12">{labels.closes}<input className="field" required type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label> : <p className="sajra-daily-cycle-note">Questions are split as evenly as possible across {selectedDurationDays} day{selectedDurationDays === 1 ? "" : "s"}. Final results appear after the full question set is complete.</p>}
      </div>
      <div className="actions-row"><button className="btn" type="submit" disabled={busy}>{busy ? labels.publishing : labels.publish}</button></div>
      {publishError ? <p className="notice danger" role="alert">{publishError}</p> : null}
      {publishNotice ? <p className="notice success" role="status">{publishNotice}</p> : null}
    </form></FeatureModal> : null}
    {quizItems.map((item) => {
      const questions = item.questions?.length ? item.questions : [{ prompt: item.prompt, options: item.options }];
      const batch = activityBatchInfo(item, questions.length);
      const savedToday = (item.myAnswers ?? []).filter((entry) => (entry.cycleNumber ?? 0) === batch.cycleNumber && batch.questionIndices.includes(entry.questionIndex));
      const completedToday = batch.questionIndices.length > 0 && batch.questionIndices.every((questionIndex) => savedToday.some((entry) => entry.questionIndex === questionIndex));
      return <article className="card sajra-daily-card" key={`leaderboard-${item.id}`}>
        {isStaff ? <div className="sajra-daily-card-head"><div><h3>{item.title}</h3></div><button className="btn-ghost danger" type="button" disabled={busy} onClick={() => void remove(item)}>{actionId === `delete-${item.id}` ? "Deleting..." : labels.delete}</button></div> : null}
        {!isAdminEditor && completedToday ? <DailyQuizRunner key={`completion-${item.id}-${batch.cycleNumber}-${batch.dayInCycle}`} activity={item} language={language} member={member} celebrateCompleted onParticipantSaved={() => void refresh()} /> : null}
        <DailyParticipantList participants={item.participants ?? []} isStaff={isStaff} busyId={actionId.startsWith("participant-") ? actionId.slice("participant-".length) : ""} onDelete={(participant) => void removeParticipant(item, participant)} />
        {item.isFinal?<DailyFinalWinners participants={item.participants??[]} questionCount={questions.length}/>:null}
        {isStaff?<section className="sajra-daily-question-list"><h4>Questions ({questions.length})</h4><ol>{questions.map((question,index)=><li key={`${item.id}-question-${index}`}>
          <div className="sajra-daily-question-copy"><strong>Question {index+1}</strong><p>{question.prompt}</p><small>{question.options.map((option,optionIndex)=>`${optionIndex+1}. ${option}${question.correctIndex===optionIndex?" ✓":""}`).join(" · ")}</small></div>
          <div className="sajra-daily-question-actions"><button type="button" className="icon-btn" aria-label={`Edit question ${index+1}`} title="Edit question" disabled={busy||Boolean(item.isFinal)} onClick={()=>editQuestion(item,index)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"/></svg></button><button type="button" className="icon-btn danger" aria-label={`Delete question ${index+1}`} title="Delete question" disabled={busy||Boolean(item.isFinal)} onClick={()=>void deleteQuestion(item,index)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button></div>
          {editingQuestion?.activityId===item.id&&editingQuestion.index===index?<form className="sajra-daily-question-edit" onSubmit={event=>{event.preventDefault();void saveQuestion(item);}}><input className="field" required maxLength={500} value={editingQuestion.prompt} onChange={event=>setEditingQuestion(current=>current?{...current,prompt:event.target.value}:current)} placeholder="Question"/><textarea className="field textarea" required rows={4} value={editingQuestion.optionsText} onChange={event=>setEditingQuestion(current=>current?{...current,optionsText:event.target.value}:current)} placeholder="One answer option per line"/><label>Correct option number<input className="field" type="number" min={1} max={5} required value={editingQuestion.correctIndex} onChange={event=>setEditingQuestion(current=>current?{...current,correctIndex:Number(event.target.value)}:current)}/></label><div className="actions-row"><button className="btn" type="submit" disabled={busy||actionId===`question-edit-${item.id}-${index}`}>{busy?"Saving...":"Save question"}</button><button className="btn-ghost" type="button" onClick={()=>setEditingQuestion(null)}>Cancel</button></div></form>:null}
        </li>)}</ol>{!item.isFinal&&questions.length<50?<div className="sajra-daily-append"><button type="button" className="btn-ghost sajra-daily-append-trigger" disabled={busy} onClick={()=>setAddingQuestions(current=>current?.activityId===item.id?null:{activityId:item.id,text:""})}><span aria-hidden="true">+</span> Add questions</button>{addingQuestions?.activityId===item.id?<form className="sajra-daily-append-form" onSubmit={event=>{event.preventDefault();void appendQuestions(item);}}><label className="sr-only" htmlFor={`daily-add-questions-${item.id}`}>Additional questions</label><textarea id={`daily-add-questions-${item.id}`} className="field textarea" rows={4} maxLength={60000} value={addingQuestions.text} onChange={event=>setAddingQuestions(current=>current?.activityId===item.id?{...current,text:event.target.value}:current)} placeholder={"Question | Option 1 | Option 2 | Option 3 | Correct #\nAdd one question per line"}/><small>These questions will be scheduled across the remaining challenge days. Maximum 50 questions total.</small><div className="actions-row"><button className="btn" type="submit" disabled={busy}>{actionId===`question-add-${item.id}`?"Adding...":"Add questions"}</button><button className="btn-ghost" type="button" disabled={busy} onClick={()=>setAddingQuestions(null)}>Cancel</button></div></form>:null}</div>:null}</section>:null}
      </article>;
    })}
    <div className="sajra-daily-list">
      {!isAdminEditor && pollItems.length ? pollItems.map((item) => {
        const closed = Date.parse(item.endsAt) <= tick;
        const answered = item.answered || closed;
        const counts = item.counts ?? item.options.map(() => 0);
        const total = item.responseCount || counts.reduce((sum, count) => sum + count, 0);
        const deadline = new Date(item.endsAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" });
        return <article className="card sajra-daily-card" key={item.id}>
          <div className="sajra-daily-card-head"><div><span className="eyebrow">{labels.poll}</span><h3>{item.title}</h3></div>{isStaff ? <button className="btn-ghost danger" type="button" disabled={busy} onClick={() => void remove(item)}>{actionId === `delete-${item.id}` ? "Deleting..." : labels.delete}</button> : null}</div>
          <p className="sajra-daily-prompt">{item.prompt}</p>
          <fieldset className="sajra-daily-options" disabled={answered || busy}><legend className="sr-only">{item.prompt}</legend>{item.options.map((option, index) => <label className="sajra-daily-option" key={`${item.id}-${index}`}><input type="radio" name={`daily-${item.id}`} checked={answers[item.id] === index || item.answerIndex === index} onChange={() => setAnswers((current) => ({ ...current, [item.id]: index }))} /><span>{option}</span>{answered ? <strong>{total ? Math.round((counts[index] / total) * 100) : 0}%</strong> : null}</label>)}</fieldset>
          <div className="sajra-daily-meta"><span>{closed ? labels.expired : `${labels.closesAt}: ${deadline}`}</span></div>
          {answered ? <p className="sajra-daily-result">{labels.result}: {total} votes</p> : <button className="btn sajra-daily-submit" type="button" disabled={busy || !Number.isInteger(answers[item.id])} onClick={() => void answer(item)}>{busy && actionId === item.id ? "Saving..." : labels.pollSubmit}</button>}
        </article>;
      }) : !quizItems.length ? <div className="empty">{labels.noItems}</div> : null}
    </div>
  </section>;
}
function DailyQuizRunner({ activity, language, isClosed = false, member, onCompleted, onParticipantSaved, celebrateCompleted = false }: { activity: DailyItem; language: Language; isClosed?: boolean; member?: DailyMemberIdentity; onCompleted?: () => void; onParticipantSaved?: () => void; celebrateCompleted?: boolean }) {
  const ur = language === "ur";
  const allQuestions = activity.questions?.length ? activity.questions : [{ prompt: activity.prompt, options: activity.options }];
  const batch = activityBatchInfo(activity, allQuestions.length);
  const questions = batch.questionIndices.map((questionIndex) => allQuestions[questionIndex]);
  const saved = (activity.myAnswers ?? []).filter((entry) => (entry.cycleNumber ?? 0) === batch.cycleNumber && batch.questionIndices.includes(entry.questionIndex));
  const firstUnanswered = batch.questionIndices.findIndex((questionIndex) => !saved.some((entry) => entry.questionIndex === questionIndex));
  const initialIndex = firstUnanswered < 0 ? questions.length : firstUnanswered;
  const [index, setIndex] = useState(initialIndex);
  const showCelebration = initialIndex < questions.length || celebrateCompleted || initialIndex >= questions.length && !activity.myParticipant;
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(() => saved.filter((entry) => entry.correct).length);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ correct: boolean } | { error: string } | null>(null);
  const [participantName, setParticipantName] = useState(activity.myParticipant?.displayName ?? readGuestName());
  const [participantSaved, setParticipantSaved] = useState(() => Boolean(activity.myParticipant));
  const [participantBusy, setParticipantBusy] = useState(false);
  const [participantError, setParticipantError] = useState("");
  const participantLock = useRef(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (activity.myParticipant) {
      setParticipantName(activity.myParticipant.displayName);
      setParticipantSaved(true);
    }
  }, [activity.myParticipant?.id, activity.myParticipant?.displayName]);
  useEffect(() => {
    if (index < questions.length || !participantSaved || !onCompleted) return;
    onCompleted();
  }, [index, questions.length, participantSaved, onCompleted]);

  async function saveParticipant(name = participantName) {
    if (participantLock.current || participantSaved) return;
    const savedName = activity.myParticipant?.displayName ?? name.trim();
    if (!member && !savedName) { setParticipantError("Enter your name to add your result to the public list."); return; }
    participantLock.current = true; setParticipantBusy(true); setParticipantError("");
    try {
      await callDaily("complete_daily_quiz", { activityId: activity.id, cycleNumber: batch.cycleNumber, participantName: member ? undefined : savedName }, member);
      if (!member && savedName) { try { localStorage.setItem(GUEST_NAME_KEY, savedName); } catch { /* Name can be entered again if storage is unavailable. */ } }
      setParticipantSaved(true); onParticipantSaved?.();
    } catch (reason) { setParticipantError(reason instanceof Error ? reason.message : "Could not add your result to the public list."); }
    finally { participantLock.current = false; setParticipantBusy(false); }
  }
  useEffect(() => {
    if (index >= questions.length && !participantSaved && (member || activity.myParticipant)) void saveParticipant(activity.myParticipant?.displayName ?? "");
  }, [index, questions.length, participantSaved, member?.memberId, member?.memberToken, activity.id, activity.myParticipant?.id, activity.myParticipant?.displayName, batch.cycleNumber]);

  async function choose(answerIndex: number) {
    if (busy || feedback || !questions[index] || isClosed) return;
    setBusy(true); setSelected(answerIndex);
    try {
      const result = await callDaily("submit_daily_question_response", { activityId: activity.id, questionIndex: batch.questionIndices[index], cycleNumber: batch.cycleNumber, answerIndex }, member);
      const correct = result.correct === true;
      setFeedback({ correct });
      if (correct) setScore((current) => current + 1);
      timer.current = window.setTimeout(() => { setFeedback(null); setSelected(null); setBusy(false); setIndex((current) => current + 1); }, 1450);
    } catch (reason) {
      setFeedback({ error: reason instanceof Error ? reason.message : "Could not save your answer." });
      timer.current = window.setTimeout(() => { setFeedback(null); setSelected(null); setBusy(false); }, 1800);
    }
  }

  const achievement = !celebrateCompleted && questions.length === 5
    ? score === 5 ? "Divine" : score === 4 ? "Excellent" : score === 3 ? "Superb" : score === 2 ? "Good" : score === 1 ? "Poor" : "Try Again"
    : null;
  const displayedScore = celebrateCompleted ? activity.myParticipant?.score ?? score : score;
  const displayedQuestionCount = celebrateCompleted ? activity.myParticipant?.questionCount ?? questions.length : questions.length;
  const rankedParticipants = [...(activity.participants ?? [])].sort((left, right) => right.score - left.score || left.displayName.localeCompare(right.displayName));
  const participantRank = activity.myParticipant ? 1 + rankedParticipants.filter((participant) => participant.score > activity.myParticipant!.score).length : 0;
  const completionDetail = celebrateCompleted
    ? participantRank > 0 ? `Position: ${participantRank}` : member ? "Your position is loading..." : participantName.trim() ? "Submit your name to see your position." : "Enter your name to see your position."
    : achievement ?? (ur ? "\u0622\u067e \u0646\u06d2 \u0622\u062c \u06a9\u0627 \u0633\u062c\u0631\u0627 \u0686\u06cc\u0644\u0646\u062c \u0645\u06a9\u0645\u0644 \u06a9\u0631 \u0644\u06cc\u0627\u06d4" : "You completed today's Sajra challenge.");
  if (index >= questions.length && !showCelebration && !celebrateCompleted) return null;
  if (index >= questions.length) return <div className={`sajra-daily-quiz-complete${showCelebration ? "" : " is-returned"}`} dir={ur ? "rtl" : "ltr"}>
    {showCelebration ? <>
      <span className="sajra-daily-celebration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /></span>
      <span className="sajra-daily-celebration-medal" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="M15 7h18v10a9 9 0 0 1-18 0V7Z" stroke="currentColor" strokeWidth="2.5"/><path d="M15 11H8v4a9 9 0 0 0 8 9M33 11h7v4a9 9 0 0 1-8 9M24 26v8m-7 7h14l-2-7h-10l-2 7Z" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/><path d="m24 10 1.5 3 3.5.5-2.5 2.5.6 3.5-3.1-1.7-3.1 1.7.6-3.5-2.5-2.5 3.5-.5L24 10Z" fill="currentColor"/></svg></span>
      <div className="sajra-daily-congratulations"><strong>{celebrateCompleted ? activity.myParticipant?.displayName || participantName || (ur ? "\u0622\u067e \u06a9\u0627 \u0646\u062a\u06cc\u062c\u06c1" : "Your result") : achievement ?? (ur ? "\u0645\u0628\u0627\u0631\u06a9 \u06c1\u0648!" : "Congratulations!")}</strong>{celebrateCompleted ? <p>{completionDetail}</p> : null}</div>
    </> : null}
    <span className="sajra-daily-score-badge">{ur ? `${celebrateCompleted ? "\u0645\u062c\u0645\u0648\u0639\u06cc \u0627\u0633\u06a9\u0648\u0631" : "\u0627\u0633\u06a9\u0648\u0631"}: ${displayedScore} / ${displayedQuestionCount}` : `${celebrateCompleted ? "Your total score" : "Your score"}: ${displayedScore} / ${displayedQuestionCount}`}</span>
    {participantSaved ? null : member ? <div className="sajra-daily-participant-entry"><p>{participantBusy ? "Adding your Sajra profile to the public list..." : "Your Sajra profile will appear in the public participants list."}</p>{participantError ? <p className="notice danger" role="alert">{participantError}</p> : null}{participantError ? <button className="btn" type="button" disabled={participantBusy} onClick={() => void saveParticipant("")}>{participantBusy ? "Submitting..." : "Try again"}</button> : null}</div> : <form className="sajra-daily-participant-entry" onSubmit={(event) => { event.preventDefault(); void saveParticipant(); }}>
      <label className="sr-only" htmlFor={`sajra-daily-name-${activity.id}`}>Your name</label>
      <input id={`sajra-daily-name-${activity.id}`} className="field" required maxLength={80} value={participantName} onChange={(event) => setParticipantName(event.target.value)} placeholder="Enter your name" disabled={Boolean(activity.myParticipant) || participantBusy} />
      {participantError ? <p className="notice danger" role="alert">{participantError}</p> : null}
      <button className="btn" type="submit" disabled={participantBusy || !participantName.trim()}>{participantBusy ? "Submitting..." : "Submit name"}</button>
    </form>}
  </div>;
  if (isClosed) return <p className="sajra-daily-result">{ur ? "Quiz is closed." : "This quiz is closed."}</p>;
  const question = questions[index];
  return <div className="sajra-daily-runner" aria-live="polite">
    <div className="sajra-daily-progress-head"><span>{ur ? `Question ${index + 1} / ${questions.length}` : `Question ${index + 1} of ${questions.length}`}</span><strong>{score} / {questions.length}</strong></div>
    <div className="sajra-daily-progress"><span style={{ width: `${((index + 1) / questions.length) * 100}%` }} /></div>
    <div className="sajra-daily-question-step" key={`${activity.id}-${index}`}>
      <h4>{question.prompt}</h4>
      <div className="sajra-daily-options">{question.options.map((option, choiceIndex) => {
        const isResult = feedback && !("error" in feedback) && selected === choiceIndex;
        const resultClass = isResult ? (feedback.correct ? " is-correct" : " is-wrong") : "";
        return <button className={`sajra-daily-option sajra-daily-answer${selected === choiceIndex && !isResult ? " is-selected" : ""}${resultClass}`} key={`${index}-${choiceIndex}`} type="button" disabled={busy} onClick={() => void choose(choiceIndex)}><span className="sajra-daily-answer-mark" aria-hidden="true">{isResult ? (feedback.correct ? "\u2713" : "\u2717") : selected === choiceIndex ? "\u2713" : ""}</span><span>{option}</span>{isResult ? <strong className="sajra-daily-answer-result" role="status">{feedback.correct ? "Correct" : "Wrong"}</strong> : null}</button>;
      })}</div>
      {feedback && "error" in feedback ? <p className="sajra-daily-feedback is-error" role="alert">{feedback.error}</p> : null}
    </div>
  </div>;
}

function DailyParticipantList({ participants, isStaff, busyId, onDelete }: { participants: DailyParticipant[]; isStaff: boolean; busyId: string; onDelete: (participant: DailyParticipant) => void }) {
  const rankedParticipants = [...participants].sort((left, right) => right.score - left.score || left.displayName.localeCompare(right.displayName));
  return <section className="sajra-daily-participants" aria-labelledby="sajra-daily-participants-title">
    <div className="sajra-daily-participants-head"><h4 id="sajra-daily-participants-title">Leaderboard</h4><span>{participants.length}</span></div>
    {rankedParticipants.length ? <ol>{rankedParticipants.map((participant) => {
      const currentRank = 1 + rankedParticipants.filter((entry) => entry.score > participant.score).length;
      const medal = currentRank === 1 ? "🥇" : currentRank === 2 ? "🥈" : currentRank === 3 ? "🥉" : null;
      const rankLabel = currentRank === 1 ? "1st place, Gold" : currentRank === 2 ? "2nd place, Silver" : currentRank === 3 ? "3rd place, Bronze" : `Position ${currentRank}`;
      return <li className={currentRank <= 3 ? `is-top-rank is-rank-${currentRank}` : undefined} key={participant.id}>
      <span className={`sajra-daily-participant-rank${medal ? " has-medal" : ""}`} aria-label={rankLabel}><strong>{currentRank}.</strong>{medal ? <span aria-hidden="true">{medal}</span> : null}</span>
      <div className="sajra-daily-participant-info"><strong>{participant.displayName}</strong>{participant.uniqueId ? <span className="sajra-daily-member-id">Sajra ID: {participant.uniqueId}</span> : <span className="sajra-daily-guest-tag">Guest</span>}<small>Score: {participant.score} / {participant.questionCount}</small></div>
      {isStaff ? <button className="btn-ghost danger sajra-daily-participant-delete" type="button" disabled={busyId === participant.id} onClick={() => onDelete(participant)}>{busyId === participant.id ? "Deleting..." : "Delete"}</button> : null}
    </li>;
    })}</ol> : <p className="sajra-daily-participants-empty">No completed entries yet.</p>}
  </section>;
}

function DailyFinalWinners({ participants, questionCount }: { participants: DailyParticipant[]; questionCount: number }) {
  const ranked = [...participants].sort((left, right) => right.score - left.score || right.questionCount - left.questionCount || left.displayName.localeCompare(right.displayName));
  const winningScore = ranked[0]?.score;
  const winners = winningScore === undefined ? [] : ranked.filter((participant) => participant.score === winningScore);
  return <section className="sajra-daily-final-winners" aria-labelledby="sajra-daily-final-title"><h4 id="sajra-daily-final-title">Final winners</h4>{winners.length ? <ol>{winners.map((winner) => <li key={winner.id}><strong>{winner.displayName}</strong>{winner.uniqueId ? <span>Sajra ID: {winner.uniqueId}</span> : <span>Guest</span>}<b>Score: {winner.score} / {questionCount}</b></li>)}</ol> : <p>No participant results were recorded for this challenge.</p>}</section>;
}

export function SajraDailyPreview({ language, onOpen, member, isStaff = false }: { language: Language; onOpen: () => void; member?: DailyMemberIdentity; isStaff?: boolean }) {
  const [activity, setActivity] = useState<DailyItem | null>(() => currentDailyActivity(readDailyCache(dailyCacheKey(member, false))?.activities ?? []));
  const [dismissedKey, setDismissedKey] = useState(() => { try { return localStorage.getItem("sajra-daily-dismissed-challenge-v1") ?? ""; } catch { return ""; } });
  useEffect(() => {
    if (isStaff) return;
    let active = true;
    const load = () => { if (document.visibilityState !== "visible") return; void loadDailyActivities(member, false, false).then((list) => {
      if (active) setActivity(currentDailyActivity(list));
    }).catch(() => {}); };
    void load();
    const poll = window.setInterval(load, DAILY_CACHE_TTL_MS);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => { active = false; window.clearInterval(poll); window.removeEventListener("focus", load); document.removeEventListener("visibilitychange", load); };
  }, [isStaff, member?.memberId, member?.memberToken]);
  const challengeQuestions = activity?.questions?.length ? activity.questions : activity ? [{ prompt: activity.prompt, options: activity.options }] : [];
  const challengeBatch = activity ? activityBatchInfo(activity, challengeQuestions.length) : null;
  const challengeKey = activity && challengeBatch ? `${activity.id}:${challengeBatch.cycleNumber}:${challengeBatch.dayInCycle}:${JSON.stringify(challengeQuestions)}` : "";
  const handleCompleted = useCallback(() => {
    if (!challengeKey) return;
    setDismissedKey(challengeKey);
    try { localStorage.setItem("sajra-daily-dismissed-challenge-v1", challengeKey); } catch { /* keep this visit's state even when storage is unavailable */ }
  }, [challengeKey]);
  if (isStaff || !activity) return null;
  if (dismissedKey === challengeKey) return null;
  const ur = language === "ur";
  return <section className="section sajra-daily-preview-section">
    <article className="card sajra-daily-preview">
      <div className="sajra-daily-preview-content"><span className="eyebrow">{ur ? "آج کا روزانہ چیلنج" : "TODAY'S DAILY CHALLENGE"}</span><h2>{activity.title}</h2></div>
      {activity.kind === "quiz" ? <DailyQuizRunner key={challengeKey} activity={activity} language={language} member={member} onCompleted={handleCompleted} onParticipantSaved={() => void loadDailyActivities(member, false, true).then((list) => setActivity(currentDailyActivity(list))).catch(() => {})} /> : <><p>{activity.prompt}</p><button className="btn" type="button" onClick={onOpen}>{ur ? "Take part" : "Take part"}</button></>}
    </article>
  </section>;
}
