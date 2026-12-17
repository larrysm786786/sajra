import { Component, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FormEvent, ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { appPrint } from "./AppUpdater";
import type { Member } from "./types";
import { memberProfileLogin } from "./supabase";
import { FeatureModal } from "./Modal";
import {
  addMemberGalleryComment, chooseQuizWinner, createCommittee, createCompetition, deleteCommittee, deleteCompetition, deleteQuizWinnerRecord, enterQuiz, getQuizGuestToken, joinCommittee, listMemberGalleryComments, listQuizWinnerRecords,
  listCommittees, listCompetitions, listMemberPhotos, listPublicMemberGallery, listPendingMemberPhotos, listQuizEntries,
  lockCommittee, markCommitteeContribution, markCommitteePayout, setCommitteePayoutUpi, submitCommitteePayment, reviewCommitteeMember,
  reviewMemberPhoto, setCommitteeStatus, setCompetitionStatus, startQuiz,
  submitMemberPhoto, submitQuiz, toggleMemberGalleryLike, recordMemberGalleryShare, recordMemberGalleryView, uploadFamilyFeatureMedia, requestQuizGuestOtp, verifyQuizGuestOtp, setQuizPrizeHandover, deleteMemberPhoto
} from "./familyFeatures";
import type { Competition, MemberGalleryComment, MemberPhotoSubmission, PublicMemberGalleryPhoto, PublicQuizQuestion, QuizAnswerReview, QuizWinnerRecord, SavingsCommittee } from "./familyFeatures";

type Props = { page: "quiz" | "committees"; members: Member[]; isStaff: boolean; canManage: boolean; memberId?: number; memberToken?: string; language: "en" | "ur" };
function pendingLabel(language: "en" | "ur", id: string) {
  const ur = language === "ur";
  if (id.startsWith("quiz-delete-")) return ur ? "Ù…Ù†Ø³ÙˆØ® ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Cancelling...";
  if (id.includes("delete")) return ur ? "Ø­Ø°Ù ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Deleting...";
  if (id.includes("publish")) return ur ? "Ø´Ø§Ø¦Ø¹ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Publishing...";
  if (id.includes("submit")) return ur ? "Ø¬Ù…Ø¹ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Submitting...";
  if (id.includes("committee-upi")) return "Saving...";
  if (id.includes("save") || id.includes("handover") || id.includes("contribution") || id.includes("payout")) return ur ? "Ù…Ø­ÙÙˆØ¸ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Saving...";
  if (id.includes("approve")) return ur ? "Ù…Ù†Ø¸ÙˆØ± ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Approving...";
  if (id.includes("reject")) return ur ? "Ù…Ø³ØªØ±Ø¯ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Declining...";
  if (id.includes("cancel")) return ur ? "Ù…Ù†Ø³ÙˆØ® ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Cancelling...";
  if (id.includes("quiz-start")) return ur ? "Ø´Ø±ÙˆØ¹ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Starting...";
  if (id.includes("quiz-winner")) return ur ? "Ù…Ù†ØªØ®Ø¨ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Selecting...";
  if (id.includes("committee-lock")) return ur ? "ØªØ±ØªÛŒØ¨ Ø¨Ù† Ø±ÛÛŒ ÛÛ’..." : "Drawing order...";
  if (id.includes("committee-complete")) return ur ? "Ù…Ú©Ù…Ù„ ÛÙˆ Ø±ÛÛŒ ÛÛ’..." : "Completing...";
  if (id.includes("committee-pause")) return ur ? "ØªØ¨Ø¯ÛŒÙ„ ÛÙˆ Ø±ÛÛŒ ÛÛ’..." : "Updating...";
  if (id.includes("committee-reminder")) return ur ? "ÛŒØ§Ø¯ Ø¯ÛØ§Ù†ÛŒ Ø¨Ú¾ÛŒØ¬ÛŒ Ø¬Ø§ Ø±ÛÛŒ ÛÛ’..." : "Sending reminder...";
  if (id.includes("join")) return ur ? "Ø´Ø§Ù…Ù„ ÛÙˆ Ø±ÛØ§ ÛÛ’..." : "Joining...";
  if (id.includes("otp")) return ur ? "Ø¨Ú¾ÛŒØ¬Ø§ Ø¬Ø§ Ø±ÛØ§ ÛÛ’..." : "Sending...";
  if (id.includes("verify")) return ur ? "ØªØµØ¯ÛŒÙ‚ ÛÙˆ Ø±ÛÛŒ ÛÛ’..." : "Verifying...";
  if (id.includes("committee-create")) return ur ? "Ø¨Ù† Ø±ÛÛŒ ÛÛ’..." : "Creating...";
  return ur ? "Ø¨Ø±Ø§Û Ú©Ø±Ù… Ø§Ù†ØªØ¸Ø§Ø± Ú©Ø±ÛŒÚº..." : "Please wait...";
}
const copy = {
  en: {
    quiz:"Inami muqabla", committees:"Family Committee", title:"Title",
    quizIntro:"Take part in a short quiz about Sajra and family history. Sajra members and guests can both join.", winnerList:"Inami Muqabla winners", viewResults:"View participants", hideResults:"Hide results", resultsTitle:"Participants and scores", participantCount:"participants", deleteWinnerRecord:"Delete winner record", deleteWinnerConfirm:"Permanently delete this winner record and its participant scores? The quiz and this history are separate.", downloadMyResult:"Download your result", downloadAnswerKey:"Download answer key", yourAnswer:"Your answer", correctAnswer:"Correct answer", outcome:"Result", correct:"Correct", incorrect:"Incorrect", resultScore:"Your score",
    committeeIntro:"Track monthly contributions and the agreed payout order. Payments are arranged separately by participants.",
    gallery:"Gallery", galleryIntro:"Browse approved family photos.", closeGallery:"Close gallery", zoomIn:"Zoom in", zoomOut:"Zoom out", zoomReset:"Reset zoom", previousPhoto:"Previous photo", nextPhoto:"Next photo", noMemberPhoto:"No approved photos yet.",
    uploadPhoto:"Choose a family photo or video", addPhoto:"Add a family photo", selectedPhoto:"Selected photo", caption:"Photo caption (optional)", submit:"Send photo for review", pending:"Photo or video sent to the admin/editor for review.", emptyGallery:"No approved photos in this memberâ€™s gallery yet.",
    competition:"Add Inami muqabla", quizDescription:"About this quiz", prize:"Prize", start:"Quiz opens", end:"Quiz closes", duration:"Time allowed (minutes)",
    questions:"Quiz questions (one per line: question | option 1 | option 2 | correct option number)",
    questionsHelp:"Add at least 3 questions. Use 1 for the first correct option, 2 for the second, and so on.", minimumQuestions:"Please add at least 3 complete questions before publishing.", create:"Publish quiz", enter:"Join quiz", play:"Start quiz", send:"Submit answers", winner:"Select winner", deleteQuiz:"Delete quiz", deleteQuizConfirm:"Delete this quiz and its entries? Its separately saved winner record and scores will remain.",
    participantType:"Participant type", sajraMember:"Sajra member", guest:"Guest", memberSearchPlaceholder:"Type a name or Unique ID", memberPassword:"Selected member's Sajra password", memberVerifyHint:"Enter this member's password to verify their identity.", memberSetupRequired:"Complete this member's password setup before joining the quiz.", searchMembers:"Search Sajra members by name or ID", chooseMember:"Select a member from the results", otherToggle:"I'm not in the Sajra family tree", otherName:"Participant name", otherPlaceholder:"Enter your full name", noMemberMatches:"No matching Sajra members. You can join as a guest.", selectedMember:"Selected Sajra member", guestLabel:"Guest participant", changeParticipant:"Choose a Sajra member instead", uniqueId:"Sajra ID", quizOpensAt:"Entries open", quizClosed:"The entry period for this quiz has ended.", startsIn:"Quiz opens in", closesIn:"Quiz closes in", quizLiveNow:"Quiz is open now", noQuiz:"No prize quizzes are available right now.",
    committee:"Create a family savings committee", amount:"Monthly contribution per person (â‚¹)", starts:"First monthly cycle", description:"How this committee will work", createCommittee:"Open committee for requests", join:"Request to join", lock:"Approve participants and draw the payout order", approve:"Approve", reject:"Reject", cycle:"Monthly payout schedule", contributions:"Mark contribution received", payout:"Mark payout paid", pause:"Pause committee", deleteCommittee:"Delete committee", deleteCommitteeConfirm:"Permanently delete â€œ{title}â€ and all its participant, contribution, and payout records? This cannot be undone.", deletingCommittee:"Deleting...", committeeDeleted:"Committee permanently deleted.", emptyCommittee:"No family committees are open right now.", members:"Participant", state:"Status", score:"Score", draw:"Payout order", refresh:"Refresh", loading:"Please wait...", error:"Action could not be completed."
  },
  ur: {
    downloadMyResult:"Apna result download karein", downloadAnswerKey:"Sahi jawabat download karein", yourAnswer:"Aap ka jawab", correctAnswer:"Sahi jawab", outcome:"Nateeja", correct:"Sahi", incorrect:"Ghalat", resultScore:"Aap ka score",
    quiz:"Inami muqabla", committees:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ú©Ù…ÛŒÙ¹ÛŒ", title:"Ø¹Ù†ÙˆØ§Ù†",
    quizIntro:"Ø³Ø¬Ø±Ø§ Ø§ÙˆØ± Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØ§Ø±ÛŒØ® Ú©Û’ Ø¨Ø§Ø±Û’ Ù…ÛŒÚº Ú©ÙˆØ¦Ø² Ù…ÛŒÚº Ø­ØµÛ Ù„ÛŒÚºÛ” Ø®Ø§Ù†Ø¯Ø§Ù† Ú©Û’ Ø§ÙØ±Ø§Ø¯ Ø§ÙˆØ± Ø¯ÙˆØ³Ø±Û’ Ù…ÛÙ…Ø§Ù† Ø¨Ú¾ÛŒ Ø´Ø§Ù…Ù„ ÛÙˆ Ø³Ú©ØªÛ’ ÛÛŒÚºÛ”", winnerList:"Ø§Ù†Ø¹Ø§Ù…ÛŒ Ù…Ù‚Ø§Ø¨Ù„Û’ Ú©Û’ ÙØ§ØªØ­ÛŒÙ†", viewResults:"Ø´Ø±Ú©Ø§Ø¡ Ø¯ÛŒÚ©Ú¾ÛŒÚº", hideResults:"Ù†ØªØ§Ø¦Ø¬ Ú†Ú¾Ù¾Ø§Ø¦ÛŒÚº", resultsTitle:"Ø´Ø±Ú©Ø§Ø¡ Ø§ÙˆØ± Ø§Ø³Ú©ÙˆØ±", participantCount:"Ø´Ø±Ú©Ø§Ø¡", deleteWinnerRecord:"ÙØ§ØªØ­ Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ø­Ø°Ù Ú©Ø±ÛŒÚº", deleteWinnerConfirm:"Ú©ÛŒØ§ ÙØ§ØªØ­ Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ø§ÙˆØ± Ø´Ø±Ú©Ø§Ø¡ Ú©Û’ Ø§Ø³Ú©ÙˆØ± Ù…Ø³ØªÙ‚Ù„ Ø·ÙˆØ± Ù¾Ø± Ø­Ø°Ù Ú©Ø±ÛŒÚºØŸ Ú©ÙˆØ¦Ø² Ø§ÙˆØ± ÙØ§ØªØ­ Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ø§Ù„Ú¯ ÛÛŒÚºÛ”",
    committeeIntro:"Ù…Ø§ÛØ§Ù†Û Ù‚Ø³Ø·ÙˆÚº Ø§ÙˆØ± Ø·Û’ Ø´Ø¯Û Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØ±ØªÛŒØ¨ Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ø±Ú©Ú¾ÛŒÚºÛ” Ø±Ù‚Ù… Ú©ÛŒ Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ø´Ø±Ú©Ø§Ø¡ Ø§Ù„Ú¯ Ø³Û’ Ú©Ø±ÛŒÚº Ú¯Û’Û”",
    gallery:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØµØ§ÙˆÛŒØ± Ú©ÛŒ Ú¯ÛŒÙ„Ø±ÛŒ", galleryIntro:"Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØµØ§ÙˆÛŒØ± Ø¯ÛŒÚ©Ú¾ÛŒÚºÛ”", closeGallery:"Ú¯ÛŒÙ„Ø±ÛŒ Ø¨Ù†Ø¯ Ú©Ø±ÛŒÚº", zoomIn:"ØªØµÙˆÛŒØ± Ø¨Ú‘ÛŒ Ú©Ø±ÛŒÚº", zoomOut:"ØªØµÙˆÛŒØ± Ú†Ú¾ÙˆÙ¹ÛŒ Ú©Ø±ÛŒÚº", zoomReset:"Ø§ØµÙ„ Ø³Ø§Ø¦Ø² Ø¯Ú©Ú¾Ø§Ø¦ÛŒÚº", previousPhoto:"Ù¾Ú†Ú¾Ù„ÛŒ ØªØµÙˆÛŒØ±", nextPhoto:"Ø§Ú¯Ù„ÛŒ ØªØµÙˆÛŒØ±", noMemberPhoto:"Ø§Ø¨Ú¾ÛŒ Ú©ÙˆØ¦ÛŒ Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û ØªØµÙˆÛŒØ± Ù†ÛÛŒÚº ÛÛ’Û”",
    uploadPhoto:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØµÙˆÛŒØ± ÛŒØ§ ÙˆÛŒÚˆÛŒÙˆ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº", addPhoto:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØµÙˆÛŒØ± Ø´Ø§Ù…Ù„ Ú©Ø±ÛŒÚº", selectedPhoto:"Ù…Ù†ØªØ®Ø¨ ØªØµÙˆÛŒØ±", caption:"ØªØµÙˆÛŒØ± Ú©Ø§ Ú©ÛŒÙ¾Ø´Ù† (Ø§Ø®ØªÛŒØ§Ø±ÛŒ)", submit:"Ø¬Ø§Ø¦Ø²Û’ Ú©Û’ Ù„ÛŒÛ’ ØªØµÙˆÛŒØ± Ø¨Ú¾ÛŒØ¬ÛŒÚº", pending:"ØªØµÙˆÛŒØ± ÛŒØ§ ÙˆÛŒÚˆÛŒÙˆ Ø§ÛŒÚˆÙ…Ù†/Ø§ÛŒÚˆÛŒÙ¹Ø± Ú©Û’ Ø¬Ø§Ø¦Ø²Û’ Ú©Û’ Ù„ÛŒÛ’ Ø¨Ú¾ÛŒØ¬ Ø¯ÛŒ Ú¯Ø¦ÛŒ ÛÛ’Û”", emptyGallery:"Ø§Ø³ Ø±Ú©Ù† Ú©ÛŒ Ú¯ÛŒÙ„Ø±ÛŒ Ù…ÛŒÚº Ø§Ø¨Ú¾ÛŒ Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û ØªØµØ§ÙˆÛŒØ± Ù†ÛÛŒÚº ÛÛŒÚºÛ”",
    competition:"Add Inami muqabla", quizDescription:"Ú©ÙˆØ¦Ø² Ú©Ø§ ØªØ¹Ø§Ø±Ù", prize:"Ø§Ù†Ø¹Ø§Ù…", start:"Ú©ÙˆØ¦Ø² Ø´Ø±ÙˆØ¹ ÛÙˆÙ†Û’ Ú©Ø§ ÙˆÙ‚Øª", end:"Ú©ÙˆØ¦Ø² Ø¨Ù†Ø¯ ÛÙˆÙ†Û’ Ú©Ø§ ÙˆÙ‚Øª", duration:"Ú©ÙˆØ¦Ø² Ú©Û’ Ù„ÛŒÛ’ ÙˆÙ‚Øª (Ù…Ù†Ù¹)",
    questions:"Ø³ÙˆØ§Ù„Ø§Øª (ÛØ± Ø³Ø·Ø±: Ø³ÙˆØ§Ù„ | Ø¬ÙˆØ§Ø¨ 1 | Ø¬ÙˆØ§Ø¨ 2 | Ø¯Ø±Ø³Øª Ø¬ÙˆØ§Ø¨ Ú©Ø§ Ù†Ù…Ø¨Ø±)", questionsHelp:"Ú©Ù… Ø§Ø² Ú©Ù… 3 Ù…Ú©Ù…Ù„ Ø³ÙˆØ§Ù„Ø§Øª Ø´Ø§Ù…Ù„ Ú©Ø±ÛŒÚºÛ” Ù¾ÛÙ„Û’ Ø¯Ø±Ø³Øª Ø¬ÙˆØ§Ø¨ Ú©Û’ Ù„ÛŒÛ’ 1ØŒ Ø¯ÙˆØ³Ø±Û’ Ú©Û’ Ù„ÛŒÛ’ 2 Ù„Ú©Ú¾ÛŒÚºÛ”", minimumQuestions:"Ú©ÙˆØ¦Ø² Ø´Ø§Ø¦Ø¹ Ú©Ø±Ù†Û’ Ø³Û’ Ù¾ÛÙ„Û’ Ú©Ù… Ø§Ø² Ú©Ù… 3 Ù…Ú©Ù…Ù„ Ø³ÙˆØ§Ù„Ø§Øª Ø´Ø§Ù…Ù„ Ú©Ø±ÛŒÚºÛ”", create:"Ú©ÙˆØ¦Ø² Ø´Ø§Ø¦Ø¹ Ú©Ø±ÛŒÚº",
    enter:"Ú©ÙˆØ¦Ø² Ù…ÛŒÚº Ø´Ø§Ù…Ù„ ÛÙˆÚº", play:"Ú©ÙˆØ¦Ø² Ø´Ø±ÙˆØ¹ Ú©Ø±ÛŒÚº", send:"Ø¬ÙˆØ§Ø¨Ø§Øª Ø¬Ù…Ø¹ Ú©Ø±ÛŒÚº", winner:"ÙØ§ØªØ­ Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº", deleteQuiz:"Ú©ÙˆØ¦Ø² Ø­Ø°Ù Ú©Ø±ÛŒÚº", deleteQuizConfirm:"Ú©ÙˆØ¦Ø² Ø§ÙˆØ± Ø§Ø³ Ú©Û’ Ø§Ù†Ø¯Ø±Ø§Ø¬Ø§Øª Ø­Ø°Ù ÛÙˆ Ø¬Ø§Ø¦ÛŒÚº Ú¯Û’ØŒ Ù…Ú¯Ø± Ø§Ù„Ú¯ Ù…Ø­ÙÙˆØ¸ ÙØ§ØªØ­ Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ø§ÙˆØ± Ø§Ø³Ú©ÙˆØ± Ø¨Ø§Ù‚ÛŒ Ø±ÛÛŒÚº Ú¯Û’Û”",
    participantType:"Ø´Ø±Ú©Ø§Ø¡ Ú©ÛŒ Ù‚Ø³Ù…", sajraMember:"Ø³Ø¬Ø±Û Ø±Ú©Ù†", guest:"Ù…ÛÙ…Ø§Ù†", memberSearchPlaceholder:"Ù†Ø§Ù… ÛŒØ§ Unique ID Ù„Ú©Ú¾ÛŒÚº", memberPassword:"Ù…Ù†ØªØ®Ø¨ Ø±Ú©Ù† Ú©Ø§ Ø³Ø¬Ø±Û Ù¾Ø§Ø³ ÙˆØ±Úˆ", memberVerifyHint:"Ø§Ø³ Ø±Ú©Ù† Ú©ÛŒ Ø´Ù†Ø§Ø®Øª Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ Ú©Û’ Ù„ÛŒÛ’ Ø§Ø³ Ú©Ø§ Ù¾Ø§Ø³ ÙˆØ±Úˆ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚºÛ”", memberSetupRequired:"Ú©ÙˆØ¦Ø² Ù…ÛŒÚº Ø´Ø§Ù…Ù„ ÛÙˆÙ†Û’ Ø³Û’ Ù¾ÛÙ„Û’ Ø§Ø³ Ø±Ú©Ù† Ú©Ø§ Ù¾Ø§Ø³ ÙˆØ±Úˆ Ø³ÛŒÙ¹ Ø§Ù¾ Ù…Ú©Ù…Ù„ Ú©Ø±ÛŒÚºÛ”", searchMembers:"Ø³Ø¬Ø±Ø§ Ú©Û’ Ø§Ø±Ú©Ø§Ù† Ú©Ùˆ Ù†Ø§Ù… ÛŒØ§ Ø¢Ø¦ÛŒ ÚˆÛŒ Ø³Û’ ØªÙ„Ø§Ø´ Ú©Ø±ÛŒÚº", chooseMember:"Ù†ØªØ§Ø¦Ø¬ Ù…ÛŒÚº Ø³Û’ Ø±Ú©Ù† Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº", otherToggle:"Ù…ÛŒÚº Ø³Ø¬Ø±Ø§ ÙÛŒÙ…Ù„ÛŒ Ù¹Ø±ÛŒ Ù…ÛŒÚº Ø´Ø§Ù…Ù„ Ù†ÛÛŒÚº ÛÙˆÚº", otherName:"Ø´Ø±Ú©Ø§Ø¡ Ú©Ø§ Ù†Ø§Ù…", otherPlaceholder:"Ø§Ù¾Ù†Ø§ Ù¾ÙˆØ±Ø§ Ù†Ø§Ù… Ù„Ú©Ú¾ÛŒÚº", noMemberMatches:"Ø³Ø¬Ø±Ø§ Ú©Ø§ Ø±Ú©Ù† Ù†ÛÛŒÚº Ù…Ù„Ø§Û” Ù…ÛÙ…Ø§Ù† Ú©Û’ Ø·ÙˆØ± Ù¾Ø± Ø´Ø§Ù…Ù„ ÛÙˆ Ø³Ú©ØªÛ’ ÛÛŒÚºÛ”", selectedMember:"Ù…Ù†ØªØ®Ø¨ Ø±Ú©Ù†", guestLabel:"Ù…ÛÙ…Ø§Ù† Ø´Ø±ÛŒÚ©", changeParticipant:"Ø³Ø¬Ø±Ø§ Ú©Ø§ Ø±Ú©Ù† Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚº", uniqueId:"Ø³Ø¬Ø±Û Ø¢Ø¦ÛŒ ÚˆÛŒ", quizOpensAt:"Ø´Ø±Ú©Øª Ø´Ø±ÙˆØ¹ ÛÙˆÚ¯ÛŒ", quizClosed:"Ø§Ø³ Ú©ÙˆØ¦Ø² Ù…ÛŒÚº Ø´Ø±Ú©Øª Ú©Ø§ ÙˆÙ‚Øª Ø®ØªÙ… ÛÙˆ Ú†Ú©Ø§ ÛÛ’Û”", startsIn:"Ø´Ø±ÙˆØ¹ ÛÙˆÙ†Û’ Ù…ÛŒÚº", closesIn:"Ø¨Ù†Ø¯ ÛÙˆÙ†Û’ Ù…ÛŒÚº", quizLiveNow:"Ú©ÙˆØ¦Ø² Ø§Ø¨Ú¾ÛŒ Ø¬Ø§Ø±ÛŒ ÛÛ’", noQuiz:"Ø§Ø³ ÙˆÙ‚Øª Ú©ÙˆØ¦ÛŒ Ø§Ù†Ø¹Ø§Ù…ÛŒ Ú©ÙˆØ¦Ø² Ø¯Ø³ØªÛŒØ§Ø¨ Ù†ÛÛŒÚºÛ”",
    committee:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ø¨Ú†Øª Ú©Ù…ÛŒÙ¹ÛŒ Ø¨Ù†Ø§Ø¦ÛŒÚº", amount:"ÛØ± Ø´Ø±ÛŒÚ© Ú©ÛŒ Ù…Ø§ÛØ§Ù†Û Ù‚Ø³Ø· (â‚¹)", starts:"Ù¾ÛÙ„Û’ Ù…Ø§ÛØ§Ù†Û Ø¯ÙˆØ± Ú©ÛŒ ØªØ§Ø±ÛŒØ®", description:"Ú©Ù…ÛŒÙ¹ÛŒ Ú©Û’ Ø·Ø±ÛŒÙ‚Û‚ Ú©Ø§Ø± Ú©ÛŒ ØªÙØµÛŒÙ„", createCommittee:"Ø´Ø±Ú©Øª Ú©ÛŒ Ø¯Ø±Ø®ÙˆØ§Ø³ØªÛŒÚº Ú©Ú¾ÙˆÙ„ÛŒÚº", join:"Ø´Ø§Ù…Ù„ ÛÙˆÙ†Û’ Ú©ÛŒ Ø¯Ø±Ø®ÙˆØ§Ø³Øª", lock:"Ø´Ø±Ú©Ø§Ø¡ Ù…Ù†Ø¸ÙˆØ± Ú©Ø±Ú©Û’ Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØ±ØªÛŒØ¨ Ù†Ú©Ø§Ù„ÛŒÚº", approve:"Ù…Ù†Ø¸ÙˆØ± Ú©Ø±ÛŒÚº", reject:"Ù…Ø³ØªØ±Ø¯ Ú©Ø±ÛŒÚº", cycle:"Ù…Ø§ÛØ§Ù†Û Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©Ø§ Ø´ÛŒÚˆÙˆÙ„", contributions:"Ù‚Ø³Ø· ÙˆØµÙˆÙ„ ÛÙˆÙ†Û’ Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ Ú©Ø±ÛŒÚº", payout:"Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ Ú©Ø±ÛŒÚº", pause:"Ú©Ù…ÛŒÙ¹ÛŒ Ø±ÙˆÚ©ÛŒÚº", deleteCommittee:"Ú©Ù…ÛŒÙ¹ÛŒ Ø­Ø°Ù Ú©Ø±ÛŒÚº", deleteCommitteeConfirm:"Ú©ÛŒØ§ Ø¢Ù¾ â€œ{title}â€ Ø§ÙˆØ± Ø§Ø³ Ú©Û’ ØªÙ…Ø§Ù… Ø´Ø±Ú©Ø§Ø¡ØŒ Ù‚Ø³Ø·ÙˆÚº Ø§ÙˆØ± Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒÙˆÚº Ú©Ø§ Ø±ÛŒÚ©Ø§Ø±Úˆ Ù…Ø³ØªÙ‚Ù„ Ø·ÙˆØ± Ù¾Ø± Ø­Ø°Ù Ú©Ø±Ù†Ø§ Ú†Ø§ÛØªÛ’ ÛÛŒÚºØŸ ÛŒÛ ÙˆØ§Ù¾Ø³ Ù†ÛÛŒÚº ÛÙˆ Ø³Ú©Û’ Ú¯Ø§Û”", deletingCommittee:"Ø­Ø°Ù ÛÙˆ Ø±ÛÛŒ ÛÛ’...", committeeDeleted:"Ú©Ù…ÛŒÙ¹ÛŒ Ù…Ø³ØªÙ‚Ù„ Ø·ÙˆØ± Ù¾Ø± Ø­Ø°Ù Ú©Ø± Ø¯ÛŒ Ú¯Ø¦ÛŒÛ”", emptyCommittee:"Ø§Ø¨Ú¾ÛŒ Ú©ÙˆØ¦ÛŒ Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ú©Ù…ÛŒÙ¹ÛŒ Ú©Ú¾Ù„ÛŒ Ù†ÛÛŒÚº ÛÛ’Û”", members:"Ø´Ø±ÛŒÚ©", state:"Ø­Ø§Ù„Øª", score:"Ø§Ø³Ú©ÙˆØ±", draw:"Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØ±ØªÛŒØ¨", refresh:"ØªØ§Ø²Û Ú©Ø±ÛŒÚº", loading:"Ø¨Ø±Ø§Û Ú©Ø±Ù… Ø§Ù†ØªØ¸Ø§Ø± Ú©Ø±ÛŒÚº...", error:"ÛŒÛ Ø¹Ù…Ù„ Ù…Ú©Ù…Ù„ Ù†ÛÛŒÚº ÛÙˆ Ø³Ú©Ø§Û”"
  }
};

const quizFlowCopy = {
  en: { guestFatherName:"Father name", guestPhone:"Phone number (optional)", phoneOptionalHint:"", skipPhone:"Continue without phone", sendCode:"Send SMS code", smsCode:"SMS verification code", verifyCode:"Verify phone", verified:"Phone verified", memberIdentity:"Logged-in Sajra member", winnerCongrats:"Congratulations! You won this Inami muqabla. Sign in with the same account or phone to see this notice.", winnerLabel:"Winner", winnerContact:"Verified/contact number", handoverStatus:"Prize handover", handoverNote:"Handover note", saveHandover:"Save handover update", pending:"Pending", contacted:"Winner contacted", handedOver:"Prize handed over", memberLoginRequired:"Log in with your Sajra Unique ID to participate as a family member.", fatherLabel:"Father", guestLabel:"Guest", uniqueId:"Sajra ID" },
  ur: { guestFatherName:"ÙˆØ§Ù„Ø¯ Ú©Ø§ Ù†Ø§Ù…", guestPhone:"ÙÙˆÙ† Ù†Ù…Ø¨Ø± (Ø§Ø®ØªÛŒØ§Ø±ÛŒ)", phoneOptionalHint:"", skipPhone:"ÙÙˆÙ† Ù†Ù…Ø¨Ø± Ú©Û’ Ø¨ØºÛŒØ± Ø¬Ø§Ø±ÛŒ Ø±Ú©Ú¾ÛŒÚº", sendCode:"SMS Ú©ÙˆÚˆ Ø¨Ú¾ÛŒØ¬ÛŒÚº", smsCode:"SMS ØªØµØ¯ÛŒÙ‚ÛŒ Ú©ÙˆÚˆ", verifyCode:"ÙÙˆÙ† Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ Ú©Ø±ÛŒÚº", verified:"ÙÙˆÙ† Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ ÛÙˆÚ¯Ø¦ÛŒ", memberIdentity:"Ù„Ø§Ú¯ Ø§ÙÙ† Ø´Ø¯Û Ø³Ø¬Ø±Ø§ Ø±Ú©Ù†", winnerCongrats:"Ù…Ø¨Ø§Ø±Ú© ÛÙˆ! Ø¢Ù¾ Ù†Û’ ÛŒÛ Ø§Ù†Ø¹Ø§Ù…ÛŒ Ù…Ù‚Ø§Ø¨Ù„Û Ø¬ÛŒØª Ù„ÛŒØ§Û” Ù†ØªÛŒØ¬Û Ø¯ÛŒÚ©Ú¾Ù†Û’ Ú©Û’ Ù„ÛŒÛ’ Ø§Ø³ÛŒ Ø§Ú©Ø§Ø¤Ù†Ù¹ ÛŒØ§ ÙÙˆÙ† Ø³Û’ Ù„Ø§Ú¯ Ø§ÙÙ† Ú©Ø±ÛŒÚºÛ”", winnerLabel:"ÙØ§ØªØ­", winnerContact:"ØªØµØ¯ÛŒÙ‚ Ø´Ø¯Û/Ø±Ø§Ø¨Ø·Û Ù†Ù…Ø¨Ø±", handoverStatus:"Ø§Ù†Ø¹Ø§Ù… Ú©ÛŒ Ø­ÙˆØ§Ù„Ú¯ÛŒ", handoverNote:"Ø­ÙˆØ§Ù„Ú¯ÛŒ Ú©Ø§ Ù†ÙˆÙ¹", saveHandover:"Ø­ÙˆØ§Ù„Ú¯ÛŒ Ú©ÛŒ ØªÙØµÛŒÙ„ Ù…Ø­ÙÙˆØ¸ Ú©Ø±ÛŒÚº", pending:"Ø²ÛŒØ±Ù Ø§Ù„ØªÙˆØ§", contacted:"ÙØ§ØªØ­ Ø³Û’ Ø±Ø§Ø¨Ø·Û ÛÙˆÚ¯ÛŒØ§", handedOver:"Ø§Ù†Ø¹Ø§Ù… Ø¯Û’ Ø¯ÛŒØ§ Ú¯ÛŒØ§", memberLoginRequired:"Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ø±Ú©Ù† Ú©Û’ Ø·ÙˆØ± Ù¾Ø± Ø­ØµÛ Ù„ÛŒÙ†Û’ Ú©Û’ Ù„ÛŒÛ’ Ø§Ù¾Ù†Û’ Ø³Ø¬Ø±Û Unique ID Ø³Û’ Ù„Ø§Ú¯ Ø§ÙÙ† Ú©Ø±ÛŒÚºÛ”", fatherLabel:"ÙˆØ§Ù„Ø¯", guestLabel:"Ù…ÛÙ…Ø§Ù†", uniqueId:"Ø³Ø¬Ø±Û Ø¢Ø¦ÛŒ ÚˆÛŒ" }
} as const;
type QuizFlowCopy = { [K in keyof typeof quizFlowCopy.en]: string };
type ActiveQuiz = { competitionId:string; entryId:string; questions:PublicQuizQuestion[]; durationSeconds:number; memberId?:number; memberToken?:string; guestToken?:string };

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
  if (value == null || value === "") return "â€”";
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString() : "â€”";
}
function committeeCycleDueDate(startsOn: string, cycleNumber: number) {
  const [year, month, day] = startsOn.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + cycleNumber - 1, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, lastDay))).toLocaleDateString();
}

