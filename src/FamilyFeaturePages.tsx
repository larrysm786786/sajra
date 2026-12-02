import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FormEvent } from "react";
import type { Member } from "./types";
import {
  chooseQuizWinner, createCommittee, createCompetition, deleteCommittee, deleteCompetition, enterQuiz, getQuizGuestToken, joinCommittee,
  listCommittees, listCompetitions, listMemberPhotos, listPendingMemberPhotos, listQuizEntries,
  lockCommittee, markCommitteeContribution, markCommitteePayout, reviewCommitteeMember,
  reviewMemberPhoto, setCommitteeStatus, setCompetitionStatus, startQuiz,
  submitMemberPhoto, submitQuiz, uploadFamilyFeatureMedia, requestQuizGuestOtp, verifyQuizGuestOtp, setQuizPrizeHandover, deleteMemberPhoto
} from "./familyFeatures";
import type { Competition, MemberPhotoSubmission, PublicQuizQuestion, SavingsCommittee } from "./familyFeatures";

type Props = { page: "quiz" | "committees"; members: Member[]; isStaff: boolean; canManage: boolean; memberId?: number; memberToken?: string; language: "en" | "ur" };
const copy = {
  en: {
    quiz:"Inami muqabla", committees:"Family Committee", title:"Title",
    quizIntro:"Take part in a short quiz about Sajra and family history. Sajra members and guests can both join.", winnerList:"Inami Muqabla winners",
    committeeIntro:"Track monthly contributions and the agreed payout order. Payments are arranged separately by participants.",
    gallery:"Gallery", galleryIntro:"Browse approved family photos.", closeGallery:"Close gallery", zoomIn:"Zoom in", zoomOut:"Zoom out", zoomReset:"Reset zoom", previousPhoto:"Previous photo", nextPhoto:"Next photo", noMemberPhoto:"No approved photos yet.",
    uploadPhoto:"Choose a family photo", addPhoto:"Add a family photo", selectedPhoto:"Selected photo", caption:"Photo caption (optional)", submit:"Send photo for review", pending:"Photo sent to the admin/editor for review.", emptyGallery:"No approved photos in this member’s gallery yet.",
    competition:"Add Inami muqabla", quizDescription:"About this quiz", prize:"Prize", start:"Quiz opens", end:"Quiz closes", duration:"Time allowed (minutes)",
    questions:"Quiz questions (one per line: question | option 1 | option 2 | correct option number)",
    questionsHelp:"Add at least 3 questions. Use 1 for the first correct option, 2 for the second, and so on.", minimumQuestions:"Please add at least 3 complete questions before publishing.", create:"Publish quiz", enter:"Join quiz", play:"Start quiz", send:"Submit answers", winner:"Select winner", deleteQuiz:"Delete quiz", deleteQuizConfirm:"Delete this quiz and all its entries? This cannot be undone.",
    searchMembers:"Search Sajra members by name or ID", chooseMember:"Select a member from the results", otherToggle:"I’m not in the Sajra family tree", otherName:"Participant name", otherPlaceholder:"Enter your full name", noMemberMatches:"No matching Sajra members. You can join as a guest.", selectedMember:"Selected Sajra member", guestLabel:"Guest participant", changeParticipant:"Choose a Sajra member instead", quizOpensAt:"Entries open", quizClosed:"The entry period for this quiz has ended.", startsIn:"Quiz opens in", closesIn:"Quiz closes in", quizLiveNow:"Quiz is open now", noQuiz:"No prize quizzes are available right now.",
    committee:"Create a family savings committee", amount:"Monthly contribution per person (₹)", starts:"First monthly cycle", description:"How this committee will work", createCommittee:"Open committee for requests", join:"Request to join", lock:"Approve participants and draw the payout order", approve:"Approve", reject:"Reject", cycle:"Monthly payout schedule", contributions:"Mark contribution received", payout:"Mark payout paid", pause:"Pause committee", deleteCommittee:"Delete committee", deleteCommitteeConfirm:"Permanently delete “{title}” and all its participant, contribution, and payout records? This cannot be undone.", deletingCommittee:"Deleting…", committeeDeleted:"Committee permanently deleted.", emptyCommittee:"No family committees are open right now.", members:"Participant", state:"Status", score:"Score", draw:"Payout order", refresh:"Refresh", loading:"Loading…", error:"Action could not be completed."
  },
  ur: {
    quiz:"Inami muqabla", committees:"خاندانی کمیٹی", title:"عنوان",
    quizIntro:"سجرا اور خاندانی تاریخ کے بارے میں کوئز میں حصہ لیں۔ خاندان کے افراد اور دوسرے مہمان بھی شامل ہو سکتے ہیں۔", winnerList:"انعامی مقابلے کے فاتحین",
    committeeIntro:"ماہانہ قسطوں اور طے شدہ ادائیگی کی ترتیب کا ریکارڈ رکھیں۔ رقم کی ادائیگی شرکاء الگ سے کریں گے۔",
    gallery:"خاندانی تصاویر کی گیلری", galleryIntro:"منظور شدہ خاندانی تصاویر دیکھیں۔", closeGallery:"گیلری بند کریں", zoomIn:"تصویر بڑی کریں", zoomOut:"تصویر چھوٹی کریں", zoomReset:"اصل سائز دکھائیں", previousPhoto:"پچھلی تصویر", nextPhoto:"اگلی تصویر", noMemberPhoto:"ابھی کوئی منظور شدہ تصویر نہیں ہے۔",
    uploadPhoto:"خاندانی تصویر منتخب کریں", addPhoto:"خاندانی تصویر شامل کریں", selectedPhoto:"منتخب تصویر", caption:"تصویر کا کیپشن (اختیاری)", submit:"جائزے کے لیے تصویر بھیجیں", pending:"تصویر ایڈمن/ایڈیٹر کے جائزے کے لیے بھیج دی گئی ہے۔", emptyGallery:"اس رکن کی گیلری میں ابھی منظور شدہ تصاویر نہیں ہیں۔",
    competition:"Add Inami muqabla", quizDescription:"کوئز کا تعارف", prize:"انعام", start:"کوئز شروع ہونے کا وقت", end:"کوئز بند ہونے کا وقت", duration:"کوئز کے لیے وقت (منٹ)",
    questions:"سوالات (ہر سطر: سوال | جواب 1 | جواب 2 | درست جواب کا نمبر)", questionsHelp:"کم از کم 3 مکمل سوالات شامل کریں۔ پہلے درست جواب کے لیے 1، دوسرے کے لیے 2 لکھیں۔", minimumQuestions:"کوئز شائع کرنے سے پہلے کم از کم 3 مکمل سوالات شامل کریں۔", create:"کوئز شائع کریں",
    enter:"کوئز میں شامل ہوں", play:"کوئز شروع کریں", send:"جوابات جمع کریں", winner:"فاتح منتخب کریں", deleteQuiz:"کوئز حذف کریں", deleteQuizConfirm:"کیا یہ کوئز اور اس کے تمام اندراجات حذف کر دیں؟ یہ عمل واپس نہیں ہو سکتا۔",
    searchMembers:"سجرا کے ارکان کو نام یا آئی ڈی سے تلاش کریں", chooseMember:"نتائج میں سے رکن منتخب کریں", otherToggle:"میں سجرا فیملی ٹری میں شامل نہیں ہوں", otherName:"شرکاء کا نام", otherPlaceholder:"اپنا پورا نام لکھیں", noMemberMatches:"سجرا کا رکن نہیں ملا۔ مہمان کے طور پر شامل ہو سکتے ہیں۔", selectedMember:"منتخب رکن", guestLabel:"مہمان شریک", changeParticipant:"سجرا کا رکن منتخب کریں", quizOpensAt:"شرکت شروع ہوگی", quizClosed:"اس کوئز میں شرکت کا وقت ختم ہو چکا ہے۔", startsIn:"شروع ہونے میں", closesIn:"بند ہونے میں", quizLiveNow:"کوئز ابھی جاری ہے", noQuiz:"اس وقت کوئی انعامی کوئز دستیاب نہیں۔",
    committee:"خاندانی بچت کمیٹی بنائیں", amount:"ہر شریک کی ماہانہ قسط (₹)", starts:"پہلے ماہانہ دور کی تاریخ", description:"کمیٹی کے طریقۂ کار کی تفصیل", createCommittee:"شرکت کی درخواستیں کھولیں", join:"شامل ہونے کی درخواست", lock:"شرکاء منظور کرکے ادائیگی کی ترتیب نکالیں", approve:"منظور کریں", reject:"مسترد کریں", cycle:"ماہانہ ادائیگی کا شیڈول", contributions:"قسط وصول ہونے کی تصدیق کریں", payout:"ادائیگی کی تصدیق کریں", pause:"کمیٹی روکیں", deleteCommittee:"کمیٹی حذف کریں", deleteCommitteeConfirm:"کیا آپ “{title}” اور اس کے تمام شرکاء، قسطوں اور ادائیگیوں کا ریکارڈ مستقل طور پر حذف کرنا چاہتے ہیں؟ یہ واپس نہیں ہو سکے گا۔", deletingCommittee:"حذف ہو رہی ہے…", committeeDeleted:"کمیٹی مستقل طور پر حذف کر دی گئی۔", emptyCommittee:"ابھی کوئی خاندانی کمیٹی کھلی نہیں ہے۔", members:"شریک", state:"حالت", score:"اسکور", draw:"ادائیگی کی ترتیب", refresh:"تازہ کریں", loading:"لوڈ ہو رہا ہے…", error:"یہ عمل مکمل نہیں ہو سکا۔"
  }
};

