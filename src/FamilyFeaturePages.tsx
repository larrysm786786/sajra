import { Component, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCallback } from "react";
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { appPrint } from "./AppUpdater";
import { memberProfileLogin } from "./supabase";
import { MEMBER_PROFILE_SESSION_DURATION_MS, persistMemberProfileSession } from "./MemberSelfService";
import type { Member } from "./types";
import { FeatureModal } from "./Modal";
import { BusinessVideoAd } from "./BusinessAds";
import { listBusinessAds } from "./familyFeatures";
import {
  addMemberGalleryComment, chooseQuizWinner, createCommittee, createCompetition, deleteCommittee, deleteCompetition, deleteQuizWinnerRecord, enterQuiz, getQuizGuestToken, joinCommittee, listMemberGalleryComments, listQuizWinnerRecords,
  listCommittees, listCompetitions, listMemberPhotos, listPublicMemberGallery, listPendingMemberPhotos, listQuizEntries,
  lockCommittee, markCommitteeContribution, markCommitteePayout, setCommitteePayoutUpi, submitCommitteePayment, reviewCommitteeMember,
  reviewMemberPhoto, setCommitteeStatus, manageCompetition, startQuiz,
  submitMemberPhoto, submitQuiz, toggleMemberGalleryLike, recordMemberGalleryShare, recordMemberGalleryView, uploadFamilyFeatureMedia, requestQuizGuestOtp, verifyQuizGuestOtp, setQuizPrizeHandover, deleteMemberPhoto
} from "./familyFeatures";
import type { BusinessAd, Competition, MemberGalleryComment, MemberPhotoSubmission, PublicMemberGalleryPhoto, PublicQuizQuestion, QuizAnswerReview, QuizEntry, QuizQuestion, QuizWinnerRecord, SavingsCommittee } from "./familyFeatures";
import "./QuizPodium.css";

type Props = { page: "quiz" | "committees"; members: Member[]; isStaff: boolean; canManage: boolean; memberId?: number; memberToken?: string; language: "en" | "ur" };
const MEMBER_GALLERY_ACTIVITY_EVENT = "sajra:member-gallery-activity";
type MemberGalleryActivityUpdate = { memberId: number; photoId: string; likes?: number; liked?: boolean; commentCount?: number; shares?: number; views?: number };
function notifyMemberGalleryActivity(update: MemberGalleryActivityUpdate) {
  window.dispatchEvent(new CustomEvent<MemberGalleryActivityUpdate>(MEMBER_GALLERY_ACTIVITY_EVENT, { detail: update }));
}
function pendingLabel(language: "en" | "ur", id: string) {
  const ur = language === "ur";
  if (id.startsWith("quiz-delete-")) return ur ? "منسوخ ہو رہا ہے..." : "Cancelling...";
  if (id.includes("delete")) return ur ? "حذف ہو رہا ہے..." : "Deleting...";
  if (id.includes("publish")) return ur ? "شائع ہو رہا ہے..." : "Publishing...";
  if (id.includes("submit")) return ur ? "جمع ہو رہا ہے..." : "Submitting...";
  if (id.includes("committee-upi")) return "Saving...";
  if (id.includes("save") || id.includes("handover") || id.includes("contribution") || id.includes("payout")) return ur ? "محفوظ ہو رہا ہے..." : "Saving...";
  if (id.includes("approve")) return ur ? "منظور ہو رہا ہے..." : "Approving...";
  if (id.includes("reject")) return ur ? "مسترد ہو رہا ہے..." : "Declining...";
  if (id.includes("cancel")) return ur ? "منسوخ ہو رہا ہے..." : "Cancelling...";
  if (id.includes("quiz-start")) return ur ? "شروع ہو رہا ہے..." : "Starting...";
  if (id.includes("quiz-winner")) return ur ? "منتخب ہو رہا ہے..." : "Selecting...";
  if (id.includes("committee-lock")) return ur ? "ترتیب بن رہی ہے..." : "Drawing order...";
  if (id.includes("committee-complete")) return ur ? "مکمل ہو رہی ہے..." : "Completing...";
  if (id.includes("committee-pause")) return ur ? "تبدیل ہو رہی ہے..." : "Updating...";
  if (id.includes("committee-reminder")) return ur ? "یاد دہانی بھیجی جا رہی ہے..." : "Sending reminder...";
  if (id.includes("join")) return ur ? "شامل ہو رہا ہے..." : "Joining...";
  if (id.includes("otp")) return ur ? "بھیجا جا رہا ہے..." : "Sending...";
  if (id.includes("verify")) return ur ? "تصدیق ہو رہی ہے..." : "Verifying...";
  if (id.includes("committee-create")) return ur ? "بن رہی ہے..." : "Creating...";
  return ur ? "براہ کرم انتظار کریں..." : "Please wait...";
}
const copy = {
  en: {
    quiz:"Inami muqabla", committees:"Family Committee", title:"Title",
    quizIntro:"Take part in a short quiz about Sajra and family history. Sajra members and guests can both join.", winnerList:"Inami Muqabla winners", viewResults:"View participants", hideResults:"Hide results", resultsTitle:"Participants and scores", participantCount:"participants", deleteWinnerRecord:"Delete winner record", deleteWinnerConfirm:"Permanently delete this winner record and its participant scores? The quiz and this history are separate.", downloadMyResult:"Download your result", downloadAnswerKey:"Download answer key", yourAnswer:"Your answer", correctAnswer:"Correct answer", outcome:"Result", correct:"Correct", incorrect:"Incorrect", resultScore:"Your score",
    committeeIntro:"Track monthly contributions and the agreed payout order. Payments are arranged separately by participants.",
    gallery:"Gallery", galleryIntro:"Browse approved family photos.", closeGallery:"Close gallery", zoomIn:"Zoom in", zoomOut:"Zoom out", zoomReset:"Reset zoom", previousPhoto:"Previous photo", nextPhoto:"Next photo", noMemberPhoto:"No approved photos yet.",
    uploadPhoto:"Choose a family photo or video", addPhoto:"Add a family photo", selectedPhoto:"Selected photo", caption:"Photo caption (optional)", submit:"Send photo for review", pending:"Photo or video sent to the admin/editor for review.", emptyGallery:"No approved photos in this member’s gallery yet.",
    competition:"Add Inami muqabla", quizDescription:"About this quiz", prize:"Prize", start:"Quiz opens", end:"Quiz closes", duration:"Time allowed (minutes)", questionTime:"Time per question (seconds)", questionTimeHelp:"Each question has a countdown. It will stay open until you choose an answer.", questionNumber:"Question", remaining:"Time left", totalRemaining:"Quiz timer", finishQuestions:"All questions are complete. Submit your answers.",
    questions:"Quiz questions (one per line: question | option 1 | option 2 | correct option number)",
    questionsHelp:"Add at least 3 questions. Use 1 for the first correct option, 2 for the second, and so on.", minimumQuestions:"Please add at least 3 complete questions before publishing.", create:"Publish quiz", enter:"Join quiz", play:"Start quiz", send:"Submit answers", winner:"Select winner", deleteQuiz:"Delete quiz", deleteQuizConfirm:"Delete this quiz and its entries? Its separately saved winner record and scores will remain.",
    participantType:"Participant type", sajraMember:"Sajra member", guest:"Guest", memberSearchPlaceholder:"Type a name or Unique ID", memberPassword:"Member Password", memberVerifyHint:"Verify with password.", memberSetupRequired:"Complete this member's password setup before joining the quiz.", searchMembers:"Search Sajra members by name or ID", chooseMember:"Select a member from the results", otherToggle:"I'm not in the Sajra family tree", otherName:"Participant name", otherPlaceholder:"Enter your full name", noMemberMatches:"No matching Sajra members. You can join as a guest.", selectedMember:"Selected Sajra member", guestLabel:"Guest participant", changeParticipant:"Choose a Sajra member instead", uniqueId:"Sajra ID", quizOpensAt:"Entries open", quizClosed:"The entry period for this quiz has ended.", startsIn:"Quiz opens in", closesIn:"Quiz closes in", quizLiveNow:"Quiz is open now", noQuiz:"No prize quizzes are available right now.",
    committee:"Create a family savings committee", amount:"Monthly contribution per person (₹)", starts:"First monthly cycle", description:"How this committee will work", createCommittee:"Open committee for requests", join:"Request to join", lock:"Approve participants and draw the payout order", approve:"Approve", reject:"Reject", cycle:"Monthly payout schedule", contributions:"Mark contribution received", payout:"Mark payout paid", pause:"Pause committee", deleteCommittee:"Delete committee", deleteCommitteeConfirm:"Permanently delete “{title}” and all its participant, contribution, and payout records? This cannot be undone.", deletingCommittee:"Deleting...", committeeDeleted:"Committee permanently deleted.", emptyCommittee:"No family committees are open right now.", members:"Participant", state:"Status", score:"Score", draw:"Payout order", refresh:"Refresh", loading:"Please wait...", error:"Action could not be completed."
  },
  ur: {
    downloadMyResult:"Apna result download karein", downloadAnswerKey:"Sahi jawabat download karein", yourAnswer:"Aap ka jawab", correctAnswer:"Sahi jawab", outcome:"Nateeja", correct:"Sahi", incorrect:"Ghalat", resultScore:"Aap ka score",
    quiz:"Inami muqabla", committees:"خاندانی کمیٹی", title:"عنوان",
    quizIntro:"سجرا اور خاندانی تاریخ کے بارے میں کوئز میں حصہ لیں۔ خاندان کے افراد اور دوسرے مہمان بھی شامل ہو سکتے ہیں۔", winnerList:"انعامی مقابلے کے فاتحین", viewResults:"شرکاء دیکھیں", hideResults:"نتائج چھپائیں", resultsTitle:"شرکاء اور اسکور", participantCount:"شرکاء", deleteWinnerRecord:"فاتح کا ریکارڈ حذف کریں", deleteWinnerConfirm:"کیا فاتح کا ریکارڈ اور شرکاء کے اسکور مستقل طور پر حذف کریں؟ کوئز اور فاتح کا ریکارڈ الگ ہیں۔",
    committeeIntro:"ماہانہ قسطوں اور طے شدہ ادائیگی کی ترتیب کا ریکارڈ رکھیں۔ رقم کی ادائیگی شرکاء الگ سے کریں گے۔",
    gallery:"خاندانی تصاویر کی گیلری", galleryIntro:"منظور شدہ خاندانی تصاویر دیکھیں۔", closeGallery:"گیلری بند کریں", zoomIn:"تصویر بڑی کریں", zoomOut:"تصویر چھوٹی کریں", zoomReset:"اصل سائز دکھائیں", previousPhoto:"پچھلی تصویر", nextPhoto:"اگلی تصویر", noMemberPhoto:"ابھی کوئی منظور شدہ تصویر نہیں ہے۔",
    uploadPhoto:"خاندانی تصویر یا ویڈیو منتخب کریں", addPhoto:"خاندانی تصویر شامل کریں", selectedPhoto:"منتخب تصویر", caption:"تصویر کا کیپشن (اختیاری)", submit:"جائزے کے لیے تصویر بھیجیں", pending:"تصویر یا ویڈیو ایڈمن/ایڈیٹر کے جائزے کے لیے بھیج دی گئی ہے۔", emptyGallery:"اس رکن کی گیلری میں ابھی منظور شدہ تصاویر نہیں ہیں۔",
    competition:"Add Inami muqabla", quizDescription:"کوئز کا تعارف", prize:"انعام", start:"کوئز شروع ہونے کا وقت", end:"کوئز بند ہونے کا وقت", duration:"کوئز کے لیے وقت (منٹ)", questionTime:"ہر سوال کا وقت (سیکنڈ)", questionTimeHelp:"ہر سوال کا کاؤنٹ ڈاؤن ہوگا۔ جواب منتخب کرنے تک سوال کھلا رہے گا۔", questionNumber:"سوال", remaining:"باقی وقت", totalRemaining:"کوئز ٹائمر", finishQuestions:"تمام سوالات مکمل ہیں۔ اپنے جوابات جمع کریں۔",
    questions:"سوالات (ہر سطر: سوال | جواب 1 | جواب 2 | درست جواب کا نمبر)", questionsHelp:"کم از کم 3 مکمل سوالات شامل کریں۔ پہلے درست جواب کے لیے 1، دوسرے کے لیے 2 لکھیں۔", minimumQuestions:"کوئز شائع کرنے سے پہلے کم از کم 3 مکمل سوالات شامل کریں۔", create:"کوئز شائع کریں",
    enter:"کوئز میں شامل ہوں", play:"کوئز شروع کریں", send:"جوابات جمع کریں", winner:"فاتح منتخب کریں", deleteQuiz:"کوئز حذف کریں", deleteQuizConfirm:"کوئز اور اس کے اندراجات حذف ہو جائیں گے، مگر الگ محفوظ فاتح کا ریکارڈ اور اسکور باقی رہیں گے۔",
    participantType:"شرکاء کی قسم", sajraMember:"سجرہ رکن", guest:"مہمان", memberSearchPlaceholder:"نام یا Unique ID لکھیں", memberPassword:"منتخب رکن کا سجرہ پاس ورڈ", memberVerifyHint:"اس رکن کی شناخت کی تصدیق کے لیے اس کا پاس ورڈ درج کریں۔", memberSetupRequired:"کوئز میں شامل ہونے سے پہلے اس رکن کا پاس ورڈ سیٹ اپ مکمل کریں۔", searchMembers:"سجرا کے ارکان کو نام یا آئی ڈی سے تلاش کریں", chooseMember:"نتائج میں سے رکن منتخب کریں", otherToggle:"میں سجرا فیملی ٹری میں شامل نہیں ہوں", otherName:"شرکاء کا نام", otherPlaceholder:"اپنا پورا نام لکھیں", noMemberMatches:"سجرا کا رکن نہیں ملا۔ مہمان کے طور پر شامل ہو سکتے ہیں۔", selectedMember:"منتخب رکن", guestLabel:"مہمان شریک", changeParticipant:"سجرا کا رکن منتخب کریں", uniqueId:"سجرہ آئی ڈی", quizOpensAt:"شرکت شروع ہوگی", quizClosed:"اس کوئز میں شرکت کا وقت ختم ہو چکا ہے۔", startsIn:"شروع ہونے میں", closesIn:"بند ہونے میں", quizLiveNow:"کوئز ابھی جاری ہے", noQuiz:"اس وقت کوئی انعامی کوئز دستیاب نہیں۔",
    committee:"خاندانی بچت کمیٹی بنائیں", amount:"ہر شریک کی ماہانہ قسط (₹)", starts:"پہلے ماہانہ دور کی تاریخ", description:"کمیٹی کے طریقۂ کار کی تفصیل", createCommittee:"شرکت کی درخواستیں کھولیں", join:"شامل ہونے کی درخواست", lock:"شرکاء منظور کرکے ادائیگی کی ترتیب نکالیں", approve:"منظور کریں", reject:"مسترد کریں", cycle:"ماہانہ ادائیگی کا شیڈول", contributions:"قسط وصول ہونے کی تصدیق کریں", payout:"ادائیگی کی تصدیق کریں", pause:"کمیٹی روکیں", deleteCommittee:"کمیٹی حذف کریں", deleteCommitteeConfirm:"کیا آپ “{title}” اور اس کے تمام شرکاء، قسطوں اور ادائیگیوں کا ریکارڈ مستقل طور پر حذف کرنا چاہتے ہیں؟ یہ واپس نہیں ہو سکے گا۔", deletingCommittee:"حذف ہو رہی ہے...", committeeDeleted:"کمیٹی مستقل طور پر حذف کر دی گئی۔", emptyCommittee:"ابھی کوئی خاندانی کمیٹی کھلی نہیں ہے۔", members:"شریک", state:"حالت", score:"اسکور", draw:"ادائیگی کی ترتیب", refresh:"تازہ کریں", loading:"براہ کرم انتظار کریں...", error:"یہ عمل مکمل نہیں ہو سکا۔"
  }
};

