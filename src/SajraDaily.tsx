import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getSupabaseClient } from "./supabase";
import { FeatureModal } from "./Modal";
import type { Language } from "./types";

type DailyKind = "quiz" | "poll";
type DailyMemberIdentity = { memberId: number; memberToken: string };
type DailyParticipant = {
  id: string; participantType: "guest" | "sajra_member"; displayName: string; uniqueId: string | null;
  score: number | null; questionCount: number; completedAt: string | null; startedAt?: string | null;
  status?: "not_started" | "in_progress" | "completed";
};
type DailyItem = {
  id: string; kind: DailyKind; title: string; prompt: string; options: string[]; explanation: string | null;
  reference: string | null; startsAt: string; endsAt: string; createdAt: string; responseCount: number;
  counts: number[]; answered: boolean; answerIndex?: number | null; correctIndex?: number | null; correct?: boolean | null;
  isPublished?: boolean; status?: "draft" | "scheduled" | "live" | "closed" | "results_announced";
  resultAnnouncedAt?: string | null; resultAnnounced?: boolean; myStatus?: "not_started" | "in_progress" | "completed";
  winnerParticipant?: DailyParticipant | null;
  privateNotices?: Array<{ title: string; message: string; createdAt: string }>;
  questions?: Array<{ prompt: string; options: string[]; correctIndex?: number; batchDay?: number }>;
  myAnswers?: Array<{ questionIndex: number; answerIndex: number; correct?: boolean; cycleNumber?: number }>;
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
function dailyStatusLabel(item: DailyItem, ur = false) {
  const status = item.status ?? (item.isPublished === false ? "draft" : Date.parse(item.startsAt) > Date.now() ? "scheduled" : "live");
  if (ur) return ({ draft: "?????", scheduled: "?????", live: "????", closed: "???", results_announced: "????? ?? ?????" } as Record<string, string>)[status] ?? status;
  return ({ draft: "Draft", scheduled: "Upcoming", live: "Live", closed: "Closed", results_announced: "Results announced" } as Record<string, string>)[status] ?? status;
}
function dailyWinnerCandidates(participants: DailyParticipant[] = []) {
  return participants.filter((entry) => entry.status === "completed" && entry.score !== null).sort((left, right) => Number(right.score ?? -1) - Number(left.score ?? -1) || Date.parse(left.completedAt ?? "") - Date.parse(right.completedAt ?? "") || left.displayName.localeCompare(right.displayName));
}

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
  const [startsAt, setStartsAt] = useState(() => localDateTime(new Date(Date.now() + 60 * 60 * 1000)));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [winnerSelections, setWinnerSelections] = useState<Record<string, string>>({});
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
    eyebrow: "?????? ?????", title: "?????? ?????", intro: "?????? ?? ????? ?? ????? ?????? ??? ????? ??? ??? ??? ????", poll: "??????? ???", quiz: "?????? ????", familyPoll: "??????? ???", titleLabel: "?????", question: "????", pollQuestion: "??? ?? ????", choices: "???? ?? ???????? (?? ??? ??? ???)", correct: "???? ????", explanation: "????? ?????", reference: "????? ?? ?? ???? (???????)", closes: "???? ???? ?? ???? ?????", publish: "???? ????", publishing: "???? ?? ??? ??…", answered: "?? ?? ???? ????? ?? ????", voted: "?? ?? ??? ????? ?? ????", result: "?????", right: "???? ????!", wrong: "???? ??? ???? ?????", expired: "??? ???", closesAt: "???? ???", delete: "??? ????", deleteConfirm: "?? ?????? ?????? ??? ?? ?? ????? ?? ????? ??? ?????", noItems: "???? ???? ?????? ?????? ?????? ?????", submit: "???? ??? ????", pollSubmit: "??? ???", remaining: "???? ???", referenceLabel: "?????", loadError: "?????? ?????? ??? ???? ?? ????", optionsError: "2 ?? 5 ???????? ??? ?????", sourceHelp: "?????? ??????? ???? ?????? ?? ??? ????? ????? ???? ??? ?????"
  } : {
    eyebrow: "?????? ?????", title: "?????? ?????", intro: "Join a quick family-history question or share your opinion in a family poll.", poll: "FAMILY POLL", quiz: "Daily quiz", familyPoll: "Family poll", titleLabel: "Short title", question: "Question", pollQuestion: "Poll question", choices: "Answer options (one per line)", correct: "Correct answer", explanation: "Short explanation", reference: "Source or context (optional)", closes: "Response deadline", publish: "Publish activity", publishing: "Publishing…", answered: "Your answer has been saved.", voted: "Your vote has been saved.", result: "Results", right: "Correct answer!", wrong: "Good try—learn something new today.", expired: "Closed", closesAt: "Closes", delete: "Delete", deleteConfirm: "Permanently delete this daily activity and its results?", noItems: "No daily activities are open right now. Check back soon.", submit: "Submit answer", pollSubmit: "Vote", remaining: "Time left", referenceLabel: "Reference", loadError: "Could not load Daily Challenge.", optionsError: "Enter 2 to 5 answer options.", sourceHelp: "Add a reliable reference when publishing Islamic knowledge questions."
  }, [ur]);
  const refresh = useCallback(async (force = true) => {
    const activities = await loadDailyActivities(member, isAdminEditor, force);
    setItems(activities);
  }, [member?.memberId, member?.memberToken, isAdminEditor]);
  useEffect(() => { void refresh(true).catch((reason) => setError(reason instanceof Error ? reason.message : labels.loadError)); }, [refresh, labels.loadError]);
  useEffect(() => {
    const clock = window.setInterval(() => setTick(Date.now()), 30_000);
    const refreshIfStale = () => { if (document.visibilityState === "visible") void refresh(false).catch(() => {}); };
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => { window.clearInterval(clock); window.removeEventListener("focus", refreshIfStale); document.removeEventListener("visibilitychange", refreshIfStale); };
  }, [refresh]);

  async function publish(event: FormEvent) {
    event.preventDefault(); setBusy(true); setPublishError(""); setPublishNotice("");
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const publicationState = submitter?.dataset.mode ?? "live";
    if (challengeLocked && publicationState !== "draft") { setBusy(false); setPublishError("You can save this as a draft now. Publish or schedule it after the current Daily Challenge closes."); return; }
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
    const start = publicationState === "live" ? new Date() : new Date(startsAt);
    const end = kind === "quiz" ? new Date(start.getTime() + Math.max(1, selectedDurationDays) * 24 * 60 * 60 * 1000) : new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) { setBusy(false); setPublishError("Choose a close time after the challenge start."); return; }
    if (publicationState === "scheduled" && start.getTime() <= Date.now()) { setBusy(false); setPublishError("Choose a future start time to schedule this challenge."); return; }
    try {
      const result = await callDaily("create_daily_activity", { kind, title, prompt: activityPrompt, options: choices, correctIndex: activityCorrectIndex, questions: quizQuestions, durationDays: kind === "quiz" && durationDays ? selectedDurationDays : null, explanation: "", reference: "", startsAt: start.toISOString(), endsAt: end.toISOString(), publicationState }, member);
      setTitle(""); setPrompt(""); setQuizQuestionLine(""); setOptionsText(""); setDurationDays(""); setPublishNotice(publicationState === "draft" ? "Draft saved." : publicationState === "scheduled" ? "Challenge scheduled. Participants will be notified when it goes live." : result.notificationSent ? "Challenge published and notification sent." : "Challenge published. Notification delivery is unavailable right now.");
      await refresh();
    } catch (reason) { setPublishError(reason instanceof Error ? reason.message : "Could not publish this activity."); }
    finally { setBusy(false); }
  }
  async function setActivityStatus(item: DailyItem, status: "draft" | "scheduled" | "live" | "closed") {
    const start = status === "live" ? new Date() : status === "closed" ? new Date(item.startsAt) : new Date(startsAt);
    if (status === "scheduled" && start.getTime() <= Date.now()) { setError("Choose a future scheduled start time first."); return; }
    const totalQuestions = item.questions?.length ?? 1;
    const closeAt = status === "closed" ? new Date() : item.kind === "quiz" ? new Date(start.getTime() + Math.max(1, item.durationDays ?? Math.ceil(totalQuestions / DAILY_QUESTION_BATCH_SIZE)) * 24 * 60 * 60 * 1000) : new Date(item.endsAt);
    setBusy(true); setError(""); setActionId(`status-${item.id}`);
    try {
      const result = await callDaily("set_daily_activity_state", { activityId: item.id, status, startsAt: start.toISOString(), endsAt: closeAt.toISOString() }, member);
      await refresh(); setNotice(status === "draft" ? "Challenge moved to drafts." : status === "closed" ? "Challenge closed." : status === "scheduled" ? result.notificationSent ? "Challenge scheduled and announcement sent." : "Challenge scheduled." : result.notificationSent ? "Challenge is live and members were notified." : "Challenge is live.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update this Daily Challenge."); }
    finally { setBusy(false); setActionId(""); }
  }
  async function announceResults(item: DailyItem) {
    const winnerId = winnerSelections[item.id] || dailyWinnerCandidates(item.participants)[0]?.id || "";
    const winner = item.participants?.find((entry) => entry.id === winnerId);
    const winnerText = winner ? ` Winner: ${winner.displayName}${winner.uniqueId ? ` (${winner.uniqueId})` : ""}.` : " No winner selected; the result will be announced without a winner.";
    if (!window.confirm(`Announce the final answers and winner details for “${item.title}” to all participants?${winnerText}`)) return;
    setBusy(true); setError(""); setActionId(`announce-${item.id}`);
    try {
      const result = await callDaily("announce_daily_results", { activityId: item.id, winnerParticipantId: winnerId || null }, member);
      await refresh(); setNotice(result.notificationSent ? "Final results announced and members notified." : "Final results announced.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not announce results."); }
    finally { setBusy(false); setActionId(""); }
  }
  function exportParticipants(item: DailyItem) {
    const participants = item.participants ?? [];
    const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows = [["Status", "Name", "Sajra ID", "Score", "Questions", "Started at", "Completed at"], ...participants.map((entry) => [entry.status ?? "completed", entry.displayName, entry.uniqueId ?? "", entry.score ?? "", entry.questionCount, entry.startedAt ?? "", entry.completedAt ?? ""] )];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `daily-challenge-${item.id}-participants.csv`; link.click(); URL.revokeObjectURL(url);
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
    if (item.status === "live" && !window.confirm("This challenge is live. Editing a question can affect participants who have not answered it yet. Continue?")) return;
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

  async function reorderQuestion(item: DailyItem, index: number, direction: -1 | 1) {
    setBusy(true); setError(""); setActionId(`question-move-${item.id}-${index}`);
    try { await callDaily("move_daily_question", { activityId: item.id, questionIndex: index, direction }, member); await refresh(); setNotice("Question order updated."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not move this question."); }
    finally { setBusy(false); setActionId(""); }
  }
  async function duplicateQuestion(item: DailyItem, index: number) {
    setBusy(true); setError(""); setActionId(`question-copy-${item.id}-${index}`);
    try { await callDaily("duplicate_daily_question", { activityId: item.id, questionIndex: index }, member); await refresh(); setNotice("Question duplicated."); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not duplicate this question."); }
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
  async function sendParticipantNotice(item: DailyItem, participant: DailyParticipant) {
    const title = window.prompt(`Private update for ${participant.displayName}: enter a short title`, "Daily Challenge update");
    if (title === null || !title.trim()) return;
    const message = window.prompt("Enter the result or correction message for this participant");
    if (message === null || !message.trim()) return;
    setBusy(true); setError(""); setActionId(`notice-${participant.id}`);
    try {
      const result = await callDaily("send_daily_participant_notice", { activityId: item.id, participantId: participant.id, title: title.trim(), message: message.trim() }, member);
      await refresh(); setNotice(result.pushSent ? "Private update saved and push notification sent." : "Private update saved. It will appear in this participant's Daily Challenge.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not send this private update."); }
    finally { setBusy(false); setActionId(""); }
  }

  const quizItems = items.filter((item) => item.kind === "quiz");
  const pollItems = items.filter((item) => item.kind === "poll");
  const latestQuiz = [...quizItems].filter((item) => item.isPublished !== false).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0];
  const challengeLocked = Boolean(isStaff && latestQuiz && !activityBatchInfo(latestQuiz, latestQuiz.questions?.length ?? 1).isFinal);
  const adminStatusCounts = { draft: quizItems.filter((item) => item.status === "draft").length, scheduled: quizItems.filter((item) => item.status === "scheduled").length, live: quizItems.filter((item) => item.status === "live").length, closed: quizItems.filter((item) => item.status === "closed" || item.status === "results_announced").length };
  const previewQuestions = kind === "quiz" ? quizQuestionLine.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => line.split("|").map((part) => part.trim())) : [];

  return <section className={`section family-feature-page sajra-daily-page${isAdminEditor ? " is-admin-editor" : ""}`} dir={ur ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">{ur ? "?????? ?????" : "DAILY CHALLENGE"}</span><h2 className="section-title" style={{ marginTop: 12 }}>{ur ? "?????? ?????" : "Daily Challenge"}</h2>{!isAdminEditor ? <p className="section-subtitle">{labels.intro}</p> : null}</div><button className="btn-ghost" type="button" disabled={busy} onClick={() => void refresh(true)}>{ur ? "???? ????" : "Refresh"}</button></div>
    {isAdminEditor ? <div className="sajra-daily-admin-summary" aria-label="Daily Challenge status summary">{(["draft", "scheduled", "live", "closed"] as const).map((status) => <div className={`sajra-daily-admin-stat is-${status}`} key={status}><span>{status === "closed" ? "Closed / results" : dailyStatusLabel({ id: "", kind: "quiz", title: "", prompt: "", options: [], explanation: null, reference: null, startsAt: "", endsAt: "", createdAt: "", responseCount: 0, counts: [], answered: false, status }, ur)}</span><strong>{adminStatusCounts[status]}</strong></div>)}</div> : null}
    {challengeLocked?<p className="hint sajra-daily-lock-note">Save a draft now; publish or schedule it after the current Daily Challenge closes.</p>:null}
    {isStaff ? <div className="sajra-daily-add-actions"><button className="btn" type="button" onClick={() => { setSetupOpen(true); setPublishError(""); setPublishNotice(""); }}>{ur ? "?????? ???? ????" : "Add Activity"}</button></div> : null}
    {error ? <p className="notice danger" role="alert">{error}</p> : null}{notice ? <p className="notice success" role="status">{notice}</p> : null}
    {isStaff && setupOpen ? <FeatureModal title={ur ? "?????? ?????? ??????" : "Create a daily activity"} onClose={() => setSetupOpen(false)}><form className="notice feature-form quiz-setup-form sajra-daily-create" onSubmit={(event) => void publish(event)}>
      <strong className="feature-form-title">{ur ? "?????? ?????? ???? ????" : "Create a daily activity"}</strong>
      <div className="form-grid feature-form-grid">
        <label className="span-12"><span className="sr-only">Activity type</span><select className="field" value={kind} onChange={(event) => setKind(event.target.value as DailyKind)}><option value="quiz">{labels.quiz}</option><option value="poll">{labels.familyPoll}</option></select></label>
        <label className="span-12"><span className="sr-only">{labels.titleLabel}</span><input className="field" required maxLength={90} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="For example: Today's family question" /></label>
        <label className="span-12">{ur ? "???? ???? ?? ???" : "Start at"}<input className="field" required type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label>
        {kind === "quiz" ? <>
          <label className="span-12"><span className="sr-only">Question, options and correct answer</span><textarea className="field textarea" required rows={5} maxLength={60000} value={quizQuestionLine} onChange={(event) => setQuizQuestionLine(event.target.value)} placeholder={"Question 1 | Option 1 | Option 2 | Option 3 | Correct #\nQuestion 2 | Option 1 | Option 2 | Option 3 | Correct #\nQuestion 3 | Option 1 | Option 2 | Option 3 | Correct #"} /></label>
          <label className="span-12 sajra-daily-duration-field">{ur ? "????? ???? ?? ????" : "Challenge duration (days)"}<input className="field" type="number" min={1} max={Math.max(1, quizLineCount)} step={1} required value={selectedDurationDays} onChange={(event) => setDurationDays(event.target.value)} disabled={!quizLineCount} /><small>{ur ? `???? ????? ???? ??? ????? ??? ??? ???? ?? ?? ??? ??? ${defaultDurationDays} ?? ???` : `Questions are split as evenly as possible. Default: ${defaultDurationDays} day${defaultDurationDays === 1 ? "" : "s"} (five questions per day).`}</small></label>
        </> : <>
          <label className="span-12"><span className="sr-only">{labels.pollQuestion}</span><textarea className="field textarea" required maxLength={500} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Briefly describe today's poll question" /></label>
          <label className="span-12"><span className="sr-only">{labels.choices}</span><textarea className="field textarea" required rows={4} value={optionsText} onChange={(event) => setOptionsText(event.target.value)} placeholder={"First answer\nSecond answer\nThird answer"} /></label>
        </>}
        {kind === "poll" ? <label className="span-12">{labels.closes}<input className="field" required type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label> : <p className="sajra-daily-cycle-note">Questions are split as evenly as possible across {selectedDurationDays} day{selectedDurationDays === 1 ? "" : "s"}. Final results appear after the full question set is complete.</p>}
      </div>
      {previewOpen ? <section className="sajra-daily-form-preview" aria-label="Participant preview"><span className="eyebrow">Participant preview</span><h4>{title.trim() || "Daily Challenge title"}</h4>{kind === "quiz" ? previewQuestions.length ? <ol className="sajra-daily-preview-questions">{previewQuestions.map((parts, questionIndex) => <li key={`${questionIndex}-${parts[0]}`}><strong>Question {questionIndex + 1} of {previewQuestions.length}</strong><p>{parts[0] || "Question text"}</p><ul>{parts.slice(1, -1).map((option, index) => <li key={`${index}-${option}`}>{option}</li>)}</ul></li>)}</ol> : <p>Add a valid question above to preview it.</p> : <><p>{prompt.trim() || "Poll question"}</p><ol>{optionsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((option, index) => <li key={`${index}-${option}`}>{option}</li>)}</ol></>}<small>Correct answers and winners appear after Admin announces the final results.</small></section> : null}
      <div className="actions-row"><button className="btn-ghost" type="button" onClick={() => setPreviewOpen((value) => !value)}>{previewOpen ? "Hide preview" : "Preview"}</button><button className="btn-ghost" type="submit" data-mode="draft" disabled={busy}>{busy ? "Saving..." : "Save draft"}</button><button className="btn-ghost" type="submit" data-mode="scheduled" disabled={busy}>{busy ? "Saving..." : "Schedule"}</button><button className="btn" type="submit" data-mode="live" disabled={busy}>{busy ? labels.publishing : "Publish now"}</button></div>
      {publishError ? <p className="notice danger" role="alert">{publishError}</p> : null}
      {publishNotice ? <p className="notice success" role="status">{publishNotice}</p> : null}
    </form></FeatureModal> : null}
    {quizItems.map((item) => {
      const questions = item.questions?.length ? item.questions : [{ prompt: item.prompt, options: item.options }];
      const batch = activityBatchInfo(item, questions.length);
      const savedToday = (item.myAnswers ?? []).filter((entry) => (entry.cycleNumber ?? 0) === batch.cycleNumber && batch.questionIndices.includes(entry.questionIndex));
      const completedToday = batch.questionIndices.length > 0 && batch.questionIndices.every((questionIndex) => savedToday.some((entry) => entry.questionIndex === questionIndex));
      const winnerCandidates = dailyWinnerCandidates(item.participants);
      return <article className="card sajra-daily-card" key={`leaderboard-${item.id}`}>
        {isStaff ? <div className="sajra-daily-card-head"><div><span className={`sajra-daily-status is-${item.status ?? "live"}`}>{dailyStatusLabel(item, ur)}</span><h3>{item.title}</h3><p className="sajra-daily-admin-schedule">Starts {new Date(item.startsAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" })}</p></div><button className="btn-ghost danger" type="button" disabled={busy} onClick={() => void remove(item)}>{actionId === `delete-${item.id}` ? "Deleting..." : labels.delete}</button></div> : <div className="sajra-daily-card-head"><div><span className={`sajra-daily-status is-${item.status ?? "live"}`}>{dailyStatusLabel(item, ur)}</span><h3>{item.title}</h3></div></div>}
        {!isStaff && item.status === "scheduled" ? <p className="sajra-daily-result">Starts {new Date(item.startsAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" })}. You can return when it opens.</p> : null}
        {!isAdminEditor && item.status === "live" && !completedToday && !item.myParticipant ? <DailyQuizRunner key={`attempt-${item.id}-${batch.cycleNumber}-${batch.dayInCycle}`} activity={item} language={language} member={member} onParticipantSaved={() => void refresh()} /> : null}
        {!isAdminEditor && (completedToday || item.myParticipant) ? <DailyQuizRunner key={`completion-${item.id}-${batch.cycleNumber}-${batch.dayInCycle}`} activity={item} language={language} member={member} celebrateCompleted onParticipantSaved={() => void refresh()} /> : null}
        {isStaff ? <DailyAdminParticipantSummary participants={item.participants ?? []} /> : null}
        <DailyParticipantList participants={item.participants ?? []} isStaff={isStaff} resultsVisible={isStaff || Boolean(item.resultAnnounced)} busyId={actionId.startsWith("participant-") || actionId.startsWith("notice-") ? actionId.slice(actionId.indexOf("-") + 1) : ""} onDelete={(participant) => void removeParticipant(item, participant)} onNotify={(participant) => void sendParticipantNotice(item, participant)} />
        {isStaff ? <div className="sajra-daily-admin-controls">{item.status === "draft" ? <><button type="button" className="btn-ghost" disabled={busy} onClick={() => void setActivityStatus(item, "live")}>Publish now</button><button type="button" className="btn" disabled={busy} onClick={() => void setActivityStatus(item, "scheduled")}>Schedule at selected time</button></> : item.status === "scheduled" ? <><button type="button" className="btn-ghost" disabled={busy} onClick={() => void setActivityStatus(item, "draft")}>Move to draft</button><button type="button" className="btn" disabled={busy} onClick={() => void setActivityStatus(item, "live")}>Start now</button></> : item.status === "live" ? <button type="button" className="btn-ghost danger" disabled={busy} onClick={() => { if (window.confirm(`Close “${item.title}” now? Participants will not be able to submit more answers.`)) void setActivityStatus(item, "closed"); }}>Close challenge</button> : null}{item.isFinal && !item.resultAnnounced ? <><label className="sajra-daily-winner-select">Winner · tie-break: score, then earliest completion<select className="field" value={winnerSelections[item.id] ?? winnerCandidates[0]?.id ?? ""} onChange={(event) => setWinnerSelections((current) => ({ ...current, [item.id]: event.target.value }))}><option value="">No winner selected</option>{winnerCandidates.map((entry) => <option key={entry.id} value={entry.id}>{entry.displayName}{entry.uniqueId ? ` · ${entry.uniqueId}` : " · Guest"} · {entry.score}/{entry.questionCount} · {entry.completedAt ? new Date(entry.completedAt).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }) : "time unavailable"}</option>)}</select></label><button type="button" className="btn" disabled={busy} onClick={() => void announceResults(item)}>{actionId === `announce-${item.id}` ? "Announcing..." : "Announce final results"}</button></> : null}<button type="button" className="btn-ghost" disabled={!item.participants?.length} onClick={() => exportParticipants(item)}>Export CSV</button></div> : null}
        {item.isFinal && item.resultAnnounced ? <DailyFinalWinners winner={item.winnerParticipant ?? null} participants={item.participants ?? []} questionCount={questions.length} /> : null}
        {!isAdminEditor && item.privateNotices?.length ? <section className="sajra-daily-private-updates" aria-label="Private Daily Challenge updates"><h4>Updates for you</h4>{item.privateNotices.map((notice, index) => <article key={`${notice.createdAt}-${index}`}><strong>{notice.title}</strong><p>{notice.message}</p><small>{new Date(notice.createdAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" })}</small></article>)}</section> : null}
        {isStaff?<section className="sajra-daily-question-list"><h4>Questions ({questions.length})</h4><ol>{questions.map((question,index)=><li key={`${item.id}-question-${index}`}>
          <div className="sajra-daily-question-copy"><strong>Question {index+1}</strong><p>{question.prompt}</p><small>{question.options.map((option,optionIndex)=>`${optionIndex+1}. ${option}${question.correctIndex===optionIndex?" ?":""}`).join(" · ")}</small></div>
          <div className="sajra-daily-question-actions"><button type="button" className="icon-btn" aria-label={`Move question ${index+1} up`} title="Move up" disabled={busy||Boolean(item.isFinal)||index===0||Boolean(item.responseCount)} onClick={()=>void reorderQuestion(item,index,-1)}>?</button><button type="button" className="icon-btn" aria-label={`Move question ${index+1} down`} title="Move down" disabled={busy||Boolean(item.isFinal)||index===questions.length-1||Boolean(item.responseCount)} onClick={()=>void reorderQuestion(item,index,1)}>?</button><button type="button" className="icon-btn" aria-label={`Duplicate question ${index+1}`} title="Duplicate question" disabled={busy||Boolean(item.isFinal)||questions.length>=50||Boolean(item.responseCount)} onClick={()=>void duplicateQuestion(item,index)}>?</button><button type="button" className="icon-btn" aria-label={`Edit question ${index+1}`} title="Edit question" disabled={busy||Boolean(item.isFinal)} onClick={()=>editQuestion(item,index)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"/></svg></button><button type="button" className="icon-btn danger" aria-label={`Delete question ${index+1}`} title="Delete question" disabled={busy||Boolean(item.isFinal)} onClick={()=>void deleteQuestion(item,index)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button></div>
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
  const [selected, setSelected] = useState<number | null>(() => saved.find((entry) => entry.questionIndex === batch.questionIndices[initialIndex])?.answerIndex ?? null);
  const [score] = useState(() => saved.filter((entry) => entry.correct === true).length);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: string } | null>(null);
  const [participantName, setParticipantName] = useState(activity.myParticipant?.displayName ?? readGuestName());
  const [participantSaved, setParticipantSaved] = useState(() => Boolean(activity.myParticipant));
  const showCelebration = participantSaved;
  const [completedParticipant, setCompletedParticipant] = useState<DailyParticipant | null>(activity.myParticipant ?? null);
  const [participantBusy, setParticipantBusy] = useState(false);
  const [participantError, setParticipantError] = useState("");
  const participantLock = useRef(false);
  const attemptStarted = useRef(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  useEffect(() => {
    if (activity.myParticipant) {
      setParticipantName(activity.myParticipant.displayName);
      setParticipantSaved(true);
    }
  }, [activity.myParticipant?.id, activity.myParticipant?.displayName]);
  useEffect(() => {
    setIndex(initialIndex);
    setSelected(saved.find((entry) => entry.questionIndex === batch.questionIndices[initialIndex])?.answerIndex ?? null);
  }, [activity.id, batch.cycleNumber, batch.dayInCycle, initialIndex, activity.myAnswers]);
  useEffect(() => {
    if (attemptStarted.current || isClosed || index >= questions.length || activity.myParticipant) return;
    attemptStarted.current = true;
    void callDaily("start_daily_quiz_attempt", { activityId: activity.id }, member).catch(() => { attemptStarted.current = false; });
  }, [activity.id, isClosed, index >= questions.length, activity.myParticipant?.id, member?.memberId, member?.memberToken]);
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
      const result = await callDaily("complete_daily_quiz", { activityId: activity.id, cycleNumber: batch.cycleNumber, participantName: member ? undefined : savedName }, member);
      if (result.participant && typeof result.participant === "object") setCompletedParticipant(result.participant as DailyParticipant);
      if (!member && savedName) { try { localStorage.setItem(GUEST_NAME_KEY, savedName); } catch { /* Name can be entered again if storage is unavailable. */ } }
      setParticipantSaved(true); onParticipantSaved?.();
    } catch (reason) { setParticipantError(reason instanceof Error ? reason.message : "Could not add your result to the public list."); }
    finally { participantLock.current = false; setParticipantBusy(false); }
  }
  useEffect(() => {
    if (index >= questions.length && !participantSaved && (member || activity.myParticipant)) void saveParticipant(activity.myParticipant?.displayName ?? "");
  }, [index, questions.length, participantSaved, member?.memberId, member?.memberToken, activity.id, activity.myParticipant?.id, activity.myParticipant?.displayName, batch.cycleNumber]);

  function choose(answerIndex: number) {
    if (busy || !questions[index] || isClosed) return;
    setFeedback(null);
    setSelected(answerIndex);
  }
  async function submitAnswer() {
    if (busy || feedback || !questions[index] || isClosed || selected === null) return;
    setBusy(true);
    try {
      const existingAnswer = saved.find((entry) => entry.questionIndex === batch.questionIndices[index]);
      if (existingAnswer && existingAnswer.answerIndex !== selected) {
        await callDaily("change_daily_question_response", { activityId: activity.id, questionIndex: batch.questionIndices[index], cycleNumber: batch.cycleNumber, answerIndex: selected }, member);
      } else if (!existingAnswer) {
        await callDaily("submit_daily_question_response", { activityId: activity.id, questionIndex: batch.questionIndices[index], cycleNumber: batch.cycleNumber, answerIndex: selected }, member);
      }
      const savedNow = [...saved.filter((entry) => entry.questionIndex !== batch.questionIndices[index]), { questionIndex: batch.questionIndices[index], answerIndex: selected, cycleNumber: batch.cycleNumber }];
      const nextUnanswered = batch.questionIndices.findIndex((questionIndex) => !savedNow.some((entry) => entry.questionIndex === questionIndex));
      timer.current = window.setTimeout(() => { setFeedback(null); setSelected(null); setBusy(false); setIndex(nextUnanswered < 0 ? questions.length : nextUnanswered); }, 240);
    } catch (reason) {
      setFeedback({ error: reason instanceof Error ? reason.message : "Could not save your answer." });
      setBusy(false);
    }
  }

  const finalParticipant = completedParticipant ?? activity.myParticipant;
  const displayedScore = finalParticipant?.score ?? score;
  const displayedQuestionCount = finalParticipant?.questionCount ?? questions.length;
  const rankedParticipants = [...(activity.participants ?? [])].sort((left, right) => Number(right.score ?? -1) - Number(left.score ?? -1) || left.displayName.localeCompare(right.displayName));
  const participantRank = finalParticipant?.score !== null && finalParticipant?.score !== undefined ? 1 + rankedParticipants.filter((participant) => participant.score !== null && participant.score > finalParticipant.score!).length : 0;
  const completionDetail = activity.resultAnnounced ? participantRank > 0 ? `Position: ${participantRank}` : "Final results announced." : "Result pending — Admin will announce the final answers and winners.";
  if (index >= questions.length && !participantSaved && !member && !activity.myParticipant) return <div className="sajra-daily-quiz-complete is-returned" dir={ur ? "rtl" : "ltr"}><strong>{ur ? "???? ????" : "Challenge complete"}</strong><p>{ur ? "????? ????? ???? ?? ??? ???? ??? ??? ?????" : "Enter your name to save your score before the celebration."}</p><span className="sajra-daily-score-badge">{ur ? `?????? ?? ????: ${questions.length} / ${questions.length}` : `Answered ${questions.length} of ${questions.length}`}</span><form className="sajra-daily-participant-entry" onSubmit={(event) => { event.preventDefault(); void saveParticipant(); }}><label className="sr-only" htmlFor={`sajra-daily-name-${activity.id}`}>Your name</label><input id={`sajra-daily-name-${activity.id}`} className="field" required minLength={2} maxLength={80} value={participantName} onChange={(event) => setParticipantName(event.target.value)} placeholder="Enter your name" disabled={participantBusy} />{participantError ? <p className="notice danger" role="alert">{participantError}</p> : null}<button className="btn" type="submit" disabled={participantBusy || participantName.trim().length < 2}>{participantBusy ? "Saving score..." : "Save name and show result"}</button></form></div>;
  if (index >= questions.length && !participantSaved && member) return <div className="sajra-daily-quiz-complete is-returned" role="status">{participantBusy ? "Saving your Sajra result..." : participantError || "Saving your result..."}{participantError ? <button className="btn" type="button" disabled={participantBusy} onClick={() => void saveParticipant("")}>Try again</button> : null}</div>;
  if (index >= questions.length) return <div className={`sajra-daily-quiz-complete${showCelebration ? "" : " is-returned"}`} dir={ur ? "rtl" : "ltr"}>
    {showCelebration ? <>
      <span className="sajra-daily-celebration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /></span>
      <span className="sajra-daily-celebration-medal" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="M15 7h18v10a9 9 0 0 1-18 0V7Z" stroke="currentColor" strokeWidth="2.5"/><path d="M15 11H8v4a9 9 0 0 0 8 9M33 11h7v4a9 9 0 0 1-8 9M24 26v8m-7 7h14l-2-7h-10l-2 7Z" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/><path d="m24 10 1.5 3 3.5.5-2.5 2.5.6 3.5-3.1-1.7-3.1 1.7.6-3.5-2.5-2.5 3.5-.5L24 10Z" fill="currentColor"/></svg></span>
      <div className="sajra-daily-congratulations"><strong>{finalParticipant?.displayName || participantName || (ur ? "\u0622\u067e \u06a9\u0627 \u0646\u062a\u06cc\u062c\u06c1" : "Your result")}</strong><p>{completionDetail}</p>{finalParticipant?.completedAt ? <small>Completed {new Date(finalParticipant.completedAt).toLocaleString(ur ? "ur-IN" : "en-IN", { dateStyle: "medium", timeStyle: "short" })}</small> : null}</div>
    </> : null}
    <span className="sajra-daily-score-badge">{ur ? `${celebrateCompleted ? "\u0645\u062c\u0645\u0648\u0639\u06cc \u0627\u0633\u06a9\u0648\u0631" : "\u0627\u0633\u06a9\u0648\u0631"}: ${displayedScore} / ${displayedQuestionCount}` : `${celebrateCompleted ? "Your total score" : "Your score"}: ${displayedScore} / ${displayedQuestionCount}`}</span>
    {activity.resultAnnounced ? <button className="btn-ghost" type="button" onClick={() => { const shareText = `My Daily Challenge result: ${displayedScore}/${displayedQuestionCount} in ${activity.title}.`; if (navigator.share) void navigator.share({ title: "Daily Challenge result", text: shareText }).catch(() => {}); else void navigator.clipboard?.writeText(shareText); }}>Share result</button> : null}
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
    <div className="sajra-daily-progress-head"><span>{ur ? `Question ${index + 1} / ${questions.length}` : `Question ${index + 1} of ${questions.length}`}</span><strong>{activity.myStatus === "in_progress" ? "In progress · resumes automatically" : activity.myStatus === "completed" ? "Completed" : "Not started"}</strong></div>
    <div className="sajra-daily-progress"><span style={{ width: `${((index + 1) / questions.length) * 100}%` }} /></div>
    <div className="sajra-daily-question-step" key={`${activity.id}-${index}`}>
      <h4>{question.prompt}</h4>
      <div className="sajra-daily-options">{question.options.map((option, choiceIndex) => {
        const isCorrectAnswer = activity.resultAnnounced && question.correctIndex === choiceIndex;
        const isSelectedAnswer = selected === choiceIndex;
        return <button className={`sajra-daily-option sajra-daily-answer${isSelectedAnswer ? " is-selected" : ""}${isCorrectAnswer ? " is-correct" : ""}`} key={`${index}-${choiceIndex}`} type="button" disabled={busy} onClick={() => choose(choiceIndex)}><span className="sajra-daily-answer-mark" aria-hidden="true">{isCorrectAnswer ? "\u2713" : isSelectedAnswer ? "?" : ""}</span><span>{option}</span>{isCorrectAnswer ? <strong className="sajra-daily-answer-result">Correct answer</strong> : null}</button>;
      })}</div>
      {feedback ? <p className="sajra-daily-feedback is-error" role="alert">{feedback.error}</p> : null}
      <div className="actions-row"><button className="btn sajra-daily-submit" type="button" disabled={busy || selected === null} onClick={() => void submitAnswer()}>{busy ? "Saving answer..." : index === questions.length - 1 ? "Confirm and finish" : "Confirm answer"}</button><span className="sajra-daily-cycle-note">You can change your choice before confirming.</span></div>
    </div>
  </div>;
}

function DailyAdminParticipantSummary({ participants }: { participants: DailyParticipant[] }) {
  const counts = { completed: participants.filter((entry) => entry.status === "completed").length, in_progress: participants.filter((entry) => entry.status === "in_progress").length, not_started: participants.filter((entry) => entry.status === "not_started").length };
  return <div className="sajra-daily-participant-summary" aria-label="Participant status counts"><div><strong>{counts.completed}</strong><span>Completed</span></div><div><strong>{counts.in_progress}</strong><span>In progress</span></div><div><strong>{counts.not_started}</strong><span>Members not started</span></div></div>;
}

function DailyParticipantList({ participants, isStaff, resultsVisible, busyId, onDelete, onNotify }: { participants: DailyParticipant[]; isStaff: boolean; resultsVisible: boolean; busyId: string; onDelete: (participant: DailyParticipant) => void; onNotify: (participant: DailyParticipant) => void }) {
  const rankedParticipants = [...participants].sort((left, right) => Number(right.score ?? -1) - Number(left.score ?? -1) || left.displayName.localeCompare(right.displayName));
  return <section className="sajra-daily-participants" aria-labelledby="sajra-daily-participants-title">
    <div className="sajra-daily-participants-head"><h4 id="sajra-daily-participants-title">{isStaff ? "Participant status" : "Leaderboard"}</h4><span>{participants.length}</span></div>
    {rankedParticipants.length ? <ol>{rankedParticipants.map((participant) => {
      const currentRank = 1 + rankedParticipants.filter((entry) => entry.score !== null && participant.score !== null && entry.score > participant.score).length;
      const medal = currentRank === 1 ? "??" : currentRank === 2 ? "??" : currentRank === 3 ? "??" : null;
      const rankLabel = currentRank === 1 ? "1st place, Gold" : currentRank === 2 ? "2nd place, Silver" : currentRank === 3 ? "3rd place, Bronze" : `Position ${currentRank}`;
      const statusLabel = participant.status === "in_progress" ? "In progress" : participant.status === "not_started" ? "Not started" : "Completed";
      return <li className={currentRank <= 3 ? `is-top-rank is-rank-${currentRank}` : undefined} key={participant.id}>
      {!isStaff && resultsVisible ? <span className={`sajra-daily-participant-rank${medal ? " has-medal" : ""}`} aria-label={rankLabel}><strong>{currentRank}.</strong>{medal ? <span aria-hidden="true">{medal}</span> : null}</span> : null}
      <div className="sajra-daily-participant-info"><strong>{participant.displayName}</strong>{participant.uniqueId ? <span className="sajra-daily-member-id">Sajra ID: {participant.uniqueId}</span> : <span className="sajra-daily-guest-tag">Guest</span>}<small>{isStaff ? statusLabel : `Score: ${participant.score ?? "—"} / ${participant.questionCount}`}</small></div>
      {isStaff && /^[0-9a-f-]{36}$/i.test(participant.id) ? <div className="sajra-daily-participant-actions"><button className="btn-ghost sajra-daily-participant-notify" type="button" disabled={busyId === participant.id || participant.status !== "completed"} onClick={() => onNotify(participant)}>{busyId === participant.id ? "Sending..." : "Private update"}</button><button className="btn-ghost danger sajra-daily-participant-delete" type="button" disabled={busyId === participant.id} onClick={() => onDelete(participant)}>{busyId === participant.id ? "Deleting..." : "Delete"}</button></div> : null}
    </li>;
    })}</ol> : <p className="sajra-daily-participants-empty">No completed entries yet.</p>}
  </section>;
}

function DailyFinalWinners({ winner, participants, questionCount }: { winner: DailyParticipant | null; participants: DailyParticipant[]; questionCount: number }) {
  const ranked = dailyWinnerCandidates(participants);
  return <section className="sajra-daily-final-winners" aria-labelledby="sajra-daily-final-title"><h4 id="sajra-daily-final-title">Final results</h4>{winner ? <ol><li><strong>{winner.displayName}</strong>{winner.uniqueId ? <span>Sajra ID: {winner.uniqueId}</span> : <span>Guest</span>}<b>Winner · Score: {winner.score} / {questionCount}</b></li></ol> : ranked.length ? <p>Results announced. Admin did not select a winner.</p> : <p>No participant results were recorded for this challenge.</p>}</section>;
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
      <div className="sajra-daily-preview-content"><span className="eyebrow">{ur ? "?? ?? ?????? ?????" : "TODAY'S DAILY CHALLENGE"}</span><h2>{activity.title}</h2></div>
      {activity.kind === "quiz" ? <DailyQuizRunner key={challengeKey} activity={activity} language={language} member={member} onCompleted={handleCompleted} onParticipantSaved={() => void loadDailyActivities(member, false, true).then((list) => setActivity(currentDailyActivity(list))).catch(() => {})} /> : <><p>{activity.prompt}</p><button className="btn" type="button" onClick={onOpen}>{ur ? "Take part" : "Take part"}</button></>}
    </article>
  </section>;
}