const quizFlowCopy = {
  en: { guestFatherName:"Father name", guestPhone:"Phone number (optional; include country code)", phoneOptionalHint:"Phone is optional. Without it, you will not receive SMS and this entry stays linked to this browser.", skipPhone:"Continue without phone", sendCode:"Send SMS code", smsCode:"SMS verification code", verifyCode:"Verify phone", verified:"Phone verified", memberIdentity:"Logged-in Sajra member", winnerCongrats:"Congratulations! You won this Inami muqabla. Sign in with the same account or phone to see this notice.", winnerLabel:"Winner", winnerContact:"Verified/contact number", handoverStatus:"Prize handover", handoverNote:"Handover note", saveHandover:"Save handover update", pending:"Pending", contacted:"Winner contacted", handedOver:"Prize handed over", memberLoginRequired:"Log in with your Sajra Unique ID to participate as a family member.", fatherLabel:"Father" },
  ur: { guestFatherName:"والد کا نام", guestPhone:"فون نمبر (اختیاری، کنٹری کوڈ کے ساتھ)", phoneOptionalHint:"فون نمبر اختیاری ہے۔ اس کے بغیر SMS نہیں ملے گا اور یہ اندراج اسی براؤزر سے منسلک رہے گا۔", skipPhone:"فون نمبر کے بغیر جاری رکھیں", sendCode:"SMS کوڈ بھیجیں", smsCode:"SMS تصدیقی کوڈ", verifyCode:"فون کی تصدیق کریں", verified:"فون کی تصدیق ہوگئی", memberIdentity:"لاگ اِن شدہ سجرا رکن", winnerCongrats:"مبارک ہو! آپ نے یہ انعامی مقابلہ جیت لیا۔ نتیجہ دیکھنے کے لیے اسی اکاؤنٹ یا فون سے لاگ اِن کریں۔", winnerLabel:"فاتح", winnerContact:"تصدیق شدہ/رابطہ نمبر", handoverStatus:"انعام کی حوالگی", handoverNote:"حوالگی کا نوٹ", saveHandover:"حوالگی کی تفصیل محفوظ کریں", pending:"زیرِ التوا", contacted:"فاتح سے رابطہ ہوگیا", handedOver:"انعام دے دیا گیا", memberLoginRequired:"خاندانی رکن کے طور پر حصہ لینے کے لیے اپنے سجرہ Unique ID سے لاگ اِن کریں۔", fatherLabel:"والد" }
} as const;
type QuizFlowCopy = { [K in keyof typeof quizFlowCopy.en]: string };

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
function formatMoney(value: unknown) {
  if (value == null || value === "") return "—";
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString() : "—";
}

