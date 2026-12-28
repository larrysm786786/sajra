import { getSupabaseClient } from "./supabase";

export type MemberPhotoSubmission = { id: string; memberId: number; caption: string | null; mediaPath: string; mediaType: "image" | "video"; status: "pending" | "approved" | "rejected"; submittedAt: string; mediaUrl?: string | null; liked?: boolean; likes?: number; commentCount?: number; shares?: number; views?: number };
export type PublicMemberGalleryPhoto = { id: string; memberId: number; memberName: string; memberUniqueId: string | null; caption: string | null; mediaType: "image" | "video"; submittedAt: string; mediaUrl: string; likes: number; liked: boolean; commentCount: number; shares: number; views: number };
export type MemberGalleryComment = { id: string; author: string; body: string; createdAt: string };
export type BusinessAd = { id: string; businessName: string; videoUrl: string | null; mediaPath?: string | null; mediaType?: "image" | "video" | null; ctaLabel: string | null; ctaUrl: string | null; placements: string[]; durationSeconds: number; startsAt: string; endsAt: string; active: boolean; createdAt: string };
export type QuizWinnerPlacement = { entryId: string; place: 1 | 2 | 3; memberId: number | null; memberName: string; memberUniqueId?: string | null; participantFatherName?: string | null; participantType: "member" | "guest"; score: number | null; prizeLabel: string };
export type Competition = { id: string; title: string; description: string | null; prize: string; startsAt: string; endsAt: string; durationSeconds: number; questionTimeSeconds: number; status: "draft" | "open" | "paused" | "closed" | "completed" | "cancelled"; winnerEntryId?: string | null; winnerName?: string | null; winnerFatherName?: string | null; winnerScore?: number | null; winners?: QuizWinnerPlacement[]; isWinner?: boolean; myEntry?: QuizEntry | null; prizeHandoverStatus?: "pending" | "contacted" | "handed_over"; prizeHandoverNote?: string | null; entries?: number };
export type QuizQuestion = { id?: string; prompt: string; choices: string[]; correctIndex: number };
export type PublicQuizQuestion = { id: string; prompt: string; choices: string[] };
export type QuizAnswerReview = { question: string; choices: string[]; selectedAnswer: string; isCorrect: boolean };
export type QuizEntry = { id: string; memberId: number | null; memberName: string; memberUniqueId?: string | null; participantFatherName?: string | null; score: number | null; startedAt?: string | null; submittedAt: string | null; participantContact?: string | null };
export type QuizWinnerRecord = { id: string; sourceCompetitionId: string; title: string; prize: string; winnerName: string; winnerScore: number | null; winners?: QuizWinnerPlacement[]; winnerParticipantType?: "member" | "guest"; winnerUniqueId?: string | null; winnerFatherName?: string | null; answerKey?: Array<{ question: string; choices: string[]; correctAnswer: string }>; prizeHandoverStatus: "pending" | "contacted" | "handed_over"; participants: Array<{ id: string; memberName: string; score: number | null; participantType?: "member" | "guest"; memberUniqueId?: string | null; participantFatherName?: string | null }>; createdAt: string };
export type SavingsCommitteeParticipant = { participantId: string; participantType: "member" | "guest"; memberId: number | null; memberName: string; fatherName?: string | null; phone?: string | null; status: string; drawNumber: number | null };
export type SavingsCommittee = { id: string; title: string; description: string | null; installmentAmount: number; startsOn: string; status: "enrolling" | "active" | "completed" | "paused" | "cancelled"; participants: SavingsCommitteeParticipant[]; cycle: Array<{ cycleNumber: number; participantId: string; participantType: "member" | "guest"; memberId: number | null; memberName: string; fatherName?: string | null; phone?: string | null; amount: number; upiId?: string | null; paid: boolean; payoutPaid: boolean; contributions: Array<{participantId:string;participantType:"member"|"guest";memberId:number|null;memberName:string;amount:number;received:boolean;paymentSubmitted?:boolean;paymentReference?:string|null}> }> };

const pendingListRequests = new Map<string, Promise<Record<string, unknown>>>();