const committeePaymentCopy = {
  en: { upiId: "Payout recipient UPI ID", saveUpi: "Save UPI ID", pay: "Pay via UPI", reference: "UTR / payment reference", submit: "Report payment", submitted: "Payment reported â€” waiting for admin review", verifyHint: "Pay in your UPI app, then enter the UTR here. An admin/editor will verify the transfer." },
  ur: { upiId: "Wasool kuninda ka UPI ID", saveUpi: "UPI ID mehfooz karein", pay: "UPI se ada karein", reference: "UTR / payment reference", submit: "Payment ki ittela dein", submitted: "Payment ki ittela mil gayi â€” admin tasdeeq karega", verifyHint: "UPI app mein payment karein, phir UTR yahan likhein. Admin/editor payment verify karega." }
};

function FamilyFeaturePagesContent({ page, members, isStaff, canManage, memberId, memberToken, language, onBroadcast, onAdminAlert }: Props & {onBroadcast?:(message:string,targetPage?:"quiz"|"committees")=>void;onAdminAlert?:(message:string)=>void}) {
  const c = copy[language]; const [busy,setBusy]=useState(false); const [activeActionId,setActiveActionId]=useState(""); const [actionFeedback,setActionFeedback]=useState<{id:string;tone:"success"|"danger";message:string}|null>(null); const [publishingQuiz,setPublishingQuiz]=useState(false); const [creatingCommittee,setCreatingCommittee]=useState(false); const [deletingCommitteeId,setDeletingCommitteeId]=useState(""); const [committeeDeleteError,setCommitteeDeleteError]=useState<{id:string;message:string}|null>(null); const [committeeDeleteNotice,setCommitteeDeleteNotice]=useState<{id:string;message:string}|null>(null); const [error,setError]=useState(""); const [quizPublished,setQuizPublished]=useState(false); const [quizActionNotice,setQuizActionNotice]=useState(""); const [quizActionError,setQuizActionError]=useState(""); const [committeeCreated,setCommitteeCreated]=useState(false);
  const [setupOpen,setSetupOpen]=useState(false);
  const [competitions,setCompetitions]=useState<Competition[]>([]); const [committees,setCommittees]=useState<SavingsCommittee[]>([]); const [winnerRecords,setWinnerRecords]=useState<QuizWinnerRecord[]>([]); const [publicResultsOpen,setPublicResultsOpen]=useState<Record<string,boolean>>({});
  const [quizPdfData,setQuizPdfData]=useState<QuizPdfData|null>(null);
  const [title,setTitle]=useState("");
  const [prize,setPrize]=useState(""); const [description,setDescription]=useState(""); const [starts,setStarts]=useState(toLocalInput(new Date(Date.now()+3600000))); const [ends,setEnds]=useState(toLocalInput(new Date(Date.now()+86400000))); const [minutes,setMinutes]=useState("5"); const [questionText,setQuestionText]=useState("");
  const [amount,setAmount]=useState("1000"); const [committeeStart,setCommitteeStart]=useState(new Date().toISOString().slice(0,10)); const [committeeParticipantTypes,setCommitteeParticipantTypes]=useState<Record<string,"member"|"guest"|"">>({}); const [guestCommitteeDrafts,setGuestCommitteeDrafts]=useState<Record<string,{name:string;fatherName:string;phone:string;otp:string;otpSent:boolean;phoneVerified:boolean}>>({}); const [memberCommitteeDrafts,setMemberCommitteeDrafts]=useState<Record<string,{uniqueId:string;password:string}>>({});
  const [committeeUpiDrafts,setCommitteeUpiDrafts]=useState<Record<string,string>>({}); const [committeePaymentDrafts,setCommitteePaymentDrafts]=useState<Record<string,string>>({});
  const [activeQuiz,setActiveQuiz]=useState<ActiveQuiz|null>(null); const [answers,setAnswers]=useState<Record<string,number>>({});
  async function load(){ setError(""); try { if(page==="quiz") { const [quizzes,winners]=await Promise.all([listCompetitions({memberId,memberToken,guestToken:getQuizGuestToken()}),listQuizWinnerRecords()]); setCompetitions(Array.isArray(quizzes)?quizzes.filter(quiz=>quiz&&typeof quiz.id==="string"):[]); setWinnerRecords(Array.isArray(winners)?winners.filter(record=>record&&typeof record.id==="string").map(record=>({...record,participants:Array.isArray(record.participants)?record.participants:[],answerKey:Array.isArray(record.answerKey)?record.answerKey:[]})):[]); } if(page==="committees") { const rows=await listCommittees(); setCommittees(Array.isArray(rows)?rows.filter(Boolean).map(row=>({...row,participants:Array.isArray(row.participants)?row.participants:[],cycle:Array.isArray(row.cycle)?row.cycle.map(item=>({...item,contributions:Array.isArray(item.contributions)?item.contributions:[]})):[]})):[]); } } catch(e){setError(errMessage(e));} }
  useEffect(()=>{ void load(); const refreshId=window.setInterval(()=>void load(),30000); return()=>window.clearInterval(refreshId); },[page,memberId,memberToken]);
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
      if(draft.phone.trim()&&!draft.phoneVerified)throw new Error("Verify the phone number, or leave it blank to continue without one.");
      await joinCommittee({committeeId:committee.id,participantType:"guest",guestName:draft.name.trim(),guestFatherName:draft.fatherName.trim(),guestPhone:draft.phoneVerified?draft.phone.trim():""});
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
  async function removeCommittee(id:string){setDeletingCommitteeId(id);setActiveActionId(`committee-delete-${id}`);setError("");setCommitteeDeleteError(null);setCommitteeDeleteNotice(null);try{await deleteCommittee(id);await load();setCommitteeDeleteNotice({id,message:c.committeeDeleted});return true;}catch(e){setCommitteeDeleteError({id,message:errMessage(e)});return false;}finally{setDeletingCommitteeId("");setActiveActionId("");}}
  const sectionTitle = page==="quiz"?(isStaff?"Add Inami muqabla":c.quiz):c.committees;
  const sectionIntro = page==="quiz"?c.quizIntro:c.committeeIntro;
  const guestCommitteeCopy = language === "ur"
    ? { type: "Ø´Ø±Ú©Ø§Ø¡ Ú©ÛŒ Ù‚Ø³Ù…", memberType: "Ø³Ø¬Ø±Û Ø±Ú©Ù†", guestType: "Ù…ÛÙ…Ø§Ù†", name: "Ù…ÛÙ…Ø§Ù† Ú©Ø§ Ù†Ø§Ù…", father: "ÙˆØ§Ù„Ø¯ Ú©Ø§ Ù†Ø§Ù…", phone: "ÙÙˆÙ† Ù†Ù…Ø¨Ø± (Ø§Ø®ØªÛŒØ§Ø±ÛŒ)", request: "Ù…ÛÙ…Ø§Ù† Ú©Û’ Ø·ÙˆØ± Ù¾Ø± Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø¯ÛŒÚº", sent: "Ù…ÛÙ…Ø§Ù† Ú©ÛŒ Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø§ÛŒÚˆÙ…Ù†/Ø§ÛŒÚˆÛŒÙ¹Ø± Ú©Ùˆ Ø¨Ú¾ÛŒØ¬ Ø¯ÛŒ Ú¯Ø¦ÛŒ ÛÛ’Û”", memberLogin: "Ø³Ø¬Ø±Û Ø±Ú©Ù† Ú©Û’ Ø·ÙˆØ± Ù¾Ø± Ø´Ø§Ù…Ù„ ÛÙˆÙ†Û’ Ú©Û’ Ù„ÛŒÛ’ Ø§Ù¾Ù†Û’ Ù…Ù…Ø¨Ø± Ø¢Ø¦ÛŒ ÚˆÛŒ Ø³Û’ Ù„Ø§Ú¯ Ø§ÙÙ† Ú©Ø±ÛŒÚºÛ”", guest: "Ù…ÛÙ…Ø§Ù†", fatherValue: "ÙˆØ§Ù„Ø¯", contact: "ÙÙˆÙ†", sendCode: "SMS Ú©ÙˆÚˆ Ø¨Ú¾ÛŒØ¬ÛŒÚº", smsCode: "SMS ØªØµØ¯ÛŒÙ‚ÛŒ Ú©ÙˆÚˆ", verifyCode: "ÙÙˆÙ† Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ Ú©Ø±ÛŒÚº", verified: "ÙÙˆÙ† Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ ÛÙˆÚ¯Ø¦ÛŒ", skipPhone: "ÙÙˆÙ† Ù†Ù…Ø¨Ø± Ú©Û’ Ø¨ØºÛŒØ± Ø¬Ø§Ø±ÛŒ Ø±Ú©Ú¾ÛŒÚº" }
    : { type: "Participant type", memberType: "Sajra member", guestType: "Guest", name: "Guest name", father: "Father name", phone: "Phone number (optional)", request: "Request to join as guest", sent: "Guest request sent to the admin/editor for review.", memberLogin: "Enter your Sajra ID and password to request to join.", guest: "Guest", fatherValue: "Father", contact: "Phone", sendCode: "Send SMS code", smsCode: "SMS verification code", verifyCode: "Verify phone", verified: "Phone verified", skipPhone: "Continue without phone" };
  const committeeUi = language === "ur" ? { status: { enrolling: "Ø¯Ø§Ø®Ù„Û’ Ø¬Ø§Ø±ÛŒ", active: "ÙØ¹Ø§Ù„", paused: "Ù…ÙˆÙ‚ÙˆÙ", completed: "Ù…Ú©Ù…Ù„", cancelled: "Ù…Ù†Ø³ÙˆØ®" }, monthly: "Ù…Ø§ÛØ§Ù†Û Ø­ØµÛ", joinPrompt: "Ø§Ø³ Ú©Ù…ÛŒÙ¹ÛŒ Ù…ÛŒÚº Ø´Ø§Ù…Ù„ ÛÙˆÙ†Û’ Ú©Û’ Ù„ÛŒÛ’ Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ø¯ÛŒÚºÛ”", joinRequests: "Ø´Ù…ÙˆÙ„ÛŒØª Ú©ÛŒ Ø¯Ø±Ø®ÙˆØ§Ø³ØªÛŒÚº", approvedParticipants: "Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û Ø´Ø±Ú©Ø§Ø¡", approved: "Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û", awaitingReview: "Ù…Ù†Ø¸ÙˆØ±ÛŒ Ø¯Ø±Ú©Ø§Ø± ÛÛ’", noRequests: "ÙÛŒ Ø§Ù„Ø­Ø§Ù„ Ú©ÙˆØ¦ÛŒ Ø²ÛŒØ±Ù Ø§Ù„ØªÙˆØ§ Ø¯Ø±Ø®ÙˆØ§Ø³Øª Ù†ÛÛŒÚºÛ”", approveBeforeLock: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØ±ØªÛŒØ¨ Ù†Ú©Ø§Ù„Ù†Û’ Ø³Û’ Ù¾ÛÙ„Û’ Ú©Ù… Ø§Ø² Ú©Ù… Ø¯Ùˆ Ø¯Ø±Ø®ÙˆØ§Ø³ØªÛŒÚº Ù…Ù†Ø¸ÙˆØ± Ú©Ø±ÛŒÚºÛ”", month: "Ù…ÛÛŒÙ†Û", due: "Ù…Ù‚Ø±Ø±Û ØªØ§Ø±ÛŒØ®", contributions: "Ø­ØµÛ’", payout: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ", payoutStatus: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ Ø­Ø§Ù„Øª", allReceived: "ØªÙ…Ø§Ù… ÙˆØµÙˆÙ„", paid: "Ø§Ø¯Ø§ ÛÙˆ Ú¯ÛŒØ§", pending: "Ø²ÛŒØ±Ù Ø§Ù„ØªÙˆØ§", received: "ÙˆØµÙˆÙ„ ÛÙˆ Ú¯ÛŒØ§", markReceived: "ÙˆØµÙˆÙ„ÛŒ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚº", undoReceived: "ÙˆØµÙˆÙ„ÛŒ ÙˆØ§Ù¾Ø³ Ú©Ø±ÛŒÚº", markPayout: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚº", undoPayout: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ ÙˆØ§Ù¾Ø³ Ú©Ø±ÛŒÚº", sendReminder: "ÛŒØ§Ø¯ Ø¯ÛØ§Ù†ÛŒ Ø¨Ú¾ÛŒØ¬ÛŒÚº", noContributions: "Ø§Ø³ Ù…ÛÛŒÙ†Û’ Ú©Û’ Ù„ÛŒÛ’ Ø­ØµÛ’ Ø¯Ø±Ø¬ Ù†ÛÛŒÚº ÛÛŒÚºÛ”", noSchedule: "Ù…Ø§ÛØ§Ù†Û Ø´ÛŒÚˆÙˆÙ„ Ø¯Ø³ØªÛŒØ§Ø¨ Ù†ÛÛŒÚºÛ”", member: "Ù…Ù…Ø¨Ø±", resume: "Ú©Ù…ÛŒÙ¹ÛŒ Ø¯ÙˆØ¨Ø§Ø±Û Ø´Ø±ÙˆØ¹ Ú©Ø±ÛŒÚº", complete: "Ú©Ù…ÛŒÙ¹ÛŒ Ù…Ú©Ù…Ù„ Ú©Ø±ÛŒÚº", finishContributions: "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ø¯Ø±Ø¬ Ú©Ø±Ù†Û’ Ø³Û’ Ù¾ÛÙ„Û’ ØªÙ…Ø§Ù… Ø­ØµÛ’ ÙˆØµÙˆÙ„ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚºÛ”", completeAfterPayouts: "Ú©Ù…ÛŒÙ¹ÛŒ Ù…Ú©Ù…Ù„ Ú©Ø±Ù†Û’ Ø³Û’ Ù¾ÛÙ„Û’ ÛØ± Ù…Ø§Û Ú©ÛŒ Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚºÛ”" } : { status: { enrolling: "Open for joining", active: "Active", paused: "Paused", completed: "Completed", cancelled: "Cancelled" }, monthly: "Monthly contribution", joinPrompt: "Request to join this committee. An admin/editor will review your request.", joinRequests: "Join requests", approvedParticipants: "Approved participants", approved: "approved", awaitingReview: "Waiting for review", noRequests: "There are no pending requests right now.", approveBeforeLock: "Approve at least two participants before drawing the payout order.", month: "Month", due: "Due date", contributions: "Contributions", payout: "Payout", payoutStatus: "Payout status", allReceived: "All received", paid: "Paid", pending: "Pending", received: "Received", markReceived: "Mark received", undoReceived: "Undo received", markPayout: "Mark payout paid", undoPayout: "Undo payout", sendReminder: "Send reminder", noContributions: "No contributions are listed for this month.", noSchedule: "The monthly schedule is not available.", member: "Member", resume: "Resume committee", complete: "Complete committee", finishContributions: "Record all contributions before marking the payout.", completeAfterPayouts: "Record every monthly payout before completing this committee." };
  const actionStatus=(id:string)=>actionFeedback?.id===id?<p className={`notice ${actionFeedback.tone} feature-action-feedback`} role={actionFeedback.tone==="danger"?"alert":"status"}>{actionFeedback.message}</p>:null;
  function togglePublicResults(recordId:string){setPublicResultsOpen(current=>({...current,[recordId]:!current[recordId]}));}
  function openQuizPdf(title:string,headers:string[],rows:string[][]){setQuizPdfData({title,headers,rows});}
  return <><section className="section family-feature-page" dir={language==="ur"?"rtl":"ltr"}><div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title" style={{marginTop:12}}>{sectionTitle}</h1></div>{canManage?<button className="btn" type="button" onClick={()=>{setSetupOpen(true);setQuizPublished(false);setCommitteeCreated(false);setQuizActionError("");setQuizActionNotice("");}}>{page==="quiz"?"Add Inami Muqabla":"Add Committee"}</button>:null}</div><p className="feature-intro">{sectionIntro}</p>
    {error?<p className="notice danger">{error}</p>:null}
    {page==="quiz"?<>
      {canManage&&setupOpen?<FeatureModal title={c.competition} onClose={()=>setSetupOpen(false)}><form className="notice feature-form quiz-setup-form" onSubmit={e=>{
        e.preventDefault();
        const questions=questionText.split(/\n+/).map(line=>line.split("|").map(x=>x.trim())).filter(a=>a.length>=4).map(a=>({prompt:a[0],choices:a.slice(1,-1),correctIndex:Number(a[a.length-1])-1}));
        if(questions.length<3){setQuizActionError(c.minimumQuestions);return;}
        setQuizPublished(false);setQuizActionNotice("");setQuizActionError("");setPublishingQuiz(true);
        void act(async()=>{const created=await createCompetition({title,description,prize,startsAt:new Date(starts).toISOString(),endsAt:new Date(ends).toISOString(),durationSeconds:Number(minutes)*60,questions});await setCompetitionStatus(created.id,"open");onBroadcast?.(`Inami muqabla is open: ${title}. Prize: ${prize}`,"quiz");setTitle("");setQuestionText("");},"","quiz-publish").then(ok=>{if(ok)setQuizPublished(true);}).finally(()=>setPublishingQuiz(false));
      }}><strong className="feature-form-title">{c.competition}</strong><div className="form-grid feature-form-grid">
        <label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Sajra family history quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.quizDescription}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Briefly describe this quiz"/></label>
        <label className="span-12"><span className="sr-only">{c.prize}</span><input className="field" required value={prize} onChange={e=>setPrize(e.target.value)} placeholder="Prize (e.g. a book or gift)"/></label>
        <label className="span-12">{c.start}<input className="field" required type="datetime-local" value={starts} onChange={e=>setStarts(e.target.value)}/></label>
        <label className="span-12">{c.end}<input className="field" required type="datetime-local" value={ends} onChange={e=>setEnds(e.target.value)}/></label>
        <label className="span-12"><span className="sr-only">{c.duration}</span><input className="field" type="number" min="1" max="60" value={minutes} onChange={e=>setMinutes(e.target.value)} placeholder={`${c.duration} (${minutes} min)`}/></label>
        <label className="span-12"><span className="sr-only">{c.questions}</span><textarea className="field textarea" required rows={5} value={questionText} onChange={e=>setQuestionText(e.target.value)} placeholder="Q | Option 1 | Option 2 | Correct #"/></label>
      </div><p className="hint">{c.questionsHelp}</p><div className="actions-row"><button className="btn" disabled={busy}>{publishingQuiz?"Publishing...":c.create}</button></div>{actionStatus("quiz-publish")}{quizPublished?<p className="notice success">Prize quiz published. Visitors can join during the quiz window.</p>:null}{quizActionNotice?<p className="notice success">{quizActionNotice}</p>:null}{quizActionError?<p className="notice danger" role="alert">{quizActionError}</p>:null}</form></FeatureModal>:null}
      {winnerRecords.length?<section className="quiz-winner-list" aria-labelledby="quiz-winner-list-title"><h2 id="quiz-winner-list-title">{c.winnerList}</h2><div className="quiz-winner-grid">{winnerRecords.map(record=><article className="quiz-winner-card" key={`winner-${record.id}`}><h3>{record.title}</h3><p className="quiz-winner-name">{record.winnerName||quizFlowCopy[language].winnerLabel}{record.winnerParticipantType==="member"&&record.winnerUniqueId?` Â· ${quizFlowCopy[language].uniqueId}: ${record.winnerUniqueId}`:record.winnerParticipantType==="guest"?` Â· ${quizFlowCopy[language].guestLabel}${record.winnerFatherName?` Â· ${quizFlowCopy[language].fatherLabel}: ${record.winnerFatherName}`:""}`:""}</p><p className="quiz-winner-details"><strong>{record.prize}</strong><span>{c.score}: {record.winnerScore??"â€”"}</span><span>{quizFlowCopy[language].handoverStatus}: {record.prizeHandoverStatus==="handed_over"?quizFlowCopy[language].handedOver:record.prizeHandoverStatus==="contacted"?quizFlowCopy[language].contacted:quizFlowCopy[language].pending}</span></p><div className="quiz-winner-controls"><button type="button" className="btn-ghost quiz-results-toggle" aria-expanded={Boolean(publicResultsOpen[record.id])} onClick={()=>togglePublicResults(record.id)}>{publicResultsOpen[record.id]?c.hideResults:c.viewResults}</button><button type="button" className="btn-ghost quiz-download-icon" aria-label={c.downloadAnswerKey} disabled={!record.answerKey?.length} title={record.answerKey?.length?c.downloadAnswerKey:undefined} onClick={()=>openQuizPdf(record.title,[c.quiz,c.correctAnswer,"Options"],record.answerKey!.map(question=>[question.question,question.correctAnswer,question.choices.join(" | ")]))}><DownloadIcon/></button></div>{publicResultsOpen[record.id]?<div className="quiz-public-results"><h4>{c.resultsTitle}</h4><ol>{record.participants.map((participant,index)=><li key={participant.id}><span>{index+1}. {participant.memberName}{participant.participantType==="member"&&participant.memberUniqueId?` Â· ${quizFlowCopy[language].uniqueId}: ${participant.memberUniqueId}`:participant.participantType==="guest"?` Â· ${quizFlowCopy[language].guestLabel}${participant.participantFatherName?` Â· ${quizFlowCopy[language].fatherLabel}: ${participant.participantFatherName}`:""}`:""}</span><strong>{c.score}: {participant.score??"â€”"}</strong></li>)}</ol></div>:null}{canManage?<div className="feature-action-stack"><button type="button" className="btn-ghost quiz-winner-record-delete" disabled={busy} onClick={()=>{if(window.confirm(c.deleteWinnerConfirm))void act(async()=>{await deleteQuizWinnerRecord(record.id);setWinnerRecords(current=>current.filter(item=>item.id!==record.id));},"",`winner-record-delete-${record.id}`);}}>{busy&&activeActionId===`winner-record-delete-${record.id}`?pendingLabel(language, activeActionId):c.deleteWinnerRecord}</button>{actionStatus(`winner-record-delete-${record.id}`)}</div>:null}</article>)}</div></section>:null}
      {competitions.length?competitions.map(q=><CompetitionCard key={q.id} item={q} isStaff={isStaff} canManage={canManage} busy={busy} activeActionId={activeActionId} actionStatus={actionStatus} members={members} memberId={memberId} memberToken={memberToken} activeQuiz={activeQuiz} setActiveQuiz={setActiveQuiz} answers={answers} setAnswers={setAnswers} run={act} onDelete={deleteQuiz} refresh={load} onBroadcast={onBroadcast} c={c} flow={quizFlowCopy[language]} language={language} openQuizPdf={openQuizPdf}/>):<div className="empty">{c.noQuiz}</div>}
    </>:null}
    {page==="committees"?<>
      {canManage&&setupOpen?<FeatureModal title={c.committee} onClose={()=>setSetupOpen(false)}><form className="notice feature-form committee-setup-form" onSubmit={e=>{e.preventDefault();setCommitteeCreated(false);setCreatingCommittee(true);void act(async()=>{await createCommittee({title,description,installmentAmount:Number(amount),startsOn:committeeStart});onBroadcast?.(`A family savings committee is open for enrollment: ${title}.`,"committees");setTitle("");},"","committee-create").then(ok=>{if(ok)setCommitteeCreated(true);}).finally(()=>setCreatingCommittee(false));}}>
        <strong className="feature-form-title">{c.committee}</strong>
        <div className="form-grid feature-form-grid">
          <label className="span-12"><span className="sr-only">{c.title}</span><input className="field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Monthly family committee"/></label>
          <label className="span-12"><span className="sr-only">{c.description}</span><textarea className="field textarea" value={description} onChange={e=>setDescription(e.target.value)} placeholder="How contributions and payouts work"/></label>
          <label className="span-12"><span className="sr-only">{c.amount}</span><input className="field" required type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={`${c.amount} (â‚¹)`}/></label>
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
            <div className="committee-monthly-amount"><span>{committeeUi.monthly}</span><strong>â‚¹{formatMoney(x.installmentAmount)}</strong></div>
          </header>
          {x.description ? <p className="committee-description">{x.description}</p> : null}
          {!isStaff && x.status === "enrolling" ? <div className="committee-member-join">
            <p>{committeeUi.joinPrompt}</p>
            <label className="committee-participant-type"><span>{guestCommitteeCopy.type}</span><select className="field" value={committeeParticipantTypes[x.id] ?? ""} onChange={event=>updateCommitteeParticipantType(x.id,event.target.value as "member"|"guest"|"")}><option value="">{guestCommitteeCopy.type}</option><option value="member">{guestCommitteeCopy.memberType}</option><option value="guest">{guestCommitteeCopy.guestType}</option></select></label>
            {committeeParticipantTypes[x.id] === "member" ? memberId && memberToken ? <div className="feature-action-stack"><button className="btn" disabled={busy} onClick={() => void act(() => joinCommittee({ committeeId: x.id, participantType: "member", memberId, memberToken }).then(() => onAdminAlert?.(`A Sajra member requested to join the committee ${x.title}.`)), "Join request sent for admin/editor review.", `committee-join-${x.id}`)}>{busy && activeActionId === `committee-join-${x.id}` ? pendingLabel(language, activeActionId) : c.join}</button>{actionStatus(`committee-join-${x.id}`)}</div> : <form className="committee-guest-join-form committee-member-login-form" onSubmit={event=>{event.preventDefault();void requestMemberCommitteeJoin(x);}}>
              <label><span>{c.uniqueId}</span><input className="field" required autoComplete="username" value={(memberCommitteeDrafts[x.id]??{uniqueId:"",password:""}).uniqueId} onChange={event=>updateMemberCommitteeDraft(x.id,"uniqueId",event.target.value)} placeholder={c.uniqueId}/></label>
              <label><span>{c.memberPassword}</span><input className="field" required type="password" autoComplete="current-password" value={(memberCommitteeDrafts[x.id]??{uniqueId:"",password:""}).password} onChange={event=>updateMemberCommitteeDraft(x.id,"password",event.target.value)} placeholder="Password"/></label>
              <div className="feature-action-stack"><button className="btn-ghost" type="submit" disabled={busy||!(memberCommitteeDrafts[x.id]?.uniqueId.trim())||!(memberCommitteeDrafts[x.id]?.password)}>{busy&&activeActionId===`committee-member-join-${x.id}`?pendingLabel(language,activeActionId):c.join}</button>{actionStatus(`committee-member-join-${x.id}`)}</div>
            </form> : null}
            {committeeParticipantTypes[x.id] === "guest" ? <form className="committee-guest-join-form" onSubmit={event=>{event.preventDefault();void requestGuestCommitteeJoin(x);}}>
              <label><span>{guestCommitteeCopy.name}</span><input className="field" required minLength={2} maxLength={120} autoComplete="name" value={guestDraft.name} onChange={event=>updateGuestCommitteeDraft(x.id,"name",event.target.value)} placeholder={guestCommitteeCopy.name}/></label>
              <label><span>{guestCommitteeCopy.father}</span><input className="field" required minLength={2} maxLength={120} autoComplete="off" value={guestDraft.fatherName} onChange={event=>updateGuestCommitteeDraft(x.id,"fatherName",event.target.value)} placeholder={guestCommitteeCopy.father}/></label>
              <label><span>{guestCommitteeCopy.phone}</span><input className="field" type="tel" inputMode="tel" autoComplete="tel" value={guestDraft.phone} disabled={guestDraft.phoneVerified} onChange={event=>updateGuestCommitteeDraft(x.id,"phone",event.target.value)} placeholder="+919876543210"/></label>
              {guestDraft.phone.trim() ? !guestDraft.otpSent ? <div className="actions-row"><div className="feature-action-stack"><button type="button" className="btn-ghost" disabled={busy||!/^\+[1-9]\d{7,14}$/.test(guestDraft.phone.trim())} onClick={()=>void act(async()=>{await requestQuizGuestOtp(guestDraft.phone.trim());updateGuestCommitteeOtpState(x.id,{otpSent:true});},"",`committee-guest-otp-${x.id}`)}>{busy&&activeActionId===`committee-guest-otp-${x.id}`?pendingLabel(language,activeActionId):guestCommitteeCopy.sendCode}</button>{actionStatus(`committee-guest-otp-${x.id}`)}</div><button type="button" className="btn-ghost" onClick={()=>updateGuestCommitteeDraft(x.id,"phone","")}>{guestCommitteeCopy.skipPhone}</button></div> : !guestDraft.phoneVerified ? <><div className="actions-row"><label>{guestCommitteeCopy.smsCode}<input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={guestDraft.otp} onChange={event=>updateGuestCommitteeDraft(x.id,"otp",event.target.value.replace(/\D/g,""))}/></label><div className="feature-action-stack"><button type="button" className="btn-ghost" disabled={busy||guestDraft.otp.length<4} onClick={()=>void act(async()=>{await verifyQuizGuestOtp(guestDraft.phone.trim(),guestDraft.otp);updateGuestCommitteeOtpState(x.id,{phoneVerified:true});},guestCommitteeCopy.verified,`committee-guest-verify-${x.id}`)}>{busy&&activeActionId===`committee-guest-verify-${x.id}`?pendingLabel(language,activeActionId):guestCommitteeCopy.verifyCode}</button>{actionStatus(`committee-guest-verify-${x.id}`)}</div></div><button type="button" className="btn-ghost" onClick={()=>updateGuestCommitteeDraft(x.id,"phone","")}>{guestCommitteeCopy.skipPhone}</button></> : <p className="notice success">{guestCommitteeCopy.verified}</p> : null}
              <div className="feature-action-stack"><button className="btn-ghost" type="submit" disabled={busy||!guestDraft.name.trim()||!guestDraft.fatherName.trim()||(Boolean(guestDraft.phone.trim())&&!guestDraft.phoneVerified)}>{busy && activeActionId === `committee-guest-join-${x.id}` ? pendingLabel(language, activeActionId) : guestCommitteeCopy.request}</button>{actionStatus(`committee-guest-join-${x.id}`)}</div>
            </form> : null}
          </div> : null}
          {canManage && x.status === "enrolling" ? <section className="committee-management-panel" aria-label={committeeUi.joinRequests}>
            <div className="committee-section-heading"><h3>{committeeUi.joinRequests}</h3><span className="committee-count-pill">{approvedCount} {committeeUi.approved}</span></div>
            {approvedParticipants.length ? <div className="committee-approved-list"><h4>{committeeUi.approvedParticipants}</h4>{approvedParticipants.map(participant => <div className="committee-approved-person" key={participant.participantId}><strong>{participant.memberName}{participant.participantType==="guest"?` Â· ${guestCommitteeCopy.guest}`:""}</strong><span>{participant.participantType==="guest"?`${guestCommitteeCopy.fatherValue}: ${participant.fatherName??"â€”"} Â· ${guestCommitteeCopy.contact}: ${participant.phone??"â€”"}`:members.find(member => member.id === participant.memberId)?.uniqueId ?? `${committeeUi.member} #${participant.memberId}`}</span></div>)}</div> : null}
            {pendingParticipants.length ? <div className="committee-participant-list">{pendingParticipants.map(participant => {
              const approveAction = `committee-review-${x.id}-${participant.participantId}-approve`;
              const rejectAction = `committee-review-${x.id}-${participant.participantId}-reject`;
              return <div className="committee-participant-row" key={participant.participantId}><div className="committee-participant-details"><strong>{participant.memberName}{participant.participantType==="guest"?` Â· ${guestCommitteeCopy.guest}`:""}</strong><span>{participant.participantType==="guest"?`${guestCommitteeCopy.fatherValue}: ${participant.fatherName??"â€”"} Â· ${guestCommitteeCopy.contact}: ${participant.phone??"â€”"} Â· ${committeeUi.awaitingReview}`:committeeUi.awaitingReview}</span></div><div className="committee-row-actions"><div className="feature-action-stack"><button className="btn" disabled={busy} onClick={() => void act(() => reviewCommitteeMember({ committeeId: x.id, participantId: participant.participantId, decision: "approved" }), "Participant approved.", approveAction)}>{busy && activeActionId === approveAction ? pendingLabel(language, activeActionId) : c.approve}</button>{actionStatus(approveAction)}</div><div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(() => reviewCommitteeMember({ committeeId: x.id, participantId: participant.participantId, decision: "rejected" }), "Participant declined.", rejectAction)}>{busy && activeActionId === rejectAction ? pendingLabel(language, activeActionId) : c.reject}</button>{actionStatus(rejectAction)}</div></div></div>;
            })}</div> : <p className="hint committee-empty-note">{committeeUi.noRequests}</p>}
            <div className="feature-action-stack committee-lock-action"><button className="btn" disabled={busy || approvedCount < 2} onClick={() => void act(() => lockCommittee(x.id), "Approved participants randomly ordered; monthly schedule is ready.", `committee-lock-${x.id}`)}>{busy && activeActionId === `committee-lock-${x.id}` ? pendingLabel(language, activeActionId) : c.lock}</button>{actionStatus(`committee-lock-${x.id}`)}{approvedCount < 2 ? <span className="hint">{committeeUi.approveBeforeLock}</span> : null}</div>
          </section> : null}
          {x.status !== "enrolling" ? <section className="committee-schedule">
            {!isStaff && x.participants.length ? <div className="committee-approved-list committee-public-roster"><h4>{language === "ur" ? "Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û Ø´Ø±Ú©Ø§Ø¡ Ø§ÙˆØ± Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØ±ØªÛŒØ¨" : "Approved participants and payout order"}</h4>{x.participants.filter(participant => participant.status === "approved").map(participant => <div className="committee-approved-person" key={participant.participantId}><strong>{participant.memberName}{participant.participantType === "guest" ? ` Â· ${guestCommitteeCopy.guest}` : ""}</strong><span>{language === "ur" ? "ØªØ±ØªÛŒØ¨" : "Order"} {participant.drawNumber ?? "â€”"}</span></div>)}</div> : null}
            <div className="committee-schedule-heading"><h3>{c.cycle}</h3><p className="hint">{isStaff ? (language === "ur" ? "Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒØ§Úº Ø´Ø±Ú©Ø§Ø¡ Ø¢Ù¾Ø³ Ù…ÛŒÚº Ú©Ø±ØªÛ’ ÛÛŒÚºÛ” ØªØµØ¯ÛŒÙ‚ Ú©Û’ Ø¨Ø¹Ø¯ ÛŒÛØ§Úº Ù‚Ø³Ø· Ø§ÙˆØ± Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ø¯Ø±Ø¬ Ú©Ø±ÛŒÚºØ› Ø³Ø¬Ø±Û Ø±Ù‚Ù… ÙˆØµÙˆÙ„ ÛŒØ§ Ù…Ù†ØªÙ‚Ù„ Ù†ÛÛŒÚº Ú©Ø±ØªØ§Û”" : "Participants arrange payments separately. Record each contribution and payout here after confirming it; Sajra does not collect or transfer money.") : (language === "ur" ? "ÛŒÛ Ù…Ø§ÛØ§Ù†Û Ø´ÛŒÚˆÙˆÙ„ Ø§ÙˆØ± Ø§Ø¯Ø§Ø¦ÛŒÚ¯ÛŒ Ú©ÛŒ ØªØµØ¯ÛŒÙ‚ ØªÙ…Ø§Ù… Ø´Ø±Ú©Ø§Ø¡ Ú©Û’ Ù„ÛŒÛ’ ÛÛ’Û” Ø±Ù‚Ù… Ú©Ø§ Ù„ÛŒÙ† Ø¯ÛŒÙ† Ø´Ø±Ú©Ø§Ø¡ Ø¢Ù¾Ø³ Ù…ÛŒÚº Ú©Ø±ØªÛ’ ÛÛŒÚºÛ”" : "This monthly schedule and payment status is shared with all participants. Participants arrange payments with each other.")}</p></div>
            {x.cycle.length ? <div className="committee-cycle-list">{x.cycle.map(row => {
              const pendingCount = row.contributions.filter(item => !item.received && !item.paymentSubmitted).length;
              const reminderAction = `committee-reminder-${x.id}-${row.cycleNumber}`;
              const payoutAction = `committee-payout-${x.id}-${row.cycleNumber}`;
              const recipientName = members.find(member => member.id === row.memberId)?.name ?? row.memberName;
              const hasPaymentReports = row.contributions.some(contribution => contribution.paymentSubmitted || contribution.received);
              return <article className="committee-cycle-card" key={row.cycleNumber}>
                <header className="committee-cycle-heading"><div><span className="committee-cycle-label">{committeeUi.month} {row.cycleNumber}</span><h4>{recipientName}{row.participantType === "guest" ? ` Â· ${guestCommitteeCopy.guest}` : ""}</h4>{row.participantType === "guest" ? <span className="committee-cycle-recipient-detail">{guestCommitteeCopy.fatherValue}: {row.fatherName ?? "â€”"} Â· {guestCommitteeCopy.contact}: {row.phone ?? "â€”"}</span> : null}</div><div className="committee-cycle-total"><span>{committeeUi.payout}</span><strong>â‚¹{formatMoney(row.amount)}</strong></div></header>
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
                {isStaff && x.status === "active" ? <div className="committee-cycle-actions"><div className="feature-action-stack"><button className="btn-ghost" disabled={!row.paid || busy} onClick={() => void act(() => markCommitteePayout({ committeeId: x.id, cycleNumber: row.cycleNumber, paid: !row.payoutPaid }), "Payout updated.", payoutAction)}>{busy && activeActionId === payoutAction ? pendingLabel(language, activeActionId) : (row.payoutPaid ? committeeUi.undoPayout : committeeUi.markPayout)}</button>{actionStatus(payoutAction)}{!row.paid ? <span className="hint">{committeeUi.finishContributions}</span> : null}</div>{pendingCount > 0 ? <div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={() => void act(async () => { onBroadcast?.(`Family Committee reminder: ${x.title}, cycle ${row.cycleNumber}. â‚¹${formatMoney(x.installmentAmount)} contribution due; ${pendingCount} contribution(s) are still pending.`, "committees"); }, "Reminder sent to family notifications.", reminderAction)}>{busy && activeActionId === reminderAction ? pendingLabel(language, activeActionId) : committeeUi.sendReminder}</button>{actionStatus(reminderAction)}</div> : null}</div> : null}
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
  </section>{quizPdfData?createPortal(<article className="quiz-print-document" dir={language==="ur"?"rtl":"ltr"}><h1>{quizPdfData.title}</h1><p>Apna Sajra Â· {c.quiz}</p><table><thead><tr>{quizPdfData.headers.map((header,index)=><th key={`pdf-head-${index}`}>{header}</th>)}</tr></thead><tbody>{quizPdfData.rows.map((row,rowIndex)=><tr key={`pdf-row-${rowIndex}`}>{quizPdfData.headers.map((_,columnIndex)=><td key={`pdf-cell-${rowIndex}-${columnIndex}`}>{row[columnIndex]||"â€”"}</td>)}</tr>)}</tbody></table></article>,document.body):null}</>;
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
  const videoRefs=useRef(new Map<string,HTMLVideoElement>());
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
  useEffect(()=>{
    const feed=feedRef.current;
    if(!feed||!photos.length||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        const photoId=(entry.target as HTMLElement).dataset.photoId;
        if(!photoId)return;
        if(entry.isIntersecting&&entry.intersectionRatio>=0.6){
          videoRefs.current.forEach((video,id)=>{if(id!==photoId){video.pause();video.muted=true;}});
          setSoundOnPhotoId(current=>current===photoId?current:null);
          const activeVideo=videoRefs.current.get(photoId);
          if(activeVideo&&!manuallyPausedVideos.current.has(photoId))void activeVideo.play().catch(()=>{});
          if(!viewedPhotoIds.current.has(photoId)){
            viewedPhotoIds.current.add(photoId);
            void recordMemberGalleryView(photoId).then(result=>setPhotos(current=>current.map(photo=>photo.id===photoId?{...photo,views:result.views}:photo))).catch(()=>{});
          }
        }else if(entry.target instanceof HTMLElement){
          const video=videoRefs.current.get(photoId);
          if(video){video.pause();video.muted=true;setPlayingById(current=>({...current,[photoId]:false}));}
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
    return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener("keydown",closeOnEscape);};
  },[onClose]);
  async function toggleLike(photoId:string){
    setBusyLikeId(photoId);
    try{
      const result=await toggleMemberGalleryLike(photoId);
      setPhotos(current=>current.map(photo=>photo.id===photoId?{...photo,liked:result.liked,likes:result.likes}:photo));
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
    try{const comment=await addMemberGalleryComment(commentPhotoId,body);setComments(current=>[...current,comment]);setPhotos(current=>current.map(photo=>photo.id===commentPhotoId?{...photo,commentCount:photo.commentCount+1}:photo));setCommentDraft("");}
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
  function markMediaReady(photoId:string){setMediaReady(current=>current[photoId]?current:{...current,[photoId]:true});}
  const ur=language==="ur";
  return createPortal(<div className="family-reels-backdrop"><section className="family-reels-page" dir={ur?"rtl":"ltr"} role="dialog" aria-modal="true" aria-label="Apna Reels">
    <button type="button" className="family-reels-close" aria-label="Back" onClick={onClose}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /><path d="M9 12h12" /></svg></button>
    <h1 className="family-reels-heading">Apna Reels</h1>
    {shareMessage?<div className="family-reels-share-status" role="status">{shareMessage}</div>:null}
    {error?<div className="notice danger" role="alert">{error}<button type="button" className="btn-ghost" onClick={()=>void loadMore()}>{ur?"Ø¯ÙˆØ¨Ø§Ø±Û Ú©ÙˆØ´Ø´ Ú©Ø±ÛŒÚº":"Try again"}</button></div>:null}
    {!photos.length&&!loading&&!error?<div className="empty">{ur?"Ø§Ø¨Ú¾ÛŒ Ú©ÙˆØ¦ÛŒ Ù…Ù†Ø¸ÙˆØ± Ø´Ø¯Û Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ ØªØµÙˆÛŒØ± Ø¯Ø³ØªÛŒØ§Ø¨ Ù†ÛÛŒÚºÛ”":"No approved family photos or videos are available yet."}</div>:null}
    {photos.length?<div ref={feedRef} className="family-reels-feed" aria-label="Family photo reels" onScroll={event=>{const el=event.currentTarget;if(hasMore&&el.scrollTop+el.clientHeight>=el.scrollHeight-el.clientHeight)void loadMore();}}>
      {photos.map(photo=><article className="family-reels-slide" data-photo-id={photo.id} key={photo.id}>
        {photo.mediaType==="video"?<video ref={element=>{if(element)videoRefs.current.set(photo.id,element);else videoRefs.current.delete(photo.id);}} className="family-reels-image" src={photo.mediaUrl} aria-label={photo.caption||photo.memberName} autoPlay muted={soundOnPhotoId!==photo.id} loop playsInline onLoadedData={()=>markMediaReady(photo.id)} onCanPlay={()=>markMediaReady(photo.id)} onPlay={()=>setPlayingById(current=>({...current,[photo.id]:true}))} onPause={()=>setPlayingById(current=>({...current,[photo.id]:false}))} onError={()=>markMediaReady(photo.id)} preload="metadata" />:<img className="family-reels-image" src={photo.mediaUrl} alt={photo.caption||photo.memberName} loading="lazy" onLoad={()=>markMediaReady(photo.id)} onError={()=>markMediaReady(photo.id)} />}
        {!mediaReady[photo.id]?<div className="family-reels-media-loading" role="status" aria-label="Loading media"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/></svg></div>:null}
        {photo.mediaType==="video"?<div className="family-reels-video-controls"><button type="button" className="family-reels-video-control" aria-label={playingById[photo.id]===false?"Play video":"Pause video"} onClick={()=>toggleVideoPlayback(photo.id)}><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{playingById[photo.id]===false?<path d="m18 11 21 13-21 13V11Z" fill="currentColor"/>:<><path d="M18 13v22M30 13v22"/></>}</svg></button><button type="button" className="family-reels-video-control family-reels-mute-control" aria-label={soundOnPhotoId===photo.id?"Mute video":"Unmute video"} aria-pressed={soundOnPhotoId===photo.id} onClick={()=>toggleVideoSound(photo.id)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/>{soundOnPhotoId===photo.id?<><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></>:<path d="m16 9 5 6m0-6-5 6"/>}</svg></button></div>:null}
        <div className="family-reels-shade" />
        <div className="family-reels-actions" aria-label="Photo actions">
          <button type="button" className={`family-reels-action${photo.liked?" is-liked":""}`} aria-label={photo.liked?"Unlike photo":"Like photo"} aria-pressed={photo.liked} disabled={busyLikeId===photo.id} onClick={()=>void toggleLike(photo.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg><span>{photo.likes}</span></button>
          <button type="button" className="family-reels-action" aria-label="Comments" onClick={()=>void openComments(photo.id)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg><span>Comments</span></button>
          <button type="button" className="family-reels-action" aria-label="Share photo" onClick={()=>void sharePhoto(photo)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg><span>Share</span></button>
        </div>
        <div className="family-reels-caption">
          <button type="button" className="family-reels-member-link" onClick={()=>onOpenMember(photo.memberId)}>{photo.memberName}{photo.memberUniqueId?<> {"Â·"} {photo.memberUniqueId}</>:null}</button>
          {photo.caption?<div className={`family-reels-caption-line${expandedCaptions[photo.id]?" expanded":""}`}><span>{photo.caption}</span>{photo.caption.length>46?<button type="button" onClick={()=>setExpandedCaptions(current=>({...current,[photo.id]:!current[photo.id]}))}>{expandedCaptions[photo.id]?"less":"more"}</button>:null}</div>:null}
        </div>
        {commentPhotoId===photo.id?<section className="family-reels-comments" aria-label="Photo comments" onClick={event=>event.stopPropagation()}>
          <header><strong>Comments</strong><button type="button" aria-label="Close comments" onClick={()=>setCommentPhotoId(null)}>{"Ã—"}</button></header>
          {commentsError?<p className="family-reels-comment-error" role="alert">{commentsError}</p>:null}
          <div className="family-reels-comment-list">{commentsLoading?<p>Loading comments...</p>:comments.length?comments.map(comment=><article key={comment.id}><strong>{comment.author}</strong><span>{comment.body}</span></article>):<p>No comments yet.</p>}</div>
          <form onSubmit={event=>void postComment(event)}><input value={commentDraft} maxLength={500} onChange={event=>setCommentDraft(event.target.value)} placeholder="Add a comment..." aria-label="Add a comment"/><button type="submit" disabled={commentBusy||!commentDraft.trim()}>{commentBusy?"Posting...":"Post"}</button></form>
        </section>:null}
      </article>)}
      {loading&&photos.length&&hasMore?<div className="family-reels-loading-spinner" role="status" aria-label="Loading more photos"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/></svg></div>:null}
      {!hasMore?<div className="family-reels-end">{ur?"ØªÙ…Ø§Ù… ØªØµØ§ÙˆÛŒØ± Ø¯Ú©Ú¾Ø§ Ø¯ÛŒ Ú¯Ø¦ÛŒÚº":"You've reached the end of the gallery."}</div>:null}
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

function CompetitionCard({item,isStaff,canManage,busy,activeActionId,actionStatus,members,memberId,memberToken,activeQuiz,setActiveQuiz,answers,setAnswers,run,onDelete,refresh,onBroadcast,c,flow,language,openQuizPdf}:{item:Competition;isStaff:boolean;canManage:boolean;busy:boolean;activeActionId:string;actionStatus:(id:string)=>ReactNode;members:Member[];memberId?:number;memberToken?:string;activeQuiz:ActiveQuiz|null;setActiveQuiz:(v:ActiveQuiz|null)=>void;answers:Record<string,number>;setAnswers:(v:Record<string,number>)=>void;run:(fn:()=>Promise<unknown>,success?:string,actionId?:string)=>Promise<boolean>;onDelete:(id:string)=>Promise<boolean>;refresh:()=>Promise<void>;onBroadcast?:(message:string,targetPage?:"quiz"|"committees")=>void;c:typeof copy.en;flow:QuizFlowCopy;language:"en"|"ur";openQuizPdf:(title:string,headers:string[],rows:string[][])=>void}) {
  const [entries,setEntries]=useState<{id:string;memberId:number|null;memberName:string;participantFatherName?:string|null;score:number|null;participantContact?:string|null}[]>([]);
  const [quizReview,setQuizReview]=useState<{competitionId:string;title:string;score:number;questions:QuizAnswerReview[]}|null>(null);
  const [participantType,setParticipantType]=useState<"member"|"guest"|"">("");
  const [memberSearch,setMemberSearch]=useState("");
  const [memberSearchOpen,setMemberSearchOpen]=useState(false);
  const [selectedMember,setSelectedMember]=useState<Member|null>(null);
  const [memberPassword,setMemberPassword]=useState("");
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
  useEffect(()=>{if(isStaff) void listQuizEntries(item.id).then(rows=>setEntries(Array.isArray(rows)?rows.filter(entry=>entry&&typeof entry.id==="string"):[])).catch(()=>{});},[isStaff,item.id,item.winnerEntryId]);
  useEffect(()=>{setHandoverStatus(item.prizeHandoverStatus??"pending");setHandoverNote(item.prizeHandoverNote??"");},[item.prizeHandoverStatus,item.prizeHandoverNote]);
  const startsAt=Date.parse(item.startsAt), endsAt=Date.parse(item.endsAt);
  const entryOpen=item.status==="open"&&clock>=startsAt&&clock<=endsAt;
  const guestCanStart=Boolean(guestName.trim()&&guestFatherName.trim()&&(!guestPhone.trim()||phoneVerified));
  const handoverLabels={pending:flow.pending,contacted:flow.contacted,handed_over:flow.handedOver};
  const memberAuthenticated=Boolean(memberId&&memberToken&&authenticatedMember);
  const matchingMembers=members.filter((member)=>`${member.name} ${member.nameUr??""} ${member.uniqueId??""}`.toLocaleLowerCase().includes(memberSearch.trim().toLocaleLowerCase())).slice(0,10);
  const winningEntry=item.winnerEntryId?entries.find((entry)=>entry.id===item.winnerEntryId):undefined;
  return <article className="card feature-card competition-card">
    <div className="feature-card-heading competition-card-heading"><div><h2>{item.title}</h2>{item.description?<p>{item.description}</p>:null}</div></div>
    <p className="competition-summary"><strong>{item.prize}</strong><span>{item.status}</span><span>{item.entries??0} {isStaff?"entries":"participants"}</span></p>
    <p className="tree-sub competition-dates"><span>{c.start}: {new Date(item.startsAt).toLocaleString()}</span><span>{c.end}: {new Date(item.endsAt).toLocaleString()}</span></p>
    {!isStaff&&item.status==="open"?<div className="competition-countdowns" aria-live="off">
      <span><strong>{c.startsIn}</strong>{clock<startsAt?formatRemaining(startsAt-clock):clock<=endsAt?c.quizLiveNow:c.quizClosed}</span>
      <span><strong>{c.closesIn}</strong>{clock<endsAt?formatRemaining(endsAt-clock):c.quizClosed}</span>
    </div>:null}
    {!isStaff&&item.isWinner?<p className="notice success">{flow.winnerCongrats} <strong>{item.prize}</strong></p>:null}
    {!isStaff&&item.status==="open"&&!entryOpen?<p className="hint competition-entry-status">{clock<startsAt?`${c.quizOpensAt}: ${new Date(item.startsAt).toLocaleString()}`:c.quizClosed}</p>:null}
    {!isStaff&&entryOpen?<div className="quiz-participant-picker">
      {memberAuthenticated?<p className="notice">{flow.memberIdentity}: <strong>{authenticatedMember?.name} Â· {authenticatedMember?.uniqueId}</strong></p>:<>
        <label>{c.participantType}<select className="field" value={participantType} onChange={event=>{const next=event.target.value as "member"|"guest"|"";setParticipantType(next);setSelectedMember(null);setMemberSearch("");setMemberPassword("");setGuestName("");setGuestFatherName("");}}><option value="" disabled>{c.participantType}</option><option value="member">{c.sajraMember}</option><option value="guest">{c.guest}</option></select></label>
        {participantType==="member"?<>
          <div className="quiz-member-search"><label>{c.sajraMember}<input className="field" role="combobox" aria-autocomplete="list" aria-expanded={memberSearchOpen&&matchingMembers.length>0} value={memberSearch} onFocus={()=>setMemberSearchOpen(true)} onBlur={()=>window.setTimeout(()=>setMemberSearchOpen(false),120)} onChange={event=>{setMemberSearch(event.target.value);setSelectedMember(null);setMemberPassword("");setMemberSearchOpen(true);}} placeholder={c.memberSearchPlaceholder}/></label>
            {memberSearchOpen&&memberSearch.trim()?<div className="autocomplete-list" role="listbox">{matchingMembers.filter(member=>member.uniqueId).map(member=><button type="button" role="option" aria-selected={selectedMember?.id===member.id} className="autocomplete-item" key={member.id} onMouseDown={event=>event.preventDefault()} onClick={()=>{setSelectedMember(member);setMemberSearch(`${member.name} (${member.uniqueId})`);setMemberSearchOpen(false);}}><span>{member.name}</span><span className="autocomplete-id">{member.uniqueId}</span></button>)}{!matchingMembers.some(member=>member.uniqueId)?<span className="autocomplete-empty">{c.noMemberMatches}</span>:null}</div>:null}
          </div>
          {selectedMember?<label>{c.memberPassword}<input className="field" type="password" autoComplete="current-password" value={memberPassword} onChange={event=>setMemberPassword(event.target.value)} placeholder={c.memberPassword}/><span className="hint">{c.memberVerifyHint}</span></label>:null}
        </>:participantType==="guest"?<>
        <label><span className="sr-only">{c.otherName}</span><input value={guestName} maxLength={120} onChange={e=>setGuestName(e.target.value)} placeholder="Participant name"/></label>
        <label><span className="sr-only">{flow.guestFatherName}</span><input value={guestFatherName} maxLength={120} required onChange={e=>setGuestFatherName(e.target.value)} placeholder={flow.guestFatherName}/></label>
        <label>{flow.guestPhone}<input type="tel" inputMode="tel" autoComplete="tel" value={guestPhone} disabled={phoneVerified} onChange={e=>{setGuestPhone(e.target.value);setOtpSent(false);setOtp("");}} placeholder="+919876543210"/></label>
        {!guestPhone.trim()?null:!otpSent?<div className="actions-row"><div className="feature-action-stack"><button type="button" className="btn-ghost" disabled={busy||!/^\+[1-9]\d{7,14}$/.test(guestPhone.trim())} onClick={()=>void run(async()=>{await requestQuizGuestOtp(guestPhone.trim());setOtpSent(true);},"",`quiz-otp-${item.id}`)}>{busy&&activeActionId===`quiz-otp-${item.id}`?pendingLabel(language, activeActionId):flow.sendCode}</button>{actionStatus(`quiz-otp-${item.id}`)}</div><button type="button" className="btn-ghost" onClick={()=>{setGuestPhone("");setOtp("");setOtpSent(false);setPhoneVerified(false);}}>{flow.skipPhone}</button></div>:!phoneVerified?<><div className="actions-row"><label>{flow.smsCode}<input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))}/></label><div className="feature-action-stack"><button type="button" className="btn-ghost" disabled={busy||otp.length<4} onClick={()=>void run(async()=>{await verifyQuizGuestOtp(guestPhone.trim(),otp);setPhoneVerified(true);},flow.verified,`quiz-verify-${item.id}`)}>{busy&&activeActionId===`quiz-verify-${item.id}`?pendingLabel(language, activeActionId):flow.verifyCode}</button>{actionStatus(`quiz-verify-${item.id}`)}</div></div><button type="button" className="btn-ghost" onClick={()=>{setGuestPhone("");setOtp("");setOtpSent(false);setPhoneVerified(false);}}>{flow.skipPhone}</button></>:<p className="notice success">{flow.verified}</p>}
        </>:null}
      </>}
      <button className="btn" disabled={busy||(memberAuthenticated?!memberToken:participantType==="member"?(!selectedMember||!memberPassword.trim()):participantType==="guest"?!guestCanStart:true)} onClick={()=>void run(async()=>{let joiningMemberId=memberAuthenticated?memberId:undefined;let joiningMemberToken=memberAuthenticated?memberToken:undefined;if(!memberAuthenticated&&participantType==="member"){if(!selectedMember?.uniqueId)throw new Error(c.chooseMember);const credentials=await memberProfileLogin(selectedMember.uniqueId,memberPassword);if(credentials.setupRequired)throw new Error(c.memberSetupRequired);joiningMemberId=Number(credentials.member.id);if(joiningMemberId!==selectedMember.id)throw new Error("The verified Sajra account does not match the selected member.");joiningMemberToken=credentials.sessionToken;}const guestToken=joiningMemberId?undefined:getQuizGuestToken();const entry=await enterQuiz({competitionId:item.id,memberId:joiningMemberId??null,memberToken:joiningMemberToken,guestToken,participantName:joiningMemberId?undefined:guestName.trim(),participantFatherName:joiningMemberId?undefined:guestFatherName.trim()});const quiz=await startQuiz({competitionId:item.id,entryId:entry.id,memberToken:joiningMemberToken,guestToken});setQuizReview(null);setActiveQuiz({competitionId:item.id,...quiz,memberId:joiningMemberId,memberToken:joiningMemberToken,guestToken});setAnswers({});},"",`quiz-start-${item.id}`)}>{busy&&activeActionId===`quiz-start-${item.id}`?pendingLabel(language, activeActionId):c.play}</button>{actionStatus(`quiz-start-${item.id}`)}
    </div>:null}
    {activeQuiz?.competitionId===item.id?<div className="quiz-questions">{activeQuiz.questions.map((q,i)=><fieldset key={q.id}><legend>{i+1}. {q.prompt}</legend>{q.choices.map((choice,j)=><label key={j}><input type="radio" name={q.id} checked={answers[q.id]===j} onChange={()=>setAnswers({...answers,[q.id]:j})}/>{choice}</label>)}</fieldset>)}<button className="btn" disabled={busy} onClick={()=>void run(async()=>{const result=await submitQuiz({competitionId:item.id,entryId:activeQuiz.entryId,memberToken:activeQuiz.memberToken,guestToken:activeQuiz.guestToken,answers:Object.entries(answers).map(([questionId,choiceIndex])=>({questionId,choiceIndex}))});const review=Array.isArray(result?.review)?result.review.filter(question=>question&&typeof question.question==="string"):[];const resultScore=Number(result?.entry?.score);setQuizReview({competitionId:item.id,title:item.title,score:Number.isFinite(resultScore)?resultScore:0,questions:review});setActiveQuiz(null);},"Answers submitted.",`quiz-submit-${item.id}`)}>{busy&&activeActionId===`quiz-submit-${item.id}`?pendingLabel(language, activeActionId):c.send}</button></div>:null}{actionStatus(`quiz-submit-${item.id}`)}
{quizReview?.competitionId===item.id?<section className="quiz-review-panel"><div className="quiz-review-heading"><strong>{c.resultScore}: {quizReview.score} / {quizReview.questions.length}</strong><button type="button" className="btn-ghost quiz-download-icon" aria-label={c.downloadMyResult} title={c.downloadMyResult} onClick={()=>openQuizPdf(quizReview.title,[c.quiz,c.yourAnswer,c.outcome],quizReview.questions.map(question=>[question.question,question.selectedAnswer,question.isCorrect?c.correct:c.incorrect]))}><DownloadIcon/></button></div><ol>{quizReview.questions.map((question,index)=><li key={`${item.id}-review-${index}`}><div><strong>{index+1}. {question.question}</strong><span>{c.yourAnswer}: {question.selectedAnswer||"â€”"}</span></div><strong className={question.isCorrect?"quiz-answer-correct":"quiz-answer-incorrect"}>{question.isCorrect?c.correct:c.incorrect}</strong></li>)}</ol></section>:null}
    {canManage?<>
      <div className="actions-row"><div className="feature-action-stack"><button className="btn-ghost" disabled={busy||item.status!=="open"||Date.now()<Date.parse(item.endsAt)} title={Date.now()<Date.parse(item.endsAt)?"Available after the quiz closes":""} onClick={()=>void run(async()=>{const winner=await chooseQuizWinner(item.id);const resolvedUniqueId=winner.memberUniqueId??(winner.memberId?members.find(member=>member.id===winner.memberId)?.uniqueId:null);const winnerIdentity=winner.memberId?resolvedUniqueId?` (${quizFlowCopy[language].uniqueId}: ${resolvedUniqueId})`:` (${c.sajraMember})`:` (${flow.guestLabel}${winner.participantFatherName?`, ${flow.fatherLabel}: ${winner.participantFatherName}`:""})`;const announcement=`Inami Muqabla winner: ${winner.memberName}${winnerIdentity} won ${item.prize} in ${item.title}.`;onBroadcast?.(announcement.slice(0,180),"quiz");await refresh();},"Winner selected and announced to visitors.",`quiz-winner-${item.id}`)}>{busy&&activeActionId===`quiz-winner-${item.id}`?pendingLabel(language, activeActionId):c.winner}</button>{actionStatus(`quiz-winner-${item.id}`)}</div>{entries.map(entry=>{const uniqueId=entry.memberId?members.find(member=>member.id===entry.memberId)?.uniqueId:null;return <span className="tree-sub" key={entry.id}>{entry.memberName}{entry.memberId?uniqueId?` (${quizFlowCopy[language].uniqueId}: ${uniqueId})`:` (${c.sajraMember})`:` (${flow.guestLabel}${entry.participantFatherName?`, ${flow.fatherLabel}: ${entry.participantFatherName}`:""})`}: {entry.score??"â€”"}{entry.id===item.winnerEntryId&&entry.participantContact?` Â· ${flow.winnerContact}: ${entry.participantContact}`:""}</span>;})}</div>
      <div className="actions-row quiz-admin-actions"><button type="button" className="btn-ghost danger quiz-cancel-button" disabled={busy} onClick={()=>{if(window.confirm(`${c.deleteQuizConfirm}\n\nCancel quiz?`))void onDelete(item.id);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg> {busy&&activeActionId===`quiz-delete-${item.id}`?pendingLabel(language,activeActionId):"Cancel quiz"}</button></div>
      {item.winnerEntryId?<div className="card quiz-handover-panel"><h3>{flow.winnerLabel}: {item.winnerName??entries.find(entry=>entry.id===item.winnerEntryId)?.memberName??"â€”"}{entries.find(entry=>entry.id===item.winnerEntryId)?.memberId?` Â· ${quizFlowCopy[language].uniqueId}: ${members.find(member=>member.id===entries.find(entry=>entry.id===item.winnerEntryId)?.memberId)?.uniqueId??"â€”"}`:` Â· ${flow.guestLabel}`}{!entries.find(entry=>entry.id===item.winnerEntryId)?.memberId&&(item.winnerFatherName||entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName)?` (${flow.fatherLabel}: ${item.winnerFatherName??entries.find(entry=>entry.id===item.winnerEntryId)?.participantFatherName})`:""} Â· {item.winnerScore??entries.find(entry=>entry.id===item.winnerEntryId)?.score??"â€”"}</h3><p>{flow.handoverStatus}: {handoverLabels[handoverStatus]}</p><label className="quiz-handover-note">{flow.handoverNote}<textarea className="field textarea" value={handoverNote} maxLength={1000} onChange={e=>setHandoverNote(e.target.value)}/></label><div className="actions-row"><select value={handoverStatus} onChange={e=>setHandoverStatus(e.target.value as typeof handoverStatus)}><option value="pending">{flow.pending}</option><option value="contacted">{flow.contacted}</option><option value="handed_over">{flow.handedOver}</option></select><div className="feature-action-stack"><button className="btn-ghost" disabled={busy} onClick={()=>void run(()=>setQuizPrizeHandover({competitionId:item.id,status:handoverStatus,note:handoverNote}),"Prize handover status saved.",`quiz-handover-${item.id}`)}>{busy&&activeActionId===`quiz-handover-${item.id}`?pendingLabel(language, activeActionId):flow.saveHandover}</button>{actionStatus(`quiz-handover-${item.id}`)}</div></div></div>:null}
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
 useEffect(()=>{if(!open)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape"){if(selectedIndex!==null)setSelectedIndex(null);else setOpen(false);}if(selectedIndex!==null&&event.key==="ArrowLeft")movePhoto(-1);if(selectedIndex!==null&&event.key==="ArrowRight")movePhoto(1);};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);},[open,selectedIndex,photos.length]);
 function choosePhoto(index:number){setSelectedIndex(index);setZoom(1);setPan({x:0,y:0});}
 function movePhoto(direction:number){if(!photos.length)return;setSelectedIndex(index=>index===null?null:(index+direction+photos.length)%photos.length);setZoom(1);setPan({x:0,y:0});}
 async function removePhoto(photo:MemberPhotoSubmission){if(!canDelete||!window.confirm(`Permanently delete this photo from ${member.name}'s gallery?`))return;setDeletingId(photo.id);setError("");try{await deleteMemberPhoto(photo.id,member.id,memberToken);setPhotos(current=>current.filter(item=>item.id!==photo.id));setSelectedIndex(null);}catch(e){setError(errMessage(e));}finally{setDeletingId(null);}}
 const captionWordCount=caption.trim()?caption.trim().split(/\s+/).length:0;
 async function submitPhoto(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!file||captionWordCount>15||!memberToken)return;setBusy(true);setError("");try{const up=await uploadFamilyFeatureMedia(file,"member_photo",member.id,memberToken);await submitMemberPhoto({memberId:member.id,memberToken,caption,mediaPath:up.path,mediaType:up.type});setMessage(c.pending);setFile(null);setCaption("");if(fileInput.current)fileInput.current.value="";onSubmitted?.();}catch(e){setError(errMessage(e));}finally{setBusy(false);}}
 const uploadForm=<form className="feature-form member-gallery-upload" onSubmit={submitPhoto}>
   <label>{c.uploadPhoto}<input ref={fileInput} required type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/3gpp,video/3gpp2,video/x-m4v" onChange={e=>setFile(e.target.files?.[0]??null)}/><small className="muted">Photos up to 8 MB; videos up to 50 MB.</small></label>
   <label>{c.caption}<input value={caption} maxLength={300} onChange={e=>{const value=e.target.value;if(!value.trim()||value.trim().split(/\s+/).length<=15)setCaption(value);}}/></label>
   <small className="member-gallery-caption-limit">Maximum 15 words ({captionWordCount}/15).</small>
   <button className="btn" disabled={busy||!file||captionWordCount>15}>{busy?(language==="ur"?"Ø¬Ù…Ø¹ ÛÙˆ Ø±ÛØ§ ÛÛ’...":"Submitting..."):c.submit}</button>
   {file?<div className="member-gallery-file-picked"><span>{c.selectedPhoto}: {file.name}</span><button type="button" className="btn-ghost" onClick={()=>{setFile(null);if(fileInput.current)fileInput.current.value="";}}>Ã—</button></div>:null}
 </form>;
 return <>
   {!showInlineUpload?<button type="button" className="icon-btn member-gallery-trigger" aria-label={`${c.gallery} (${photos.length})`} title={c.gallery} onClick={()=>{setOpen(true);setMessage("");void refresh();}}>
     <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg><span className="member-gallery-label">{c.gallery}</span><span className="member-gallery-count">{photos.length}</span>
   </button>:null}
   {showInlineUpload?<section className="member-gallery-inline-upload"><h2>{c.addPhoto}</h2>{error?<p className="notice danger">{error}</p>:null}{message?<p className="notice success">{message}</p>:null}{uploadForm}</section>:null}
   {open?createPortal(<div className="modal-backdrop member-gallery-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
     <section className="modal-card member-gallery-modal" role="dialog" aria-modal="true" aria-labelledby="member-gallery-title" dir={language==="ur"?"rtl":"ltr"}>
       <header className="modal-head"><div><h2 id="member-gallery-title">{c.gallery}</h2><p>{c.galleryIntro}</p></div><button type="button" className="icon-btn popup-close-button" aria-label={c.closeGallery} onClick={()=>setOpen(false)}>Ã—</button></header>
       {error?<p className="notice danger">{error}</p>:null}
       {message?<p className="notice success">{message}</p>:null}
       {canUpload?<div className="member-gallery-modal-actions"><button type="button" className="btn" aria-expanded={uploadOpen} onClick={()=>{setUploadOpen(value=>!value);setError("");}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>{uploadOpen?"Close photo form":c.addPhoto}</button></div>:null}
       {canUpload&&uploadOpen?<section className="member-gallery-upload-panel"><h3>{c.addPhoto}</h3>{uploadForm}</section>:null}
       <div className="member-gallery-grid" aria-label={c.gallery}>
       {photos.map((photo,index)=><div className="member-gallery-tile" key={photo.id}><button type="button" className="member-gallery-thumb" onClick={()=>choosePhoto(index)} aria-label={`${c.gallery}: ${photo.caption||member.name}`}>
           {photo.mediaUrl?(photo.mediaType==="video"?<video src={photo.mediaUrl} muted playsInline preload="metadata" aria-label={photo.caption||member.name}/>:<img src={photo.mediaUrl} alt="" loading="lazy"/>):null}{photo.caption?<span>{photo.caption}</span>:null}<MemberGalleryStats photo={photo}/>
         </button>{canDelete?<button type="button" className="member-gallery-delete" aria-label={`Delete photo from ${member.name}'s gallery`} title="Delete photo" disabled={deletingId===photo.id} onClick={()=>void removePhoto(photo)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>:null}</div>)}
         {!photos.length?<div className="empty">{c.noMemberPhoto}</div>:null}
       </div>
     </section>
     {selectedIndex!==null&&photos[selectedIndex]?.mediaUrl?<div className="lightbox-backdrop member-gallery-lightbox" onClick={()=>setSelectedIndex(null)}>
       <div className="lightbox-toolbar" onClick={e=>e.stopPropagation()}>
         {canDelete&&selectedIndex!==null?<button type="button" className="member-gallery-delete member-gallery-delete-toolbar" aria-label={`Delete photo from ${member.name}'s gallery`} title="Delete photo" disabled={deletingId===photos[selectedIndex]?.id} onClick={()=>{const photo=photos[selectedIndex];if(photo)void removePhoto(photo);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3"/></svg></button>:null}
         <button type="button" className="icon-btn" aria-label={c.zoomOut} onClick={()=>{setZoom(z=>Math.max(1,Number((z-0.25).toFixed(2))));setPan({x:0,y:0});}}>âˆ’</button>
         <button type="button" className="icon-btn" aria-label={c.zoomReset} onClick={()=>{setZoom(1);setPan({x:0,y:0});}}>{Math.round(zoom*100)}%</button>
         <button type="button" className="icon-btn" aria-label={c.zoomIn} onClick={()=>setZoom(z=>Math.min(4,Number((z+0.25).toFixed(2))))}>+</button>
         <button type="button" className="close-btn icon-btn popup-close-button" aria-label={c.closeGallery} onClick={()=>setSelectedIndex(null)}>Ã—</button>
       </div>
       {photos.length>1?<button type="button" className="lightbox-nav lightbox-nav-prev" aria-label={c.previousPhoto} onClick={e=>{e.stopPropagation();movePhoto(-1);}}>â€¹</button>:null}
       <div className="lightbox-viewport" onClick={e=>e.stopPropagation()} onWheel={e=>{e.preventDefault();setZoom(z=>Math.min(4,Math.max(1,Number((z-e.deltaY*0.001).toFixed(2)))));}} onTouchStart={e=>{swipeStart.current=e.touches[0]?.clientX??null;}} onTouchEnd={e=>{const start=swipeStart.current;swipeStart.current=null;if(start===null||zoom>1||photos.length<2)return;const delta=e.changedTouches[0].clientX-start;if(Math.abs(delta)>55)movePhoto(delta<0?1:-1);}} onPointerDown={e=>{if(zoom<=1)return;panStart.current={x:pan.x,y:pan.y,pointerX:e.clientX,pointerY:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{const start=panStart.current;if(!start)return;setPan({x:start.x+e.clientX-start.pointerX,y:start.y+e.clientY-start.pointerY});}} onPointerUp={()=>{panStart.current=null;}}>
       {photos[selectedIndex].mediaType==="video"?<video src={photos[selectedIndex].mediaUrl!} aria-label={photos[selectedIndex].caption||member.name} controls playsInline autoPlay style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`}}/>:<img src={photos[selectedIndex].mediaUrl!} alt={photos[selectedIndex].caption||member.name} style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`}}/>}
       </div>
       {photos.length>1?<button type="button" className="lightbox-nav lightbox-nav-next" aria-label={c.nextPhoto} onClick={e=>{e.stopPropagation();movePhoto(1);}}>â€º</button>:null}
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