export function FamilyFeaturePages({ page, members, isStaff, canManage, memberId, memberToken, language, onBroadcast, onAdminAlert }: Props & {onBroadcast?:(message:string)=>void;onAdminAlert?:(message:string)=>void}) {
  const c = copy[language]; const [busy,setBusy]=useState(false); const [publishingQuiz,setPublishingQuiz]=useState(false); const [creatingCommittee,setCreatingCommittee]=useState(false); const [deletingCommitteeId,setDeletingCommitteeId]=useState(""); const [committeeDeleteError,setCommitteeDeleteError]=useState<{id:string;message:string}|null>(null); const [committeeActionNotice,setCommitteeActionNotice]=useState(""); const [error,setError]=useState(""); const [notice,setNotice]=useState(""); const [quizPublished,setQuizPublished]=useState(false); const [quizActionNotice,setQuizActionNotice]=useState(""); const [quizActionError,setQuizActionError]=useState(""); const [committeeCreated,setCommitteeCreated]=useState(false);
  const [competitions,setCompetitions]=useState<Competition[]>([]); const [committees,setCommittees]=useState<SavingsCommittee[]>([]);
  const [title,setTitle]=useState("");
  const [prize,setPrize]=useState(""); const [description,setDescription]=useState(""); const [starts,setStarts]=useState(toLocalInput(new Date(Date.now()+3600000))); const [ends,setEnds]=useState(toLocalInput(new Date(Date.now()+86400000))); const [minutes,setMinutes]=useState("5"); const [questionText,setQuestionText]=useState("");
  const [amount,setAmount]=useState("1000"); const [committeeStart,setCommitteeStart]=useState(new Date().toISOString().slice(0,10)); const [selectedMember,setSelectedMember]=useState(String(memberId ?? members[0]?.id ?? ""));
  const [activeQuiz,setActiveQuiz]=useState<{competitionId:string;entryId:string;questions:PublicQuizQuestion[];durationSeconds:number}|null>(null); const [answers,setAnswers]=useState<Record<string,number>>({});
  async function load(){ setError(""); try { if(page==="quiz") setCompetitions(await listCompetitions({memberId,memberToken,guestToken:getQuizGuestToken()})); if(page==="committees") { const rows=await listCommittees(); setCommittees(Array.isArray(rows)?rows.filter(Boolean).map(row=>({...row,participants:Array.isArray(row.participants)?row.participants:[],cycle:Array.isArray(row.cycle)?row.cycle.map(item=>({...item,contributions:Array.isArray(item.contributions)?item.contributions:[]})):[]})):[]); } } catch(e){setError(errMessage(e));} }
  useEffect(()=>{ void load(); if(page!=="quiz")return; const refreshId=window.setInterval(()=>void load(),30000); return()=>window.clearInterval(refreshId); },[page,memberId,memberToken]);
  async function act(fn:()=>Promise<unknown>, success=""){setBusy(true);setError("");setNotice("");try{await fn();setNotice(success);await load();return true;}catch(e){setError(errMessage(e));return false;}finally{setBusy(false);}}
  async function deleteQuiz(id:string){setBusy(true);setError("");setNotice("");setQuizActionError("");setQuizActionNotice("");try{await deleteCompetition(id);await load();setQuizPublished(false);setQuizActionNotice("Quiz deleted.");return true;}catch(e){setQuizActionError(errMessage(e));return false;}finally{setBusy(false);}}
  async function removeCommittee(id:string){setDeletingCommitteeId(id);setError("");setNotice("");setCommitteeDeleteError(null);setCommitteeActionNotice("");try{await deleteCommittee(id);await load();setCommitteeActionNotice(c.committeeDeleted);return true;}catch(e){setCommitteeDeleteError({id,message:errMessage(e)});return false;}finally{setDeletingCommitteeId("");}}
  const sectionTitle = page==="quiz"?(isStaff?"Add Inami muqabla":c.quiz):c.committees;
  const sectionIntro = page==="quiz"?c.quizIntro:c.committeeIntro;
  return <section className="section family-feature-page" dir={language==="ur"?"rtl":"ltr"}><div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title" style={{marginTop:12}}>{sectionTitle}</h1></div></div><p className="feature-intro">{sectionIntro}</p>
    {error?<p className="notice danger">{error}</p>:null}{notice?<p className="notice success">{notice}</p>:null}{busy&&!publishingQuiz&&!creatingCommittee?<p className="hint">{c.loading}</p>:null}
    {page==="quiz"?<>
      {canManage?<form className="notice feature-form quiz-setup-form" onSubmit={e=>{
        e.preventDefault();
        const questions=questionText.split(/\n+/).map(line=>line.split("|").map(x=>x.trim())).filter(a=>a.length>=4).map(a=>({prompt:a[0],choices:a.slice(1,-1),correctIndex:Number(a[a.length-1])-1}));
        if(questions.length<3){setError(c.minimumQuestions);return;}
        setQuizPublished(false);setQuizActionNotice("");setQuizActionError("");setPublishingQuiz(true);
        void act(async()=>{const created=await createCompetition({title,description,prize,startsAt:new Date(starts).toISOString(),endsAt:new Date(ends).toISOString(),durationSeconds:Number(minutes)*60,questions});await setCompetitionStatus(created.id,"open");onBroadcast?.(`Prize quiz is open: ${title}. Prize: ${prize}`);setTitle("");setQuestionText("");}).then(ok=>{if(ok)setQuizPublished(true);}).finally(()=>setPublishingQuiz(false));
      }}><strong className="feature-form-title">{c.competition}</strong><div className="form-grid feature-form-grid">
        <label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Sajra family history quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.quizDescription}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Briefly describe this quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.prize}</span><input className="field" required value={prize} onChange={e=>setPrize(e.target.value)} placeholder="Prize (e.g. a book or gift)"/></label>
        <label className="span-12">{c.start}<input className="field" required type="datetime-local" value={starts} onChange={e=>setStarts(e.target.value)}/></label>
        <label className="span-12">{c.end}<input className="field" required type="datetime-local" value={ends} onChange={e=>setEnds(e.target.value)}/></label>
        <label className="span-12"><span className="sr-only">{c.duration}</span><input className="field" type="number" min="1" max="60" value={minutes} onChange={e=>setMinutes(e.target.value)} placeholder={`${c.duration} (${minutes} min)`}/></label>
        <label className="span-12"><span className="sr-only">{c.questions}</span><textarea className="field textarea" required rows={5} value={questionText} onChange={e=>setQuestionText(e.target.value)} placeholder="Question | Option 1 | Option 2 | Correct answer number"/></label>
      </div><p className="hint">{c.questionsHelp}</p><div className="actions-row"><button className="btn" disabled={busy}>{publishingQuiz?"Publishing...":c.create}</button></div>{quizPublished?<p className="notice success">Prize quiz published. Visitors can join during the quiz window.</p>:null}{quizActionNotice?<p className="notice success">{quizActionNotice}</p>:null}{quizActionError?<p className="notice danger">{quizActionError}</p>:null}</form>:null}
      {competitions.some(q=>q.winnerEntryId&&q.winnerName)?<section className="quiz-winner-list" aria-labelledby="quiz-winner-list-title"><h2 id="quiz-winner-list-title">{c.winnerList}</h2><div className="quiz-winner-grid">{competitions.filter(q=>q.winnerEntryId&&q.winnerName).map(q=><article className="quiz-winner-card" key={`winner-${q.id}`}><h3>{q.title}</h3><p className="quiz-winner-name">{q.winnerName}</p><p className="quiz-winner-details"><strong>{q.prize}</strong><span>{c.score}: {q.winnerScore??"—"}</span><span>{quizFlowCopy[language].handoverStatus}: {q.prizeHandoverStatus==="handed_over"?quizFlowCopy[language].handedOver:q.prizeHandoverStatus==="contacted"?quizFlowCopy[language].contacted:quizFlowCopy[language].pending}</span></p></article>)}</div></section>:null}
      {competitions.length?competitions.map(q=><CompetitionCard key={q.id} item={q} isStaff={isStaff} canManage={canManage} busy={busy} members={members} memberId={memberId} memberToken={memberToken} activeQuiz={activeQuiz} setActiveQuiz={setActiveQuiz} answers={answers} setAnswers={setAnswers} run={act} onDelete={deleteQuiz} refresh={load} onBroadcast={onBroadcast} c={c} flow={quizFlowCopy[language]}/>):<div className="empty">{c.noQuiz}</div>}
    </>:null}
    {page==="committees"?<>
      {canManage?<form className="notice feature-form committee-setup-form" onSubmit={e=>{e.preventDefault();setCommitteeCreated(false);setCommitteeActionNotice("");setCreatingCommittee(true);void act(async()=>{await createCommittee({title,description,installmentAmount:Number(amount),startsOn:committeeStart});onBroadcast?.(`A family savings committee is open for enrollment: ${title}.`);setTitle("");},"").then(ok=>{if(ok)setCommitteeCreated(true);}).finally(()=>setCreatingCommittee(false));}}>
        <strong className="feature-form-title">{c.committee}</strong>
        <div className="form-grid feature-form-grid">
          <label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Monthly family committee"/></label>
          <label className="span-12"><span className="sr-only">{c.description}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Explain the contribution and payout arrangement"/></label>
          <label className="span-12"><span className="sr-only">{c.amount}</span><input className="field" required type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={`${c.amount} (₹)`}/></label>
          <label className="span-12">{c.starts}<input className="field" required type="date" value={committeeStart} onChange={e=>setCommitteeStart(e.target.value)}/></label>
        </div>
        <div className="actions-row"><button className="btn" disabled={busy}>{creatingCommittee?"Creating...":c.createCommittee}</button></div>
        {committeeCreated?<p className="notice success">Committee created. Members can request to join.</p>:null}
      </form>:null}
      {committeeActionNotice?<p className="notice success">{committeeActionNotice}</p>:null}
      {committees.length?committees.map(x=><article className="card feature-card committee-card" key={x.id}><h2>{x.title}</h2>{x.description?<p className="committee-description">{x.description}</p>:null}<p className="committee-summary"><strong>₹{formatMoney(x.installmentAmount)}</strong><span aria-hidden="true"> · </span>{x.status}</p>{!isStaff&&x.status==="enrolling"?<div className="actions-row"><select value={selectedMember} onChange={e=>setSelectedMember(e.target.value)}>{members.map(m=><option key={m.id} value={m.id}>{m.name} · {m.uniqueId||m.id}</option>)}</select><button className="btn" disabled={!selectedMember} onClick={()=>void act(()=>joinCommittee({committeeId:x.id,memberId:Number(selectedMember),memberName:members.find(m=>m.id===Number(selectedMember))?.name??""}).then(()=>onAdminAlert?.(`A member requested to join the committee ${x.title}.`)),"Join request sent for admin/editor review.")}>{c.join}</button></div>:null}
        {canManage&&x.status==="enrolling"?<><div className="list">{x.participants.filter(p=>p.status==="pending").map(p=><div className="card" key={p.memberId}>{p.memberName} · {p.status}<div className="actions-row"><button className="btn" onClick={()=>void act(()=>reviewCommitteeMember({committeeId:x.id,memberId:p.memberId,decision:"approved"}))}>{c.approve}</button><button className="btn-ghost" onClick={()=>void act(()=>reviewCommitteeMember({committeeId:x.id,memberId:p.memberId,decision:"rejected"}))}>{c.reject}</button></div></div>)}</div><button className="btn" onClick={()=>void act(()=>lockCommittee(x.id),"Approved members randomly ordered; monthly schedule is ready.")}>{c.lock}</button></>:null}
        {isStaff&&x.status!=="enrolling"?<><h3>{c.cycle}</h3><div className="list">{x.cycle.map(row=><div className="card" key={row.cycleNumber}><strong>{row.cycleNumber}. {row.memberName}</strong> · ₹{formatMoney(row.amount)}<p>{c.contributions}: {row.paid?"✓":"Pending"} · {c.payout}: {row.payoutPaid?"✓":"Pending"}</p>{x.status==="active"?<><div className="list">{row.contributions.map(contribution=><div className="actions-row" key={contribution.memberId}><span>Member #{contribution.memberId} · ₹{formatMoney(contribution.amount)}: {contribution.received?"✓":"Pending"}</span><button className="btn-ghost" onClick={()=>void act(()=>markCommitteeContribution({committeeId:x.id,memberId:contribution.memberId,cycleNumber:row.cycleNumber,received:!contribution.received}))}>✓ {c.contributions}</button></div>)}</div><button className="btn-ghost" disabled={!row.paid} onClick={()=>void act(()=>markCommitteePayout({committeeId:x.id,cycleNumber:row.cycleNumber,paid:!row.payoutPaid}))}>₹ {c.payout}</button></>:null}</div>)}</div>{x.status==="active"?<button className="btn-ghost" onClick={()=>void act(()=>setCommitteeStatus(x.id,"paused"))}>{c.pause}</button>:null}</>:null}
        {canManage?<><button type="button" className="btn-ghost danger committee-delete-button" disabled={busy||deletingCommitteeId===x.id} onClick={()=>{const confirmation=c.deleteCommitteeConfirm.replace("{title}",x.title);if(window.confirm(confirmation))void removeCommittee(x.id);}}><svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.9 14H5.9L5 6m4 4v6m6-6v6"/></svg> {deletingCommitteeId===x.id?c.deletingCommittee:c.deleteCommittee}</button>{committeeDeleteError?.id===x.id?<p className="notice danger">{committeeDeleteError.message}</p>:null}</>:null}</article>):<div className="empty">{c.emptyCommittee}</div>}
    </>:null}
  </section>;
}

export function MemberGalleryReview({language}:{language:"en"|"ur"}){
 const c=copy[language];const [photos,setPhotos]=useState<MemberPhotoSubmission[]>([]);const [error,setError]=useState("");
 async function load(){try{setPhotos(await listPendingMemberPhotos());setError("");}catch(e){setError(errMessage(e));}}
 useEffect(()=>{void load();},[]);
 return <div className="list">{error?<p className="notice danger">{error}</p>:null}{photos.map(p=><article className="card" key={p.id}><img className="feature-photo" src={p.mediaUrl ?? ""} alt={p.caption??"Submitted member photo"}/><p>{membersLabel(p.memberId)} {p.caption?` · ${p.caption}`:""}</p><div className="actions-row"><button className="btn" onClick={()=>void reviewMemberPhoto(p.id,"approved").then(load)}>{c.approve}</button><button className="btn-ghost danger" onClick={()=>void reviewMemberPhoto(p.id,"rejected").then(load)}>{c.reject}</button></div></article>)}{!photos.length&&!error?<div className="empty">No pending member photos.</div>:null}</div>;
}
function membersLabel(id:number){return `Member #${id}`;}

function CompetitionCard({item,isStaff,canManage,busy,members,memberId,memberToken,activeQuiz,setActiveQuiz,answers,setAnswers,run,onDelete,refresh,onBroadcast,c,flow}:{item:Competition;isStaff:boolean;canManage:boolean;busy:boolean;members:Member[];memberId?:number;memberToken?:string;activeQuiz:{competitionId:string;entryId:string;questions:PublicQuizQuestion[];durationSeconds:number}|null;setActiveQuiz:(v:{competitionId:string;entryId:string;questions:PublicQuizQuestion[];durationSeconds:number}|null)=>void;answers:Record<string,number>;setAnswers:(v:Record<string,number>)=>void;run:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>;onDelete:(id:string)=>Promise<boolean>;refresh:()=>Promise<void>;onBroadcast?:(message:string)=>void;c:typeof copy.en;flow:QuizFlowCopy}) {
  const [entries,setEntries]=useState<{id:string;memberName:string;participantFatherName?:string|null;score:number|null;participantContact?:string|null}[]>([]);
  const [guestName,setGuestName]=useState("");
  const [guestFatherName,setGuestFatherName]=useState("");
  const [guestPhone,setGuestPhone]=useState("");
  const [otp,setOtp]=useState("");
  const [otpSent,setOtpSent]=useState(false);
  const [phoneVerified,setPhoneVerified]=useState(false);
  const [handoverStatus,setHandoverStatus]=useState<"pending"|"contacted"|"handed_over">(item.prizeHandoverStatus??"pending");
  const [handoverNote,setHandoverNote]=useState(item.prizeHandoverNote??"");
  const [clock,setClock]=useState(Date.now());
  const authenticatedMember=members.find((member)=>member.id===memberId);
  useEffect(()=>{if(item.status!=="open")return;const timer=window.setInterval(()=>setClock(Date.now()),1000);return()=>window.clearInterval(timer);},[item.status]);
  useEffect(()=>{if(isStaff) void listQuizEntries(item.id).then(setEntries).catch(()=>{});},[isStaff,item.id,item.winnerEntryId]);
  useEffect(()=>{setHandoverStatus(item.prizeHandoverStatus??"pending");setHandoverNote(item.prizeHandoverNote??"");},[item.prizeHandoverStatus,item.prizeHandoverNote]);
  const startsAt=Date.parse(item.startsAt), endsAt=Date.parse(item.endsAt);
  const entryOpen=item.status==="open"&&clock>=startsAt&&clock<=endsAt;
  const guestCanStart=Boolean(guestName.trim()&&guestFatherName.trim()&&(!guestPhone.trim()||phoneVerified));
  const handoverLabels={pending:flow.pending,contacted:flow.contacted,handed_over:flow.handedOver};
  const memberAuthenticated=Boolean(memberId&&memberToken&&authenticatedMember);
  return <article className="card feature-card competition-card">
    <div className="feature-card-heading competition-card-heading"><div><h2>{item.title}</h2>{item.description?<p>{item.description}</p>:null}</div>{canManage?<button type="button" className="icon-btn quiz-delete-button" aria-label={c.deleteQuiz} title={c.deleteQuiz} disabled={busy} onClick={()=>{if(window.confirm(c.deleteQuizConfirm))void onDelete(item.id);}}>×</button>:null}</div>
    <p className="competition-summary"><strong>{item.prize}</strong><span>{item.status}</span><span>{item.entries??0} {isStaff?"entries":"participants"}</span></p>
    <p className="tree-sub competition-dates"><span>{c.start}: {new Date(item.startsAt).toLocaleString()}</span><span>{c.end}: {new Date(item.endsAt).toLocaleString()}</span></p>
    {!isStaff&&item.status==="open"?<div className="competition-countdowns" aria-live="off">
      <span><strong>{c.startsIn}</strong>{clock<startsAt?formatRemaining(startsAt-clock):clock<=endsAt?c.quizLiveNow:c.quizClosed}</span>
      <span><strong>{c.closesIn}</strong>{clock<endsAt?formatRemaining(endsAt-clock):c.quizClosed}</span>
    </div>:null}
    {!isStaff&&item.isWinner?<p className="notice success">{flow.winnerCongrats} <strong>{item.prize}</strong></p>:null}
    {!isStaff&&item.status==="open"&&!entryOpen?<p className="hint competition-entry-status">{clock<startsAt?`${c.quizOpensAt}: ${new Date(item.startsAt).toLocaleString()}`:c.quizClosed}</p>:null}
    {!isStaff&&entryOpen?<div className="quiz-participant-picker">
      {memberAuthenticated?<p className="notice">{flow.memberIdentity}: <strong>{authenticatedMember?.name} · {authenticatedMember?.uniqueId}</strong></p>:<>
        <p className="hint">{flow.memberLoginRequired}</p>
        <label>{c.otherName}<input value={guestName} maxLength={120} onChange={e=>setGuestName(e.target.value)} placeholder={c.otherPlaceholder}/></label>
        <label>{flow.guestFatherName}<input value={guestFatherName} maxLength={120} required onChange={e=>setGuestFatherName(e.target.value)} placeholder={flow.guestFatherName}/></label>
        <label>{flow.guestPhone}<input type="tel" inputMode="tel" autoComplete="tel" value={guestPhone} disabled={phoneVerified} onChange={e=>{setGuestPhone(e.target.value);setOtpSent(false);setOtp("");}} placeholder="+919876543210"/></label>
        {!guestPhone.trim()?<p className="hint">{flow.phoneOptionalHint}</p>:!otpSent?<div className="actions-row"><button type="button" className="btn-ghost" disabled={!/^\+[1-9]\d{7,14}$/.test(guestPhone.trim())} onClick={()=>void run(async()=>{await requestQuizGuestOtp(guestPhone.trim());setOtpSent(true);})}>{flow.sendCode}</button><button type="button" className="btn-ghost" onClick={()=>{setGuestPhone("");setOtp("");setOtpSent(false);setPhoneVerified(false);}}>{flow.skipPhone}</button></div>:!phoneVerified?<><div className="actions-row"><label>{flow.smsCode}<input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))}/></label><button type="button" className="btn-ghost" disabled={otp.length<4} onClick={()=>void run(async()=>{await verifyQuizGuestOtp(guestPhone.trim(),otp);setPhoneVerified(true);})}>{flow.verifyCode}</button></div><button type="button" className="btn-ghost" onClick={()=>{setGuestPhone("");setOtp("");setOtpSent(false);setPhoneVerified(false);}}>{flow.skipPhone}</button></>:<p className="notice success">{flow.verified}</p>}
      </>}
      <button className="btn" disabled={memberAuthenticated?!memberToken:!guestCanStart} onClick={()=>void run(async()=>{const guestToken=memberAuthenticated?undefined:getQuizGuestToken();const entry=await enterQuiz({competitionId:item.id,memberId:memberAuthenticated?memberId:null,memberToken:memberAuthenticated?memberToken:undefined,guestToken,participantName:memberAuthenticated?undefined:guestName.trim(),participantFatherName:memberAuthenticated?undefined:guestFatherName.trim()});const quiz=await startQuiz({competitionId:item.id,entryId:entry.id,memberToken:memberAuthenticated?memberToken:undefined,guestToken});setActiveQuiz({competitionId:item.id,...quiz});setAnswers({});})}>{c.play}</button>
    </div>:null}
    {activeQuiz?.competitionId===item.id?<div className="quiz-questions">{activeQuiz.questions.map((q,i)=><fieldset key={q.id}><legend>{i+1}. {q.prompt}</legend>{q.choices.map((choice,j)=><label key={j}><input type="radio" name={q.id} checked={answers[q.id]===j} onChange={()=>setAnswers({...answers,[q.id]:j})}/>{choice}</label>)}</fieldset>)}<button className="btn" onClick={()=>void run(async()=>{await submitQuiz({competitionId:item.id,entryId:activeQuiz.entryId,memberToken:memberId?memberToken:undefined,guestToken:memberId?undefined:getQuizGuestToken(),answers:Object.entries(answers).map(([questionId,choiceIndex])=>({questionId,choiceIndex}))});setActiveQuiz(null);},"Answers submitted.")}>{c.send}</button></div>:null}
    {canManage?<>
      <div className="actions-row"><button className="btn-ghost" disabled={item.status!=="open"||Date.now()<Date.parse(item.endsAt)} title={Date.now()<Date.parse(item.endsAt)?"Available after the quiz closes":""} onClick={()=>void run(async()=>{const winner=await chooseQuizWinner(item.id);const announcement=`Inami Muqabla winner: ${winner.memberName} won ${item.prize} in ${item.title}.`;onBroadcast?.(announcement.slice(0,180));await refresh();},"Winner selected and announced to visitors.")}>{c.winner}</button>{entries.map(entry=><span className="tree-sub" key={entry.id}>{entry.memberName}{entry.participantFatherName?` (${flow.fatherLabel}: ${entry.participantFatherName})`:""}: {entry.score??"—"}{entry.id===item.winnerEntryId&&entry.participantContact?` · ${flow.winnerContact}: ${entry.participantContact}`:""}</span>)}</div>
      {item.winnerEntryId?<div className="card quiz-handover-panel"><h3>{flow.winnerLabel}: {item.winnerName??entries.find(entry=>entry.id===item.winnerEntryId)?.memberName??"—"}{(item.winnerFatherName||entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName)?` (${flow.fatherLabel}: ${item.winnerFatherName??entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName})`:""} · {item.winnerScore??entries.find(entry=>entry.id===item.winnerEntryId)?.score??"—"}</h3><p>{flow.handoverStatus}: {handoverLabels[handoverStatus]}</p><label className="quiz-handover-note">{flow.handoverNote}<textarea className="field textarea" value={handoverNote} maxLength={1000} onChange={e=>setHandoverNote(e.target.value)}/></label><div className="actions-row"><select value={handoverStatus} onChange={e=>setHandoverStatus(e.target.value as typeof handoverStatus)}><option value="pending">{flow.pending}</option><option value="contacted">{flow.contacted}</option><option value="handed_over">{flow.handedOver}</option></select><button className="btn-ghost" onClick={()=>void run(()=>setQuizPrizeHandover({competitionId:item.id,status:handoverStatus,note:handoverNote}),"Prize handover status saved.")}>{flow.saveHandover}</button></div></div>:null}
    </>:null}
  </article>;
}
export function MemberGallery({member,language,onSubmitted,showInlineUpload=false,canDelete=false}:{member:Member;language:"en"|"ur";onSubmitted?:()=>void;showInlineUpload?:boolean;canDelete?:boolean}){
 const c=copy[language]; const [photos,setPhotos]=useState<MemberPhotoSubmission[]>([]); const [open,setOpen]=useState(false);
 const [file,setFile]=useState<File|null>(null); const [caption,setCaption]=useState(""); const [message,setMessage]=useState(""); const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
 const [deletingId,setDeletingId]=useState<string|null>(null);
 const [selectedIndex,setSelectedIndex]=useState<number|null>(null); const [zoom,setZoom]=useState(1); const [pan,setPan]=useState({x:0,y:0});
 const panStart=useRef<{x:number;y:number;pointerX:number;pointerY:number}|null>(null); const swipeStart=useRef<number|null>(null); const fileInput=useRef<HTMLInputElement>(null);
 async function refresh(){try{setError("");setPhotos(await listMemberPhotos(member.id));}catch(e){setError(errMessage(e));}}
 useEffect(()=>{void refresh();},[member.id]);
 useEffect(()=>{if(!open)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape"){if(selectedIndex!==null)setSelectedIndex(null);else setOpen(false);}if(selectedIndex!==null&&event.key==="ArrowLeft")movePhoto(-1);if(selectedIndex!==null&&event.key==="ArrowRight")movePhoto(1);};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[open,selectedIndex,photos.length]);
 function choosePhoto(index:number){setSelectedIndex(index);setZoom(1);setPan({x:0,y:0});}
 function movePhoto(direction:number){if(!photos.length)return;setSelectedIndex(index=>index===null?null:(index+direction+photos.length)%photos.length);setZoom(1);setPan({x:0,y:0});}
 async function removePhoto(photo:MemberPhotoSubmission){if(!canDelete||!window.confirm(`Permanently delete this photo from ${member.name}'s gallery?`))return;setDeletingId(photo.id);setError("");try{await deleteMemberPhoto(photo.id);setPhotos(current=>current.filter(item=>item.id!==photo.id));setSelectedIndex(null);}catch(e){setError(errMessage(e));}finally{setDeletingId(null);}}
 async function submitPhoto(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!file)return;setBusy(true);setError("");try{const up=await uploadFamilyFeatureMedia(file,"member_photo",member.id);await submitMemberPhoto({memberId:member.id,caption,mediaPath:up.path});setMessage(c.pending);setFile(null);setCaption("");if(fileInput.current)fileInput.current.value="";onSubmitted?.();}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 const uploadForm=<form className="feature-form member-gallery-upload" onSubmit={submitPhoto}>
   <label>{c.uploadPhoto}<input ref={fileInput} required type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
   <label>{c.caption}<input value={caption} maxLength={300} onChange={e=>setCaption(e.target.value)}/></label>
   <button className="btn" disabled={busy||!file}>{busy?c.loading:c.submit}</button>
   {file?<div className="member-gallery-file-picked"><span>{c.selectedPhoto}: {file.name}</span><button type="button" className="btn-ghost" onClick={()=>{setFile(null);if(fileInput.current)fileInput.current.value="";}}>×</button></div>:null}
 </form>;
 return <>
   {!showInlineUpload?<button type="button" className="icon-btn member-gallery-trigger" aria-label={`${c.gallery} (${photos.length})`} title={c.gallery} onClick={()=>{setOpen(true);setMessage("");void refresh();}}>
     <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg><span className="member-gallery-label">{c.gallery}</span><span className="member-gallery-count">{photos.length}</span>
   </button>:null}
   {showInlineUpload?<section className="member-gallery-inline-upload"><h2>{c.addPhoto}</h2>{error?<p className="notice danger">{error}</p>:null}{message?<p className="notice success">{message}</p>:null}{uploadForm}</section>:null}
   {open?createPortal(<div className="modal-backdrop member-gallery-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
     <section className="modal-card member-gallery-modal" role="dialog" aria-modal="true" aria-labelledby="member-gallery-title" dir={language==="ur"?"rtl":"ltr"}>
       <header className="modal-head"><div><h2 id="member-gallery-title">{c.gallery}</h2><p>{c.galleryIntro}</p></div><button type="button" className="icon-btn popup-close-button" aria-label={c.closeGallery} onClick={()=>setOpen(false)}>×</button></header>
       {error?<p className="notice danger">{error}</p>:null}
       {message?<p className="notice success">{message}</p>:null}
       <div className="member-gallery-grid" aria-label={c.gallery}>
       {photos.map((photo,index)=><div className="member-gallery-tile" key={photo.id}><button type="button" className="member-gallery-thumb" onClick={()=>choosePhoto(index)} aria-label={`${c.gallery}: ${photo.caption||member.name}`}>
           {photo.mediaUrl?<img src={photo.mediaUrl} alt="" loading="lazy"/>:null}{photo.caption?<span>{photo.caption}</span>:null}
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
       <img src={photos[selectedIndex].mediaUrl!} alt={photos[selectedIndex].caption||member.name} style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`}}/>
       </div>
       {photos.length>1?<button type="button" className="lightbox-nav lightbox-nav-next" aria-label={c.nextPhoto} onClick={e=>{e.stopPropagation();movePhoto(1);}}>›</button>:null}
       {photos[selectedIndex].caption?<div className="lightbox-caption">{photos[selectedIndex].caption}</div>:null}
     </div>:null}
   </div>,document.body):null}
 </>;
}