async function invoke(action: string, payload: Record<string, unknown> = {}) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Sajra needs an online Supabase connection for this feature.");
  const coalesce = action.startsWith("list_");
  const requestKey = coalesce ? `${action}:${JSON.stringify(payload)}` : "";
  const pending = coalesce ? pendingListRequests.get(requestKey) : undefined;
  if (pending) return pending;
  const request = (async () => {
    const { data, error } = await supabase.functions.invoke("sajra-family-features", { body: { action, ...payload } });
    if (error) {
      const response = (error as { context?: Response }).context;
      const result = response?.json ? await response.json().catch(() => null) : null;
      throw new Error(result?.error ? String(result.error) : error.message);
    }
    if (!data || typeof data !== "object") throw new Error("The Sajra feature service returned an invalid response.");
    if (data.error) throw new Error(String(data.error));
    return data as Record<string, unknown>;
  })();
  if (coalesce) pendingListRequests.set(requestKey, request);
  try { return await request; }
  finally { if (coalesce && pendingListRequests.get(requestKey) === request) pendingListRequests.delete(requestKey); }
}

export async function listBusinessAds(includeInactive = false) {
  const result = await invoke("list_business_ads", { includeInactive });
  return (result.ads as BusinessAd[] ?? []).map(ad => ({ ...ad, durationSeconds: Number(ad.durationSeconds ?? 30), placements: Array.isArray(ad.placements) ? ad.placements : [] }));
}
export async function invokeBusinessAd(action: "create_business_ad" | "update_business_ad" | "set_business_ad_status" | "delete_business_ad", payload: Record<string, unknown>) { return invoke(action, payload); }

export type FamilyMeetingParticipant = { name: string; type: "member" | "staff"; memberId: number | null; memberUniqueId: string | null; joinedAt: string; leftAt: string | null; joinCount: number };
export type FamilyMeeting = { id: string; roomCode: string; title: string; startsAt: string; endsAt: string; status: "scheduled" | "live" | "ended" | "cancelled"; hostType: "member" | "staff"; hostMemberId: number | null; hostUserId: string | null; hostName: string; invitedMemberUniqueIds: string[]; createdAt: string; startedAt: string | null; endedAt: string | null; isHost: boolean; participants: FamilyMeetingParticipant[] };
type MeetingAuth = { memberId?: number; memberToken?: string };
function meetingAuth(input: MeetingAuth) { return input.memberId && input.memberToken ? { memberId: input.memberId, memberToken: input.memberToken } : {}; }
export async function listFamilyMeetings(auth: MeetingAuth) { return (await invoke("list_family_meetings", meetingAuth(auth))).meetings as FamilyMeeting[]; }
export async function createFamilyMeeting(input: MeetingAuth & { title: string; startsAt: string; durationMinutes: number; invitedMemberUniqueIds: string[] }) {
  const result = await invoke("create_family_meeting", { ...meetingAuth(input), title: input.title, startsAt: input.startsAt, durationMinutes: input.durationMinutes, invitedMemberUniqueIds: input.invitedMemberUniqueIds });
  return { meeting: result.meeting as FamilyMeeting, inviteNotifications: result.inviteNotifications as { sent: number; eligibleDevices: number; deliveryConfigured: boolean } | undefined };
}
export async function registerMemberMeetingPushToken(input: MeetingAuth & { fcmToken: string; unregister?: boolean }) {
  await invoke(input.unregister ? "unregister_member_meeting_push_token" : "register_member_meeting_push_token", { ...meetingAuth(input), fcmToken: input.fcmToken });
}
export async function joinFamilyMeeting(roomCode: string, auth: MeetingAuth) { const result = await invoke("join_family_meeting", { ...meetingAuth(auth), roomCode }); return { meeting: result.meeting as FamilyMeeting, isHost: Boolean(result.isHost), participants: result.participants as FamilyMeetingParticipant[] }; }
export async function leaveFamilyMeeting(meetingId: string, auth: MeetingAuth) { await invoke("leave_family_meeting", { ...meetingAuth(auth), meetingId }); }
export async function endFamilyMeeting(meetingId: string, auth: MeetingAuth) { await invoke("end_family_meeting", { ...meetingAuth(auth), meetingId }); }
export async function cancelFamilyMeeting(meetingId: string, auth: MeetingAuth) { await invoke("cancel_family_meeting", { ...meetingAuth(auth), meetingId }); }
export async function deleteFamilyMeeting(meetingId: string, auth: MeetingAuth) { await invoke("delete_family_meeting", { ...meetingAuth(auth), meetingId }); }
export async function deleteAllNonLiveFamilyMeetings() { return Number((await invoke("delete_all_family_meetings")).deletedCount ?? 0); }