const quizFlowCopy = {
  en: { guestFatherName:"Father name", guestPhone:"Phone number (optional)", phoneOptionalHint:"", skipPhone:"Continue without phone", sendCode:"Send SMS code", smsCode:"SMS verification code", verifyCode:"Verify phone", verified:"Phone verified", memberIdentity:"Logged-in Sajra member", winnerCongrats:"Congratulations! You won this Inami muqabla. Sign in with the same account or phone to see this notice.", winnerLabel:"Winner", firstPrize:"1st Prize", secondPrize:"2nd Prize", thirdPrize:"3rd Prize", winnerContact:"Verified/contact number", handoverStatus:"Prize handover", handoverNote:"Handover note", saveHandover:"Save handover update", pending:"Pending", contacted:"Winner contacted", handedOver:"Prize handed over", memberLoginRequired:"Sign in with your Sajra member account before participating as a family member.", signIn:"Sign in", fatherLabel:"Father", guestLabel:"Guest", uniqueId:"Sajra ID" },
  ur: { guestFatherName:"والد کا نام", guestPhone:"فون نمبر (اختیاری)", phoneOptionalHint:"", skipPhone:"فون نمبر کے بغیر جاری رکھیں", sendCode:"SMS کوڈ بھیجیں", smsCode:"SMS تصدیقی کوڈ", verifyCode:"فون کی تصدیق کریں", verified:"فون کی تصدیق ہوگئی", memberIdentity:"لاگ اِن شدہ سجرا رکن", winnerCongrats:"مبارک ہو! آپ نے یہ انعامی مقابلہ جیت لیا۔ نتیجہ دیکھنے کے لیے اسی اکاؤنٹ یا فون سے لاگ اِن کریں۔", winnerLabel:"فاتح", firstPrize:"پہلا انعام", secondPrize:"دوسرا انعام", thirdPrize:"تیسرا انعام", winnerContact:"تصدیق شدہ/رابطہ نمبر", handoverStatus:"انعام کی حوالگی", handoverNote:"حوالگی کا نوٹ", saveHandover:"حوالگی کی تفصیل محفوظ کریں", pending:"زیرِ التوا", contacted:"فاتح سے رابطہ ہوگیا", handedOver:"انعام دے دیا گیا", memberLoginRequired:"خاندانی رکن کے طور پر حصہ لینے کے لیے پہلے اپنے سجرہ اکاؤنٹ میں لاگ اِن کریں۔", signIn:"لاگ اِن کریں", fatherLabel:"والد", guestLabel:"مہمان", uniqueId:"سجرہ آئی ڈی" }
} as const;
type QuizFlowCopy = { [K in keyof typeof quizFlowCopy.en]: string };
type ActiveQuiz = { competitionId:string; entryId:string; startedAt:string; questions:PublicQuizQuestion[]; durationSeconds:number; questionTimeSeconds:number; memberId?:number; memberToken?:string; guestToken?:string; participantName:string; participantFatherName?:string; participantType:"member"|"guest"; participantUniqueId?:string };

function toLocalInput(date: Date) { const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000); return d.toISOString().slice(0,16); }
function errMessage(e: unknown) { return e instanceof Error ? e.message : "Action could not be completed."; }

function formatRemaining(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const clock = [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  return days ? `${days}d ${clock}` : clock;
}
type QuizPdfData = { title: string; headers: string[]; rows: string[][] };

function DownloadIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M5 16v4h14v-4"/></svg>;
}

function formatMoney(value: unknown) {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString() : "—";
}
function committeeCycleDueDate(startsOn: string, cycleNumber: number) {
  const [year, month, day] = startsOn.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + cycleNumber - 1, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay))).toLocaleDateString();
}

const committeePaymentCopy = {
  en: { upiId: "Payout recipient UPI ID", saveUpi: "Save UPI ID", pay: "Pay via UPI", reference: "UTR / payment reference", submit: "Report payment", submitted: "Payment reported — waiting for admin review", verifyHint: "Pay in your UPI app, then enter the UTR here. An admin/editor will verify the transfer." },
  ur: { upiId: "Wasool kuninda ka UPI ID", saveUpi: "UPI ID mehfooz karein", pay: "UPI se ada karein", reference: "UTR / payment reference", submit: "Payment ki ittela dein", submitted: "Payment ki ittela mil gayi — admin tasdeeq karega", verifyHint: "UPI app mein payment karein, phir UTR yahan likhein. Admin/editor payment verify karega." }
};

function FamilyFeaturePagesContent({ page, members, isStaff, canManage, memberId, memberToken, language, onBroadcast, onAdminAlert }: Props & {onBroadcast?:(message:string,targetPage?:"quiz"|"committees")=>void;onAdminAlert?:(message:string)=>void}) {
  const c = copy[language]; const [busy,setBusy]=useState(false); const [activeActionId,setActiveActionId]=useState(""); const [actionFeedback,setActionFeedback]=useState<{id:string;tone:"success"|"danger";message:string}|null>(null); const [publishingQuiz,setPublishingQuiz]=useState(false); const [creatingCommittee,setCreatingCommittee]=useState(false); const [deletingCommitteeId,setDeletingCommitteeId]=useState(""); const [committeeDeleteError,setCommitteeDeleteError]=useState<{id:string;message:string}|null>(null); const [committeeDeleteNotice,setCommitteeDeleteNotice]=useState<{id:string;message:string}|null>(null); const [error,setError]=useState(""); const [quizPublished,setQuizPublished]=useState(false); const [quizActionNotice,setQuizActionNotice]=useState(""); const [quizActionError,setQuizActionError]=useState(""); const [committeeCreated,setCommitteeCreated]=useState(false);
  const [setupOpen,setSetupOpen]=useState(false);
  const [quizPreviewOpen,setQuizPreviewOpen]=useState(false);
  const [competitions,setCompetitions]=useState<Competition[]>([]); const [committees,setCommittees]=useState<SavingsCommittee[]>([]); const [winnerRecords,setWinnerRecords]=useState<QuizWinnerRecord[]>([]); const [publicResultsOpen,setPublicResultsOpen]=useState<Record<string,boolean>>({});
  const [quizPdfData,setQuizPdfData]=useState<QuizPdfData|null>(null);
  const [title,setTitle]=useState("");
  const [prize,setPrize]=useState(""); const [description,setDescription]=useState(""); const [starts,setStarts]=useState(toLocalInput(new Date(Date.now()+3600000))); const [ends,setEnds]=useState(toLocalInput(new Date(Date.now()+86400000))); const [durationHours,setDurationHours]=useState("0"); const [durationMinutes,setDurationMinutes]=useState("5"); const [questionSeconds,setQuestionSeconds]=useState("30"); const [draftQuestions,setDraftQuestions]=useState<QuizQuestion[]>([1,2,3].map(()=>({prompt:"",choices:["",""],correctIndex:0})));
  const [amount,setAmount]=useState("1000"); const [committeeStart,setCommitteeStart]=useState(new Date().toISOString().slice(0,10)); const [committeeParticipantTypes,setCommitteeParticipantTypes]=useState<Record<string,"member"|"guest"|"">>({}); const [guestCommitteeDrafts,setGuestCommitteeDrafts]=useState<Record<string,{name:string;fatherName:string;phone:string;otp:string;otpSent:boolean;phoneVerified:boolean}>>({}); const [memberCommitteeDrafts,setMemberCommitteeDrafts]=useState<Record<string,{uniqueId:string;password:string}>>({});
  const [committeeUpiDrafts,setCommitteeUpiDrafts]=useState<Record<string,string>>({}); const [committeePaymentDrafts,setCommitteePaymentDrafts]=useState<Record<string,string>>({});
  const [activeQuiz,setActiveQuiz]=useState<ActiveQuiz|null>(null); const [answers,setAnswers]=useState<Record<string,number>>({});
  async function load(){ setError(""); try { if(page==="quiz") { const [quizzes,winners]=await Promise.all([listCompetitions({memberId,memberToken,guestToken:getQuizGuestToken()}),listQuizWinnerRecords()]); setCompetitions(Array.isArray(quizzes)?quizzes.filter(quiz=>quiz&&typeof quiz.id==="string"):[]); setWinnerRecords(Array.isArray(winners)?winners.filter(record=>record&&typeof record.id==="string").map(record=>({...record,participants:Array.isArray(record.participants)?record.participants:[],answerKey:Array.isArray(record.answerKey)?record.answerKey:[]})):[]); } if(page==="committees") { const rows=await listCommittees(); setCommittees(Array.isArray(rows)?rows.filter(Boolean).map(row=>({...row,participants:Array.isArray(row.participants)?row.participants:[],cycle:Array.isArray(row.cycle)?row.cycle.map(item=>({...item,contributions:Array.isArray(item.contributions)?item.contributions:[]})):[]})):[]); } } catch(e){setError(errMessage(e));} }
  useEffect(()=>{ let active=true; const refresh=()=>{if(active)void load();}; refresh(); const refreshId=window.setInterval(refresh,2*60_000); const onVisible=()=>{if(document.visibilityState==="visible")refresh();}; window.addEventListener("focus",refresh); document.addEventListener("visibilitychange",onVisible); return()=>{active=false;window.clearInterval(refreshId);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",onVisible);}; },[page,memberId,memberToken]);
  useEffect(()=>{
    if(!quizPdfData)return;
    let printStarted=false;
    let sawBlur=false;
    let closed=false;
    const cleanup=()=>{if(closed)return;closed=true;document.body.classList.remove("quiz-print-mode");setQuizPdfData(null);};
    const onAfterPrint=()=>cleanup();
    const onBlur=()=>{sawBlur=true;};
    const onFocus=()=>{if(printStarted&&sawBlur)cleanup();};
    document.body.classList.add("quiz-print-mode");
    window.addEventListener("afterprint",onAfterPrint);
    window.addEventListener("blur",onBlur);
    window.addEventListener("focus",onFocus);
    const printTimer=window.setTimeout(()=>{
      printStarted=true;
      if(Capacitor.isNativePlatform())void appPrint.print({title:quizPdfData.title}).catch(cleanup);
      else window.print();
    },180);
    const fallbackTimer=window.setTimeout(cleanup,5*60*1000);
    return()=>{window.clearTimeout(printTimer);window.clearTimeout(fallbackTimer);window.removeEventListener("afterprint",onAfterPrint);window.removeEventListener("blur",onBlur);window.removeEventListener("focus",onFocus);document.body.classList.remove("quiz-print-mode");};
  },[quizPdfData]);
  async function act(fn:()=>Promise<unknown>, success="", actionId=""){setBusy(true);setActiveActionId(actionId);setActionFeedback(null);setError("");try{await fn();await load();if(success)setActionFeedback({id:actionId,tone:"success",message:success});return true;}catch(e){setActionFeedback({id:actionId,tone:"danger",message:errMessage(e)});return false;}finally{setBusy(false);setActiveActionId("");}}
  function updateGuestCommitteeDraft(committeeId:string,field:"name"|"fatherName"|"phone"|"otp",value:string){setGuestCommitteeDrafts(current=>{const draft=current[committeeId]??{name:"",fatherName:"",phone:"",otp:"",otpSent:false,phoneVerified:false};return {...current,[committeeId]:{...draft,[field]:value,...(field==="phone"?{otp:"",otpSent:false,phoneVerified:false}:{})}};});}
  function updateCommitteeParticipantType(committeeId:string,value:"member"|"guest"|""){setCommitteeParticipantTypes(current=>({...current,[committeeId]:value}));}
  function updateMemberCommitteeDraft(committeeId:string,field:"uniqueId"|"password",value:string){setMemberCommitteeDrafts(current=>({...current,[committeeId]:{...(current[committeeId]??{uniqueId:"",password:""}),[field]:value}}));}
  function updateGuestCommitteeOtpState(committeeId:string,updates:{otpSent?:boolean;phoneVerified?:boolean}){setGuestCommitteeDrafts(current=>{const draft=current[committeeId]??{name:"",fatherName:"",phone:"",otp:"",otpSent:false,phoneVerified:false};return {...current,[committeeId]:{...draft,...updates}};});}
  async function requestGuestCommitteeJoin(committee:SavingsCommittee){
    const draft=guestCommitteeDrafts[committee.id]??{name:"",fatherName:"",phone:"",otp:"",otpSent:false,phoneVerified:false};
    const actionId=`committee-guest-join-${committee.id}`;
    const ok=await act(async()=>{
      await joinCommittee({committeeId:committee.id,participantType:"guest",guestName:draft.name.trim(),guestFatherName:draft.fatherName.trim(),guestPhone:draft.phone.trim()});
      onAdminAlert?.(`Guest ${draft.name.trim()} requested to join the family committee ${committee.title}.`);
    },guestCommitteeCopy.sent,actionId);
    if(ok){setGuestCommitteeDrafts(current=>({...current,[committee.id]:{name:"",fatherName:"",phone:"",otp:"",otpSent:false,phoneVerified:false}}));setCommitteeParticipantTypes(current=>({...current,[committee.id]:""}));}
  }
  async function requestMemberCommitteeJoin(committee:SavingsCommittee){
    const draft=memberCommitteeDrafts[committee.id]??{uniqueId:"",password:""};
    const actionId=`committee-member-join-${committee.id}`;
    const ok=await act(async()=>{
      const credentials=await memberProfileLogin(draft.uniqueId.trim(),draft.password);
      if(credentials.setupRequired)throw new Error(c.memberSetupRequired);
      const authenticatedMemberId=Number(credentials.member.id);
      if(!Number.isSafeInteger(authenticatedMemberId)||authenticatedMemberId<=0)throw new Error("Member login returned an invalid profile.");
      await joinCommittee({committeeId:committee.id,participantType:"member",memberId:authenticatedMemberId,memberToken:credentials.sessionToken});
      onAdminAlert?.(`A Sajra member requested to join the committee ${committee.title}.`);
    },"Join request sent for admin/editor review.",actionId);
    if(ok){setMemberCommitteeDrafts(current=>({...current,[committee.id]:{uniqueId:"",password:""}}));setCommitteeParticipantTypes(current=>({...current,[committee.id]:""}));}
  }
  async function deleteQuiz(id:string){setBusy(true);setActiveActionId(`quiz-delete-${id}`);setError("");setQuizActionError("");setQuizActionNotice("");try{await deleteCompetition(id);await load();setQuizPublished(false);setQuizActionNotice("Quiz deleted.");return true;}catch(e){setQuizActionError(errMessage(e));return false;}finally{setBusy(false);setActiveActionId("");}}
  async function updateCompetition(id:string,action:"publish"|"start_now"|"pause"|"resume"|"end"|"extend",minutes?:number){const competition=competitions.find(item=>item.id===id);const ok=await act(()=>manageCompetition(id,action,minutes),"Competition updated.",`quiz-control-${id}`);if(ok&&competition){const message=action==="publish"?`Inami Muqabla scheduled: ${competition.title}. Entries open ${new Date(competition.startsAt).toLocaleString()}.`:action==="start_now"?`Inami Muqabla started now: ${competition.title}.`:action==="extend"?`The Inami Muqabla entry window for ${competition.title} was extended by ${minutes} minutes.`:action==="resume"?`Inami Muqabla resumed: ${competition.title}.`:action==="pause"?`Inami Muqabla is temporarily paused: ${competition.title}.`: `Inami Muqabla has ended: ${competition.title}.`;onBroadcast?.(message.slice(0,180),"quiz");}return ok;}
  async function removeCommittee(id:string){setDeletingCommitteeId(id);setActiveActionId(`committee-delete-${id}`);setError("");setCommitteeDeleteError(null);setCommitteeDeleteNotice(null);try{await deleteCommittee(id);await load();setCommitteeDeleteNotice({id,message:c.committeeDeleted});return true;}catch(e){setCommitteeDeleteError({id,message:errMessage(e)});return false;}finally{setDeletingCommitteeId("");setActiveActionId("");}}
  const sectionTitle = page==="quiz"?(isStaff?"Add Inami muqabla":c.quiz):c.committees;
  const sectionIntro = page==="quiz"?c.quizIntro:c.committeeIntro;
  const guestCommitteeCopy = language === "ur"
    ? { type: "شرکاء کی قسم", memberType: "سجرہ رکن", guestType: "مہمان", name: "مہمان کا نام", father: "والد کا نام", phone: "فون نمبر (اختیاری)", request: "مہمان کے طور پر درخواست دیں", sent: "مہمان کی درخواست ایڈمن/ایڈیٹر کو بھیج دی گئی ہے۔", memberLogin: "سجرہ رکن کے طور پر شامل ہونے کے لیے اپنے ممبر آئی ڈی سے لاگ اِن کریں۔", guest: "مہمان", fatherValue: "والد", contact: "فون", sendCode: "SMS کوڈ بھیجیں", smsCode: "SMS تصدیقی کوڈ", verifyCode: "فون کی تصدیق کریں", verified: "فون کی تصدیق ہوگئی", skipPhone: "فون نمبر کے بغیر جاری رکھیں" }
    : { type: "Participant type", memberType: "Sajra member", guestType: "Guest", name: "Guest name", father: "Father name", phone: "Phone number (optional)", request: "Request to join as guest", sent: "Guest request sent to the admin/editor for review.", memberLogin: "Enter your Sajra ID and password to request to join.", guest: "Guest", fatherValue: "Father", contact: "Phone", sendCode: "Send SMS code", smsCode: "SMS verification code", verifyCode: "Verify phone", verified: "Phone verified", skipPhone: "Continue without phone" };
  const committeeUi = language === "ur" ? { status: { enrolling: "داخلے جاری", active: "فعال", paused: "موقوف", completed: "مکمل", cancelled: "منسوخ" }, monthly: "ماہانہ حصہ", joinPrompt: "اس کمیٹی میں شامل ہونے کے لیے درخواست دیں۔", joinRequests: "شمولیت کی درخواستیں", approvedParticipants: "منظور شدہ شرکاء", approved: "منظور شدہ", awaitingReview: "منظوری درکار ہے", noRequests: "فی الحال کوئی زیرِ التوا درخواست نہیں۔", approveBeforeLock: "ادائیگی کی ترتیب نکالنے سے پہلے کم از کم دو درخواستیں منظور کریں۔", month: "مہینہ", due: "مقررہ تاریخ", contributions: "حصے", payout: "ادائیگی", payoutStatus: "ادائیگی کی حالت", allReceived: "تمام وصول", paid: "ادا ہو گیا", pending: "زیرِ التوا", received: "وصول ہو گیا", markReceived: "وصولی درج کریں", undoReceived: "وصولی واپس کریں", markPayout: "ادائیگی درج کریں", undoPayout: "ادائیگی واپس کریں", sendReminder: "یاد دہانی بھیجیں", noContributions: "اس مہینے کے لیے حصے درج نہیں ہیں۔", noSchedule: "ماہانہ شیڈول دستیاب نہیں۔", member: "ممبر", resume: "کمیٹی دوبارہ شروع کریں", complete: "کمیٹی مکمل کریں", finishContributions: "ادائیگی درج کرنے سے پہلے تمام حصے وصول درج کریں۔", completeAfterPayouts: "کمیٹی مکمل کرنے سے پہلے ہر ماہ کی ادائیگی درج کریں۔" } : { status: { enrolling: "Open for joining", active: "Active", paused: "Paused", completed: "Completed", cancelled: "Cancelled" }, monthly: "Monthly contribution", joinPrompt: "Request to join this committee. An admin/editor will review your request.", joinRequests: "Join requests", approvedParticipants: "Approved participants", approved: "approved", awaitingReview: "Waiting for review", noRequests: "There are no pending requests right now.", approveBeforeLock: "Approve at least two participants before drawing the payout order.", month: "Month", due: "Due date", contributions: "Contributions", payout: "Payout", payoutStatus: "Payout status", allReceived: "All received", paid: "Paid", pending: "Pending", received: "Received", markReceived: "Mark received", undoReceived: "Undo received", markPayout: "Mark payout paid", undoPayout: "Undo payout", sendReminder: "Send reminder", noContributions: "No contributions are listed for this month.", noSchedule: "The monthly schedule is not available.", member: "Member", resume: "Resume committee", complete: "Complete committee", finishContributions: "Record all contributions before marking the payout.", completeAfterPayouts: "Record every monthly payout before completing this committee." };
  const actionStatus=(id:string)=>actionFeedback?.id===id?<p className={`notice ${actionFeedback.tone} feature-action-feedback`} role={actionFeedback.tone==="danger"?"alert":"status"}>{actionFeedback.message}</p>:null;
  function togglePublicResults(recordId:string){setPublicResultsOpen(current=>({...current,[recordId]:!current[recordId]}));}
  function updateQuestion(index:number, update:(question:QuizQuestion)=>QuizQuestion){setDraftQuestions(current=>current.map((question,questionIndex)=>questionIndex===index?update(question):question));}
  function moveQuestion(index:number,direction:-1|1){setDraftQuestions(current=>{const next=index+direction;if(next<0||next>=current.length)return current;const reordered=[...current];[reordered[index],reordered[next]]=[reordered[next],reordered[index]];return reordered;});}
  function openQuizPdf(title:string,headers:string[],rows:string[][]){setQuizPdfData({title,headers,rows});}
  return <><section className="section family-feature-page" dir={language==="ur"?"rtl":"ltr"}><div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title" style={{marginTop:12}}>{sectionTitle}</h1></div></div><p className="feature-intro">{sectionIntro}</p>{canManage?<div className="feature-page-add-actions"><button className="btn" type="button" onClick={()=>{setSetupOpen(true);setQuizPublished(false);setCommitteeCreated(false);setQuizActionError("");setQuizActionNotice("");}}>{page==="quiz"?"Add Inami Muqabla":"Add Committee"}</button></div>:null}
    {error?<p className="notice danger">{error}</p>:null}
    {page==="quiz"?<>
      {canManage?<section className="quiz-admin-summary" aria-label="Competition overview"><article><strong>{competitions.filter(item=>item.status==="draft").length}</strong><span>Draft</span></article><article><strong>{competitions.filter(item=>item.status==="open"&&Date.parse(item.startsAt)>Date.now()).length}</strong><span>Upcoming</span></article><article><strong>{competitions.filter(item=>item.status==="open"&&Date.parse(item.startsAt)<=Date.now()&&Date.parse(item.endsAt)>Date.now()).length}</strong><span>Live</span></article><article><strong>{competitions.filter(item=>["closed","completed"].includes(item.status)||Date.parse(item.endsAt)<=Date.now()).length}</strong><span>Completed</span></article><article><strong>{competitions.reduce((total,item)=>total+Number(item.entries??0),0)}</strong><span>Participants</span></article></section>:null}
      {canManage&&setupOpen?<FeatureModal title={c.competition} onClose={()=>setSetupOpen(false)}><form className="notice feature-form quiz-setup-form" onSubmit={e=>{
        e.preventDefault();
        const submitter=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
        const submitMode=(submitter?.dataset.mode as "draft"|"schedule"|"start_now"|undefined)??"schedule";
        const questions=draftQuestions.map(question=>({...question,prompt:question.prompt.trim(),choices:question.choices.map(choice=>choice.trim())}));
        const totalDurationSeconds=(Number(durationHours)*60+Number(durationMinutes))*60;
        const startMs=Date.parse(starts),endMs=Date.parse(ends);
        if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||endMs<=startMs){setQuizActionError("Choose an end time after the start time.");return;}
        if(!Number.isSafeInteger(totalDurationSeconds)||totalDurationSeconds<60||totalDurationSeconds>2147483647){setQuizActionError("Quiz time must be at least 1 minute and within the supported range.");return;}
        if(questions.length<3||questions.length>50){setQuizActionError("Add between 3 and 50 questions.");return;}
        const invalidIndex=questions.findIndex(question=>!question.prompt||question.choices.length<2||question.choices.length>6||question.choices.some(choice=>!choice)||!Number.isInteger(question.correctIndex)||question.correctIndex<0||question.correctIndex>=question.choices.length);
        if(invalidIndex>=0){setQuizActionError(`Complete question ${invalidIndex+1}: add a question, 2–6 answer options, and choose the correct answer.`);return;}
        setQuizPublished(false);setQuizActionNotice("");setQuizActionError("");setPublishingQuiz(true);
        void act(async()=>{const scheduledStart=submitMode==="start_now"?new Date():new Date(starts);const scheduledEnd=new Date(ends);await createCompetition({title,description,prize,startsAt:scheduledStart.toISOString(),endsAt:scheduledEnd.toISOString(),durationSeconds:totalDurationSeconds,questionTimeSeconds:Number(questionSeconds),questions,status:submitMode==="draft"?"draft":"open"});if(submitMode!=="draft")onBroadcast?.((submitMode==="start_now"?`Inami Muqabla started: ${title}. Prize: ${prize}.`:`Inami Muqabla scheduled: ${title}. Entries open ${scheduledStart.toLocaleString()}.`).slice(0,180),"quiz");setTitle("");setDraftQuestions([1,2,3].map(()=>({prompt:"",choices:["",""],correctIndex:0})));},"","quiz-publish").then(ok=>{if(ok){setQuizPublished(true);setQuizActionNotice(submitMode==="draft"?"Draft saved.":submitMode==="start_now"?"Competition started now.":"Competition scheduled and published.");}}).finally(()=>setPublishingQuiz(false));
      }}><strong className="feature-form-title">{c.competition}</strong><div className="form-grid feature-form-grid">
        <div className="quiz-form-section-title span-12"><h3>Competition details</h3><p>Set the name, prize and entry window.</p></div><label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Sajra family history quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.quizDescription}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Briefly describe this quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.prize}</span><input className="field" required value={prize} onChange={e=>setPrize(e.target.value)} placeholder="Prize (e.g. a book or gift)"/></label>
        <label className="span-12">{c.start}<input className="field" required type="datetime-local" value={starts} onChange={e=>setStarts(e.target.value)}/></label>
        <label className="span-12">{c.end}<input className="field" required type="datetime-local" value={ends} onChange={e=>setEnds(e.target.value)}/></label>
        <div className="quiz-form-section-title span-12"><h3>Quiz timers</h3><p>Set the full quiz duration and each question’s timer.</p></div><fieldset className="span-12 quiz-duration-fields"><legend>{c.duration}</legend><label>Hours<input className="field" type="number" min="0" step="1" required value={durationHours} onChange={e=>setDurationHours(e.target.value)}/></label><label>Minutes<input className="field" type="number" min="0" max="59" step="1" required value={durationMinutes} onChange={e=>setDurationMinutes(e.target.value)}/></label><small>Set any duration from 1 minute up to the supported timer limit.</small></fieldset>
        <label className="span-12">{c.questionTime}<input className="field" type="number" min="5" max="300" required value={questionSeconds} onChange={e=>setQuestionSeconds(e.target.value)} /><small>{c.questionTimeHelp}</small></label>
      </div><div className="quiz-form-section-title"><h3>Questions and answer key</h3><p>Correct answers stay private until the competition ends.</p></div><section className="quiz-question-builder"><header><div><h3>Questions ({draftQuestions.length}/50)</h3><p>Add 3 to 50 questions. Each question needs 2 to 6 answer options.</p></div><button type="button" className="btn-ghost" disabled={draftQuestions.length>=50} onClick={()=>setDraftQuestions(current=>[...current,{prompt:"",choices:["",""],correctIndex:0}])}>Add question</button></header>{draftQuestions.map((question,index)=><article className="quiz-question-editor" key={`draft-question-${index}`}><div className="quiz-question-editor-heading"><strong>Question {index+1}</strong><div className="actions-row"><button type="button" className="btn-ghost" aria-label={`Move question ${index+1} up`} disabled={index===0} onClick={()=>moveQuestion(index,-1)}>Move up</button><button type="button" className="btn-ghost" aria-label={`Move question ${index+1} down`} disabled={index===draftQuestions.length-1} onClick={()=>moveQuestion(index,1)}>Move down</button><button type="button" className="btn-ghost danger" disabled={draftQuestions.length<=3} onClick={()=>setDraftQuestions(current=>current.filter((_,questionIndex)=>questionIndex!==index))}>Remove</button></div></div><label>Question text<textarea className="field textarea" rows={2} maxLength={500} required value={question.prompt} onChange={event=>updateQuestion(index,current=>({...current,prompt:event.target.value}))}/></label><div className="quiz-choice-editor">{question.choices.map((choice,choiceIndex)=><label key={`question-${index}-choice-${choiceIndex}`}><span>Option {choiceIndex+1}</span><div><input className="field" maxLength={180} required value={choice} onChange={event=>updateQuestion(index,current=>({...current,choices:current.choices.map((value,optionIndex)=>optionIndex===choiceIndex?event.target.value:value)}))}/><label className="quiz-correct-choice"><input type="radio" name={`correct-answer-${index}`} checked={question.correctIndex===choiceIndex} onChange={()=>updateQuestion(index,current=>({...current,correctIndex:choiceIndex}))}/>Correct</label>{question.choices.length>2?<button type="button" className="btn-ghost quiz-remove-choice" aria-label={`Remove option ${choiceIndex+1}`} onClick={()=>updateQuestion(index,current=>({...current,choices:current.choices.filter((_,optionIndex)=>optionIndex!==choiceIndex),correctIndex:current.correctIndex===choiceIndex?0:current.correctIndex>choiceIndex?current.correctIndex-1:current.correctIndex}))}>×</button>:null}</div></label>)}</div><button type="button" className="btn-ghost quiz-add-choice" disabled={question.choices.length>=6} onClick={()=>updateQuestion(index,current=>({...current,choices:[...current.choices,""]}))}>Add answer option</button></article>)}</section><div className="actions-row"><button type="button" className="btn-ghost" onClick={()=>setQuizPreviewOpen(current=>!current)}>{quizPreviewOpen?"Hide participant preview":"Preview quiz"}</button></div>{quizPreviewOpen?<section className="quiz-live-preview"><h3>Participant preview</h3><h4>{title||"Competition title"}</h4><p>{description||"Quiz description will appear here."}</p><p><strong>Prize:</strong> {prize||"Prize details"} · <strong>Time:</strong> {Number(durationHours)||0}h {Number(durationMinutes)||0}m</p>{draftQuestions.map((question,index)=><article key={`preview-question-${index}`}><strong>{index+1}. {question.prompt||"Question text"}</strong><ol>{question.choices.map((choice,choiceIndex)=><li key={`preview-choice-${index}-${choiceIndex}`}>{choice||`Option ${choiceIndex+1}`}</li>)}</ol></article>)}</section>:null}<div className="actions-row quiz-submit-modes"><button className="btn-ghost" type="submit" data-mode="draft" disabled={busy||publishingQuiz}>{publishingQuiz?"Saving...":"Save draft"}</button><button className="btn" type="submit" data-mode="schedule" disabled={busy||publishingQuiz}>{publishingQuiz?"Publishing...":"Schedule competition"}</button><button className="btn-ghost" type="submit" data-mode="start_now" disabled={busy||publishingQuiz}>{publishingQuiz?"Starting...":"Start now"}</button></div>{actionStatus("quiz-publish")}{quizPublished?<p className="notice success">{quizActionNotice||"Competition saved."}</p>:null}{quizActionError?<p className="notice danger" role="alert">{quizActionError}</p>:null}</form></FeatureModal>:null}
      {winnerRecords.length?<section className="quiz-winner-list" aria-labelledby="quiz-winner-list-title"><h2 id="quiz-winner-list-title">{c.winnerList}</h2><div className="quiz-winner-grid">{winnerRecords.map(record=><article className="quiz-winner-card" key={`winner-${record.id}`}><h3>{record.title}</h3><p className="quiz-winner-name">{record.winnerName||quizFlowCopy[language].winnerLabel}{record.winnerParticipantType==="member"&&record.winnerUniqueId?` · ${quizFlowCopy[language].uniqueId}: ${record.winnerUniqueId}`:record.winnerParticipantType==="guest"?` · ${quizFlowCopy[language].guestLabel}${record.winnerFatherName?` · ${quizFlowCopy[language].fatherLabel}: ${record.winnerFatherName}`:""}`:""}</p><p className="quiz-winner-details"><strong>{record.prize}</strong><span>{c.score}: {record.winnerScore??"—"}</span><span>{quizFlowCopy[language].handoverStatus}: {record.prizeHandoverStatus==="handed_over"?quizFlowCopy[language].handedOver:record.prizeHandoverStatus==="contacted"?quizFlowCopy[language].contacted:quizFlowCopy[language].pending}</span></p>{record.winners?.length?<ol className="quiz-podium-list">{record.winners.map((placement,index)=><li key={placement.entryId}><strong>{index===0?quizFlowCopy[language].firstPrize:index===1?quizFlowCopy[language].secondPrize:quizFlowCopy[language].thirdPrize}</strong><span>{placement.memberName}{placement.participantType==="member"&&placement.memberUniqueId?` · ${quizFlowCopy[language].uniqueId}: ${placement.memberUniqueId}`:placement.participantType==="guest"?` · ${quizFlowCopy[language].guestLabel}${placement.participantFatherName?` · ${quizFlowCopy[language].fatherLabel}: ${placement.participantFatherName}`:""}`:""}</span><b>{c.score}: {placement.score??"—"}</b></li>)}</ol>:null}<div className="quiz-winner-controls"><button type="button" className="btn-ghost quiz-results-toggle" aria-expanded={Boolean(publicResultsOpen[record.id])} onClick={()=>togglePublicResults(record.id)}>{publicResultsOpen[record.id]?c.hideResults:c.viewResults}</button><button type="button" className="btn-ghost quiz-download-icon" aria-label={c.downloadAnswerKey} disabled={!record.answerKey?.length} title={record.answerKey?.length?c.downloadAnswerKey:undefined} onClick={()=>openQuizPdf(record.title,[c.quiz,c.correctAnswer,"Options"],record.answerKey!.map(question=>[question.question,question.correctAnswer,question.choices.join(" | ")]))}><DownloadIcon/></button></div>{publicResultsOpen[record.id]?<div className="quiz-public-results"><h4>{c.resultsTitle}</h4><ol>{record.participants.map((participant,index)=><li key={participant.id}><span>{index+1}. {participant.memberName}{participant.participantType==="member"&&participant.memberUniqueId?` · ${quizFlowCopy[language].uniqueId}: ${participant.memberUniqueId}`:participant.participantType==="guest"?` · ${quizFlowCopy[language].guestLabel}${participant.participantFatherName?` · ${quizFlowCopy[language].fatherLabel}: ${participant.participantFatherName}`:""}`:""}</span><strong>{c.score}: {participant.score??"—"}</strong></li>)}</ol></div>:null}{canManage?<div className="feature-action-stack"><button type="button" className="btn-ghost quiz-winner-record-delete" disabled={busy} onClick={()=>{if(window.confirm(c.deleteWinnerConfirm))void act(async()=>{await deleteQuizWinnerRecord(record.id);setWinnerRecords(current=>current.filter(item=>item.id!==record.id));},"",`winner-record-delete-${record.id}`);}}>{busy&&activeActionId===`winner-record-delete-${record.id}`?pendingLabel(language, activeActionId):c.deleteWinnerRecord}</button>{actionStatus(`winner-record-delete-${record.id}`)}</div>:null}</article>)}</div></section>:null}
      {competitions.length?competitions.map(q=><CompetitionCard key={q.id} item={q} isStaff={isStaff} canManage={canManage} busy={busy} activeActionId={activeActionId} actionStatus={actionStatus} members={members} winnerRecords={winnerRecords} memberId={memberId} memberToken={memberToken} activeQuiz={activeQuiz} setActiveQuiz={setActiveQuiz} answers={answers} setAnswers={setAnswers} run={act} onDelete={deleteQuiz} onManage={updateCompetition} refresh={load} onBroadcast={onBroadcast} c={c} flow={quizFlowCopy[language]} language={language} openQuizPdf={openQuizPdf}/>):<div className="empty">{c.noQuiz}</div>}
    </>:null}
    {page==="committees"?<>
      {canManage&&setupOpen?<FeatureModal title={c.committee} onClose={()=>setSetupOpen(false)}><form className="notice feature-form committee-setup-form" onSubmit={e=>{e.preventDefault();setCommitteeCreated(false);setCreatingCommittee(true);void act(async()=>{await createCommittee({title,description,installmentAmount:Number(amount),startsOn:committeeStart});onBroadcast?.(`A family savings committee is open for enrollment: ${title}.`,"committees");setTitle("");},"","committee-create").then(ok=>{if(ok)setCommitteeCreated(true);}).finally(()=>setCreatingCommittee(false));}}>
        <strong className="feature-form-title">{c.committee}</strong>
        <div className="form-grid feature-form-grid">
          <label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Monthly family committee"/></label>
          <label className="span-12"><span className="sr-only">{c.description}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="How contributions and payouts work"/></label>
          <label className="span-12"><span className="sr-only">{c.amount}</span><input className="field" required type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={`${c.amount} (₹)`}/></label>
          <label className="span-12">{c.starts}<input className="field" required type="date" value={committeeStart} onChange={e=>setCommitteeStart(e.target.value)}/></label>
        </div>
        <div className="actions-row"><button className="btn" disabled={busy}>{creatingCommittee?"Creating...":c.createCommittee}</button></div>{actionStatus("committee-create")}
        {committeeCreated?<p className="notice success">Committee created. Members can request to join.</p>:null}
      </form></FeatureModal>:null}
      {committees.length ? committees.map(x => {
        const pendingParticipants = x.participants.filter(participant => participant.status === "pending");
        const approvedParticipants = x.participants.filter(participant => participant.status === "approved");
        const approvedCount = approvedParticipants.length;
        const statusLabel = committeeUi.status[x.status] ?? x.status;
        const guestDraft = guestCommitteeDrafts[x.id] ?? { name: "", fatherName: "", phone: "", otp: "", otpSent: false, phoneVerified: false };
        return <article className="card feature-card committee-card" key={x.id}>
          <header className="committee-card-heading">
            <div className="committee-card-title">
              <span className={`committee-status-pill is-${x.status}`}>{statusLabel}</span>
              <h2>{x.title}</h2>
            </div>
            <div className="committee-monthly-amount"><span>{committeeUi.monthly}</span><strong>₹{formatMoney(x.installmentAmount)}</strong></div>
          </header>
          {x.description ? <p className="committee-description">{x.description}</p> : null}
          {!isStaff && x.status === "enrolling" ? <div className="committee-member-join">
            <p>{committeeUi.joinPrompt}</p>
            <label className="committee-participant-type"><span>{guestCommitteeCopy.type}</span><select className="field" value={committeeParticipantTypes[x.id] ?? ""} onChange={event=>updateCommitteeParticipantType(x.id,event.target.value as "member"|"guest"|"")}><option value="">{guestCommitteeCopy.type}</option><option value="member">{guestCommitteeCopy.memberType}</option><option value="guest">{guestCommitteeCopy.guestType}</option></select></label>
            {committeeParticipantTypes[x.id] === "member" ? memberId && memberToken ? <div className="feature-action-stack"><button className="btn" disabled={busy} onClick={() => void act(() => joinCommittee({ committeeId: x.id, participantType: "member", memberId, memberToken }).then(() => onAdminAlert?.(`A Sajra member requested to join the committee ${x.title}.`)), "Join request sent for admin/editor review.", `committee-join-${x.id}`)}>{busy && activeActionId === `committee-join-${x.id}` ? pendingLabel(language, activeActionId) : c.join}</button>{actionStatus(`committee-join-${x.id}`)}</div> : <form className="committee-guest-join-form committee-member-login-form" onSubmit={event=>{event.preventDefault();void requestMemberCommitteeJoin(x);}}>
              <label><span className="sr-only">{c.uniqueId}</span><input className="field" aria-label={c.uniqueId} required autoComplete="username" value={(memberCommitteeDrafts[x.id]??{uniqueId:"",password:""}).uniqueId} onChange={event=>updateMemberCommitteeDraft(x.id,"uniqueId",event.target.value)} placeholder={c.uniqueId}/></label>
              <label><span className="sr-only">{c.memberPassword}</span><input className="field" aria-label={c.memberPassword} required type="password" autoComplete="current-password" value={(memberCommitteeDrafts[x.id]??{uniqueId:"",password:""}).password} onChange={event=>updateMemberCommitteeDraft(x.id,"password",event.target.value)} placeholder="Password"/></label>
              <div className="feature-action-stack"><button className="btn-ghost" type="submit" disabled={busy||!(memberCommitteeDrafts[x.id]?.uniqueId.trim())||!(memberCommitteeDrafts[x.id]?.password)}>{busy&&activeActionId===`committee-member-join-${x.id}`?pendingLabel(language,activeActionId):c.join}</button>{actionStatus(`committee-member-join-${x.id}`)}</div>
            </form> : null}
            {committeeParticipantTypes[x.id] === "guest" ? <form className="committee-guest-join-form" onSubmit={event=>{event.preventDefault();void requestGuestCommitteeJoin(x);}}>
              <label><span className="sr-only">{guestCommitteeCopy.name}</span><input className="field" aria-label={guestCommitteeCopy.name} required minLength={2} maxLength={120} autoComplete="name" value={guestDraft.name} onChange={event=>updateGuestCommitteeDraft(x.id,"name",event.target.value)} placeholder={guestCommitteeCopy.name}/></label>
              <label><span className="sr-only">{guestCommitteeCopy.father}</span><input className="field" aria-label={guestCommitteeCopy.father} required minLength={2} maxLength={120} autoComplete="off" value={guestDraft.fatherName} onChange={event=>updateGuestCommitteeDraft(x.id,"fatherName",event.target.value)} placeholder={guestCommitteeCopy.father}/></label>
              <label><span className="sr-only">{guestCommitteeCopy.phone}</span><input className="field" aria-label={guestCommitteeCopy.phone} type="tel" inputMode="tel" autoComplete="tel" value={guestDraft.phone} onChange={event=>updateGuestCommitteeDraft(x.id,"phone",event.target.value)} placeholder="+919876543210"/></label>
              <div className="feature-action-stack"><button className="btn-ghost" type="submit" disabled={busy||!guestDraft.name.trim()||!guestDraft.fatherName.trim()}>{busy && activeActionId === `committee-guest-join-${x.id}` ? pendingLabel(language, activeActionId) : guestCommitteeCopy.request}</button>{actionStatus(`committee-guest-join-${x.id}`)}</div>
            </form> : null}
          </div> : null}
          {canManage && x.status === "enrolling" ? <section className="committee-management-panel" aria-label={committeeUi.joinRequests}>
            <div className="committee-section-heading"><h3>{committeeUi.joinRequests}</h3><span className="committee-count-pill">{approvedCount} {committeeUi.approved}</span></div>
            {approvedParticipants.length ? <div className="committee-approved-list"><h4>{committeeUi.approvedParticipants}</h4>{approvedParticipants.map(participant => <div className="committee-approved-person" key={participant.participantId}><strong>{participant.memberName}{participant.participantType==="guest"?` · ${guestCommitteeCopy.guest}`:""}</strong><span>{participant.participantType==="guest"?`${guestCommitteeCopy.fatherValue}: ${participant.fatherName??"—"} · ${guestCommitteeCopy.contact}: ${participant.phone??"—"}`:members.find(member => member.id === participant.memberId)?.uniqueId ?? `${committeeUi.member} #${participant.memberId}`}</span></div>)}</div> : null}
            {pendingParticipants.length ? <div className="committee-participant-list">{pendingParticipants.map(participant => {
              const approveAction = `committee-review-${x.id}-${participant.participantId}-approve`;
              const rejectAction = `committee-review-${x.id}-${participant.participantId}-reject`;
              return <div className="committee-participant-row" key={participant.participantId}><div className="committee-participant-details"><strong>{participant.memberName}{participant.participantType==="guest"?` · ${guestCommitteeCopy.guest}`:""}</strong><span>{participant.participantType==="guest"?`${guestCommitteeCopy.fatherValue}: ${participant.fatherName??"—"} · ${guestCommitteeCopy.contact}: ${participant.phone??"—"} · ${committeeUi.awaitingReview}`:committeeUi.awaitingReview}</span></div><div className="committee-row-actions"><div className="feature-action-stack"><button className="btn" disabled={busy} onClick={() => void act(() => reviewCommitteeMember({ committeeId: x.id, participantId: participant.participantId, decision: "approved" }), "Participant approved.", approveAction)}>{busy && activeActionId === approveAction ? pendingLabel(language, activeActionId) : c.approve}</button>{actionStatus(approveAction)}</div><div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(() => reviewCommitteeMember({ committeeId: x.id, participantId: participant.participantId, decision: "rejected" }), "Participant declined.", rejectAction)}>{busy && activeActionId === rejectAction ? pendingLabel(language, activeActionId) : c.reject}</button>{actionStatus(rejectAction)}</div></div></div>;
            })}</div> : <p className="hint committee-empty-note">{committeeUi.noRequests}</p>}
            <div className="feature-action-stack committee-lock-action"><button className="btn" disabled={busy || approvedCount < 2} onClick={() => void act(() => lockCommittee(x.id), "Approved participants randomly ordered; monthly schedule is ready.", `committee-lock-${x.id}`)}>{busy && activeActionId === `committee-lock-${x.id}` ? pendingLabel(language, activeActionId) : c.lock}</button>{actionStatus(`committee-lock-${x.id}`)}{approvedCount < 2 ? <span className="hint">{committeeUi.approveBeforeLock}</span> : null}</div>
          </section> : null}
          {x.status !== "enrolling" ? <section className="committee-schedule">
            {!isStaff && x.participants.length ? <div className="committee-approved-list committee-public-roster"><h4>{language === "ur" ? "منظور شدہ شرکاء اور ادائیگی کی ترتیب" : "Approved participants and payout order"}</h4>{x.participants.filter(participant => participant.status === "approved").map(participant => <div className="committee-approved-person" key={participant.participantId}><strong>{participant.memberName}{participant.participantType === "guest" ? ` · ${guestCommitteeCopy.guest}` : ""}</strong><span>{language === "ur" ? "ترتیب" : "Order"} {participant.drawNumber ?? "—"}</span></div>)}</div> : null}
            <div className="committee-schedule-heading"><h3>{c.cycle}</h3><p className="hint">{isStaff ? (language === "ur" ? "ادائیگیاں شرکاء آپس میں کرتے ہیں۔ تصدیق کے بعد یہاں قسط اور ادائیگی درج کریں؛ سجرہ رقم وصول یا منتقل نہیں کرتا۔" : "Participants arrange payments separately. Record each contribution and payout here after confirming it; Sajra does not collect or transfer money.") : (language === "ur" ? "یہ ماہانہ شیڈول اور ادائیگی کی تصدیق تمام شرکاء کے لیے ہے۔ رقم کا لین دین شرکاء آپس میں کرتے ہیں۔" : "This monthly schedule and payment status is shared with all participants. Participants arrange payments with each other.")}</p></div>
            {x.cycle.length ? <div className="committee-cycle-list">{[...x.cycle].sort((a,b)=>a.cycleNumber-b.cycleNumber).map(row => {
              const pendingCount = row.contributions.filter(item => !item.received && !item.paymentSubmitted).length;
              const reminderAction = `committee-reminder-${x.id}-${row.cycleNumber}`;
              const payoutAction = `committee-payout-${x.id}-${row.cycleNumber}`;
              const recipientName = members.find(member => member.id === row.memberId)?.name ?? row.memberName;
              const hasPaymentReports = row.contributions.some(contribution => contribution.paymentSubmitted || contribution.received);
              return <article className="committee-cycle-card" key={row.cycleNumber}>
                <header className="committee-cycle-heading"><div><span className="committee-cycle-label">{committeeUi.month} {row.cycleNumber}</span><h4>{recipientName}{row.participantType === "guest" ? ` · ${guestCommitteeCopy.guest}` : ""}</h4>{row.participantType === "guest" ? <span className="committee-cycle-recipient-detail">{guestCommitteeCopy.fatherValue}: {row.fatherName ?? "—"} · {guestCommitteeCopy.contact}: {row.phone ?? "—"}</span> : null}</div><div className="committee-cycle-total"><span>{committeeUi.payout}</span><strong>₹{formatMoney(row.amount)}</strong></div></header>
                {isStaff && x.status === "active" && !row.payoutPaid && !hasPaymentReports ? <form className="committee-recipient-upi" onSubmit={event=>{event.preventDefault();const action=`committee-upi-${x.id}-${row.cycleNumber}`;void act(()=>setCommitteePayoutUpi({committeeId:x.id,cycleNumber:row.cycleNumber,upiId:(committeeUpiDrafts[`${x.id}-${row.cycleNumber}`]??row.upiId??"").trim()}),"Recipient UPI ID saved.",action);}}><label><span>{committeePaymentCopy[language].upiId}</span><input className="field" required autoComplete="off" maxLength={120} value={committeeUpiDrafts[`${x.id}-${row.cycleNumber}`]??row.upiId??""} onChange={event=>setCommitteeUpiDrafts(current=>({...current,[`${x.id}-${row.cycleNumber}`]:event.target.value}))} placeholder="name@bank"/></label><div className="feature-action-stack"><button type="submit" className="btn-ghost" disabled={busy||!(committeeUpiDrafts[`${x.id}-${row.cycleNumber}`]??row.upiId??"").trim()}>{busy&&activeActionId===`committee-upi-${x.id}-${row.cycleNumber}`?pendingLabel(language,activeActionId):committeePaymentCopy[language].saveUpi}</button>{actionStatus(`committee-upi-${x.id}-${row.cycleNumber}`)}</div></form> : null}
                <div className="committee-cycle-meta"><span>{committeeUi.due}: <strong>{committeeCycleDueDate(x.startsOn, row.cycleNumber)}</strong></span>{row.upiId?<span>UPI: <strong>{row.upiId}</strong></span>:null}<span>{committeeUi.contributions}: <strong className={row.paid ? "is-complete" : "is-pending"}>{row.paid ? committeeUi.allReceived : committeeUi.pending}</strong></span><span>{committeeUi.payoutStatus}: <strong className={row.payoutPaid ? "is-complete" : "is-pending"}>{row.payoutPaid ? committeeUi.paid : committeeUi.pending}</strong></span></div>
                {!isStaff&&row.upiId&&row.contributions.some(contribution=>!contribution.received)?<p className="hint committee-payment-instructions">{committeePaymentCopy[language].verifyHint}</p>:null}
                {row.contributions.length ? <div className="committee-contribution-list" aria-label={`${committeeUi.contributions}, ${committeeUi.month} ${row.cycleNumber}`}>{row.contributions.map(contribution => {
                  const actionId = `committee-contribution-${x.id}-${row.cycleNumber}-${contribution.participantId}`;
                  const participantName = members.find(member => member.id === contribution.memberId)?.name ?? contribution.memberName;
                  const paymentAction=`committee-payment-${x.id}-${row.cycleNumber}-${contribution.participantId}`;
                  const upiParams=new URLSearchParams({pa:row.upiId??"",pn:recipientName,am:String(contribution.amount),cu:"INR",tn:`Family Committee ${x.title} - Month ${row.cycleNumber}`});
                  const upiLink=`upi://pay?${upiParams.toString()}`;
                  return <div className="committee-contribution-row" key={contribution.participantId}><div className="committee-contribution-person"><strong>{participantName}{contribution.participantType === "guest" ? ` \u00b7 ${guestCommitteeCopy.guest}` : ""}</strong><span>&#8377;{formatMoney(contribution.amount)}</span>{isStaff&&contribution.paymentSubmitted&&contribution.paymentReference?<span className="committee-payment-reference">UTR: {contribution.paymentReference}</span>:null}</div><div className="committee-contribution-action"><span className={`committee-payment-state ${contribution.received ? "is-complete" : "is-pending"}`}>{contribution.received ? `\u2713 ${committeeUi.received}` : contribution.paymentSubmitted ? committeePaymentCopy[language].submitted : committeeUi.pending}</span>{!isStaff&&x.status==="active"&&!contribution.received&&row.upiId?<><a className="btn-ghost committee-pay-upi" href={upiLink}>{committeePaymentCopy[language].pay} &middot; &#8377;{formatMoney(contribution.amount)}</a>{!contribution.paymentSubmitted?<form className="committee-payment-report" onSubmit={event=>{event.preventDefault();void act(async()=>{await submitCommitteePayment({committeeId:x.id,participantId:contribution.participantId,cycleNumber:row.cycleNumber,paymentReference:(committeePaymentDrafts[paymentAction]??"").trim()});onAdminAlert?.(`A committee payment reference was submitted for ${x.title}, cycle ${row.cycleNumber}.`);setCommitteePaymentDrafts(current=>({...current,[paymentAction]:""}));},"Payment reference sent for admin/editor review.",paymentAction);}}><label><span className="sr-only">{committeePaymentCopy[language].reference}</span><input className="field" required minLength={6} maxLength={50} pattern="[A-Za-z0-9/-]{6,50}" value={committeePaymentDrafts[paymentAction]??""} onChange={event=>setCommitteePaymentDrafts(current=>({...current,[paymentAction]:event.target.value}))} placeholder={committeePaymentCopy[language].reference}/></label><button type="submit" className="btn-ghost" disabled={busy||!committeePaymentDrafts[paymentAction]?.trim()}>{busy&&activeActionId===paymentAction?pendingLabel(language,activeActionId):committeePaymentCopy[language].submit}</button>{actionStatus(paymentAction)}</form>:null}</>:null}{isStaff && x.status === "active" ? <div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(() => markCommitteeContribution({ committeeId: x.id, participantId: contribution.participantId, cycleNumber: row.cycleNumber, received: !contribution.received }), "Contribution updated.", actionId)}>{busy && activeActionId === actionId ? pendingLabel(language, activeActionId) : (contribution.received ? committeeUi.undoReceived : committeeUi.markReceived)}</button>{actionStatus(actionId)}</div> : null}</div></div>;
                })}</div> : <p className="hint committee-empty-note">{committeeUi.noContributions}</p>}
                {isStaff && x.status === "active" ? <div className="committee-cycle-actions"><div className="feature-action-stack"><button className="btn-ghost" disabled={!row.paid || busy} onClick={() => void act(() => markCommitteePayout({ committeeId: x.id, cycleNumber: row.cycleNumber, paid: !row.payoutPaid }), "Payout updated.", payoutAction)}>{busy && activeActionId === payoutAction ? pendingLabel(language, activeActionId) : (row.payoutPaid ? committeeUi.undoPayout : committeeUi.markPayout)}</button>{actionStatus(payoutAction)}{!row.paid ? <span className="hint">{committeeUi.finishContributions}</span> : null}</div>{pendingCount > 0 ? <div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(async () => { onBroadcast?.(`Family Committee reminder: ${x.title}, cycle ${row.cycleNumber}. ₹${formatMoney(x.installmentAmount)} contribution due; ${pendingCount} contribution(s) are still pending.`, "committees"); }, "Reminder sent to family notifications.", reminderAction)}>{busy && activeActionId === reminderAction ? pendingLabel(language, activeActionId) : committeeUi.sendReminder}</button>{actionStatus(reminderAction)}</div> : null}</div> : null}
              </article>;
            })}</div> : <p className="hint committee-empty-note">{committeeUi.noSchedule}</p>}
            {isStaff && (x.status === "active" || x.status === "paused") ? (() => {
              const allPayoutsRecorded = x.cycle.length > 0 && x.cycle.every(row => row.payoutPaid);
              const completeAction = `committee-complete-${x.id}`;
              const pauseAction = `committee-pause-${x.id}`;
              const nextStatus = x.status === "active" ? "paused" : "active";
              return <div className="committee-admin-controls"><div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(() => setCommitteeStatus(x.id, nextStatus), nextStatus === "paused" ? "Committee paused." : "Committee resumed.", pauseAction)}>{busy && activeActionId === pauseAction ? pendingLabel(language, activeActionId) : (nextStatus === "paused" ? c.pause : committeeUi.resume)}</button>{actionStatus(pauseAction)}</div><div className="feature-action-stack"><button className="btn" disabled={busy || x.status !== "active" || !allPayoutsRecorded} onClick={() => void act(() => setCommitteeStatus(x.id, "completed"), "Committee completed.", completeAction)}>{busy && activeActionId === completeAction ? pendingLabel(language, activeActionId) : committeeUi.complete}</button>{actionStatus(completeAction)}</div>{!allPayoutsRecorded ? <p className="hint">{committeeUi.completeAfterPayouts}</p> : null}</div>;
            })() : null}
          </section> : null}
          {canManage ? <footer className="committee-card-footer"><button type="button" className="btn-ghost danger committee-delete-button" disabled={busy || deletingCommitteeId === x.id} onClick={() => { const confirmation = c.deleteCommitteeConfirm.replace("{title}", x.title); if (window.confirm(confirmation)) void removeCommittee(x.id); }}><svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.9 14H5.9L5 6m4 4v6m6-6v6"/></svg> {deletingCommitteeId === x.id ? c.deletingCommittee : c.deleteCommittee}</button>{committeeDeleteError?.id === x.id ? <p className="notice danger" role="alert">{committeeDeleteError.message}</p> : null}{committeeDeleteNotice?.id === x.id ? <p className="notice success" role="status">{committeeDeleteNotice.message}</p> : null}</footer> : null}
        </article>;
      }) : <div className="empty">{c.emptyCommittee}</div>}
    </>:null}
  </section>{quizPdfData?createPortal(<article className="quiz-print-document" dir={language==="ur"?"rtl":"ltr"}><h1>{quizPdfData.title}</h1><p>Apna Sajra · {c.quiz}</p><table><thead><tr>{quizPdfData.headers.map((header,index)=><th key={`pdf-head-${index}`}>{header}</th>)}</tr></thead><tbody>{quizPdfData.rows.map((row,rowIndex)=><tr key={`pdf-row-${rowIndex}`}>{quizPdfData.headers.map((_,columnIndex)=><td key={`pdf-cell-${rowIndex}-${columnIndex}`}>{row[columnIndex]||"—"}</td>)}</tr>)}</tbody></table></article>,document.body):null}</>;
}