export async function uploadFamilyFeatureMedia(file: File, purpose: "member_photo" | "business_ad", memberId?: number, memberToken?: string): Promise<{ path: string; type: string }> {
  const mediaType = file.type.toLowerCase();
  const imageTypes = ["image/jpeg", "image/png", "image/webp"];
  const videoTypes = ["video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/3gpp2", "video/x-m4v"];
  const isVideo = videoTypes.includes(mediaType);
  const maxBytes = purpose === "member_photo" ? (isVideo ? 5 * 1024 * 1024 : 200 * 1024) : (isVideo ? 50 * 1024 * 1024 : 8 * 1024 * 1024);
  if (![...imageTypes, ...videoTypes].includes(mediaType)) throw new Error("Choose a JPG, PNG, WebP, MP4, WebM or MOV file.");
  if (file.size > maxBytes) throw new Error(purpose === "member_photo" ? `${isVideo ? "Video" : "Image"} is too large. Maximum size is ${isVideo ? "5 MB" : "200 KB"}.` : `File is too large. Maximum size is ${isVideo ? 50 : 8} MB.`);
  const sessionToken = memberToken?.trim() ?? "";
  if (purpose === "member_photo" && (!Number.isSafeInteger(memberId) || !sessionToken)) throw new Error("Your Sajra member session is missing or expired. Sign in with your member ID again before uploading.");
  const upload = await invoke("create_upload", { purpose, ...(purpose === "member_photo" ? { memberId, memberToken: sessionToken } : {}), mediaType, fileSize: file.size, fileName: file.name });
  const path = String(upload.path ?? "");
  const token = String(upload.token ?? "");
  if (!path || !token) throw new Error("Could not prepare a secure media upload.");
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Sajra is not connected.");
  const { error } = await supabase.storage.from("sajra-private-family-media").uploadToSignedUrl(path, token, file, { contentType: mediaType, upsert: false });
  if (error) throw new Error(error.message);
  return { path, type: mediaType };
}

export async function listMemberPhotos(memberId: number) { return (await invoke("list_member_photos", { memberId })).photos as MemberPhotoSubmission[]; }
let fallbackGalleryViewerToken = "";
export function getGalleryViewerToken() {
  try {
    const existing = localStorage.getItem("sajra-gallery-viewer-token-v1");
    if (existing && /^[a-f0-9]{64}$/i.test(existing)) return existing;
    const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
    const token = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("sajra-gallery-viewer-token-v1", token);
    return token;
  } catch {
    if (!fallbackGalleryViewerToken) { const bytes = new Uint8Array(32); crypto.getRandomValues(bytes); fallbackGalleryViewerToken = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""); }
    return fallbackGalleryViewerToken;
  }
}
export async function listPublicMemberGallery(page = 0) {
  const result = await invoke("list_public_member_gallery", { page, viewerToken: getGalleryViewerToken() });
  const photos = (result.photos as PublicMemberGalleryPhoto[]).map(photo => ({ ...photo, commentCount: Number(photo.commentCount ?? 0), shares: Number(photo.shares ?? 0), views: Number(photo.views ?? 0) }));
  return { photos, hasMore: Boolean(result.hasMore) };
}
export async function toggleMemberGalleryLike(photoId: string) { return await invoke("toggle_member_gallery_like", { photoId, viewerToken: getGalleryViewerToken() }) as { liked: boolean; likes: number }; }
export async function recordMemberGalleryView(photoId: string) { return await invoke("record_member_gallery_view", { photoId, viewerToken: getGalleryViewerToken() }) as { views: number }; }
export async function recordMemberGalleryShare(photoId: string) { return await invoke("record_member_gallery_share", { photoId, viewerToken: getGalleryViewerToken() }) as { shares: number }; }
export async function listMemberGalleryComments(photoId: string) { return (await invoke("list_member_gallery_comments", { photoId })).comments as MemberGalleryComment[]; }
export async function addMemberGalleryComment(photoId: string, body: string) { return (await invoke("add_member_gallery_comment", { photoId, body, viewerToken: getGalleryViewerToken() })).comment as MemberGalleryComment; }
export async function submitMemberPhoto(input: { memberId: number; memberToken: string; caption: string; mediaPath: string; mediaType: string }) { return (await invoke("submit_member_photo", input)).submission as MemberPhotoSubmission; }
export async function listPendingMemberPhotos() { return (await invoke("list_pending_member_photos")).photos as MemberPhotoSubmission[]; }
export async function countPendingMemberPhotos() { return Number((await invoke("count_pending_member_photos")).count ?? 0); }
const PENDING_GALLERY_CLEANUP_KEY = "sajra-pending-gallery-cleanup-v1";
type PendingGalleryCleanup = { action: "review_member_photo" | "delete_member_photo"; id: string; decision?: "rejected" };
function readPendingGalleryCleanup(): PendingGalleryCleanup[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PENDING_GALLERY_CLEANUP_KEY) || "[]");
    return Array.isArray(value) ? value as PendingGalleryCleanup[] : [];
  } catch { return []; }
}
function queueGalleryCleanup(item: PendingGalleryCleanup) {
  const current = readPendingGalleryCleanup();
  if (!current.some((entry) => entry.action === item.action && entry.id === item.id)) {
    try { localStorage.setItem(PENDING_GALLERY_CLEANUP_KEY, JSON.stringify([...current, item].slice(-100))); } catch { /* Storage may be unavailable in private browsing. */ }
  }
}
function clearGalleryCleanup(item: PendingGalleryCleanup) {
  try { localStorage.setItem(PENDING_GALLERY_CLEANUP_KEY, JSON.stringify(readPendingGalleryCleanup().filter((entry) => entry.action !== item.action || entry.id !== item.id))); } catch { /* Best effort. */ }
}
export async function reviewMemberPhoto(id: string, decision: "approved" | "rejected") {
  const pending = { action: "review_member_photo" as const, id, ...(decision === "rejected" ? { decision } : {}) };
  try { await invoke("review_member_photo", { id, decision }); clearGalleryCleanup(pending); }
  catch (error) { if (decision === "rejected") queueGalleryCleanup(pending); throw error; }
}
export async function deleteMemberPhoto(id: string, memberId?: number, memberToken?: string) {
  const pending: PendingGalleryCleanup = { action: "delete_member_photo", id };
  try { await invoke("delete_member_photo", { id, ...(memberId && memberToken ? { memberId, memberToken } : {}) }); clearGalleryCleanup(pending); }
  catch (error) { if (!memberToken) queueGalleryCleanup(pending); throw error; }
}
export async function retryPendingGalleryCleanup() {
  for (const pending of readPendingGalleryCleanup().slice(0, 10)) {
    try { await invoke(pending.action, { id: pending.id, ...(pending.decision ? { decision: pending.decision } : {}) }); clearGalleryCleanup(pending); }
    catch (error) { console.warn("Sajra still has a gallery media cleanup queued for retry.", error); }
  }
}
export async function deleteMemberGallery(memberId: number) { await invoke("delete_member_gallery", { memberId }); }