class FamilyFeatureErrorBoundary extends Component<{ children: ReactNode; page: string }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  render() {
    if (this.state.hasError) return <section className="section family-feature-page"><div className="notice danger" role="alert"><strong>We couldn't display this page.</strong><p>Your action may have been saved. Refresh the page to reload the latest {this.props.page} information.</p><button className="btn-ghost" type="button" onClick={() => window.location.reload()}>Refresh page</button></div></section>;
    return this.props.children;
  }
}

export function FamilyFeaturePages(props: Props & {onBroadcast?:(message:string,targetPage?:"quiz"|"committees")=>void;onAdminAlert?:(message:string)=>void}) {
  return <FamilyFeatureErrorBoundary key={props.page} page={props.page}><FamilyFeaturePagesContent {...props}/></FamilyFeatureErrorBoundary>;
}

export function FamilyReels({language,onClose,onOpenMember}:{language:"en"|"ur";onClose:()=>void;onOpenMember:(id:number)=>void}) {
  const [photos,setPhotos]=useState<PublicMemberGalleryPhoto[]>([]);
  const [reelsAds,setReelsAds]=useState<BusinessAd[]>([]);
  const [dismissedAdIds,setDismissedAdIds]=useState<string[]>([]);
  const [hasMore,setHasMore]=useState(true);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [busyLikeId,setBusyLikeId]=useState("");
  const [commentPhotoId,setCommentPhotoId]=useState<string|null>(null);
  const [comments,setComments]=useState<MemberGalleryComment[]>([]);
  const [commentsLoading,setCommentsLoading]=useState(false);
  const [commentsError,setCommentsError]=useState("");
  const [commentDraft,setCommentDraft]=useState("");
  const [commentBusy,setCommentBusy]=useState(false);
  const [expandedCaptions,setExpandedCaptions]=useState<Record<string,boolean>>({});
  const [shareMessage,setShareMessage]=useState("");
  const [soundOnPhotoId,setSoundOnPhotoId]=useState<string|null>(null);
  const [mediaReady,setMediaReady]=useState<Record<string,boolean>>({});
  const [playingById,setPlayingById]=useState<Record<string,boolean>>({});
  const [videoControlsVisibleById,setVideoControlsVisibleById]=useState<Record<string,boolean>>({});
  const videoRefs=useRef(new Map<string,HTMLVideoElement>());
  const videoControlsTimers=useRef(new Map<string,number>());
  const manuallyPausedVideos=useRef(new Set<string>());
  const feedRef=useRef<HTMLDivElement|null>(null);
  const viewedPhotoIds=useRef(new Set<string>());
  const nextPage=useRef(0);
  const loadingRef=useRef(false);
  async function loadMore(){
    if(loadingRef.current||!hasMore)return;
    loadingRef.current=true;setLoading(true);setError("");
    try{
      const result=await listPublicMemberGallery(nextPage.current);
      setPhotos(current=>[...current,...result.photos.filter(photo=>photo.mediaUrl)]);
      setHasMore(result.hasMore);nextPage.current+=1;
    }catch(e){setError(errMessage(e));}
    finally{loadingRef.current=false;setLoading(false);}
  }
  useEffect(()=>{void loadMore();},[]);
  useEffect(()=>{let active=true;const refreshAds=()=>{void listBusinessAds(false).then(items=>{if(active)setReelsAds(items.filter(item=>item.active&&item.placements.includes("reels")));}).catch(()=>{});};const refreshWhenVisible=()=>{if(document.visibilityState==="visible")refreshAds();};refreshAds();const timer=window.setInterval(refreshAds,60_000);window.addEventListener("focus",refreshAds);document.addEventListener("visibilitychange",refreshWhenVisible);return()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",refreshAds);document.removeEventListener("visibilitychange",refreshWhenVisible);};},[]);
  useEffect(()=>{
    const feed=feedRef.current;
    if(!feed||!photos.length||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        const photoId=(entry.target as HTMLElement).dataset.photoId;
        if(!photoId)return;
        if(entry.isIntersecting&&entry.intersectionRatio>=0.6){
          videoRefs.current.forEach((video,id)=>{if(id!==photoId){video.pause();video.muted=true;}});
          setSoundOnPhotoId(photoId);
          const activeVideo=videoRefs.current.get(photoId);
          if(activeVideo){
            activeVideo.muted=false;
            if(!manuallyPausedVideos.current.has(photoId))void activeVideo.play().catch(()=>{activeVideo.muted=true;setSoundOnPhotoId(current=>current===photoId?null:current);});
          }
          if(!viewedPhotoIds.current.has(photoId)){
            const viewedPhoto=photos.find(item=>item.id===photoId);
            void recordMemberGalleryView(photoId).then(result=>{viewedPhotoIds.current.add(photoId);setPhotos(current=>current.map(photo=>photo.id===photoId?{...photo,views:result.views}:photo));if(viewedPhoto)notifyMemberGalleryActivity({memberId:viewedPhoto.memberId,photoId,views:result.views});}).catch(error=>{console.warn("Could not record gallery view",error);});
          }
        }else if(entry.target instanceof HTMLElement){
          const video=videoRefs.current.get(photoId);
          if(video){video.pause();video.muted=true;setPlayingById(current=>({...current,[photoId]:false}));}
          setSoundOnPhotoId(current=>current===photoId?null:current);
        }
      });
    },{root:feed,threshold:0.6});
    feed.querySelectorAll<HTMLElement>(".family-reels-slide[data-photo-id]").forEach(slide=>observer.observe(slide));
    return()=>observer.disconnect();
  },[photos]);
  useEffect(()=>{
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==="Escape")onClose();};
    window.addEventListener("keydown",closeOnEscape);
    return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener("keydown",closeOnEscape);videoControlsTimers.current.forEach(timer=>window.clearTimeout(timer));videoControlsTimers.current.clear();};
  },[onClose]);
  async function toggleLike(photoId:string){
    setBusyLikeId(photoId);
    try{
      const result=await toggleMemberGalleryLike(photoId);
      setPhotos(current=>current.map(photo=>photo.id===photoId?{...photo,liked:result.liked,likes:result.likes}:photo));
      const photo=photos.find(item=>item.id===photoId);if(photo)notifyMemberGalleryActivity({memberId:photo.memberId,photoId,liked:result.liked,likes:result.likes});
    }catch(e){setError(errMessage(e));}
    finally{setBusyLikeId("");}
  }
  async function openComments(photoId:string){
    if(commentPhotoId===photoId){setCommentPhotoId(null);return;}
    setCommentPhotoId(photoId);setComments([]);setCommentsError("");setCommentsLoading(true);
    try{setComments(await listMemberGalleryComments(photoId));}
    catch(e){setCommentsError(errMessage(e));}
    finally{setCommentsLoading(false);}
  }
  async function postComment(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const body=commentDraft.trim();
    if(!commentPhotoId||!body||body.length>500)return;
    setCommentBusy(true);setCommentsError("");
    try{const comment=await addMemberGalleryComment(commentPhotoId,body);setComments(current=>[...current,comment]);const photo=photos.find(item=>item.id===commentPhotoId);const commentCount=(photo?.commentCount??0)+1;setPhotos(current=>current.map(item=>item.id===commentPhotoId?{...item,commentCount}:item));if(photo)notifyMemberGalleryActivity({memberId:photo.memberId,photoId:commentPhotoId,commentCount});setCommentDraft("");}
    catch(e){setCommentsError(errMessage(e));}
    finally{setCommentBusy(false);}
  }
  async function sharePhoto(photo:PublicMemberGalleryPhoto){
    const url=`${window.location.href.split("#")[0]}#/member/${photo.memberId}`;
    try{
      if(Capacitor.isNativePlatform()){
        await Share.share({title:photo.memberName,text:[photo.caption,"Family media on Apna Sajra",url].filter(Boolean).join("\n"),url:photo.mediaUrl,dialogTitle:"Share family media"});
      }else if(navigator.share){
        let sharedMedia=false;
        if(typeof navigator.canShare==="function"&&window.isSecureContext){
          try{
            const response=await fetch(photo.mediaUrl);
            if(response.ok){
              const blob=await response.blob();
              const extension=blob.type.split("/")[1]?.split(";")[0]|| (photo.mediaType==="video"?"mp4":"jpg");
              const file=new File([blob],`apna-sajra-${photo.id}.${extension}`,{type:blob.type|| (photo.mediaType==="video"?"video/mp4":"image/jpeg")});
              if(navigator.canShare({files:[file]})){await navigator.share({files:[file],title:photo.memberName,text:photo.caption||"Family media on Apna Sajra",url});sharedMedia=true;}
            }
          }catch(error){if(error instanceof Error&&error.name==="AbortError")throw error;}
        }
        if(!sharedMedia)await navigator.share({title:photo.memberName,text:[photo.caption,"Family media on Apna Sajra",url].filter(Boolean).join("\n"),url});
      } else {await navigator.clipboard.writeText(url);setShareMessage("Profile link copied.");window.setTimeout(()=>setShareMessage(""),2200);}
      const result=await recordMemberGalleryShare(photo.id);
      setPhotos(current=>current.map(item=>item.id===photo.id?{...item,shares:result.shares}:item));
      notifyMemberGalleryActivity({memberId:photo.memberId,photoId:photo.id,shares:result.shares});
    }catch(e){if(e instanceof Error&&e.name!=="AbortError")setShareMessage("Could not share this profile.");}
  }
  function toggleVideoSound(photoId:string){
    const video=videoRefs.current.get(photoId);
    if(!video)return;
    if(soundOnPhotoId===photoId){video.muted=true;setSoundOnPhotoId(null);return;}
    videoRefs.current.forEach(element=>{element.muted=true;});
    video.muted=false;
    setSoundOnPhotoId(photoId);
    void video.play().catch(()=>{video.muted=true;setSoundOnPhotoId(null);});
  }
  function toggleVideoPlayback(photoId:string){
    const video=videoRefs.current.get(photoId);
    if(!video)return;
    if(video.paused){manuallyPausedVideos.current.delete(photoId);void video.play().then(()=>setPlayingById(current=>({...current,[photoId]:true}))).catch(()=>setPlayingById(current=>({...current,[photoId]:false})));}
    else{manuallyPausedVideos.current.add(photoId);video.pause();setPlayingById(current=>({...current,[photoId]:false}));}
  }
  function revealVideoControls(photoId:string){
    const existing=videoControlsTimers.current.get(photoId);
    if(existing!==undefined)window.clearTimeout(existing);
    videoControlsTimers.current.delete(photoId);
    setVideoControlsVisibleById(current=>({...current,[photoId]:true}));
    const video=videoRefs.current.get(photoId);
    if(video&&!video.paused){
      const timer=window.setTimeout(()=>{
        setVideoControlsVisibleById(current=>({...current,[photoId]:false}));
        videoControlsTimers.current.delete(photoId);
      },1800);
      videoControlsTimers.current.set(photoId,timer);
    }
  }
  function showControlsAfterPlaybackStops(photoId:string){
    const existing=videoControlsTimers.current.get(photoId);
    if(existing!==undefined)window.clearTimeout(existing);
    videoControlsTimers.current.delete(photoId);
    setVideoControlsVisibleById(current=>({...current,[photoId]:true}));
  }
  function handleVideoPlay(photoId:string){
    setPlayingById(current=>({...current,[photoId]:true}));
    revealVideoControls(photoId);
  }
  function handleVideoPause(photoId:string){
    setPlayingById(current=>({...current,[photoId]:false}));
    showControlsAfterPlaybackStops(photoId);
  }
  function markMediaReady(photoId:string){setMediaReady(current=>current[photoId]?current:{...current,[photoId]:true});}
  const ur=language==="ur";
  return createPortal(<div className="family-reels-backdrop"><section className="family-reels-page" dir={ur?"rtl":"ltr"} role="dialog" aria-modal="true" aria-label="Apna Reels">
    <button type="button" className="family-reels-close" aria-label="Back" onClick={onClose}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /><path d="M9 12h12" /></svg></button>
    <h1 className="family-reels-heading">Apna Reels</h1>
    {shareMessage?<div className="family-reels-share-status" role="status">{shareMessage}</div>:null}
    {error?<div className="notice danger" role="alert">{error}<button type="button" className="btn-ghost" onClick={()=>void loadMore()}>{ur?"دوبارہ کوشش کریں":"Try again"}</button></div>:null}
    {!photos.length&&!loading&&!error?<div className="family-reels-empty">{ur?"ابھی خاندانی تصاویر یا ویڈیوز موجود نہیں ہیں۔":"No family photos or videos yet."}</div>:null}
    {photos.length?<div ref={feedRef} className="family-reels-feed" aria-label="Family photo reels" onScroll={event=>{const el=event.currentTarget;if(hasMore&&el.scrollTop+el.clientHeight>=el.scrollHeight-el.clientHeight)void loadMore();}}>
      {photos.flatMap((photo,index)=>[
      <article className="family-reels-slide" data-photo-id={photo.id} key={photo.id} onPointerMove={()=>photo.mediaType==="video"&&revealVideoControls(photo.id)} onTouchStart={()=>photo.mediaType==="video"&&revealVideoControls(photo.id)}>
        {photo.mediaType==="video"?<video ref={element=>{if(element)videoRefs.current.set(photo.id,element);else videoRefs.current.delete(photo.id);}} className="family-reels-image" src={photo.mediaUrl} aria-label={photo.caption||photo.memberName} autoPlay muted={soundOnPhotoId!==photo.id} loop playsInline onLoadedData={()=>markMediaReady(photo.id)} onCanPlay={()=>markMediaReady(photo.id)} onPlay={()=>handleVideoPlay(photo.id)} onPause={()=>handleVideoPause(photo.id)} onError={()=>markMediaReady(photo.id)} preload="metadata" />:<img className="family-reels-image" src={photo.mediaUrl} alt={photo.caption||photo.memberName} loading="lazy" onLoad={()=>markMediaReady(photo.id)} onError={()=>markMediaReady(photo.id)} />}
        {!mediaReady[photo.id]?<div className="family-reels-media-loading" role="status" aria-label="Loading media"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/></svg></div>:null}
        {photo.mediaType==="video"?<div className={`family-reels-video-controls${videoControlsVisibleById[photo.id]===false?" is-hidden":""}`} aria-hidden={videoControlsVisibleById[photo.id]===false}><button type="button" tabIndex={videoControlsVisibleById[photo.id]===false?-1:0} className="family-reels-video-control" aria-label={playingById[photo.id]===false?"Play video":"Pause video"} onClick={()=>toggleVideoPlayback(photo.id)}><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{playingById[photo.id]===false?<path d="m18 11 21 13-21 13V11Z" fill="currentColor"/>:<><path d="M18 13v22M30 13v22"/></>}</svg></button><button type="button" tabIndex={videoControlsVisibleById[photo.id]===false?-1:0} className="family-reels-video-control family-reels-mute-control" aria-label={soundOnPhotoId===photo.id?"Mute video":"Unmute video"} aria-pressed={soundOnPhotoId===photo.id} onClick={()=>{toggleVideoSound(photo.id);revealVideoControls(photo.id);}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/>{soundOnPhotoId===photo.id?<><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></>:<path d="m16 9 5 6m0-6-5 6"/>}</svg></button></div>:null}
        <div className="family-reels-shade" />
        <div className="family-reels-actions" aria-label="Photo actions">
          <button type="button" className={`family-reels-action${photo.liked?" is-liked":""}`} aria-label={photo.liked?"Unlike photo":"Like photo"} aria-pressed={photo.liked} disabled={busyLikeId===photo.id} onClick={()=>void toggleLike(photo.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg><span>{photo.likes}</span></button>
          <button type="button" className="family-reels-action" aria-label="Comments" onClick={()=>void openComments(photo.id)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg><span>Comments</span></button>
          <button type="button" className="family-reels-action" aria-label="Share photo" onClick={()=>void sharePhoto(photo)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg><span>Share</span></button>
        </div>
        <div className="family-reels-caption">
          <button type="button" className="family-reels-member-link" onClick={()=>onOpenMember(photo.memberId)}>{photo.memberName}{photo.memberUniqueId?<> {"·"} {photo.memberUniqueId}</>:null}</button>
          {photo.caption?<div className={`family-reels-caption-line${expandedCaptions[photo.id]?" expanded":""}`}><span>{photo.caption}</span>{photo.caption.length>46?<button type="button" onClick={()=>setExpandedCaptions(current=>({...current,[photo.id]:!current[photo.id]}))}>{expandedCaptions[photo.id]?"less":"more"}</button>:null}</div>:null}
        </div>
        {commentPhotoId===photo.id?<section className="family-reels-comments" aria-label="Photo comments" onClick={event=>event.stopPropagation()}>
          <header><strong>Comments</strong><button type="button" aria-label="Close comments" onClick={()=>setCommentPhotoId(null)}>{"×"}</button></header>
          {commentsError?<p className="family-reels-comment-error" role="alert">{commentsError}</p>:null}
          <div className="family-reels-comment-list">{commentsLoading?<p>Loading comments...</p>:comments.length?comments.map(comment=><article key={comment.id}><strong>{comment.author}</strong><span>{comment.body}</span></article>):<p>No comments yet.</p>}</div>
          <form onSubmit={event=>void postComment(event)}><input value={commentDraft} maxLength={500} onChange={event=>setCommentDraft(event.target.value)} placeholder="Add a comment..." aria-label="Add a comment"/><button type="submit" disabled={commentBusy||!commentDraft.trim()}>{commentBusy?"Posting...":"Post"}</button></form>
        </section>:null}
      </article>,
      ...((index+1)%5===0&&reelsAds.length?(()=>{const ad=reelsAds[Math.floor((index+1)/5-1)%reelsAds.length];return dismissedAdIds.includes(ad.id)?[]:[<BusinessVideoAd key={`business-ad-${index}-${ad.id}`} ad={ad} onDismiss={()=>setDismissedAdIds(current=>current.includes(ad.id)?current:[...current,ad.id])}/>];})():[])
      ])}
      {loading&&photos.length&&hasMore?<div className="family-reels-loading-spinner" role="status" aria-label="Loading more photos"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/></svg></div>:null}
      {!hasMore?<div className="family-reels-end">{ur?"تمام تصاویر دکھا دی گئیں":"You've reached the end of the gallery."}</div>:null}
    </div>:null}
    {loading&&!photos.length?<div className="family-reels-initial-spinner" role="status" aria-label="Loading family media"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/></svg></div>:null}
  </section></div>,document.body);
}

export function MemberGalleryReview({language,members}:{language:"en"|"ur";members:Member[]}){
 const c=copy[language];const [photos,setPhotos]=useState<MemberPhotoSubmission[]>([]);const [error,setError]=useState("");
 const [busyAction,setBusyAction]=useState("");
 async function load(){try{setPhotos(await listPendingMemberPhotos());setError("");}catch(e){setError(errMessage(e));}}
 async function reviewPhoto(id:string,decision:"approved"|"rejected"){const actionId=`${id}-${decision}`;setBusyAction(actionId);setError("");try{await reviewMemberPhoto(id,decision);await load();}catch(e){setError(errMessage(e));}finally{setBusyAction("");}}
 useEffect(()=>{void load();},[]);
 return <div className="list admin-profile-gallery-review">{error?<p className="notice danger">{error}</p>:null}{photos.map(p=>{const member=members.find(item=>item.id===p.memberId);return <article className="card admin-gallery-approval-card" key={p.id}>
   <div className="admin-gallery-approval-member"><img className="avatar" src={member?.photo||"https://placehold.co/96x96?text=Sajra"} alt=""/><div><strong>{member?.name??membersLabel(p.memberId)}</strong>{member?.uniqueId?<span>{member.uniqueId}</span>:null}</div></div>
   <div className="admin-gallery-approval-media"><span className="eyebrow">Family gallery submission</span>{p.mediaUrl?(p.mediaType==="video"?<video className="feature-photo" src={p.mediaUrl} controls playsInline preload="metadata" aria-label={p.caption??"Submitted family video"}/>:<img className="feature-photo" src={p.mediaUrl} alt={p.caption??"Submitted member photo"}/>):null}{p.caption?<p>{p.caption}</p>:null}</div>
   <div className="actions-row admin-gallery-approval-actions"><button className="btn" disabled={Boolean(busyAction)} onClick={()=>void reviewPhoto(p.id,"approved")}>{busyAction===`${p.id}-approved`?pendingLabel(language,busyAction):c.approve}</button><button className="btn-ghost danger" disabled={Boolean(busyAction)} onClick={()=>void reviewPhoto(p.id,"rejected")}>{busyAction===`${p.id}-rejected`?pendingLabel(language,busyAction):c.reject}</button></div>
 </article>;})}{!photos.length&&!error?<div className="empty">No pending family media.</div>:null}</div>;
}
function membersLabel(id:number){return `Member #${id}`;}

function CompetitionCard({item,isStaff,canManage,busy,activeActionId,actionStatus,members,winnerRecords,memberId,memberToken,activeQuiz,setActiveQuiz,answers,setAnswers,run,onDelete,onManage,refresh,onBroadcast,c,flow,language,openQuizPdf}:{item:Competition;isStaff:boolean;canManage:boolean;busy:boolean;activeActionId:string;actionStatus:(id:string)=>ReactNode;members:Member[];winnerRecords:QuizWinnerRecord[];memberId?:number;memberToken?:string;activeQuiz:ActiveQuiz|null;setActiveQuiz:(v:ActiveQuiz|null)=>void;answers:Record<string,number>;setAnswers:Dispatch<SetStateAction<Record<string,number>>>;run:(fn:()=>Promise<unknown>,success?:string,actionId?:string)=>Promise<boolean>;onDelete:(id:string)=>Promise<boolean>;onManage:(id:string,action:"publish"|"start_now"|"pause"|"resume"|"end"|"extend",minutes?:number)=>Promise<boolean>;refresh:()=>Promise<void>;onBroadcast?:(message:string,targetPage?:"quiz"|"committees")=>void;c:typeof copy.en;flow:QuizFlowCopy;language:"en"|"ur";openQuizPdf:(title:string,headers:string[],rows:string[][])=>void}) {
  const [entries,setEntries]=useState<QuizEntry[]>([]);
  const [quizReview,setQuizReview]=useState<{competitionId:string;title:string;score:number;questions:QuizAnswerReview[]}|null>(null);
  const [participantType,setParticipantType]=useState<"member"|"guest"|"">("");
  const [guestName,setGuestName]=useState("");
  const [guestFatherName,setGuestFatherName]=useState("");
  const [guestPhone,setGuestPhone]=useState("");
  const [memberLoginDraft,setMemberLoginDraft]=useState({uniqueId:"",password:""});
  const [handoverStatus,setHandoverStatus]=useState<"pending"|"contacted"|"handed_over">(item.prizeHandoverStatus??"pending");
  const [handoverNote,setHandoverNote]=useState(item.prizeHandoverNote??"");
  const [clock,setClock]=useState(Date.now());
  const [quizTick,setQuizTick]=useState(Date.now());
  const [questionIndex,setQuestionIndex]=useState(0);
  const [questionStartedAt,setQuestionStartedAt]=useState(0);
  const [questionTransitioning,setQuestionTransitioning]=useState(false);
  const questionAdvanceTimer=useRef<number|null>(null);
  const authenticatedMember=members.find((member)=>member.id===memberId);
  useEffect(()=>{if(item.status!=="open")return;const timer=window.setInterval(()=>setClock(Date.now()),1000);return()=>window.clearInterval(timer);},[item.status]);
  const runningQuiz=activeQuiz?.competitionId===item.id;
  useEffect(()=>{if(!runningQuiz||!activeQuiz)return;if(questionAdvanceTimer.current!==null)window.clearTimeout(questionAdvanceTimer.current);setQuestionTransitioning(false);const now=Date.now();setQuizTick(now);let restored=false;try{const saved=localStorage.getItem(`sajra-quiz-progress:${activeQuiz.entryId}`);if(saved){const progress=JSON.parse(saved) as {answers?:Record<string,number>;questionIndex?:number;questionStartedAt?:number};const restoredAnswers=progress.answers&&typeof progress.answers==="object"?Object.fromEntries(Object.entries(progress.answers).filter(([questionId,value])=>activeQuiz.questions.some(question=>question.id===questionId)&&Number.isInteger(value)&&value>=0)) as Record<string,number>:{};const restoredIndex=Number.isInteger(progress.questionIndex)?Math.max(0,Math.min(activeQuiz.questions.length,Number(progress.questionIndex))):0;const savedQuestionStarted=Number(progress.questionStartedAt);setAnswers(restoredAnswers);setQuestionIndex(restoredIndex);setQuestionStartedAt(Number.isFinite(savedQuestionStarted)&&now-savedQuestionStarted<activeQuiz.questionTimeSeconds*1000?savedQuestionStarted:now);restored=true;}}catch{/* Start from the server-stored question order if local progress is unavailable. */}if(!restored){setAnswers({});setQuestionIndex(0);setQuestionStartedAt(now);}const timer=window.setInterval(()=>setQuizTick(Date.now()),1000);return()=>window.clearInterval(timer);},[runningQuiz,activeQuiz?.entryId]);
  useEffect(()=>()=>{if(questionAdvanceTimer.current!==null)window.clearTimeout(questionAdvanceTimer.current);},[]);
  const advanceCurrentQuestion=useCallback((choiceIndex:number)=>{
    if(!activeQuiz||questionTransitioning)return;
    const question=activeQuiz.questions[questionIndex];
    if(!question)return;
    const nextAnswers={...answers,[question.id]:choiceIndex};setAnswers(nextAnswers);try{localStorage.setItem(`sajra-quiz-progress:${activeQuiz.entryId}`,JSON.stringify({answers:nextAnswers,questionIndex:Math.min(activeQuiz.questions.length,questionIndex+1),questionStartedAt:Date.now()+280}));}catch{/* The saved quiz attempt on the server can still be resumed. */}
    setQuestionTransitioning(true);
    questionAdvanceTimer.current=window.setTimeout(()=>{
      const nextIndex=Math.min(activeQuiz.questions.length,questionIndex+1);const nextQuestionStartedAt=Date.now();setQuestionIndex(nextIndex);setQuestionStartedAt(nextQuestionStartedAt);try{localStorage.setItem(`sajra-quiz-progress:${activeQuiz.entryId}`,JSON.stringify({answers:nextAnswers,questionIndex:nextIndex,questionStartedAt:nextQuestionStartedAt}));}catch{/* The server still keeps the attempt and question order. */}
      setQuestionTransitioning(false);
      questionAdvanceTimer.current=null;
    },280);
  },[activeQuiz,answers,questionIndex,questionTransitioning,setAnswers]);
  useEffect(()=>{if(isStaff) void listQuizEntries(item.id).then(rows=>setEntries(Array.isArray(rows)?rows.filter(entry=>entry&&typeof entry.id==="string"):[])).catch(()=>{});},[isStaff,item.id,item.winnerEntryId]);
  useEffect(()=>{setHandoverStatus(item.prizeHandoverStatus??"pending");setHandoverNote(item.prizeHandoverNote??"");},[item.prizeHandoverStatus,item.prizeHandoverNote]);
  const startsAt=Date.parse(item.startsAt), endsAt=Date.parse(item.endsAt);
  const entryOpen=item.status==="open"&&clock>=startsAt&&clock<=endsAt;
  const myEntry=item.myEntry??null;
  const attemptExpired=Boolean(myEntry?.startedAt&&!myEntry.submittedAt&&clock>Date.parse(myEntry.startedAt)+item.durationSeconds*1000);
  const canResumeAttempt=Boolean(myEntry?.startedAt&&!myEntry.submittedAt&&!attemptExpired&&item.status==="open");
  const canStartSavedEntry=Boolean(myEntry&&!myEntry.startedAt&&!myEntry.submittedAt&&entryOpen);
  const canJoinCompetition=Boolean(!myEntry&&entryOpen);
  const competitionStatusLabel=item.status==="paused"?"Paused":item.status==="closed"?"Ended":item.status==="open"?clock<startsAt?"Upcoming":clock<=endsAt?"Live":"Ended":item.status;
  const guestCanStart=Boolean(guestName.trim()&&guestFatherName.trim()&&guestPhone.trim()&&/^[+0-9().\-\s]{7,24}$/.test(guestPhone.trim()));
  const handoverLabels={pending:flow.pending,contacted:flow.contacted,handed_over:flow.handedOver};
  const memberAuthenticated=Boolean(memberId&&memberToken&&authenticatedMember);
  const activeQuizMember=activeQuiz?.memberId?members.find(member=>member.id===activeQuiz.memberId):undefined;
  const activeQuizFatherName=activeQuiz?.participantType==="member"?members.find(member=>member.id===activeQuizMember?.fatherId)?.name??"—":activeQuiz?.participantFatherName??"—";
  const winningEntry=item.winnerEntryId?entries.find((entry)=>entry.id===item.winnerEntryId):undefined;
  const currentQuestion=runningQuiz&&activeQuiz?activeQuiz.questions[questionIndex]:undefined;
  const allQuestionsAnswered=Boolean(activeQuiz&&activeQuiz.questions.every(question=>Number.isInteger(answers[question.id])&&answers[question.id]>=0));
  const questionSecondsLeft=runningQuiz&&activeQuiz?Math.max(0,Math.ceil((activeQuiz.questionTimeSeconds*1000-(quizTick-questionStartedAt))/1000)):0;
  const totalSecondsLeft=runningQuiz&&activeQuiz?Math.max(0,Math.ceil((activeQuiz.durationSeconds*1000-(quizTick-Date.parse(activeQuiz.startedAt)))/1000)):0;
  function exportEntriesCsv(){const quote=(value:unknown)=>`"${String(value??"").replace(/"/g,'""')}"`;const rows=[["Participant","Type","Father name","Score","Status","Started at","Submitted at"],...entries.map(entry=>[entry.memberName,entry.memberId?"Sajra member":"Guest",entry.participantFatherName??"",entry.score??"",entry.submittedAt?"Completed":entry.startedAt?"In progress":"Not started",entry.startedAt?new Date(entry.startedAt).toISOString():"",entry.submittedAt?new Date(entry.submittedAt).toISOString():""])];const csv="\uFEFF"+rows.map(row=>row.map(quote).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const anchor=document.createElement("a");anchor.href=url;anchor.download=`${item.title.trim().replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").toLowerCase()||"inami-muqabla"}-results.csv`;document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function submitCurrentQuiz(){
    if(!activeQuiz)return;
    const result=await submitQuiz({competitionId:item.id,entryId:activeQuiz.entryId,memberToken:activeQuiz.memberToken,guestToken:activeQuiz.guestToken,answers:activeQuiz.questions.map(question=>({questionId:question.id,choiceIndex:answers[question.id]??-1}))});
    const review=Array.isArray(result?.review)?result.review.filter(question=>question&&typeof question.question==="string"):[];
    const resultScore=Number(result?.entry?.score);
    setQuizReview({competitionId:item.id,title:item.title,score:Number.isFinite(resultScore)?resultScore:0,questions:review});
    try{localStorage.removeItem(`sajra-quiz-progress:${activeQuiz.entryId}`);}catch{/* The completed result remains saved on the server. */}
    setActiveQuiz(null);
  }
  return <article className="card feature-card competition-card">
    <div className="feature-card-heading competition-card-heading"><div><h2>{item.title}</h2>{item.description?<p>{item.description}</p>:null}</div></div>
    <p className="competition-summary"><strong>{item.prize}</strong><span>{competitionStatusLabel}</span><span>{item.entries??0} {isStaff?"entries":"participants"}</span></p>
    <p className="tree-sub competition-dates"><span>{c.start}: {new Date(item.startsAt).toLocaleString()}</span><span>{c.end}: {new Date(item.endsAt).toLocaleString()}</span></p>
    {!isStaff?<p className={`quiz-entry-countdown${entryOpen?" is-live":""}`} aria-live="polite">{item.status==="paused"?"Competition paused":item.status==="closed"||item.status==="completed"?c.quizClosed:clock<startsAt?`${c.startsIn} ${formatRemaining(startsAt-clock)}`:clock<=endsAt?`${c.closesIn} ${formatRemaining(endsAt-clock)}`:c.quizClosed}</p>:null}
    {!isStaff&&entryOpen&&!myEntry?<p className="quiz-attempt-status">Your attempt: Not started</p>:null}
    {!isStaff&&myEntry&&!myEntry.submittedAt?<p className={`quiz-attempt-status${attemptExpired?" is-expired":""}`}>Your attempt: {attemptExpired?"Time expired":myEntry.startedAt?"In progress":"Not started"}</p>:null}
    {!isStaff&&myEntry?.submittedAt?<section className="quiz-member-result" aria-label="Your quiz result"><strong>Quiz completed</strong><span>Your score: {myEntry.score??"—"}</span>{(()=>{const publishedRecord=winnerRecords.find(record=>record.sourceCompetitionId===item.id);const placement=item.winners?.find(winner=>winner.entryId===myEntry.id);return <>{placement?<span>{placement.place===1?"1st":placement.place===2?"2nd":"3rd"} prize: {placement.prizeLabel}</span>:null}{publishedRecord?.answerKey?.length?<button type="button" className="btn-ghost" onClick={()=>openQuizPdf(publishedRecord.title,[c.quiz,c.correctAnswer,"Options"],publishedRecord.answerKey!.map(question=>[question.question,question.correctAnswer,question.choices.join(" | ")]))}>View announced correct answers</button>:<p className="hint">Final answers and winners will appear after the admin announces the results.</p>}</>;})()}</section>:null}
    {!isStaff&&item.isWinner?<p className="notice success">{flow.winnerCongrats} <strong>{item.prize}</strong></p>:null}
    {!isStaff&&(canJoinCompetition||canStartSavedEntry||canResumeAttempt)&&!runningQuiz&&quizReview?.competitionId!==item.id?<div className="quiz-participant-picker">
      {!myEntry?<p className="quiz-participation-guide">Sajra members: choose Member and sign in with your Sajra ID and password. Visitors: choose Guest and enter your name and father’s name.</p>:null}
      {!myEntry&&!memberAuthenticated?<label>{c.participantType}<select className="field" value={participantType} onChange={event=>{const next=event.target.value as "member"|"guest"|"";setParticipantType(next);setGuestName("");setGuestFatherName("");setGuestPhone("");setMemberLoginDraft({uniqueId:"",password:""});}}><option value="" disabled>{c.participantType}</option><option value="member">{c.sajraMember}</option><option value="guest">{c.guest}</option></select></label>:null}
      {memberAuthenticated&&!myEntry?<p className="notice">{flow.memberIdentity}: <strong>{authenticatedMember?.name} · {authenticatedMember?.uniqueId}</strong></p>:!myEntry&&participantType==="member"?<>
        <label><span>{c.uniqueId}</span><input className="field" required autoComplete="username" value={memberLoginDraft.uniqueId} onChange={e=>setMemberLoginDraft(current=>({...current,uniqueId:e.target.value}))} placeholder={c.uniqueId}/></label>
        <label><span>{c.memberPassword}</span><input className="field" required type="password" autoComplete="current-password" value={memberLoginDraft.password} onChange={e=>setMemberLoginDraft(current=>({...current,password:e.target.value}))} placeholder={c.memberPassword}/></label>
      </>:!myEntry&&participantType==="guest"?<>
        <label><span>{c.otherName}</span><input className="field" value={guestName} maxLength={120} required onChange={e=>setGuestName(e.target.value)} placeholder="Participant name"/></label>
        <label><span>{flow.guestFatherName}</span><input className="field" value={guestFatherName} maxLength={120} required onChange={e=>setGuestFatherName(e.target.value)} placeholder={flow.guestFatherName}/></label>
        <label><span>{flow.guestPhone}</span><input className="field" type="tel" inputMode="tel" autoComplete="tel" value={guestPhone} maxLength={24} required pattern="[+0-9() .-]{7,24}" onChange={e=>setGuestPhone(e.target.value)} placeholder="Phone number"/></label>
      </>:null}
      <button className="btn" disabled={busy||(!myEntry&&(memberAuthenticated?!memberToken:participantType==="member"?!(memberLoginDraft.uniqueId.trim()&&memberLoginDraft.password):participantType==="guest"?!guestCanStart:true))} onClick={()=>void run(async()=>{
        let joiningMemberId:number|undefined=myEntry?.memberId??(memberAuthenticated?memberId:undefined);
        let joiningMemberToken=memberAuthenticated?memberToken:undefined;
        let joiningName=myEntry?.memberName??(memberAuthenticated?authenticatedMember?.name??"":guestName.trim());
        let joiningUniqueId=myEntry?.memberId?members.find(member=>member.id===myEntry.memberId)?.uniqueId??"":memberAuthenticated?authenticatedMember?.uniqueId??"":"";
        const joiningFather=myEntry?.participantFatherName??(participantType==="guest"?guestFatherName.trim():undefined);
        if(!myEntry&&!memberAuthenticated&&participantType==="member"){
          const credentials=await memberProfileLogin(memberLoginDraft.uniqueId.trim(),memberLoginDraft.password);
          if(credentials.setupRequired)throw new Error(c.memberSetupRequired);
          const authenticatedId=Number(credentials.member.id);
          if(!Number.isSafeInteger(authenticatedId)||authenticatedId<=0)throw new Error("Member login returned an invalid profile.");
          persistMemberProfileSession({token:credentials.sessionToken,expiresAt:Date.now()+MEMBER_PROFILE_SESSION_DURATION_MS,setupRequired:credentials.setupRequired,member:credentials.member});
          joiningMemberId=authenticatedId;joiningMemberToken=credentials.sessionToken;
          joiningName=String(credentials.member.name??members.find(member=>member.id===authenticatedId)?.name??"");
          joiningUniqueId=String(credentials.member.uniqueId??members.find(member=>member.id===authenticatedId)?.uniqueId??memberLoginDraft.uniqueId.trim());
        }
        if(!joiningName.trim())throw new Error("Could not load the participant name.");
        const guestToken=getQuizGuestToken();
        const entry=myEntry??await enterQuiz({competitionId:item.id,memberId:joiningMemberId??null,memberToken:joiningMemberToken,guestToken,participantName:joiningMemberId?undefined:joiningName,participantFatherName:joiningMemberId?undefined:joiningFather,participantPhone:joiningMemberId?undefined:guestPhone.trim()});
        const quiz=await startQuiz({competitionId:item.id,entryId:entry.id,memberToken:joiningMemberToken,guestToken});
        setQuizReview(null);setActiveQuiz({competitionId:item.id,...quiz,memberId:joiningMemberId,memberToken:joiningMemberToken,guestToken,participantName:joiningName,participantFatherName:joiningFather,participantType:joiningMemberId?"member":"guest",participantUniqueId:joiningUniqueId});setAnswers({});
      },"",`quiz-start-${item.id}`)}>{busy&&activeActionId===`quiz-start-${item.id}`?pendingLabel(language, activeActionId):myEntry?.startedAt?"Resume attempt":participantType==="member"&&!memberAuthenticated?flow.signIn:c.play}</button>{actionStatus(`quiz-start-${item.id}`)}
    </div>:null}
    {runningQuiz&&activeQuiz?<div className="quiz-questions quiz-question-runner">
      <p className="quiz-participation-summary"><strong>Participation Type: {activeQuiz.participantType==="member"?`Sajra ID: ${activeQuiz.participantUniqueId||"—"}`:"Guest"}</strong><span>Name: {activeQuiz.participantName}  -  Father: {activeQuizFatherName}</span></p>
      <div className="quiz-question-timer"><strong>{c.totalRemaining}: {formatRemaining(totalSecondsLeft*1000)}</strong>{currentQuestion?<span>{c.questionNumber} {questionIndex+1} / {activeQuiz.questions.length} · {c.remaining}: {questionSecondsLeft}s</span>:null}</div>
      {currentQuestion?<fieldset key={currentQuestion.id} className={questionTransitioning?"is-leaving":""} aria-busy={questionTransitioning}><legend>{questionIndex+1}. {currentQuestion.prompt}</legend>{currentQuestion.choices.map((choice,index)=><label key={`${currentQuestion.id}-${index}`}><input type="radio" name={currentQuestion.id} checked={answers[currentQuestion.id]===index} disabled={questionTransitioning} onChange={()=>advanceCurrentQuestion(index)}/>{choice}</label>)}</fieldset>:<p className="hint">{c.finishQuestions}</p>}
      <button className="btn" disabled={busy||questionIndex<activeQuiz.questions.length||!allQuestionsAnswered} onClick={()=>void run(submitCurrentQuiz,"Answers submitted.",`quiz-submit-${item.id}`)}>{busy&&activeActionId===`quiz-submit-${item.id}`?pendingLabel(language, activeActionId):c.send}</button>
    </div>:null}{actionStatus(`quiz-submit-${item.id}`)}
{quizReview?.competitionId===item.id?<section className="quiz-review-panel"><div className="quiz-review-heading"><strong>{c.resultScore}: {quizReview.score} / {quizReview.questions.length}</strong><button type="button" className="btn-ghost quiz-download-icon" aria-label={c.downloadMyResult} title={c.downloadMyResult} onClick={()=>openQuizPdf(quizReview.title,[c.quiz,c.yourAnswer,c.outcome],quizReview.questions.map(question=>[question.question,question.selectedAnswer,question.isCorrect?c.correct:c.incorrect]))}><DownloadIcon/></button></div><ol>{quizReview.questions.map((question,index)=><li key={`${item.id}-review-${index}`}><div><strong>{index+1}. {question.question}</strong><span>{c.yourAnswer}: {question.selectedAnswer||"—"}</span></div><strong className={question.isCorrect?"quiz-answer-correct":"quiz-answer-incorrect"}>{question.isCorrect?c.correct:c.incorrect}</strong></li>)}</ol></section>:null}
    {canManage?<>
      <div className="quiz-admin-controls">
        {item.status==="draft"?<><button type="button" className="btn-ghost" disabled={busy} onClick={()=>void onManage(item.id,"publish")}>Publish schedule</button><button type="button" className="btn" disabled={busy} onClick={()=>void onManage(item.id,"start_now")}>Start now</button></>:null}
        {item.status==="open"?<><button type="button" className="btn-ghost" disabled={busy} onClick={()=>void onManage(item.id,"pause")}>Pause</button><button type="button" className="btn-ghost danger" disabled={busy} onClick={()=>{if(window.confirm("End this competition now? Participants will not be able to continue unfinished attempts."))void onManage(item.id,"end");}}>End now</button><span className="quiz-extend-actions"><span>Extend entry window:</span>{[15,30,60].map(minutes=><button type="button" className="btn-ghost" key={minutes} disabled={busy} onClick={()=>void onManage(item.id,"extend",minutes)}>+{minutes} min</button>)}</span></>:null}
        {item.status==="paused"?<><button type="button" className="btn" disabled={busy} onClick={()=>void onManage(item.id,"resume")}>Resume</button><button type="button" className="btn-ghost danger" disabled={busy} onClick={()=>{if(window.confirm("End this competition now?"))void onManage(item.id,"end");}}>End now</button></>:null}
        {item.status==="closed"&&!item.winnerEntryId?<button type="button" className="btn-ghost" disabled={busy||!entries.some(entry=>entry.submittedAt)} onClick={()=>void run(async()=>{const result=await chooseQuizWinner(item.id);const top=result.winners.map((placement,index)=>`${index+1}. ${placement.memberName} (${placement.score??0})`).join("; ");onBroadcast?.(`Inami Muqabla top three: ${top}. Quiz: ${item.title}.`.slice(0,180),"quiz");await refresh();},"Top three winners announced to visitors.",`quiz-winner-${item.id}`)}>{c.winner}</button>:null}
        <button type="button" className="btn-ghost" disabled={!entries.length} onClick={exportEntriesCsv}>Export results CSV</button>{actionStatus(`quiz-control-${item.id}`)}
      </div>
      <div className="actions-row"><div className="feature-action-stack"><button className="btn-ghost" disabled={busy||item.status!=="open"||Date.now()<Date.parse(item.endsAt)} title={Date.now()<Date.parse(item.endsAt)?"Available after the quiz closes":""} onClick={()=>void run(async()=>{const result=await chooseQuizWinner(item.id);const top=result.winners.map((placement,index)=>`${index+1}. ${placement.memberName} (${placement.score??0})`).join("; ");onBroadcast?.(`Inami Muqabla top three: ${top}. Quiz: ${item.title}.`.slice(0,180),"quiz");await refresh();},"Top three winners announced to visitors.",`quiz-winner-${item.id}`)}>{busy&&activeActionId===`quiz-winner-${item.id}`?pendingLabel(language, activeActionId):c.winner}</button>{actionStatus(`quiz-winner-${item.id}`)}</div>{entries.map(entry=>{const uniqueId=entry.memberId?members.find(member=>member.id===entry.memberId)?.uniqueId:null;return <span className="tree-sub" key={entry.id}>{entry.memberName}{entry.memberId?uniqueId?` (${quizFlowCopy[language].uniqueId}: ${uniqueId})`:` (${c.sajraMember})`:` (${flow.guestLabel}${entry.participantFatherName?`, ${flow.fatherLabel}: ${entry.participantFatherName}`:""})`}: {entry.score??"—"}{item.winners?.some((placement)=>placement.entryId===entry.id)?` · ${item.winners.find((placement)=>placement.entryId===entry.id)?.place}${item.winners.find((placement)=>placement.entryId===entry.id)?.place===1?"st":item.winners.find((placement)=>placement.entryId===entry.id)?.place===2?"nd":"rd"} Prize`:""}{!entry.memberId&&entry.participantContact?` · ${language==="ur"?"رابطہ نمبر":"Contact number"}: ${entry.participantContact}`:""}</span>;})}</div>
      <section className="quiz-participant-results" aria-label="Participant results"><h3>Participant results ({entries.length})</h3>{entries.length?<div className="quiz-results-table-wrap"><table className="quiz-results-table"><thead><tr><th>Participant</th><th>Type / ID</th><th>Status</th><th>Score</th><th>Submitted</th></tr></thead><tbody>{entries.map(entry=>{const uniqueId=entry.memberId?members.find(member=>member.id===entry.memberId)?.uniqueId:null;return <tr key={`result-${entry.id}`}><td>{entry.memberName}{entry.participantFatherName?` · ${entry.participantFatherName}`:""}</td><td>{entry.memberId?`Sajra member${uniqueId?` · ${uniqueId}`:""}`:"Guest"}</td><td>{entry.submittedAt?"Completed":entry.startedAt?"In progress":"Not started"}</td><td>{entry.score??"—"}</td><td>{entry.submittedAt?new Date(entry.submittedAt).toLocaleString():"—"}</td></tr>;})}</tbody></table></div>:<p className="hint">No participants have joined this competition yet.</p>}</section>
      <div className="actions-row quiz-admin-actions"><button type="button" className="btn-ghost danger quiz-cancel-button" disabled={busy} onClick={()=>{if(window.confirm(`${c.deleteQuizConfirm}\n\nCancel quiz?`))void onDelete(item.id);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg> {busy&&activeActionId===`quiz-delete-${item.id}`?pendingLabel(language,activeActionId):"Cancel quiz"}</button></div>
      {item.winnerEntryId?<div className="card quiz-handover-panel"><h3>{flow.winnerLabel}: {item.winnerName??entries.find(entry=>entry.id===item.winnerEntryId)?.memberName??"—"}{entries.find(entry=>entry.id===item.winnerEntryId)?.memberId?` · ${quizFlowCopy[language].uniqueId}: ${members.find(member=>member.id===entries.find(entry=>entry.id===item.winnerEntryId)?.memberId)?.uniqueId??"—"}`:` · ${flow.guestLabel}`}{!entries.find(entry=>entry.id===item.winnerEntryId)?.memberId&&(item.winnerFatherName||entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName)?` (${flow.fatherLabel}: ${item.winnerFatherName??entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName})`:""} · {item.winnerScore??entries.find(entry=>entry.id===item.winnerEntryId)?.score??"—"}</h3>{item.winners?.length?<ol className="quiz-podium-list">{item.winners.map((placement,index)=><li key={placement.entryId}><strong>{index===0?flow.firstPrize:index===1?flow.secondPrize:flow.thirdPrize}</strong><span>{placement.memberName}{placement.participantType==="member"&&placement.memberUniqueId?` · ${quizFlowCopy[language].uniqueId}: ${placement.memberUniqueId}`:placement.participantType==="guest"?` · ${flow.guestLabel}${placement.participantFatherName?` · ${flow.fatherLabel}: ${placement.participantFatherName}`:""}`:""}</span><b>{placement.score??"—"}</b></li>)}</ol>:null}<p>{flow.handoverStatus}: {handoverLabels[handoverStatus]}</p><label className="quiz-handover-note">{flow.handoverNote}<textarea className="field textarea" value={handoverNote} maxLength={1000} onChange={e=>setHandoverNote(e.target.value)}/></label><div className="actions-row"><select value={handoverStatus} onChange={e=>setHandoverStatus(e.target.value as typeof handoverStatus)}><option value="pending">{flow.pending}</option><option value="contacted">{flow.contacted}</option><option value="handed_over">{flow.handedOver}</option></select><div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={()=>void run(()=>setQuizPrizeHandover({competitionId:item.id,status:handoverStatus,note:handoverNote}),"Prize handover status saved.",`quiz-handover-${item.id}`)}>{busy&&activeActionId===`quiz-handover-${item.id}`?pendingLabel(language, activeActionId):flow.saveHandover}</button>{actionStatus(`quiz-handover-${item.id}`)}</div></div></div>:null}
    </>:null}
  </article>;
}
export function MemberGallery({member,language,onSubmitted,showInlineUpload=false,canDelete=false,canUpload=false,memberToken}:{member:Member;language:"en"|"ur";onSubmitted?:()=>void;showInlineUpload?:boolean;canDelete?:boolean;canUpload?:boolean;memberToken?:string}){
 const c=copy[language]; const [photos,setPhotos]=useState<MemberPhotoSubmission[]>([]); const [open,setOpen]=useState(false);
 const [uploadOpen,setUploadOpen]=useState(false);
 const [file,setFile]=useState<File|null>(null); const [caption,setCaption]=useState(""); const [message,setMessage]=useState(""); const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
 const [deletingId,setDeletingId]=useState<string|null>(null);
 const [selectedIndex,setSelectedIndex]=useState<number|null>(null); const [zoom,setZoom]=useState(1); const [pan,setPan]=useState({x:0,y:0});
 const panStart=useRef<{x:number;y:number;pointerX:number;pointerY:number}|null>(null); const swipeStart=useRef<number|null>(null); const fileInput=useRef<HTMLInputElement>(null);
 async function refresh(){try{setError("");setPhotos(await listMemberPhotos(member.id));}catch(e){setError(errMessage(e));}}
 useEffect(()=>{void refresh();},[member.id]);
 useEffect(()=>{const onGalleryActivity=(event:Event)=>{const update=(event as CustomEvent<MemberGalleryActivityUpdate>).detail;if(update?.memberId!==member.id)return;setPhotos(current=>current.map(photo=>photo.id===update.photoId?{...photo,likes:update.likes??photo.likes,liked:update.liked??photo.liked,commentCount:update.commentCount??photo.commentCount,shares:update.shares??photo.shares,views:update.views??photo.views}:photo));};window.addEventListener(MEMBER_GALLERY_ACTIVITY_EVENT,onGalleryActivity);return()=>window.removeEventListener(MEMBER_GALLERY_ACTIVITY_EVENT,onGalleryActivity);},[member.id]);
 useEffect(()=>{if(!open)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape"){if(selectedIndex!==null)setSelectedIndex(null);else setOpen(false);}if(selectedIndex!==null&&event.key==="ArrowLeft")movePhoto(-1);if(selectedIndex!==null&&event.key==="ArrowRight")movePhoto(1);};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[open,selectedIndex,photos.length]);
 function choosePhoto(index:number){setSelectedIndex(index);setZoom(1);setPan({x:0,y:0});}
 function movePhoto(direction:number){if(!photos.length)return;setSelectedIndex(index=>index===null?null:(index+direction+photos.length)%photos.length);setZoom(1);setPan({x:0,y:0});}
 async function removePhoto(photo:MemberPhotoSubmission){if(!canDelete||!window.confirm(`Permanently delete this photo from ${member.name}'s gallery?`))return;setDeletingId(photo.id);setError("");try{await deleteMemberPhoto(photo.id,member.id,memberToken);setPhotos(current=>current.filter(item=>item.id!==photo.id));setSelectedIndex(null);}catch(e){setError(errMessage(e));}finally{setDeletingId(null);}}
 const captionWordCount=caption.trim()?caption.trim().split(/\s+/).length:0;
 function validateGalleryFile(nextFile:File|null){if(!nextFile){setFile(null);return;}const isVideo=nextFile.type.toLowerCase().startsWith("video/");const maximum=isVideo?5*1024*1024:200*1024;if(nextFile.size>maximum){setFile(null);setError(`${isVideo?"Video":"Image"} is too large. Maximum size is ${isVideo?"5 MB":"200 KB"}.`);if(fileInput.current)fileInput.current.value="";return;}setError("");setFile(nextFile);}
 async function submitPhoto(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!file||captionWordCount>15)return;if(!memberToken?.trim()){setError("Your Sajra member session is missing or expired. Sign in with your member ID again before uploading.");return;}setBusy(true);setError("");try{const up=await uploadFamilyFeatureMedia(file,"member_photo",member.id,memberToken);await submitMemberPhoto({memberId:member.id,memberToken,caption,mediaPath:up.path,mediaType:up.type});setMessage(c.pending);setFile(null);setCaption("");if(fileInput.current)fileInput.current.value="";onSubmitted?.();}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 const uploadForm=<form className="feature-form member-gallery-upload" onSubmit={submitPhoto}>
   <label>{c.uploadPhoto}<input ref={fileInput} required type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/3gpp,video/3gpp2,video/x-m4v" onChange={e=>validateGalleryFile(e.target.files?.[0]??null)}/><small className="muted">Photos up to 200 KB; videos up to 5 MB.</small></label>
   <label>{c.caption}<input value={caption} maxLength={300} onChange={e=>{const value=e.target.value;if(!value.trim()||value.trim().split(/\s+/).length<=15)setCaption(value);}}/></label>
   <small className="member-gallery-caption-limit">Maximum 15 words ({captionWordCount}/15).</small>
   <button className="btn" disabled={busy||!file||captionWordCount>15}>{busy?(language==="ur"?"جمع ہو رہا ہے...":"Submitting..."):c.submit}</button>
   {file?<div className="member-gallery-file-picked"><span>{c.selectedPhoto}: {file.name}</span><button type="button" className="btn-ghost" onClick={()=>{setFile(null);if(fileInput.current)fileInput.current.value="";}}>×</button></div>:null}
 </form>;
 return <>
   {!showInlineUpload?<button type="button" className="icon-btn member-gallery-trigger" aria-label={`${c.gallery} (${photos.length})`} title={c.gallery} onClick={()=>{setOpen(true);setMessage("");void refresh();}}>
     <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg><span className="member-gallery-label">{c.gallery}</span><span className="member-gallery-count">{photos.length}</span>
   </button>:null}
   {showInlineUpload?<section className="member-gallery-inline-upload"><h2>{c.addPhoto}</h2>{error?<p className="notice danger">{error}</p>:null}{message?<p className="notice success">{message}</p>:null}{uploadForm}</section>:null}
   {open?createPortal(<div className="modal-backdrop member-gallery-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setOpen(false);setUploadOpen(false);}}}>
     <section className="modal-card member-gallery-modal" role="dialog" aria-modal="true" aria-labelledby="member-gallery-title" dir={language==="ur"?"rtl":"ltr"}>
       <header className="modal-head"><div><h2 id="member-gallery-title">{c.gallery}</h2><p>{c.galleryIntro}</p></div><button type="button" className="icon-btn popup-close-button" aria-label={c.closeGallery} onClick={()=>{setOpen(false);setUploadOpen(false);}}>×</button></header>
       {error?<p className="notice danger">{error}</p>:null}
       {message?<p className="notice success">{message}</p>:null}
       {canUpload&&!uploadOpen?<div className="member-gallery-modal-actions"><button type="button" className="btn" aria-expanded={false} onClick={()=>{setUploadOpen(true);setError("");}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>{c.addPhoto}</button></div>:null}
       {canUpload&&uploadOpen?<section className="member-gallery-upload-panel"><h3>{c.addPhoto}</h3>{uploadForm}</section>:null}
       <div className="member-gallery-grid" aria-label={c.gallery}>
       {photos.map((photo,index)=><div className="member-gallery-tile" key={photo.id}><button type="button" className="member-gallery-thumb" onClick={()=>choosePhoto(index)} aria-label={`${c.gallery}: ${photo.caption||member.name}`}>
           <span className="member-gallery-media-frame">{photo.mediaUrl?(photo.mediaType==="video"?<video src={photo.mediaUrl} muted playsInline preload="metadata" aria-label={photo.caption||member.name}/>:<img src={photo.mediaUrl} alt="" loading="lazy"/>):null}</span>{photo.caption?<span className="member-gallery-caption">{photo.caption}</span>:null}<MemberGalleryStats photo={photo}/>
         </button>{canDelete?<button type="button" className="member-gallery-delete" aria-label={`Delete photo from ${member.name}'s gallery`} title="Delete photo" disabled={deletingId===photo.id} onClick={()=>void removePhoto(photo)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>:null}</div>)}
         {!photos.length?<div className="empty">{c.noMemberPhoto}</div>:null}
       </div>
     </section>
     {selectedIndex!==null&&photos[selectedIndex]?.mediaUrl?<div className="lightbox-backdrop member-gallery-lightbox" onClick={()=>setSelectedIndex(null)}>
       <div className="lightbox-toolbar" onClick={e=>e.stopPropagation()}>
         {canDelete&&selectedIndex!==null?<button type="button" className="member-gallery-delete member-gallery-delete-toolbar" aria-label={`Delete photo from ${member.name}'s gallery`} title="Delete photo" disabled={deletingId===photos[selectedIndex]?.id} onClick={()=>{const photo=photos[selectedIndex];if(photo)void removePhoto(photo);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>:null}
         <button type="button" className="icon-btn" aria-label={c.zoomOut} onClick={()=>{setZoom(z=>Math.max(1,Number((z-0.25).toFixed(2))));setPan({x:0,y:0});}}>−</button>
         <button type="button" className="icon-btn" aria-label={c.zoomReset} onClick={()=>{setZoom(1);setPan({x:0,y:0});}}>{Math.round(zoom*100)}%</button>
         <button type="button" className="icon-btn" aria-label={c.zoomIn} onClick={()=>setZoom(z=>Math.min(4,Number((z+0.25).toFixed(2))))}>+</button>
         <button type="button" className="close-btn icon-btn popup-close-button" aria-label={c.closeGallery} onClick={()=>setSelectedIndex(null)}>×</button>
       </div>
       {photos.length>1?<button type="button" className="lightbox-nav lightbox-nav-prev" aria-label={c.previousPhoto} onClick={e=>{e.stopPropagation();movePhoto(-1);}}>‹</button>:null}
       <div className="lightbox-viewport" onClick={e=>e.stopPropagation()} onWheel={e=>{e.preventDefault();setZoom(z=>Math.min(4,Math.max(1,Number((z-e.deltaY*0.001).toFixed(2)))));}} onTouchStart={e=>{swipeStart.current=e.touches[0]?.clientX??null;}} onTouchEnd={e=>{const start=swipeStart.current;swipeStart.current=null;if(start===null||zoom>1||photos.length<2)return;const delta=e.changedTouches[0].clientX-start;if(Math.abs(delta)>55)movePhoto(delta<0?1:-1);}} onPointerDown={e=>{if(zoom<=1)return;panStart.current={x:pan.x,y:pan.y,pointerX:e.clientX,pointerY:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{const start=panStart.current;if(!start)return;setPan({x:start.x+e.clientX-start.pointerX,y:start.y+e.clientY-start.pointerY});}} onPointerUp={()=>{panStart.current=null;}}>
       {photos[selectedIndex].mediaType==="video"?<video src={photos[selectedIndex].mediaUrl!} aria-label={photos[selectedIndex].caption||member.name} controls playsInline autoPlay style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`}}/>:<img src={photos[selectedIndex].mediaUrl!} alt={photos[selectedIndex].caption||member.name} style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`}}/>}
       </div>
       {photos.length>1?<button type="button" className="lightbox-nav lightbox-nav-next" aria-label={c.nextPhoto} onClick={e=>{e.stopPropagation();movePhoto(1);}}>›</button>:null}
       {photos[selectedIndex].caption?<div className="lightbox-caption">{photos[selectedIndex].caption}</div>:null}
     </div>:null}
   </div>,document.body):null}
 </>;
}

function MemberGalleryStats({photo}:{photo:MemberPhotoSubmission}){
 const likes=photo.likes??0,comments=photo.commentCount??0,shares=photo.shares??0,views=photo.views??0;
 return <span className="member-gallery-stats" aria-label={`Likes ${likes}, comments ${comments}, shares ${shares}, views ${views}`}>
   <span title={`Likes: ${likes}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>{likes}</span>
   <span title={`Comments: ${comments}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg>{comments}</span>
   <span title={`Shares: ${shares}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 15 22l-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg>{shares}</span>
   <span title={`Views: ${views}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>{views}</span>
 </span>;
}