const QUIZ_GUEST_TOKEN_KEY = "sajra-quiz-guest-token";
export function getQuizGuestToken() {
  try {
    let token = localStorage.getItem(QUIZ_GUEST_TOKEN_KEY);
    if (!token) { token = `${crypto.randomUUID()}${crypto.randomUUID()}`; localStorage.setItem(QUIZ_GUEST_TOKEN_KEY, token); }
    return token;
  } catch { return `${crypto.randomUUID()}${crypto.randomUUID()}`; }
}
export async function listCompetitions(input: { memberId?: number; memberToken?: string; guestToken?: string } = {}) { return (await invoke("list_competitions", input)).competitions as Competition[]; }
export async function deleteCompetition(competitionId: string) { await invoke("delete_competition", { competitionId }); }
export async function createCompetition(input: { title: string; description: string; prize: string; startsAt: string; endsAt: string; durationSeconds: number; questionTimeSeconds: number; questions: QuizQuestion[]; status?: "draft" | "open" }) {
  return (await invoke("create_competition", input)).competition as Competition;
}
export async function manageCompetition(id: string, action: "publish" | "start_now" | "pause" | "resume" | "end" | "extend", minutes?: number) { await invoke("manage_competition", { id, action, minutes }); }
export async function setCompetitionStatus(id: string, status: "open" | "paused" | "closed" | "completed" | "cancelled") { await invoke("set_competition_status", { id, status }); }
export async function enterQuiz(input: { competitionId: string; memberId?: number | null; memberToken?: string; guestToken?: string; participantName?: string; participantFatherName?: string; participantPhone?: string }) { return (await invoke("enter_quiz", input)).entry as QuizEntry; }
export async function requestQuizGuestOtp(phone: string) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Sajra needs an online Supabase connection for this feature.");
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}
export async function verifyQuizGuestOtp(phone: string, token: string) {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Sajra needs an online Supabase connection for this feature.");
  const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
  if (error) throw new Error(error.message);
  if (!data.user?.phone_confirmed_at) throw new Error("Verify the phone number before continuing.");
}
export async function startQuiz(input: { competitionId: string; entryId: string; memberToken?: string; guestToken?: string }) { return (await invoke("start_quiz", input)) as { entryId: string; startedAt: string; questions: PublicQuizQuestion[]; durationSeconds: number; questionTimeSeconds: number };
}
export async function submitQuiz(input: { competitionId: string; entryId: string; memberToken?: string; guestToken?: string; answers: Array<{ questionId: string; choiceIndex: number }> }) {
  return (await invoke("submit_quiz", input)) as { entry: QuizEntry; review: QuizAnswerReview[] };
}
export async function listQuizEntries(competitionId: string) { return (await invoke("list_quiz_entries", { competitionId })).entries as QuizEntry[]; }
export async function listQuizWinnerRecords() { return (await invoke("list_quiz_winner_records")).records as QuizWinnerRecord[]; }
export async function deleteQuizWinnerRecord(recordId: string) { await invoke("delete_quiz_winner_record", { recordId }); }
export async function chooseQuizWinner(competitionId: string) { const result = await invoke("choose_quiz_winner", { competitionId }); return { winner: result.winner as QuizEntry, winners: (Array.isArray(result.winners) ? result.winners : []) as QuizWinnerPlacement[] }; }
export async function setQuizPrizeHandover(input: { competitionId: string; status: "pending" | "contacted" | "handed_over"; note: string }) { await invoke("set_quiz_prize_handover", input); }

export async function listCommittees() { return (await invoke("list_committees")).committees as SavingsCommittee[]; }
export async function createCommittee(input: { title: string; description: string; installmentAmount: number; startsOn: string }) {
  return (await invoke("create_committee", input)).committee as SavingsCommittee;
}
export async function deleteCommittee(committeeId: string) { await invoke("delete_committee", { committeeId }); }
export async function joinCommittee(input: { committeeId: string; participantType: "member"; memberId: number; memberToken: string } | { committeeId: string; participantType: "guest"; guestName: string; guestFatherName: string; guestPhone: string }) { await invoke("join_committee", input); }
export async function reviewCommitteeMember(input: { committeeId: string; participantId: string; decision: "approved" | "rejected" }) { await invoke("review_committee_member", input); }
export async function lockCommittee(committeeId: string) { await invoke("lock_committee", { committeeId }); }
export async function setCommitteeStatus(committeeId: string, status: "active" | "paused" | "completed" | "cancelled") { await invoke("set_committee_status", { committeeId, status }); }
export async function markCommitteeContribution(input: { committeeId: string; participantId: string; cycleNumber: number; received: boolean }) { await invoke("mark_committee_contribution", input); }
export async function setCommitteePayoutUpi(input: { committeeId: string; cycleNumber: number; upiId: string }) { await invoke("set_committee_payout_upi", input); }
export async function submitCommitteePayment(input: { committeeId: string; participantId: string; cycleNumber: number; paymentReference: string }) { await invoke("submit_committee_payment", input); }
export async function markCommitteePayout(input: { committeeId: string; cycleNumber: number; paid: boolean }) { await invoke("mark_committee_payout", input); }
