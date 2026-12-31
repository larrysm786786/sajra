import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import { Share } from "@capacitor/share";
import { Badge } from "@capawesome/capacitor-badge";
import QRCode from "qrcode";
import Lenis from "lenis";
import momentHijri from "moment-hijri";
import "lenis/dist/lenis.css";
import { trackNativeScreenView, trackWebPageView } from "./analytics";
import LiveVisitorMap from "./LiveVisitorMap";
import { IconActionButton } from "./IconActionButton";
import { registerMemberMeetingPushToken } from "./familyFeatures";
import type { FormEvent, ReactNode, TouchEvent as ReactTouchEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import type { ActivityLogEntry, Announcement, AppState, BookPublication, DonationAuditEntry, DonationCauseKey, DonationEntry, DuaRequest, GalleryImage, Gender, Language, Member, MemberUpdateRequest, Role, Suggestion, User, ViewKey } from "./types";
import {
  buildMembersFromImportRows,
  buildTree,
  calculateAge,
  createEmptyState,
  displayName,
  exportJson,
  findRelation,
  formatDate,
  formatNumber,
  getAncestorChain,
  getChildren,
  findDataQualityIssues,
  formatHijriDate,
  getFamilyCalendarEvents,
  getTodayFamilyMemories,
  getParents,
  getSpouses,
  groupMembersByGeneration,
  importJson,
  isRoot,
  loadState,
  hasCachedState,
  membersCsvTemplate,
  nextId,
  nextUniqueId,
  parseMembersCsv,
  photoSrc,
  publicPageUrl,
  pushActivityLog,
  readFileAsCompressedDataUrl,
  saveState,
  sortMembers,
  treeDepth
} from "./lib";
import type { RelationType } from "./lib";
import {
  confirmMfaEnrollment,
  createProfileUpdateLink,
  enrollMfa,
  fetchVisitStats,
  fetchLiveVisitorCities,
  getSupabaseSession,
  isSupabaseConfigured,
  issueMemberProfileAccess,
  issueMemberProfileAccessBatch,
  listMemberLoginHistory,
  listMyDonations,
  clearMemberLoginHistory,
  listMfaFactors,
  loadSupabaseState,
  loadSupabaseStateUpdatedAt,
  listMemberResolutionAlerts,
  listNotificationReadKeys,
  markNotificationReadKeys,
  notifyMemberUpdateDecision,
  loadCachedRemoteStateVersion,
  clearCachedRemoteStateVersion,
  saveCachedRemoteStateVersion,
  logVisit,
  manageAuthUser,
  mfaStepUpRequired,
  onSupabaseAuthChange,
  publishInitialState,
  saveSupabaseState,
  sendAnnouncementNotification,
  MAX_VIDEO_UPLOAD_BYTES,
  sendAdminAlertNotification,
  sendLiveNotification,
  sendPresenceHeartbeat,
  submitDonation,
  submitProfileUpdateLink,
  submitPublicSajraAction,
  resolveSajraSuggestion,
  uploadLiveVideo,
  sendPasswordResetEmail,
  signInWithPassword,
  memberProfileLogin,
  setMemberProfilePassword,
  signOutSupabase,
  StaleWriteError,
  uploadPublicationAsset,
  unenrollMfa,
  updatePassword,
  updateAccountProfile,
  uploadAccountAvatar,
  uploadDonationQr,
  deleteUploadedMedia,
  retryPendingAdminAlertNotifications,
  retryPendingMediaDeletions,
  validateProfileUpdateLink,
  verifyMfaChallenge
} from "./supabase";
import type { MemberLoginHistoryEntry, MemberResolutionAlert, MfaFactor, VisitStats } from "./supabase";
import FamilyTreeD3 from "./FamilyTreeD3";
import { mergeStates } from "./merge";
import {
  groupByProfession,
  isProfessionKey,
  normalizeProfession,
  PROFESSION_KEYS,
  PROFESSION_OTHER,
  professionLabel,
  professionShortLabel
} from "./professions";
import { t, tGender } from "./i18n";
import SajraChat from "./SajraChat";
import AppUpdaterCard, { appNotifications, appPrint, checkForAppUpdate } from "./AppUpdater";
import { BranchPage } from "./FamilyTools";
import { FamilyFeaturePages, FamilyReels, MemberGallery } from "./FamilyFeaturePages";
import { SajraDaily, SajraDailyPreview } from "./SajraDaily";
import { AppFullscreenAd, BusinessAdsPage } from "./BusinessAds";
import { FamilyCallsPage } from "./FamilyCalls";
import { AdminFamilyMeetings } from "./AdminFamilyMeetings";
import { MemberPasswordSettings, MemberSelfService, MEMBER_PROFILE_SESSION_DURATION_MS, clearMemberProfileSession, persistMemberProfileSession, readMemberProfileSession } from "./MemberSelfService";
import type { MemberProfileSession } from "./MemberSelfService";
import { deleteMemberGallery, getQuizGuestToken, listCompetitions, listPendingMemberPhotos, reviewMemberPhoto, retryPendingGalleryCleanup } from "./familyFeatures";
import type { Competition, MemberPhotoSubmission } from "./familyFeatures";
import type { StringKey } from "./i18n";

const NAV_LABELS: Record<Language, { home: string; tree: string; gallery: string; about: string; guide: string; roots: string }> = {
  en: { home: "Home", tree: "Tree", gallery: "Gallery", about: "About", guide: "Guide", roots: "Founding Branches" },
  ur: { home: "ہوم", tree: "شجرہ", gallery: "گیلری", about: "تعارف", guide: "رہنمائی", roots: "بانی شاخیں" }
};

type RouteState = { page: ViewKey; memberId?: number; updateToken?: string; roomCode?: string };
type BellNotification = {
  id: string;
  title: string;
  message: string;
  createdAt?: string;
  onClick: () => void;
};

type AdminSection = "overview" | "familyMeetings" | "members" | "users" | "gallery" | "suggestions" | "profileUpdates" | "donations" | "logs" | "backup" | "quality" | "analytics";

function formatQuizHeaderRemaining(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(days).padStart(2, "0")}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function HeaderQuizCountdown({ language }: { language: Language }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [now, setNow] = useState(Date.now());
  const [currentId, setCurrentId] = useState("");
  const [leaving, setLeaving] = useState(false);
  useEffect(() => setSlot(document.getElementById("quiz-header-countdown-slot")), []);
  useEffect(() => {
    let active = true;
    const refresh = () => { void listCompetitions({ guestToken: getQuizGuestToken() }).then(rows => { if (active) setCompetitions(rows.filter(item => item && typeof item.id === "string")); }).catch(() => {}); };
    refresh();
    const timer = window.setInterval(refresh, 2 * 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (leaving) return;
    if (currentId) {
      const current = competitions.find(item => item.id === currentId);
      if (current?.status === "open") {
        if (Date.parse(current.endsAt) <= now) setLeaving(true);
        return;
      }
      setCurrentId("");
      return;
    }
    const available = competitions.filter(item => item.status === "open" && Date.parse(item.endsAt) > now);
    const live = available.filter(item => Date.parse(item.startsAt) <= now).sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt))[0];
    const upcoming = available.filter(item => Date.parse(item.startsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
    const next = live ?? upcoming;
    if (next) setCurrentId(next.id);
  }, [competitions, currentId, leaving, now]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => { setCurrentId(""); setLeaving(false); }, 360);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const item = competitions.find(competition => competition.id === currentId && competition.status === "open");
  if (!item || !slot) return null;
  const startsAt = Date.parse(item.startsAt);
  const opensNext = now < startsAt;
  const target = opensNext ? startsAt : Date.parse(item.endsAt);
  const label = language === "ur" ? opensNext ? "کوئز شروع ہونے میں" : "کوئز بند ہونے میں" : opensNext ? "Quiz opens in" : "Quiz closes in";
  return createPortal(<div className={`quiz-header-countdown${leaving ? " is-leaving" : ""}`} dir={language === "ur" ? "rtl" : "ltr"} aria-live="off"><strong>{item.title}</strong><span><b>{label}</b> <strong className="quiz-header-countdown-time">{formatQuizHeaderRemaining(Math.max(0, target - now))}</strong></span></div>, slot);
}

const EDITOR_PERMISSION_OPTIONS: { key: keyof NonNullable<User["permissions"]>; labelKey: StringKey }[] = [
  { key: "addMember", labelKey: "permAddMemberLabel" },
  { key: "editMember", labelKey: "permEditMemberLabel" },
  { key: "reviewProfileUpdates", labelKey: "permReviewProfileUpdatesLabel" },
  { key: "addGallery", labelKey: "permAddGalleryLabel" },
  { key: "addToSlider", labelKey: "permAddToSliderLabel" },
  { key: "addAnnouncement", labelKey: "permAddAnnouncementLabel" },
  { key: "addLiveStreaming", labelKey: "permAddLiveStreamingLabel" },
  { key: "manageDonations", labelKey: "permManageDonationsLabel" },
  { key: "manageAnalytics", labelKey: "permManageAnalyticsLabel" },
  { key: "manageFamilyFeatures", labelKey: "permManageFamilyFeaturesLabel" },
  { key: "reviewMemberGallery", labelKey: "permReviewMemberGalleryLabel" }
];

// Supabase reports an expired / already-used reset link through the URL hash.
const STARTED_WITH_EXPIRED_LINK = typeof window !== "undefined" && window.location.hash.includes("error_code=otp_expired");

// Guards the visitor-count bump so a single browser tab only counts as one visit per session.
const VISIT_SESSION_KEY = "sajra-visit-counted";
const REMEMBERED_LOGIN_KEY = "sajra-remembered-login";

function readRememberedLogin(): { identifier: string; password: string } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(REMEMBERED_LOGIN_KEY) ?? "null") as Partial<{ identifier: string; password: string }> | null;
    return saved && typeof saved.identifier === "string" && typeof saved.password === "string"
      ? { identifier: saved.identifier, password: saved.password }
      : null;
  } catch {
    return null;
  }
}

function persistRememberedLogin(identifier: string, password: string, remember: boolean): void {
  try {
    if (remember) localStorage.setItem(REMEMBERED_LOGIN_KEY, JSON.stringify({ identifier, password }));
    else localStorage.removeItem(REMEMBERED_LOGIN_KEY);
  } catch { /* Login remains usable when browser storage is unavailable. */ }
}
const MY_MEMBER_ID_KEY = "sajra-my-member-id";

// When this device last downloaded a backup, local only, since "did I back up" is per-device.
const LAST_BACKUP_KEY = "sajra-last-backup-at";
const BACKUP_REMINDER_DAYS = 30;

type MemberDraft = {
  id?: number;
  name: string;
  nameUr: string;
  gender: Gender;
  age: string;
  dod: string;
  birthplace: string;
  daughtersCount: string;
  professionChoice: string;
  professionOther: string;
  showInHeroSlider: boolean;
  photo: string;
  bio: string;
  contact: string;
  publications: BookPublication[];
  fatherId: string;
  motherId: string;
  spouseIds: number[];
};

type UserDraft = {
  id?: number;
  username: string;
  name: string;
  email: string;
  password: string;
  role: Role;
};

type GalleryDraft = {
  id?: number;
  src: string;
  caption: string;
  album: string;
};

type SuggestionDraft = {
  memberId: string;
  memberSearch: string;
  message: string;
  submitterName: string;
};

type AnnouncementDraft = {
  message: string;
  authorName: string;
  expiresAt: string;
};

type DuaDraft = {
  message: string;
  requesterName: string;
};

type DonationDraft = {
  cause: DonationCauseKey;
  amount: string;
  donorName: string;
  donorContact: string;
  anonymous: boolean;
};

const GUEST_DONATION_IDS_KEY = "sajra_guest_donation_ids_v1";
function readGuestDonationIds(): number[] {
  try { const ids = JSON.parse(localStorage.getItem(GUEST_DONATION_IDS_KEY) ?? "[]"); return Array.isArray(ids) ? ids.filter((id) => Number.isSafeInteger(id) && id > 0) : []; }
  catch { return []; }
}

type ManualDonationDraft = {
  id?: number;
  donorType: "guest" | "family";
  donorName: string;
  donorMemberId: string;
  memberSearch: string;
  cause: DonationCauseKey | "";
  amount: string;
  paymentReference: string;
  note: string;
};

const DONATION_CAUSE_KEYS: DonationCauseKey[] = ["sickMember", "masjid", "madarsa", "iftari", "sehri"];

/** Name prefixed with profession, so people who share a name (common in this family) can be told apart in search lists. */
function fullLabel(member: Member, language: Language): string {
  const name = displayName(member, language);
  const profession = member.profession?.trim();
  return profession ? `${professionShortLabel(language, profession)} ${name}` : name;
}

/** First letters of the first two words, for a fallback avatar when no profile photo is set. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "?";
}

const DONATION_CAUSE_LABEL_KEYS: Record<DonationCauseKey, StringKey> = {
  sickMember: "donationCauseSickMember",
  masjid: "donationCauseMasjid",
  madarsa: "donationCauseMadarsa",
  iftari: "donationCauseIftari",
  sehri: "donationCauseSehri"
};
function donationCauseLabelKey(cause: DonationCauseKey): StringKey {
  return DONATION_CAUSE_LABEL_KEYS[cause];
}

/** The default app name has its own Urdu rendering; a custom name an admin typed in is left as-is since it isn't a translatable UI string. */
function displayAppName(appName: string, language: Language): string {
  return appName === "Apna Sajra" ? t(language, "treeSajraFallback") : appName;
}

function hasMeaningfulData(state: AppState): boolean {
  return Boolean(
    state.members.length ||
    state.gallery.length ||
    state.users.length > 1 ||
    state.appName !== "Apna Sajra" ||
    state.language !== "en" ||
    state.theme !== "light"
  );
}

function parseRoute(): RouteState {
  const [raw, query = ""] = window.location.hash.replace(/^#/, "").split("?");
  if (!raw || raw === "/") return { page: "home" };
  const [routePage, id] = raw.split("/").filter(Boolean);
  // Keep old shared links working while the public route now uses its accurate name.
  const page = routePage === "calendar" ? "notifications" : routePage;
  if (page === "call" && id && /^[A-Za-z0-9_-]{6,96}$/.test(id)) return { page, roomCode: id };
  if ((page === "member" || page === "branch" || page === "update") && id) return { page, memberId: Number(id) || undefined, ...(page === "update" ? { updateToken: new URLSearchParams(query).get("token") ?? undefined } : {}) };
  if (page === "home" || page === "tree" || page === "gallery" || page === "admin" || page === "about" || page === "guide" || page === "roots" || page === "notifications" || page === "settings" || page === "live" || page === "memory" || page === "dua" || page === "update" || page === "memberProfile" || page === "familyBook" || page === "donations" || page === "quiz" || page === "committees" || page === "sajraDaily" || page === "ads" || page === "call") {
    return { page };
  }
  return { page: "home" };
}

function routeHash(route: RouteState): string {
  if ((route.page === "member" || route.page === "branch") && route.memberId) return `#/${route.page}/${route.memberId}`;
  if (route.page === "call" && route.roomCode) return `#/call/${encodeURIComponent(route.roomCode)}`;
  return `#/${route.page}`;
}

/** Turns a youtube.com/watch, youtu.be, /live/ or /embed/ link into an embeddable player URL, or null if it isn't a recognizable YouTube link. */
function getYouTubeEmbedUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.replace(/^www\./, "");
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = url.pathname.slice(1).split("/")[0] || null;
    } else if (host === "youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") videoId = url.searchParams.get("v");
      else if (url.pathname.startsWith("/live/")) videoId = url.pathname.split("/")[2] || null;
      else if (url.pathname.startsWith("/embed/")) videoId = url.pathname.split("/")[2] || null;
    }
    if (!videoId) return null;
    return `https://www.youtube.com/embed/${videoId}?autoplay=0`;
  } catch {
    return null;
  }
}

function professionDraftFields(profession?: string | null): Pick<MemberDraft, "professionChoice" | "professionOther"> {
  const value = profession?.trim() ?? "";
  if (!value) return { professionChoice: "", professionOther: "" };
  return isProfessionKey(value)
    ? { professionChoice: value, professionOther: "" }
    : { professionChoice: PROFESSION_OTHER, professionOther: value };
}

function emptyMemberDraft(member?: Member): MemberDraft {
  return member
    ? {
        id: member.id,
        name: member.name,
        nameUr: member.nameUr ?? "",
        gender: member.gender,
        age: calculateAge(member.dob, member.dod) !== null ? String(calculateAge(member.dob, member.dod)) : "",
        dod: member.dod ?? "",
        birthplace: member.birthplace ?? "",
        daughtersCount: member.daughtersCount != null ? String(member.daughtersCount) : "",
        ...professionDraftFields(member.profession),
        showInHeroSlider: member.showInHeroSlider === true,
        photo: member.photo ?? "",
        bio: member.bio ?? "",
        contact: member.contact ?? "",
        publications: member.publications ?? [],
        fatherId: member.fatherId ? String(member.fatherId) : "",
        motherId: member.motherId ? String(member.motherId) : "",
        spouseIds: [...member.spouseIds]
      }
    : {
        name: "",
        nameUr: "",
        gender: "male",
        age: "",
        dod: "",
        birthplace: "",
        daughtersCount: "",
        professionChoice: "",
        professionOther: "",
        showInHeroSlider: false,
        photo: "",
        bio: "",
        contact: "",
        publications: [],
        fatherId: "",
        motherId: "",
        spouseIds: []
      };
}

function emptyUserDraft(user?: User): UserDraft {
  return user
    ? {
        id: user.id,
        username: user.username,
        name: user.name ?? "",
        email: user.email ?? "",
        password: "",
        role: user.role === "contributor" ? "editor" : user.role
      }
    : {
        username: "",
        name: "",
        email: "",
        password: "",
        role: "editor"
      };
}

function emptyGalleryDraft(image?: GalleryImage): GalleryDraft {
  return image
    ? { id: image.id, src: image.src, caption: image.caption ?? "", album: image.album ?? "" }
    : { src: "", caption: "", album: "" };
}

function Card({
  title,
  subtitle,
  children,
  actions
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <article className="card">
      <div className="section-head" style={{ marginBottom: 10 }}>
        <div>
          <h3 className="tree-name" style={{ margin: 0 }}>{title}</h3>
          {subtitle ? <p className="section-subtitle" style={{ margin: "6px 0 0" }}>{subtitle}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </article>
  );
}

function NavLink({
  active,
  children,
  onClick,
  badge,
  language
}: {
  active?: boolean;
  children: ReactNode;
  onClick: () => void;
  badge?: number;
  language?: Language;
}) {
  return (
    <button type="button" className={`navlink ${active ? "active" : ""}`} onClick={onClick}>
      <span>{children}</span>{badge ? <span className="nav-badge">{badge > 99 ? "99+" : formatNumber(badge, language ?? "en")}</span> : null}
    </button>
  );
}

function StatCard({ value, label, hint, icon, language }: { value: string | number; label: string; hint?: string; icon?: ReactNode; language?: Language }) {
  return (
    <div className="stat-card">
      {icon ? <div className="stat-card-icon">{icon}</div> : null}
      <span className="stat-value">{typeof value === "number" ? formatNumber(value, language ?? "en") : value}</span>
      <div className="muted" style={{ fontWeight: 700 }}>{label}</div>
      {hint ? <div className="muted" style={{ marginTop: 8, lineHeight: 1.5 }}>{hint}</div> : null}
    </div>
  );
}

function PasswordField({
  value,
  onChange,
  autoComplete,
  language,
  placeholder,
  ariaLabel
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  language: Language;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const label = t(language, visible ? "passwordHide" : "passwordShow");
  return (
    <div className="password-field">
      <input
        type={visible ? "text" : "password"}
        className="field"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      <button type="button" className="password-toggle" onClick={() => setVisible((current) => !current)} aria-label={label} aria-pressed={visible} title={label}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {visible ? null : <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  );
}

const RELATION_LABEL_KEYS: Record<RelationType, StringKey> = {
  same: "relationSameLabel",
  none: "relationNoPathLabel",
  spouse: "relationSpouseLabel",
  parent: "relationParentLabel",
  child: "relationChildLabel",
  sibling: "relationSiblingLabel",
  grandparent: "relationGrandparentLabel",
  grandchild: "relationGrandchildLabel",
  auntUncle: "relationAuntUncleLabel",
  nieceNephew: "relationNieceNephewLabel",
  cousin: "relationCousinLabel",
  ancestor: "relationAncestorLabel",
  descendant: "relationDescendantLabel"
};

const ADMIN_ICONS: Record<AdminSection, string> = {
  overview: "M3 3h8v8H3V3Zm10 0h8v5h-8V3ZM3 13h8v8H3v-8Zm10-3h8v11h-8V10Z",
  familyMeetings: "M15 10l5-3v10l-5-3M3 6h12v12H3zM7 3h4",
  members: "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM4 21c0-4 3.6-6 8-6s8 2 8 6",
  users: "M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3Z",
  gallery: "M3 5h18v14H3V5Zm0 11 5-5 4 4 3-3 6 6M15.5 9.5h.01",
  suggestions: "M12 22s-8-4.5-8-11a8 8 0 0 1 16 0c0 6.5-8 11-8 11ZM12 8v5M12 16h.01",
  profileUpdates: "M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5Z",
  donations: "M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z",
  logs: "M12 8v5l3 2M3 12a9 9 0 1 0 3-6.7M3 4v5h5",
  backup: "M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3",
  quality: "M12 3 3 20h18L12 3Zm0 6v5m0 3h.01",
  analytics: "M4 20V10m6 10V4m6 16v-7"
};

const EYE_ICON_PATH = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z";

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={EYE_ICON_PATH} />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
    </svg>
  );
}

const HIJRI_URDU_MONTHS = ["محرم", "صفر", "ربیع الاول", "ربیع الثانی", "جمادی الاول", "جمادی الثانی", "رجب", "شعبان", "رمضان", "شوال", "ذوالقعدہ", "ذوالحجہ"];
const URDU_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function toUrduDigits(value: number | string) {
  return String(value).replace(/\d/g, (digit) => URDU_DIGITS[Number(digit)]);
}

function hijriParts(date: Date) {
  const converted = momentHijri(date);
  return { day: converted.iDate(), month: converted.iMonth(), year: converted.iYear() };
}

function formatHijriUrdu(date: Date) {
  const parts = hijriParts(date);
  return `${toUrduDigits(parts.day)} ${HIJRI_URDU_MONTHS[parts.month]} ${toUrduDigits(parts.year)} ہجری`;
}

type CalendarObservance = { date: string; label: string; kind: "hijri" | "holiday" };

const CENTRAL_GOVERNMENT_HOLIDAYS: Record<number, Array<[string, string]>> = {
  2026: [
    ["2026-01-26", "Republic Day"], ["2026-03-04", "Holi"], ["2026-03-21", "Id-ul-Fitr · Central Govt holiday"],
    ["2026-03-26", "Ram Navami"], ["2026-03-31", "Mahavir Jayanti"], ["2026-04-03", "Good Friday"],
    ["2026-05-01", "Buddha Purnima"], ["2026-05-27", "Id-ul-Zuha (Bakrid) · Central Govt holiday"],
    ["2026-06-26", "Muharram · Central Govt holiday"], ["2026-08-15", "Independence Day"],
    ["2026-08-26", "Milad-un-Nabi / Id-e-Milad · Central Govt holiday"], ["2026-09-04", "Janmashtami"],
    ["2026-10-02", "Mahatma Gandhi's Birthday"], ["2026-10-20", "Dussehra"], ["2026-11-08", "Diwali"],
    ["2026-11-24", "Guru Nanak's Birthday"], ["2026-12-25", "Christmas Day"]
  ],
  2027: [
    ["2027-01-26", "Republic Day"], ["2027-03-10", "Id-ul-Fitr · Central Govt holiday"], ["2027-03-23", "Holi"],
    ["2027-03-26", "Good Friday"], ["2027-04-15", "Ram Navami"], ["2027-04-19", "Mahavir Jayanti"],
    ["2027-05-17", "Id-ul-Zuha (Bakrid) · Central Govt holiday"], ["2027-05-20", "Buddha Purnima"],
    ["2027-06-16", "Muharram · Central Govt holiday"], ["2027-08-15", "Independence Day / Id-e-Milad"],
    ["2027-08-25", "Janmashtami"], ["2027-10-02", "Mahatma Gandhi's Birthday"], ["2027-10-09", "Dussehra"],
    ["2027-10-29", "Diwali"], ["2027-11-14", "Guru Nanak's Birthday"], ["2027-12-25", "Christmas Day"]
  ]
};

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function getCalendarObservances(year: number): CalendarObservance[] {
  const holidays: Array<[string, string]> = CENTRAL_GOVERNMENT_HOLIDAYS[year] ?? [
    [`${year}-01-26`, "Republic Day"], [`${year}-08-15`, "Independence Day"], [`${year}-10-02`, "Mahatma Gandhi's Birthday"]
  ];
  const observances: CalendarObservance[] = holidays.map(([date, label]) => ({ date, label, kind: "holiday" }));
  const islamicLabels: Record<string, string> = {
    "9-1": "Ramadan begins · estimated Hijri date",
    "10-1": "Eid al-Fitr · estimated Hijri date",
    "12-10": "Eid al-Adha · estimated Hijri date",
    "3-12": "12 Rabi al-Awwal / Mawlid · estimated Hijri date",
    "1-1": "Islamic New Year · 1 Muharram",
    "1-10": "Ashura · 10 Muharram"
  };
  const days = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
  for (let index = 0; index < days; index += 1) {
    const date = new Date(year, 0, index + 1);
    const { month, day } = hijriParts(date);
    const islamicMonth = month + 1;
    const islamicDay = day;
    const label = islamicLabels[`${islamicMonth}-${islamicDay}`];
    if (label) observances.push({ date: localDateKey(date), label, kind: "hijri" });
  }
  return observances;
}

function CalendarIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="M12 13.5a3 3 0 1 0 2.8 4 2.4 2.4 0 0 1-2.8-4Z" />
  </svg>;
}

function ReelsNavIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="m8 3 4 5m1-5 4 5M4 9h16"/><path d="m10 12 5 3-5 3z"/></svg>;
}

function HomeNavIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" /></svg>;
}

function SearchNavIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
}

function SettingsNavIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h6m4 0h6M4 12h2m4 0h10M4 18h8m4 0h4" /><circle cx="12" cy="6" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="14" cy="18" r="2" /></svg>;
}

function AdminIcon({ section }: { section: AdminSection }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ADMIN_ICONS[section]} />
    </svg>
  );
}

function HomeMenuIcon({ itemKey }: { itemKey: string }) {
  const adminSection = itemKey.startsWith("admin-") ? itemKey.slice(6) as AdminSection : null;
  if (adminSection && adminSection in ADMIN_ICONS) return <AdminIcon section={adminSection} />;
  const paths: Record<string, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" /></>,
    dua: <><path d="M20.8 11.2c0 4.4-4 7.8-8.8 7.8-1.4 0-2.7-.3-3.8-.8L3 20l1.5-4.2A7.2 7.2 0 0 1 3.2 11c0-4.3 3.9-7.8 8.8-7.8s8.8 3.6 8.8 8Z" /><path d="M8 11h8M8 14h5" /></>,
    tree: <><path d="M12 21V8m0 5-5-4m5 7 5-4M12 8l-3-3m3 3 3-3" /><circle cx="12" cy="5" r="2" /><circle cx="6" cy="8" r="2" /><circle cx="18" cy="11" r="2" /><circle cx="12" cy="14" r="2" /></>,
    family: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M17 5.5a3 3 0 0 1 0 5.8M18 14a5 5 0 0 1 3 5v1" /></>,
    roots: <><path d="M12 21V10m0 5c-4 0-7-3-7-7 4 0 7 3 7 7Zm0-3c0-4 3-7 7-7 0 4-3 7-7 7Z" /></>,
    gallery: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    quiz: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-1 .9-1.7 1.3-1.7 2.7M12 17h.01" /></>,
    sajraDaily: <><path d="M4 5h16M4 12h16M4 19h16" /><circle cx="8" cy="5" r="1.5" /><circle cx="15" cy="12" r="1.5" /><circle cx="10" cy="19" r="1.5" /></>,
    committee: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2M5.6 5.6l2 2m8.8 8.8 2 2" /></>,
    notifications: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    donations: <><path d="M20.8 8.8c0 5-8.8 11-8.8 11s-8.8-6-8.8-11a4.5 4.5 0 0 1 8.8-1.2 4.5 4.5 0 0 1 8.8 1.2Z" /></>,
    live: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3z" /></>,
    call: <><path d="M15 10l5-3v10l-5-3z" /><rect x="3" y="6" width="12" height="12" rx="2" /><path d="M7 3h4" /></>,
    guide: <><path d="M4 5.5A3.5 3.5 0 0 1 7.5 2H20v17H7.5A3.5 3.5 0 0 0 4 22V5.5ZM4 6h16M8 10h8m-8 4h6" /></>,
    about: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    language: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>,
    theme: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    "suggest-edit": <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L9 17l-4 1 1-4Z" /><path d="M4 5h6M4 9h5" /></>,
    auth: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
    settings: <><path d="M4 6h6m4 0h6M4 12h2m4 0h10M4 18h8m4 0h4" /><circle cx="12" cy="6" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="14" cy="18" r="2" /></>
  };
  const normalizedKey = itemKey === "my-family" || itemKey === "my-family-link" ? "family" : itemKey === "open-tree" ? "tree" : itemKey === "family-quiz" || itemKey === "quiz" ? "quiz" : itemKey === "family-committee" || itemKey === "committee" ? "committee" : itemKey === "announcement" ? "notifications" : itemKey === "sajra-daily" ? "sajraDaily" : itemKey;
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[normalizedKey] ?? <><circle cx="12" cy="12" r="9" /><path d="M8 12h8m-4-4v8" /></>}</svg>;
}

function MemberCard({
  member,
  language,
  onOpen
}: {
  member: Member;
  language: AppState["language"];
  onOpen: (id: number) => void;
}) {
  return (
    <button type="button" className="member-card" onClick={() => onOpen(member.id)}>
      <img className={`avatar${member.dod ? " avatar-in-memory" : ""}`} src={photoSrc(member.photo)} alt={displayName(member, language)} />
      <div className="member-card-text">
        <div className="tree-name">{displayName(member, language)}</div>
        <div className="tree-sub">
          {member.birthplace || t(language, "noBirthplace")}
          {calculateAge(member.dob, member.dod) !== null ? ` | ${t(language, "ageWord")} ${formatNumber(calculateAge(member.dob, member.dod)!, language)}` : ""}
        </div>
      </div>
    </button>
  );
}

function Modal({
  title,
  subtitle,
  children,
  onClose,
  className
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  return createPortal((
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal-card${className ? ` ${className}` : ""}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 className="section-title">{title}</h2>
            {subtitle ? <p className="section-subtitle">{subtitle}</p> : null}
          </div>
          <button type="button" className="close-btn popup-close-button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  ), document.body);
}

function isSliderProfession(profession?: string | null) {
  return Boolean(profession?.trim());
}

function safePublicationUrl(value?: string | null): string | null {
  if (!value?.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function bookDownloadUrl(publication: BookPublication): string | null {
  const url = safePublicationUrl(publication.fileUrl);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("download", publication.fileName || publication.title + ".pdf");
    return parsed.toString();
  } catch {
    return null;
  }
}

function PublicationFields({ item, language, onChange, onRemove, onUploadAsset }: { item: BookPublication; language: Language; onChange: (item: BookPublication) => void; onRemove: () => void; onUploadAsset?: (file: File, kind: "book" | "cover") => Promise<string> }) {
  const [uploading, setUploading] = useState<"book" | "cover" | null>(null);
  const [uploadError, setUploadError] = useState("");
  async function upload(file: File | undefined, kind: "book" | "cover") {
    if (!file || !onUploadAsset) return;
    setUploading(kind);
    setUploadError("");
    try {
      const url = await onUploadAsset(file, kind);
      onChange(kind === "book" ? { ...item, fileUrl: url, fileName: file.name } : { ...item, coverUrl: url });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t(language, "publicationUploadFailed"));
    } finally {
      setUploading(null);
    }
  }
  return <div className="publication-fields card">
    <label><span>{t(language, "publicationNameLabel")}</span><input className="field" maxLength={180} value={item.title} onChange={(event) => onChange({ ...item, title: event.target.value })} /></label>
    <label><span>{t(language, "publicationPublisherLabel")}</span><input className="field" maxLength={120} value={item.publisher ?? ""} onChange={(event) => onChange({ ...item, publisher: event.target.value })} /></label>
    <label><span>{t(language, "publicationYearLabel")}</span><input className="field" maxLength={12} value={item.year ?? ""} onChange={(event) => onChange({ ...item, year: event.target.value })} /></label>
    <label><span>{t(language, "publicationUrlLabel")}</span><input className="field" type="url" maxLength={500} value={item.url ?? ""} onChange={(event) => onChange({ ...item, url: event.target.value })} /></label>
    {onUploadAsset ? <>
      <label><span>{t(language, "uploadBookFileLabel")}</span><input className="field" type="file" accept="application/pdf,.pdf" disabled={Boolean(uploading)} onChange={(event) => { void upload(event.target.files?.[0], "book"); event.currentTarget.value = ""; }} /><small className="muted">{t(language, "bookUploadHint")}</small></label>
      <label><span>{t(language, "uploadBookCoverLabel")}</span><input className="field" type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={(event) => { void upload(event.target.files?.[0], "cover"); event.currentTarget.value = ""; }} /><small className="muted">{t(language, "bookCoverUploadHint")}</small></label>
      {item.fileName ? <div className="publication-asset-status"><span>{t(language, "bookFileAttachedLabel")}: {item.fileName}</span><button className="btn-ghost danger" type="button" onClick={() => onChange({ ...item, fileUrl: null, fileName: null })}>{t(language, "removeBookFileButton")}</button></div> : null}
      {item.coverUrl ? <div className="publication-cover-preview"><img src={safePublicationUrl(item.coverUrl) ?? ""} alt={t(language, "bookCoverPreviewAlt")} /><button className="btn-ghost danger" type="button" onClick={() => onChange({ ...item, coverUrl: null })}>{t(language, "removeBookCoverButton")}</button></div> : null}
      {uploading ? <small className="muted">{uploading === "book" ? t(language, "uploadingBookFile") : t(language, "uploadingBookCover")}</small> : null}
      {uploadError ? <small className="publication-upload-error" role="alert">{uploadError}</small> : null}
    </> : null}
    <button className="btn-ghost danger" type="button" onClick={onRemove}>{t(language, "removePublicationButton")}</button>
  </div>;
}

function cleanSuggestionMessage(message: string): string {
  const prefixes = ["Chatbot feedback (helpful): ", "Chatbot feedback (not helpful): "];
  let text = message;
  for (const prefix of prefixes) {
    if (text.startsWith(prefix)) {
      text = text.slice(prefix.length);
      break;
    }
  }
  return text
    .replace(/\\\*\\\*/g, "")
    .replace(/\*\*/g, "")
    .replace(/&#x20;|&#32;|&nbsp;/gi, " ")
    .replace(/&#xA0;/gi, " ")
    .replace(/\\-/g, "• ")
    .replace(/^\s*-\s+/gm, "• ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
function ProfessionPhotoBio({ bio, language, onOpen }: { bio: string; language: Language; onOpen: () => void }) {
  const paragraphRef = useRef<HTMLParagraphElement>(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    const paragraph = paragraphRef.current;
    if (!paragraph) return;
    const checkOverflow = () => {
      const parent = paragraph.parentElement;
      if (!parent) return;
      const fullParagraph = paragraph.cloneNode(true) as HTMLParagraphElement;
      fullParagraph.classList.remove("is-collapsed");
      fullParagraph.setAttribute("aria-hidden", "true");
      Object.assign(fullParagraph.style, {
        position: "absolute",
        visibility: "hidden",
        display: "block",
        width: `${paragraph.clientWidth}px`,
        height: "auto",
        maxHeight: "none",
        overflow: "visible",
        pointerEvents: "none",
      });
      parent.appendChild(fullParagraph);
      const hasOverflow = fullParagraph.getBoundingClientRect().height > paragraph.getBoundingClientRect().height + 1;
      fullParagraph.remove();
      setHasMore(hasOverflow);
    };
    checkOverflow();
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(paragraph);
    return () => observer.disconnect();
  }, [bio]);

  return <div className="profession-photo-bio">
    <strong className="profession-photo-bio-title">{t(language, "biographyTitle")}</strong>
    <p ref={paragraphRef} className="is-collapsed">{bio}</p>
    {hasMore ? <button type="button" className="profession-photo-read-more" onClick={onOpen}>{`…${t(language, "readMoreLabel")}`}</button> : null}
  </div>;
}

function ProfessionPhotoSlider({ members, language, onOpen }: { members: Member[]; language: Language; onOpen: (memberId: number) => void }) {
  const photoMembers = useMemo(() => members.filter((member) => {
    return member.showInHeroSlider === true && Boolean(member.photo?.trim()) && isSliderProfession(member.profession);
  }).sort(sortMembers), [members]);
  const [slideIndex, setSlideIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  useEffect(() => {
    if (photoMembers.length < 2) return;
    const timer = window.setInterval(() => setSlideIndex((index) => (index + 1) % photoMembers.length), 6500);
    return () => window.clearInterval(timer);
  }, [photoMembers.length]);
  if (!photoMembers.length) return null;
  const member = photoMembers[slideIndex % photoMembers.length];
  function handleTouchStart(e: ReactTouchEvent) {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  }
  function handleTouchEnd(e: ReactTouchEvent) {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX === null || photoMembers.length < 2) return;
    const endX = e.changedTouches[0]?.clientX ?? startX;
    const delta = endX - startX;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) setSlideIndex((index) => (index + 1) % photoMembers.length);
    else setSlideIndex((index) => (index - 1 + photoMembers.length) % photoMembers.length);
  }
  return <div className="profession-photo-slider" aria-label="Family members with professional roles" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
    <button key={`photo-${member.id}`} type="button" className="profession-photo-image" onClick={() => onOpen(member.id)} aria-label={"Open " + displayName(member, language) + " profile"}>
      <img src={photoSrc(member.photo)} alt={displayName(member, language)} decoding="async" />
    </button>
    <div key={`details-${member.id}`} className="profession-photo-content">
      <div className="profession-photo-caption">
        {member.uniqueId ? <small className="profession-photo-id">{member.uniqueId}</small> : null}
        <strong>{displayName(member, language)}</strong>
        <small className="profession-photo-profession">{professionLabel(language, member.profession ?? "")}</small>
        {member.bio?.trim() ? <button type="button" className="slider-read-bio" onClick={() => onOpen(member.id)}>Read bio</button> : null}
      </div>
    </div>
  </div>;
}

function NativeArchiveSlider({ members, language, onOpen }: { members: Member[]; language: Language; onOpen: (memberId: number) => void }) {
  const photoMembers = useMemo(() => members.filter((member) => {
    return member.showInHeroSlider === true && Boolean(member.photo?.trim()) && isSliderProfession(member.profession);
  }).sort(sortMembers), [members]);
  const slides = useMemo(() => {
    const grouped: ({ type: "intro" } | { type: "member"; member: Member })[] = [];
    for (let start = 0; start < photoMembers.length; start += 3) {
      grouped.push({ type: "intro" });
      photoMembers.slice(start, start + 3).forEach((member) => grouped.push({ type: "member", member }));
    }
    if (!grouped.length) grouped.push({ type: "intro" });
    return grouped;
  }, [photoMembers]);
  const [slideIndex, setSlideIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(() => setSlideIndex((index) => (index + 1) % slides.length), 6500);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  useEffect(() => {
    setSlideIndex((index) => index % slides.length);
  }, [slides.length]);

  function handleTouchStart(e: ReactTouchEvent) {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  }
  function handleTouchEnd(e: ReactTouchEvent) {
    const start = touchStartXRef.current;
    touchStartXRef.current = null;
    if (start === null || slides.length < 2) return;
    const delta = (e.changedTouches[0]?.clientX ?? start) - start;
    if (Math.abs(delta) < 40) return;
    setSlideIndex((index) => (index + (delta < 0 ? 1 : -1) + slides.length) % slides.length);
  }

  const slide = slides[slideIndex % slides.length];
  return <div className="native-archive-slider" aria-label={language === "ur" ? "خاندانی آرکائیو سلائیڈر" : "Apna Sajra family archive slider"} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
    {slide.type === "intro" ? (
      <div key={`intro-${slideIndex}`} className="native-archive-intro profession-slide-in">
        <span className="eyebrow">{t(language, "eyebrowHero")}</span>
        <h1>{t(language, "heroLegacyTitleLine1")}<br />{t(language, "heroLegacyTitleLine2")}</h1>
        <p>{t(language, "heroLegacyCopy")}</p>
      </div>
    ) : (
      <article key={`member-${slide.member.id}`} className="native-archive-member-slide profession-slide-in" role="link" tabIndex={0} aria-label={`Open ${displayName(slide.member, language)} profile`} onClick={(event) => { if (event.target instanceof Element && event.target.closest("button")) return; onOpen(slide.member.id); }} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onOpen(slide.member.id); } }}>
        <button type="button" className="native-archive-member-photo" onClick={(event) => { event.stopPropagation(); onOpen(slide.member.id); }} aria-label={`Open ${displayName(slide.member, language)} profile`}>
          <img src={photoSrc(slide.member.photo)} alt={displayName(slide.member, language)} decoding="async" />
        </button>
        <div className="native-archive-member-details">
          {slide.member.uniqueId ? <span className="native-archive-id">{slide.member.uniqueId}</span> : null}
          <h2>{displayName(slide.member, language)}</h2>
          {slide.member.profession?.trim() ? <span className="native-archive-profession">{professionLabel(language, slide.member.profession.trim())}</span> : null}
          {slide.member.bio?.trim() ? <button type="button" className="slider-read-bio" onClick={() => onOpen(slide.member.id)}>Read bio</button> : null}
        </div>
      </article>
    )}
    {slides.length > 1 ? <div className="native-archive-progress" aria-hidden="true"><span style={{ width: `${((slideIndex + 1) / slides.length) * 100}%` }} /></div> : null}
  </div>;
}

function collectStorageMediaUrls(value: unknown, output = new Set<string>(), skipActivityLog = false): Set<string> {
  if (!value || typeof value !== "object") return output;
  if (Array.isArray(value)) { value.forEach((item) => collectStorageMediaUrls(item, output)); return output; }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (skipActivityLog && key === "activityLog") continue;
    if (typeof item === "string" && item.includes("/storage/v1/object/public/sajra-videos/")) output.add(item);
    else collectStorageMediaUrls(item, output);
  }
  return output;
}
export default function App() {
  const initialStateRef = useRef<AppState | null>(null);
  const [state, setState] = useState<AppState>(() => {
    const initial = loadState();
    initialStateRef.current = initial;
    return initial;
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const [supabaseSession, setSupabaseSession] = useState<Session | null>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [memberProfileSession, setMemberProfileSession] = useState<MemberProfileSession | null>(() => readMemberProfileSession());
  const [memberResolutionAlerts, setMemberResolutionAlerts] = useState<MemberResolutionAlert[]>([]);
  const [notificationReadKeys, setNotificationReadKeys] = useState<string[]>([]);
  const [notificationReadsLoaded, setNotificationReadsLoaded] = useState(false);
  const [devicePushToken, setDevicePushToken] = useState("");
  const [route, setRoute] = useState<RouteState>(() => parseRoute());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [hijriCalendarOpen, setHijriCalendarOpen] = useState(false);
  const [hijriCalendarDate, setHijriCalendarDate] = useState(() => new Date());
  const [familyReelsOpen, setFamilyReelsOpen] = useState(false);
  const supabaseConfigured = useMemo(() => isSupabaseConfigured(), []);
  const [memberQuery, setMemberQuery] = useState("");
  const [memberAccessCodeBusyId, setMemberAccessCodeBusyId] = useState<number | null>(null);
  const [memberAccessCode, setMemberAccessCode] = useState<{ uniqueId: string; setupCode: string; name: string } | null>(null);
  const [memberAccessBatchBusy, setMemberAccessBatchBusy] = useState(false);
  const [memberAccessBatch, setMemberAccessBatch] = useState<{ uniqueId: string; setupCode: string; name: string }[] | null>(null);
  const [homeSearchQuery, setHomeSearchQuery] = useState("");
  const [homeSearchOpen, setHomeSearchOpen] = useState(false);
  const [galleryAlbumFilter, setGalleryAlbumFilter] = useState("");
  const [textScale, setTextScale] = useState(() => {
    try { const value = Number(localStorage.getItem("sajra-accessibility-text-scale")); return [1, 1.1, 1.2].includes(value) ? value : 1; } catch { return 1; }
  });
  const [reduceMotion, setReduceMotion] = useState(() => {
    try {
      const savedPreference = localStorage.getItem("sajra-accessibility-reduce-motion");
      return savedPreference === null
        ? window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
        : savedPreference === "true";
    } catch { return false; }
  });
  useEffect(() => {
    document.documentElement.style.setProperty("--app-font-scale", String(textScale));
    document.documentElement.dataset.reduceMotion = reduceMotion ? "true" : "false";
    try {
      localStorage.setItem("sajra-accessibility-text-scale", String(textScale));
      localStorage.setItem("sajra-accessibility-reduce-motion", String(reduceMotion));
    } catch { /* Accessibility preferences remain applied for this session. */ }
  }, [textScale, reduceMotion]);
  useEffect(() => {
    const updateOnline = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => { window.removeEventListener("online", updateOnline); window.removeEventListener("offline", updateOnline); };
  }, []);
  const homeSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [relativeAId, setRelativeAId] = useState("");
  const [relativeBId, setRelativeBId] = useState("");
  const [relativeASearch, setRelativeASearch] = useState("");
  const [relativeBSearch, setRelativeBSearch] = useState("");
  const [spouseSearchQuery, setSpouseSearchQuery] = useState("");
  const [fatherSearchQuery, setFatherSearchQuery] = useState("");
  const [motherSearchQuery, setMotherSearchQuery] = useState("");
  const [loginEmail, setLoginEmail] = useState(() => readRememberedLogin()?.identifier ?? "");
  const [loginPassword, setLoginPassword] = useState(() => readRememberedLogin()?.password ?? "");
  const [rememberMe, setRememberMe] = useState(() => Boolean(readRememberedLogin()));
  const [memberSetupRequired, setMemberSetupRequired] = useState(() => Boolean(readMemberProfileSession()?.setupRequired));
  const [memberSetupPassword, setMemberSetupPassword] = useState("");
  const [memberSetupConfirmPassword, setMemberSetupConfirmPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [mfaPending, setMfaPending] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([]);
  const [mfaEnrollment, setMfaEnrollment] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [mfaSetupCode, setMfaSetupCode] = useState("");
  const [mfaSetupError, setMfaSetupError] = useState("");
  const [mfaSetupBusy, setMfaSetupBusy] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(STARTED_WITH_EXPIRED_LINK);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMessage, setForgotMessage] = useState("");
  const [forgotError, setForgotError] = useState(() =>
    STARTED_WITH_EXPIRED_LINK ? t(initialStateRef.current?.language ?? "en", "resetLinkExpired") : ""
  );
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [adminSection, setAdminSection] = useState<AdminSection>("overview");
  const [pendingMemberPhotoCount, setPendingMemberPhotoCount] = useState(0);
  const [pendingMemberPhotos, setPendingMemberPhotos] = useState<MemberPhotoSubmission[]>([]);
  const [memberPhotoReviewError, setMemberPhotoReviewError] = useState("");
  const [memberPhotoReviewBusyId, setMemberPhotoReviewBusyId] = useState("");
  const [logsPage, setLogsPage] = useState(0);
  const [logsSearch, setLogsSearch] = useState("");
  const [logsType, setLogsType] = useState<"all" | "member" | "user" | "gallery">("all");
  const [logsFrom, setLogsFrom] = useState("");
  const [logsTo, setLogsTo] = useState("");
  const [memberLoginHistory, setMemberLoginHistory] = useState<MemberLoginHistoryEntry[]>([]);
  const [memberLoginHistoryLoading, setMemberLoginHistoryLoading] = useState(false);
  const [memberLoginHistoryError, setMemberLoginHistoryError] = useState("");
  const [clearLogsBusy, setClearLogsBusy] = useState(false);
  const [clearLogsNotice, setClearLogsNotice] = useState("");
  const [visitStats, setVisitStats] = useState<VisitStats | null>(null);
  const [visitStatsLoading, setVisitStatsLoading] = useState(false);
  const [visitStatsError, setVisitStatsError] = useState("");
  const [liveCities, setLiveCities] = useState<{ city: string; country: string; activeUsers: number }[]>([]);
  const [liveCitiesLoading, setLiveCitiesLoading] = useState(false);
  const [liveCitiesError, setLiveCitiesError] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordChangeBusy, setPasswordChangeBusy] = useState(false);
  const [passwordChangeError, setPasswordChangeError] = useState("");
  const [passwordChangeSuccess, setPasswordChangeSuccess] = useState(false);
  const [accountNameDraft, setAccountNameDraft] = useState("");
  const [accountPhotoDraft, setAccountPhotoDraft] = useState("");
  const [accountPhotoFile, setAccountPhotoFile] = useState<File | null>(null);
  const [accountProfileBusy, setAccountProfileBusy] = useState(false);
  const [accountProfileError, setAccountProfileError] = useState("");
  const [accountProfileSuccess, setAccountProfileSuccess] = useState(false);
  const accountPhotoInputRef = useRef<HTMLInputElement>(null);
  const [syncStatus, setSyncStatus] = useState<"loading" | "ready" | "error" | "conflict">("loading");
  const [syncMessageKey, setSyncMessageKey] = useState<StringKey>("checkingLocalData");
  const [memberDraft, setMemberDraft] = useState<MemberDraft | null>(null);
  const [userDraft, setUserDraft] = useState<UserDraft | null>(null);
  const [selectedProfession, setSelectedProfession] = useState<string | null>(null);
  const [userBusy, setUserBusy] = useState(false);
  const [userError, setUserError] = useState("");
  const [galleryDraft, setGalleryDraft] = useState<GalleryDraft | null>(null);
  const [suggestionDraft, setSuggestionDraft] = useState<SuggestionDraft | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const [suggestionSent, setSuggestionSent] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [announcementDraft, setAnnouncementDraft] = useState<AnnouncementDraft | null>(null);
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [announcementNotice, setAnnouncementNotice] = useState("");
  const [duaDraft, setDuaDraft] = useState<DuaDraft | null>(null);
  const [duaBusy, setDuaBusy] = useState(false);
  const [duaSent, setDuaSent] = useState(false);
  const [duaError, setDuaError] = useState("");
  const [donationDraft, setDonationDraft] = useState<DonationDraft | null>(null);
  const [guestDonationIds, setGuestDonationIds] = useState<number[]>(readGuestDonationIds);
  const [donationBusy, setDonationBusy] = useState(false);
  const [donationSent, setDonationSent] = useState(false);
  const [donationError, setDonationError] = useState("");
  const [donationQrInput, setDonationQrInput] = useState("");
  const [donationUpiInput, setDonationUpiInput] = useState("");
  const [donationDetailsBusy, setDonationDetailsBusy] = useState(false);
  const [donationDetailsMessage, setDonationDetailsMessage] = useState("");
  const [donationDetailsError, setDonationDetailsError] = useState(false);
  const [donationDetailsOpen, setDonationDetailsOpen] = useState(false);
  const [manualDonationDraft, setManualDonationDraft] = useState<ManualDonationDraft | null>(null);
  const [manualDonationBusy, setManualDonationBusy] = useState(false);
  const [manualDonationError, setManualDonationError] = useState("");
  const [donationSearch, setDonationSearch] = useState("");
  const [donationStatusFilter, setDonationStatusFilter] = useState<"all" | "pending" | "confirmed" | "failed">("all");
  const [donationCauseFilter, setDonationCauseFilter] = useState<DonationCauseKey | "all">("all");
  const [donationFromDate, setDonationFromDate] = useState("");
  const [donationToDate, setDonationToDate] = useState("");
  const [donationReceipt, setDonationReceipt] = useState<DonationEntry | null>(null);
  const [donationReceiptMessage, setDonationReceiptMessage] = useState("");
  const [updateRequestDraft, setUpdateRequestDraft] = useState<{ memberId: number; photo: string; bio: string; contact: string; professionChoice: string; professionOther: string; publications: BookPublication[] } | null>(null);
  const [updateRequestBusy, setUpdateRequestBusy] = useState(false);
  const [updateRequestSent, setUpdateRequestSent] = useState(false);
  const [updateLinkValid, setUpdateLinkValid] = useState(false);
  const [updateLinkNotice, setUpdateLinkNotice] = useState("");
  const [liveUrlInput, setLiveUrlInput] = useState("");
  const [liveTitleInput, setLiveTitleInput] = useState("");
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveNotice, setLiveNotice] = useState("");
  const [liveSetupOpen, setLiveSetupOpen] = useState(false);
  const [guestbookMessage, setGuestbookMessage] = useState("");
  const [guestbookAuthorName, setGuestbookAuthorName] = useState("");
  const [guestbookBusy, setGuestbookBusy] = useState(false);
  const [guestbookError, setGuestbookError] = useState("");
  const [qrCodeMember, setQrCodeMember] = useState<Member | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState("");
  const [seenAnnouncementIds, setSeenAnnouncementIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-announcements") || "[]") as number[]; } catch { return []; }
  });
  const [seenChatbotFeedbackIds, setSeenChatbotFeedbackIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-chatbot-feedback") || "[]") as number[]; } catch { return []; }
  });
  const [seenAdminSuggestionIds, setSeenAdminSuggestionIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-admin-suggestions") || "[]") as number[]; } catch { return []; }
  });
  const [seenGuestbookCommentIds, setSeenGuestbookCommentIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-guestbook-comments") || "[]") as number[]; } catch { return []; }
  });
  const [seenFamilyEventIds, setSeenFamilyEventIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-family-events") || "[]") as string[]; } catch { return []; }
  });
  const [seenDonationCauseKeys, setSeenDonationCauseKeys] = useState<DonationCauseKey[]>(() => {
    try { return JSON.parse(localStorage.getItem("sajra-seen-donation-causes") || "[]") as DonationCauseKey[]; } catch { return []; }
  });
  const [seenLiveStreamUpdatedAt, setSeenLiveStreamUpdatedAt] = useState(() => localStorage.getItem("sajra-seen-live-updated-at") || "");
  const [notificationListOpen, setNotificationListOpen] = useState(false);
  const [appUpdateAvailable, setAppUpdateAvailable] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  const [myMemberId, setMyMemberId] = useState<number | null>(() => {
    const stored = localStorage.getItem(MY_MEMBER_ID_KEY);
    return stored ? Number(stored) : null;
  });
  const [myFamilyHint, setMyFamilyHint] = useState("");
  const [lightboxImage, setLightboxImage] = useState<GalleryImage | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [importError, setImportError] = useState("");
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_BACKUP_KEY);
    } catch {
      return null;
    }
  });
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const bulkImportInputRef = useRef<HTMLInputElement | null>(null);
  const [bulkImportResult, setBulkImportResult] = useState<{ addedCount: number; errors: string[] } | null>(null);
  const [bulkImportBusy, setBulkImportBusy] = useState(false);
  const silsilaRowRef = useRef<HTMLDivElement | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const hydrationDoneRef = useRef(false);
  const remoteUpdatedAtRef = useRef<string | null>(null);
  // The archive as last confirmed in Supabase; used to skip no-op saves and as the base for merges.
  const syncedRef = useRef<{ json: string; state: AppState } | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const toastTimerRef = useRef<number | undefined>(undefined);
  const [saveToast, setSaveToast] = useState<{ tone: "ok" | "error"; key: StringKey } | null>(null);
  const lightboxTouchRef = useRef<{
    mode: "pinch" | "swipe" | "pan";
    startDistance: number;
    startZoom: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const pullReadyRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const [pullStatus, setPullStatus] = useState<"idle" | "refreshing" | "done" | "error">("idle");
  const [pullDistance, setPullDistance] = useState(0);

  // mfaPending keeps the admin area locked while a 2-step verification code is still owed,
  // even though signInWithPassword already issued a session (just one not yet at aal2).
  const isLoggedIn = Boolean(supabaseSession) && !mfaPending;
  const memberSessionId = Number(memberProfileSession?.member.id);
  const isMemberLoggedIn = Boolean(memberProfileSession?.token?.trim() && Number.isSafeInteger(memberSessionId) && memberSessionId > 0 && !memberProfileSession.setupRequired);
  const isHeaderLoggedIn = isLoggedIn || isMemberLoggedIn;
  const userRole = supabaseSession?.user.app_metadata?.role as Role | undefined;
  // Accounts without a role (e.g. created by hand in the Supabase dashboard) count as admins.
  const isAdmin = isLoggedIn && userRole !== "editor" && userRole !== "contributor";
  // Legacy contributor accounts are treated as editors. Their old fixed access remains enabled
  // until an admin changes the corresponding toggles in the Users list.
  const myUser = state.users.find((user) => user.email?.trim().toLowerCase() === supabaseSession?.user.email?.trim().toLowerCase());
  const myPermissions = userRole === "editor" || userRole === "contributor"
    ? userRole === "contributor"
      ? { addMember: true, editMember: true, reviewProfileUpdates: true, addGallery: true, addAnnouncement: true, ...myUser?.permissions }
      : myUser?.permissions
    : undefined;
  function editorPermission(key: keyof NonNullable<User["permissions"]>, allowedForNonEditor: boolean): boolean {
    if (!isLoggedIn) return false;
    if (isAdmin) return allowedForNonEditor;
    return myPermissions?.[key] === true;
  }
  const canEditMembers = editorPermission("editMember", isAdmin);
  const canReviewProfileUpdates = editorPermission("reviewProfileUpdates", isAdmin);
  const canManageDonations = editorPermission("manageDonations", isAdmin);
  const canManageAnalytics = editorPermission("manageAnalytics", isAdmin);
  const canAddToSlider = editorPermission("addToSlider", isAdmin);
  const canAddAnnouncement = editorPermission("addAnnouncement", true);
  const canAddLiveStreaming = editorPermission("addLiveStreaming", isAdmin);
  const canAddGalleryPhoto = editorPermission("addGallery", true);
  const canAddMember = editorPermission("addMember", true);
  const canManageFamilyFeatures = editorPermission("manageFamilyFeatures", isAdmin);
  const canReviewMemberGallery = editorPermission("reviewMemberGallery", isAdmin);
  useEffect(() => {
    const retry = () => { void retryPendingAdminAlertNotifications(); };
    retry();
    const timer = window.setInterval(retry, 60_000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(timer); window.removeEventListener("online", retry); };
  }, []);
  useEffect(() => {
    if (!isLoggedIn || !supabaseConfigured) return;
    const retry = () => { void retryPendingMediaDeletions(); };
    retry();
    const timer = window.setInterval(retry, 5 * 60_000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(timer); window.removeEventListener("online", retry); };
  }, [isLoggedIn, supabaseConfigured]);
  useEffect(() => {
    if (!canReviewMemberGallery) return;
    const retry = () => { void retryPendingGalleryCleanup(); };
    retry();
    const timer = window.setInterval(retry, 5 * 60_000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(timer); window.removeEventListener("online", retry); };
  }, [canReviewMemberGallery]);
  function broadcastFamilyFeature(message: string, targetPage?: "quiz" | "committees") {
    const current = stateRef.current;
    const announcement: Announcement = { id: nextId(current.announcements), message, authorName: supabaseSession?.user.email ?? "Sajra team", fromAdmin: true, targetPage, createdAt: new Date().toISOString() };
    const publishedState: AppState = { ...current, announcements: [announcement, ...current.announcements].slice(0, 200) };
    stateRef.current = publishedState;
    setState(publishedState);
    if (supabaseConfigured) void persistToSupabase(publishedState).catch((error) => console.warn("Sajra saved the family announcement locally, but could not sync it to visitors.", error));
    void sendAnnouncementNotification(message).catch((error) => console.warn("Sajra saved the family announcement, but could not send its phone push notification.", error));
  }
  useEffect(() => {
    if (!canReviewMemberGallery) { setPendingMemberPhotoCount(0); return; }
    let live = true;
    const refresh = () => { void listPendingMemberPhotos().then((photos) => { if (live) { setPendingMemberPhotos(photos); setPendingMemberPhotoCount(photos.length); } }).catch(() => undefined); };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [canReviewMemberGallery, isLoggedIn]);
  useEffect(() => {
    if (!memberProfileSession) return;
    const checkExpiry = () => {
      if (memberProfileSession.expiresAt <= Date.now()) {
        if (devicePushToken) void registerMemberMeetingPushToken({ memberId: Number(memberProfileSession.member.id), memberToken: memberProfileSession.token, fcmToken: devicePushToken, unregister: true }).catch(() => undefined);
        clearMemberProfileSession();
        setMemberProfileSession(null);
      }
    };
    const timer = window.setInterval(checkExpiry, 60_000);
    return () => window.clearInterval(timer);
  }, [memberProfileSession, devicePushToken]);
  const language = state.language;
  // Shown at the top of the hamburger nav for a logged-in admin/editor. The account itself has
  // no photo field - only a linked family-member profile (set via "My Family" in Settings) does,
  // so a photo only shows once that link exists; otherwise it falls back to an initials avatar.
  const myProfileMember = myMemberId ? state.members.find((member) => member.id === myMemberId) : undefined;
  const authProfile = supabaseSession?.user.user_metadata ?? {};
  const authProfileName = typeof authProfile.display_name === "string" ? authProfile.display_name : typeof authProfile.full_name === "string" ? authProfile.full_name : "";
  const authProfilePhoto = typeof authProfile.avatar_url === "string" ? authProfile.avatar_url : "";
  const myProfileName = authProfileName.trim() || myUser?.name?.trim() || (myProfileMember ? displayName(myProfileMember, language) : "") || supabaseSession?.user.email || "";
  const myProfilePhoto = authProfilePhoto || myProfileMember?.photo || null;
  const loggedInSajraMember = isMemberLoggedIn
    ? state.members.find((member) => member.id === Number(memberProfileSession?.member.id))
    : undefined;
  const dailyMemberIdentity = isMemberLoggedIn && memberProfileSession?.token && Number(memberProfileSession.member.id) > 0
    ? { memberId: Number(memberProfileSession.member.id), memberToken: memberProfileSession.token }
    : undefined;
  useEffect(() => {
    if (route.page !== "donations" || !dailyMemberIdentity || !supabaseConfigured) return;
    let active = true;
    void listMyDonations(dailyMemberIdentity.memberId, dailyMemberIdentity.memberToken).then((entries) => {
      if (!active) return;
      setState((current) => {
        const byId = new Map(current.donationEntries.map((entry) => [entry.id, entry]));
        for (const entry of entries) byId.set(entry.id, entry);
        return { ...current, donationEntries: [...byId.values()] };
      });
    }).catch((error) => console.warn("Could not load this member's donation history.", error));
    return () => { active = false; };
  }, [route.page, dailyMemberIdentity?.memberId, dailyMemberIdentity?.memberToken, supabaseConfigured]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const registrationListener = PushNotifications.addListener("registration", (token) => {
      if (active) setDevicePushToken(token.value);
    });
    void (async () => {
      try {
        const listener = await registrationListener;
        if (!active) { await listener.remove(); return; }
        let permission = await PushNotifications.checkPermissions();
        if (permission.receive === "prompt" || permission.receive === "prompt-with-rationale") permission = await PushNotifications.requestPermissions();
        if (permission.receive !== "granted") return;
        await PushNotifications.createChannel({ id: "sajra_meeting_invites", name: "Meeting invitations", description: "Invitations to family video meetings", importance: 4 });
        await PushNotifications.createChannel({ id: "sajra_member_updates", name: "Member updates", description: "Updates about your Sajra suggestions and profile", importance: 4 });
        await PushNotifications.register();
      } catch { /* Meeting push is optional; the meeting can still be opened from the app. */ }
    })();
    return () => {
      active = false;
      void registrationListener.then((listener) => listener.remove()).catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !devicePushToken || !dailyMemberIdentity) return;
    void registerMemberMeetingPushToken({ ...dailyMemberIdentity, fcmToken: devicePushToken }).catch((error) => console.warn("Could not register this device for Sajra meeting invitations.", error));
  }, [devicePushToken, dailyMemberIdentity?.memberId, dailyMemberIdentity?.memberToken]);
  const navProfileName = isMemberLoggedIn
    ? (loggedInSajraMember ? displayName(loggedInSajraMember, language) : String(memberProfileSession?.member.name ?? ""))
    : myProfileName;
  const navProfilePhoto = isMemberLoggedIn ? loggedInSajraMember?.photo || null : myProfilePhoto;
  const members = useMemo(() => [...state.members].sort(sortMembers), [state.members]);
  const memberMap = useMemo(() => new Map(state.members.map((member) => [member.id, member])), [state.members]);
  const roots = useMemo(() => state.members.filter(isRoot).sort(sortMembers), [state.members]);
  const selectedMember = (route.page === "member" || route.page === "branch") && route.memberId ? memberMap.get(route.memberId) : undefined;
  const qualityIssues = useMemo(() => findDataQualityIssues(state.members), [state.members]);
  const familyCalendarEvents = useMemo(() => getFamilyCalendarEvents(state.members), [state.members]);
  const todayMemories = useMemo(() => getTodayFamilyMemories(state.members, state.gallery), [state.members, state.gallery]);
  const deceasedMembers = useMemo(
    () => state.members.filter((member) => member.dod).sort((a, b) => (b.dod ?? "").localeCompare(a.dod ?? "")),
    [state.members]
  );
  const openDuaRequests = useMemo(
    () => state.duaRequests.filter((request) => request.status === "open").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.duaRequests]
  );
  const fulfilledDuaRequests = useMemo(
    () => state.duaRequests.filter((request) => request.status === "fulfilled").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.duaRequests]
  );
  const familyBookGroups = useMemo(() => groupMembersByGeneration(state.members), [state.members]);
  const confirmedDonations = useMemo(
    () => state.donationEntries.filter((entry) => entry.status === "confirmed").sort((a, b) => (b.confirmedAt ?? b.createdAt).localeCompare(a.confirmedAt ?? a.createdAt)),
    [state.donationEntries]
  );
  const confirmedDonationTotals = useMemo(() => {
    const totals = {} as Record<DonationCauseKey, number>;
    for (const cause of DONATION_CAUSE_KEYS) totals[cause] = confirmedDonations.filter((entry) => entry.cause === cause).reduce((sum, entry) => sum + entry.amount, 0);
    return totals;
  }, [confirmedDonations]);
  const myDonationEntries = useMemo(() => state.donationEntries.filter((entry) =>
    (isMemberLoggedIn && Number(entry.donorMemberId) === Number(memberProfileSession?.member.id)) || guestDonationIds.includes(entry.id)
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [guestDonationIds, isMemberLoggedIn, memberProfileSession?.member.id, state.donationEntries]);
  const pendingDonations = useMemo(
    () => state.donationEntries.filter((entry) => entry.status === "pending").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.donationEntries]
  );
  const totalDonationAmount = useMemo(() => confirmedDonations.reduce((sum, entry) => sum + entry.amount, 0), [confirmedDonations]);
  const monthDonationAmount = useMemo(() => {
    const today = new Date();
    return confirmedDonations.filter((entry) => {
      const date = new Date(entry.confirmedAt ?? entry.createdAt);
      return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth();
    }).reduce((sum, entry) => sum + entry.amount, 0);
  }, [confirmedDonations]);
  const pendingDonationAmount = useMemo(() => pendingDonations.reduce((sum, entry) => sum + entry.amount, 0), [pendingDonations]);
  const filteredAdminDonations = useMemo(() => {
    const needle = donationSearch.trim().toLocaleLowerCase();
    return [...state.donationEntries].filter((entry) => {
      const member = entry.donorMemberId ? memberMap.get(entry.donorMemberId) : undefined;
      const searchText = [entry.donorName, member?.uniqueId, String(entry.id), entry.paymentReference, entry.note].filter(Boolean).join(" ").toLocaleLowerCase();
      const date = entry.createdAt.slice(0, 10);
      return (!needle || searchText.includes(needle)) &&
        (donationStatusFilter === "all" || entry.status === donationStatusFilter) &&
        (donationCauseFilter === "all" || entry.cause === donationCauseFilter) &&
        (!donationFromDate || date >= donationFromDate) &&
        (!donationToDate || date <= donationToDate);
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.donationEntries, memberMap, donationSearch, donationStatusFilter, donationCauseFilter, donationFromDate, donationToDate]);
  const confirmedDonationsByCause = useMemo(() => {
    const grouped = {} as Record<DonationCauseKey, typeof confirmedDonations>;
    for (const cause of DONATION_CAUSE_KEYS) grouped[cause] = confirmedDonations.filter((entry) => entry.cause === cause);
    return grouped;
  }, [confirmedDonations]);

  useEffect(() => {
    const lenis = new Lenis({
      autoRaf: true,
      anchors: true,
      allowNestedScroll: true,
      smoothWheel: true,
      syncTouch: true,
      touchInertiaExponent: 1.2,
      touchMultiplier: 1.25,
      stopInertiaOnNavigate: true
    });
    lenisRef.current = lenis;
    return () => {
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  useEffect(() => {
    lenisRef.current?.scrollTo(0, { immediate: true });
    trackWebPageView(route.page);
    trackNativeScreenView(route.page);
  }, [route.page, route.memberId]);

  // Resets only on navigating to a (possibly new) update link, not on every members-array change,
  // so a background sync tick doesn't wipe the just-submitted "thank you" state back to the form.
  useEffect(() => {
    if (route.page !== "update") return;
    setUpdateRequestSent(false);
    setUpdateLinkValid(false);
    setUpdateLinkNotice("");
  }, [route.page, route.memberId, route.updateToken]);

  useEffect(() => {
    if (route.page !== "update" || !route.memberId || !route.updateToken) {
      setUpdateLinkValid(false);
      return;
    }
    let cancelled = false;
    void validateProfileUpdateLink(route.memberId, route.updateToken)
      .then((valid) => { if (!cancelled) setUpdateLinkValid(valid); })
      .catch(() => { if (!cancelled) setUpdateLinkValid(false); });
    return () => { cancelled = true; };
  }, [route.page, route.memberId, route.updateToken]);

  // Seeds the draft once the target member's real data is available. Kept on state.members too
  // (not just route) because on a cold load the member a brand-new link points to - e.g. one just
  // added via bulk import - may not be in the locally-cached state yet, only after Supabase syncs
  // in; the functional guard stops that later sync from re-seeding and wiping what was typed.
  useEffect(() => {
    if (route.page !== "update" || !route.memberId || !updateLinkValid) return;
    const member = state.members.find((candidate) => candidate.id === route.memberId);
    if (!member) return;
    setUpdateRequestDraft((current) =>
      current && current.memberId === member.id ? current : { memberId: member.id, photo: member.photo ?? "", bio: member.bio ?? "", contact: member.contact ?? "", ...professionDraftFields(member.profession), publications: member.publications ?? [] }
    );
  }, [route.page, route.memberId, route.updateToken, updateLinkValid, state.members]);

  useEffect(() => {
    if (adminSection !== "logs") setLogsPage(0);
  }, [adminSection]);

  useEffect(() => { setLogsPage(0); }, [logsSearch, logsType, logsFrom, logsTo]);

  useEffect(() => {
    let active = true;
    setNotificationReadsLoaded(false);
    if (!isLoggedIn && !isMemberLoggedIn) {
      setNotificationReadKeys([]);
      setNotificationReadsLoaded(true);
      return () => { active = false; };
    }
    void listNotificationReadKeys(
      isMemberLoggedIn ? Number(memberProfileSession?.member.id) : undefined,
      isMemberLoggedIn ? memberProfileSession?.token : undefined
    ).then((keys) => {
      if (active) setNotificationReadKeys(keys);
    }).catch((error) => {
      console.warn("Could not load saved Alerts read status.", error);
    }).finally(() => { if (active) setNotificationReadsLoaded(true); });
    return () => { active = false; };
  }, [isLoggedIn, isMemberLoggedIn, memberProfileSession?.member.id, memberProfileSession?.token, supabaseSession?.user.id]);

  useEffect(() => {
    if (adminSection !== "logs" || !isAdmin || !supabaseConfigured) return;
    let cancelled = false;
    setMemberLoginHistoryLoading(true);
    setMemberLoginHistoryError("");
    listMemberLoginHistory()
      .then((entries) => { if (!cancelled) setMemberLoginHistory(entries); })
      .catch((error) => { if (!cancelled) setMemberLoginHistoryError(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (!cancelled) setMemberLoginHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [adminSection, isAdmin, supabaseConfigured]);

  useEffect(() => {
    if (adminSection === "donations") {
      setDonationQrInput(state.donationSettings.qrCodeImage ?? "");
      setDonationUpiInput(state.donationSettings.upiId ?? "");
    }
    // Deliberately keyed off adminSection only, not state.donationSettings, so it re-seeds on
    // entering the section but doesn't wipe what the admin is typing on every autosave tick.
  }, [adminSection]);

  useEffect(() => {
    if (adminSection !== "analytics" || !isLoggedIn || !supabaseConfigured) return;
    let cancelled = false;
    setVisitStatsLoading(true);
    setVisitStatsError("");
    fetchVisitStats()
      .then((stats) => { if (!cancelled) setVisitStats(stats); })
      .catch((error) => { if (!cancelled) setVisitStatsError(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (!cancelled) setVisitStatsLoading(false); });
    return () => { cancelled = true; };
  }, [adminSection, isLoggedIn, supabaseConfigured]);

  useEffect(() => {
    if (adminSection !== "analytics" || !isLoggedIn || !supabaseConfigured) return;
    let cancelled = false;
    const refresh = async () => {
      setLiveCitiesLoading(true);
      setLiveCitiesError("");
      try {
        const cities = await fetchLiveVisitorCities();
        if (!cancelled) setLiveCities(cities);
      } catch (error) {
        if (!cancelled) setLiveCitiesError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setLiveCitiesLoading(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [adminSection, isLoggedIn, supabaseConfigured]);

  // Scrolls the Silsila chain to its end (the current member) by default, so on a long lineage
  // the most relevant part is visible without the visitor having to scroll it themselves first.
  useEffect(() => {
    if (route.page !== "member") return;
    const row = silsilaRowRef.current;
    if (row) row.scrollLeft = row.scrollWidth;
  }, [route.page, route.memberId]);

  useEffect(() => {
    if (route.page !== "notifications" || window.location.hash.split("?")[0] !== "#/calendar") return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/notifications`);
  }, [route.page]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRoute());
      setMobileNavOpen(false);
    };
    window.addEventListener("hashchange", onHashChange);
    if (!window.location.hash) window.location.hash = "#/home";
    // Expired reset link: land on the admin page, where the "request a new link" UI lives.
    // (A valid recovery link is left alone so Supabase can read its tokens from the hash;
    // the PASSWORD_RECOVERY event below then takes the user to the admin page.)
    if (STARTED_WITH_EXPIRED_LINK) window.location.hash = "#/admin";
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const openInvite = (value?: string | null) => {
      if (!value) return;
      try {
        const url = new URL(value);
        const roomCode = url.protocol === "sajra:" && url.hostname === "call" ? decodeURIComponent(url.pathname.slice(1)) : "";
        if (/^sajra-[a-f0-9]{48}$/i.test(roomCode)) window.location.hash = `#/call/${encodeURIComponent(roomCode)}`;
      } catch { /* Ignore malformed notification links. */ }
    };
    const listener = CapacitorApp.addListener("appUrlOpen", ({ url }) => openInvite(url));
    void CapacitorApp.getLaunchUrl().then((result) => { if (active) openInvite(result?.url); }).catch(() => undefined);
    return () => {
      active = false;
      void listener.then((handle) => handle.remove()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    // Keep localStorage writes out of the immediate render/update path. The archive can include
    // hundreds of compressed photos, so serializing and writing it synchronously for every state
    // change can briefly freeze both the browser and the Android WebView.
    const cacheTimer = window.setTimeout(() => {
      if (saveState(state) && syncedRef.current && state !== syncedRef.current.state) clearCachedRemoteStateVersion();
    }, 250);
    return () => window.clearTimeout(cacheTimer);
  }, [state]);

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.lang = language;
    // Deliberately always "ltr" here: flipping the whole page to dir="rtl" for Urdu used to mirror
    // the entire layout (nav, buttons, grids), not just text - switching language must only change
    // text/translation, never the visual design. Urdu text still reads right-to-left correctly
    // inside LTR containers via the CSS below (html[lang="ur"] rules) and the browser's own
    // Unicode bidi handling, without flipping anything else.
    document.documentElement.dir = "ltr";
  }, [state.theme, language]);

  useEffect(() => {
    void getSupabaseSession().then(setSupabaseSession);
    return onSupabaseAuthChange((session, event) => {
      setSupabaseSession(session);
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        navigate({ page: "admin" });
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function hydrateSupabase() {
      if (!supabaseConfigured) {
        setSyncStatus("ready");
        setSyncMessageKey("localOnlyMode");
        hydrationDoneRef.current = true;
        // Local-only mode: track visits per device since there's no shared counter to bump.
        if (!sessionStorage.getItem(VISIT_SESSION_KEY)) {
          sessionStorage.setItem(VISIT_SESSION_KEY, "1");
          updateState((current) => ({ ...current, visitorCount: (current.visitorCount ?? 0) + 1 }));
          void logVisit();
        }
        return;
      }

      const localSnapshot = initialStateRef.current ?? loadState();
      const localHasData = hasMeaningfulData(localSnapshot);

      try {
        const latestUpdatedAt = await loadSupabaseStateUpdatedAt();
        if (cancelled) return;
        const cachedUpdatedAt = loadCachedRemoteStateVersion();
        if (latestUpdatedAt && latestUpdatedAt === cachedUpdatedAt && localHasData && hasCachedState()) {
          remoteUpdatedAtRef.current = latestUpdatedAt;
          syncedRef.current = { json: JSON.stringify(localSnapshot), state: localSnapshot };
          setSyncStatus("ready");
          setSyncMessageKey("loadedShared");
          if (!sessionStorage.getItem(VISIT_SESSION_KEY)) {
            sessionStorage.setItem(VISIT_SESSION_KEY, "1");
            setState((current) => ({ ...current, visitorCount: (current.visitorCount ?? 0) + 1 }));
            void logVisit();
          }
          return;
        }
        const remote = await loadSupabaseState();
        if (cancelled) return;

        const remoteHasData = remote ? hasMeaningfulData(remote.state) : false;

        // Remember the row's version whenever one exists, so a later save updates it instead of trying to insert a second row.
        if (remote) remoteUpdatedAtRef.current = remote.updatedAt;

        if (remote && remoteHasData) {
          setState(remote.state);
          if (saveState(remote.state)) saveCachedRemoteStateVersion(remote.updatedAt);
          syncedRef.current = { json: JSON.stringify(remote.state), state: remote.state };
          setSyncMessageKey("loadedShared");
        } else if (localHasData) {
          setSyncMessageKey("sharedEmpty");
        } else {
          setSyncMessageKey("connectedWaiting");
        }

        setSyncStatus("ready");

        // Best-effort, once per browser session: bump the shared visitor counter. Only touch
        // local state here and let the normal debounced autosave (below) persist it through the
        // save queue - an extra direct save here used a snapshot from page-load time, so if it
        // landed after some other save (e.g. a freshly posted announcement), it could silently
        // overwrite that newer data with this stale one.
        if (remote && !sessionStorage.getItem(VISIT_SESSION_KEY)) {
          sessionStorage.setItem(VISIT_SESSION_KEY, "1");
          setState((current) => ({ ...current, visitorCount: (current.visitorCount ?? 0) + 1 }));
          void logVisit();
        }
      } catch {
        if (cancelled) return;
        setSyncStatus("error");
        setSyncMessageKey(supabaseConfigured ? "cloudUnavailable" : "localOnlyMode");
      } finally {
        if (!cancelled) hydrationDoneRef.current = true;
      }
    }

    void hydrateSupabase();
    return () => {
      cancelled = true;
    };
  }, [supabaseConfigured]);

  // Keeps this device's "last seen" fresh for the admin Analytics section's "active now" count,
  // for as long as the app stays open - not tied to the once-per-session visit log above.
  useEffect(() => {
    if (!supabaseConfigured) return;
    void sendPresenceHeartbeat();
    const interval = window.setInterval(() => void sendPresenceHeartbeat(), 90_000);
    return () => window.clearInterval(interval);
  }, [supabaseConfigured]);

  function showSaveToast(tone: "ok" | "error", key: StringKey, hideAfterMs?: number) {
    window.clearTimeout(toastTimerRef.current);
    setSaveToast({ tone, key });
    if (hideAfterMs) toastTimerRef.current = window.setTimeout(() => setSaveToast(null), hideAfterMs);
  }

  /**
   * Writes `next` to Supabase. If someone else saved first, their version is loaded and our
   * changes are merged on top of it (see merge.ts) instead of being thrown away.
   */
  async function persistToSupabase(next: AppState, serializedNext?: string): Promise<boolean> {
    let attempt = next;
    let attemptJson = serializedNext ?? JSON.stringify(attempt);

    for (let tries = 0; tries < 3; tries += 1) {
      const json = attemptJson;
      if (json === syncedRef.current?.json) return true;

      showSaveToast("ok", "savingChanges");
      try {
        const updatedAt =
          remoteUpdatedAtRef.current === null
            ? await publishInitialState(attempt)
            : await saveSupabaseState(attempt, remoteUpdatedAtRef.current);
        remoteUpdatedAtRef.current = updatedAt;
        if (saveState(attempt)) saveCachedRemoteStateVersion(updatedAt);
        syncedRef.current = { json, state: attempt };
        setSyncStatus("ready");
        setSyncMessageKey(tries > 0 ? "conflictMerged" : "changesSaved");
        showSaveToast("ok", tries > 0 ? "conflictMerged" : "changesSaved", tries > 0 ? 6000 : 2500);
        return true;
      } catch (error) {
        if (!(error instanceof StaleWriteError)) {
          setSyncStatus("error");
          setSyncMessageKey("saveFailed");
          showSaveToast("error", "saveFailed");
          return false;
        }
      }

      try {
        setSyncStatus("conflict");
        setSyncMessageKey("conflictReloading");
        const remote = await loadSupabaseState();
        if (!remote) {
          remoteUpdatedAtRef.current = null;
          continue;
        }
        const merged = mergeStates(syncedRef.current?.state ?? remote.state, attempt, remote.state);
        const previous = attempt;
        remoteUpdatedAtRef.current = remote.updatedAt;
        syncedRef.current = { json: JSON.stringify(remote.state), state: remote.state };
        // Show the merged archive here too, keeping anything typed while this save was running.
        setState((current) => mergeStates(previous, current, merged));
        attempt = merged;
        attemptJson = JSON.stringify(attempt);
      } catch {
        setSyncStatus("error");
        setSyncMessageKey("saveFailed");
        showSaveToast("error", "saveFailed");
        return false;
      }
    }

    setSyncStatus("error");
    setSyncMessageKey("saveFailed");
    showSaveToast("error", "saveFailed");
    return false;
  }

  /** Pull-to-refresh: re-fetches the shared archive and merges it the same way a save conflict does, so anything typed locally but not yet saved isn't lost. */
  async function refreshFromSupabase(showIndicator = true, onlyIfChanged = false) {
    if (!supabaseConfigured || !hydrationDoneRef.current || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (showIndicator) setPullStatus("refreshing");
    try {
      if (onlyIfChanged) {
        const latestUpdatedAt = await loadSupabaseStateUpdatedAt();
        if (latestUpdatedAt === remoteUpdatedAtRef.current) {
          setSyncStatus("ready");
          return;
        }
      }
      const remote = await loadSupabaseState();
      if (remote) {
        const remoteJson = JSON.stringify(remote.state);
        const unchanged = remote.updatedAt === remoteUpdatedAtRef.current && remoteJson === syncedRef.current?.json;
        if (!unchanged) {
          const merged = mergeStates(syncedRef.current?.state ?? remote.state, stateRef.current, remote.state);
          remoteUpdatedAtRef.current = remote.updatedAt;
          syncedRef.current = { json: remoteJson, state: remote.state };
          if (JSON.stringify(merged) === remoteJson && saveState(merged)) saveCachedRemoteStateVersion(remote.updatedAt);
          setState(merged);
          setSyncStatus("ready");
          setSyncMessageKey("loadedShared");
        }
      }
      setSyncStatus("ready");
      if (showIndicator) setPullStatus("done");
    } catch {
      setSyncStatus("error");
      setSyncMessageKey("cloudUnavailable");
      if (showIndicator) setPullStatus("error");
    } finally {
      refreshInFlightRef.current = false;
      if (showIndicator) window.setTimeout(() => setPullStatus("idle"), 1400);
    }
  }

  // Keep already-open browsers and APKs current too. Polling is deliberately retained as a
  // fallback so this works even when Supabase Realtime is not enabled for sajra_state.
  useEffect(() => {
    if (!supabaseConfigured) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible" && hydrationDoneRef.current) {
        void refreshFromSupabase(false, true);
      }
    };
    const interval = window.setInterval(refreshWhenVisible, 2 * 60_000);
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener("online", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("online", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [supabaseConfigured]);

  function handlePullTouchStart(e: ReactTouchEvent) {
    const scrollTop = lenisRef.current?.actualScroll ?? window.scrollY;
    pullStartYRef.current = scrollTop <= 1 && e.touches.length === 1 && pullStatus === "idle" ? e.touches[0].clientY : null;
  }

  function handlePullTouchMove(e: ReactTouchEvent) {
    if (pullStartYRef.current === null) return;
    const dy = e.touches[0].clientY - pullStartYRef.current;
    if (dy <= 0) { setPullDistance(0); pullReadyRef.current = false; return; }
    setPullDistance(Math.min(70, dy * 0.54));
    pullReadyRef.current = dy >= 210;
  }

  function handlePullTouchEnd() {
    if (pullReadyRef.current) void refreshFromSupabase();
    setPullDistance(0);
    pullStartYRef.current = null;
    pullReadyRef.current = false;
  }

  useEffect(() => {
    if (!hydrationDoneRef.current || !supabaseConfigured || !isLoggedIn) return;
    const handle = window.setTimeout(() => {
      // Serialize once after edits settle, then save only the newest state. Previously we walked
      // the full photo-heavy archive on every state update just to decide whether to save.
      saveChainRef.current = saveChainRef.current.then(async () => {
        const latest = stateRef.current;
        const serialized = JSON.stringify(latest);
        if (serialized === syncedRef.current?.json) return;
        const previous = syncedRef.current?.state ?? null;
        const saved = await persistToSupabase(latest, serialized);
        if (saved && previous) {
          const stillUsed = collectStorageMediaUrls(latest, new Set<string>(), true);
          const removed = [...collectStorageMediaUrls(previous, new Set<string>(), true)].filter((url) => !stillUsed.has(url));
          for (const url of removed) {
            try { await deleteUploadedMedia(url); }
            catch (error) { console.warn("Sajra could not permanently delete an unreferenced media file.", error); }
          }
          const currentMemberIds = new Set(latest.members.map((member) => member.id));
          for (const member of previous.members) {
            if (!currentMemberIds.has(member.id)) {
              try { await deleteMemberGallery(member.id); }
              catch (error) { console.warn("Sajra could not permanently delete this member's private gallery files.", error); }
            }
          }
        }
      });
    }, 300);

    return () => window.clearTimeout(handle);
  }, [state, supabaseConfigured, isLoggedIn]);

  useEffect(() => {
    // Wait until cloud hydration finishes before treating a missing local member as invalid.
    // Otherwise a refresh on a deep link briefly sees the empty initial cache and redirects home.
    if (syncStatus === "ready" && (route.page === "member" || route.page === "branch") && route.memberId && !memberMap.has(route.memberId)) {
      window.location.hash = "#/home";
    }
  }, [memberMap, route, syncStatus]);

  // Android's hardware/gesture back button otherwise just exits the app from any page. This
  // steps back through the app's own hash history instead, only exiting once there's nowhere
  // left to go back to (same as the Home page having no "back").
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapacitorApp.addListener("backButton", () => {
      if (route.page !== "home" && window.history.length > 1) {
        window.history.back();
      } else {
        void CapacitorApp.exitApp();
      }
    });
    return () => {
      void listenerPromise.then((listener) => listener.remove());
    };
  }, [route.page]);

  // One-time prompt for the official Android battery-optimization exemption, so push
  // notifications keep arriving in the background on OEMs (Xiaomi, Oppo, Vivo, Huawei) that
  // otherwise kill closed apps. Gated on localStorage since the system dialog would otherwise
  // reappear every launch if the user dismisses it - they can still do this later from Settings.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (localStorage.getItem("sajra-battery-exemption-prompted")) return;
    void appNotifications.isIgnoringBatteryOptimizations().then((result) => {
      if (!result.ignoring) void appNotifications.requestIgnoreBatteryOptimizations();
      localStorage.setItem("sajra-battery-exemption-prompted", "1");
    }).catch(() => {});
  }, []);

  // Every install auto-subscribes to the "sajra_live" FCM topic once, so a live family event
  // reaches everyone who has the app - unlike announcement/update notifications, this is not an
  // opt-in toggle. Gated on localStorage so it's only attempted once; a failure (e.g. permission
  // not yet granted) just retries on the next launch since the flag is never set on error.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (localStorage.getItem("sajra-live-subscribed")) return;
    (async () => {
      try {
        await PushNotifications.createChannel({ id: "sajra_live", name: "Sajra live", description: "Live video links posted by the Sajra admin", importance: 4 });
        await PushNotifications.register();
        await appNotifications.subscribeToTopic({ topic: "sajra_live" });
        localStorage.setItem("sajra-live-subscribed", "1");
      } catch {
        // Retried on the next launch.
      }
    })();
  }, []);

  // Seeds the admin's live-link editor fields when they land on the Live page, without
  // clobbering what they're typing if liveStream changes elsewhere while they're still on it.
  useEffect(() => {
    if (route.page === "live" && canAddLiveStreaming) {
      setLiveUrlInput(state.liveStream?.url ?? "");
      setLiveTitleInput(state.liveStream?.title ?? "");
      setLiveNotice("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.page, canAddLiveStreaming]);

  // Forwards unhandled JS errors to Crashlytics (native crashes are caught automatically, but
  // most real-world failures here are in the WebView, not native code).
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    function reportError(message: string, stack?: string) {
      void appNotifications.logException({ message, stack }).catch(() => {});
    }
    function onError(event: ErrorEvent) {
      reportError(event.message, event.error instanceof Error ? event.error.stack : undefined);
    }
    function onRejection(event: PromiseRejectionEvent) {
      const reason = event.reason;
      reportError(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined);
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  // Load account security settings when an authenticated user opens Settings.
  useEffect(() => {
    if (!isAdmin || route.page !== "settings") return;
    void listMfaFactors().then(setMfaFactors).catch(() => {});
  }, [isAdmin, route.page]);

  useEffect(() => {
    if (!isLoggedIn || route.page !== "settings") return;
    setAccountNameDraft(myProfileName);
    setAccountPhotoDraft(myProfilePhoto || "");
    setAccountPhotoFile(null);
    setAccountProfileError("");
    setAccountProfileSuccess(false);
  }, [isLoggedIn, route.page, supabaseSession?.user.id]);

  useEffect(() => () => {
    if (accountPhotoDraft.startsWith("blob:")) URL.revokeObjectURL(accountPhotoDraft);
  }, [accountPhotoDraft]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || route.page !== "notifications") return;
    void Badge.clear().catch(() => {});
  }, [route.page]);

  useEffect(() => {
    if (!isMemberLoggedIn || !memberProfileSession?.token) {
      setMemberResolutionAlerts([]);
      return;
    }
    let active = true;
    const markRead = route.page === "notifications";
    void listMemberResolutionAlerts(Number(memberProfileSession.member.id), memberProfileSession.token, markRead)
      .then((alerts) => {
        if (active) setMemberResolutionAlerts(markRead ? alerts.map((alert) => ({ ...alert, readAt: alert.readAt ?? new Date().toISOString() })) : alerts);
      })
      .catch((error) => console.warn("Could not load member resolution alerts.", error));
    return () => { active = false; };
  }, [isMemberLoggedIn, memberProfileSession?.member.id, memberProfileSession?.token, route.page]);

  function navigate(next: RouteState): void {
    window.location.hash = routeHash(next);
  }

  async function handleLoginSubmit(event: FormEvent) {
    event.preventDefault();
    if (!supabaseConfigured) {
      setLoginError(t(language, "loginNotConfigured"));
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      const identifier = loginEmail.trim();
      if (!identifier.includes("@")) {
        const result = await memberProfileLogin(identifier, loginPassword);
        persistRememberedLogin(identifier, loginPassword, rememberMe);
        const session: MemberProfileSession = {
          token: result.sessionToken,
          expiresAt: Date.now() + MEMBER_PROFILE_SESSION_DURATION_MS,
          setupRequired: result.setupRequired,
          member: result.member
        };
        persistMemberProfileSession(session);
        setMemberProfileSession(session);
        if (result.setupRequired) {
          setMemberSetupRequired(true);
          setLoginPassword("");
        } else {
          setLoginEmail("");
          setLoginPassword("");
          setMobileNavOpen(false);
          navigate({ page: "member", memberId: Number(result.member.id) });
        }
        return;
      }
      setMemberSetupRequired(false);
      await signInWithPassword(identifier, loginPassword);
      persistRememberedLogin(identifier, loginPassword, rememberMe);
      if (await mfaStepUpRequired()) {
        const factors = await listMfaFactors();
        const factor = factors.find((f) => f.status === "verified");
        if (factor) {
          setMfaFactorId(factor.id);
          setMfaPending(true);
          setMfaError("");
          setMfaCode("");
        } else {
          navigate({ page: "admin" });
        }
      } else {
        navigate({ page: "admin" });
      }
      setLoginEmail("");
      setLoginPassword("");
    } catch (error) {
      const message = error instanceof Error ? error.message.trim() : "";
      const unusableMessage = !message || ["{}", "[]", "[object object]"].includes(message.toLowerCase());
      setLoginError(unusableMessage ? t(language, "loginErrorGeneric") : message);
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleMemberSetupPassword(event: FormEvent) {
    event.preventDefault();
    if (!memberProfileSession?.token) return;
    if (memberSetupPassword.length < 10) {
      setLoginError(t(language, "memberSetupPasswordTooShort"));
      return;
    }
    if (memberSetupPassword !== memberSetupConfirmPassword) {
      setLoginError(t(language, "passwordsDontMatch"));
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      await setMemberProfilePassword(memberProfileSession.token, memberSetupPassword);
      persistRememberedLogin(loginEmail.trim(), memberSetupPassword, rememberMe);
      const session = { ...memberProfileSession, setupRequired: false };
      persistMemberProfileSession(session);
      setMemberProfileSession(session);
      setMemberSetupRequired(false);
      setMemberSetupPassword("");
      setMemberSetupConfirmPassword("");
      setLoginEmail("");
      setLoginPassword("");
      navigate({ page: "member", memberId: Number(session.member.id) });
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : t(language, "loginErrorGeneric"));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleMfaChallengeSubmit(event: FormEvent) {
    event.preventDefault();
    setMfaBusy(true);
    setMfaError("");
    try {
      await verifyMfaChallenge(mfaFactorId, mfaCode.trim());
      setMfaPending(false);
      setMfaFactorId("");
      setMfaCode("");
      navigate({ page: "admin" });
    } catch (error) {
      setMfaError(error instanceof Error ? error.message : t(language, "mfaInvalidCode"));
    } finally {
      setMfaBusy(false);
    }
  }

  function logout() {
    if (devicePushToken && dailyMemberIdentity) void registerMemberMeetingPushToken({ ...dailyMemberIdentity, fcmToken: devicePushToken, unregister: true }).catch(() => undefined);
    void signOutSupabase();
    clearMemberProfileSession();
    setMemberProfileSession(null);
    setMfaPending(false);
    setMfaFactorId("");
    navigate({ page: "home" });
  }

  function logoutMemberProfile() {
    if (devicePushToken && dailyMemberIdentity) void registerMemberMeetingPushToken({ ...dailyMemberIdentity, fcmToken: devicePushToken, unregister: true }).catch(() => undefined);
    clearMemberProfileSession();
    setMemberProfileSession(null);
    navigate({ page: "home" });
  }

  async function handleForgotPasswordSubmit(event: FormEvent) {
    event.preventDefault();
    if (!supabaseConfigured) {
      setForgotError(t(language, "loginNotConfigured"));
      return;
    }
    setForgotBusy(true);
    setForgotError("");
    setForgotMessage("");
    try {
      const identifier = forgotIdentifier.trim();
      if (!identifier.includes("@")) {
        const uniqueId = identifier.toUpperCase();
        const matchedMember = state.members.find((member) => member.uniqueId?.trim().toUpperCase() === uniqueId);
        if (!matchedMember) throw new Error(t(language, "memberResetIdNotFound"));
        const requestMessage = `Password reset requested for Sajra ID ${matchedMember.uniqueId}.`;
        const request = await submitPublicSajraAction("suggestion", {
          memberId: matchedMember.id,
          message: requestMessage,
          submitterName: "Member password reset request"
        }) as unknown as Suggestion;
        setState((current) => ({ ...current, suggestions: [request, ...current.suggestions.filter((item) => item.id !== request.id)].slice(0, 200) }));
        void sendAdminAlertNotification("password_reset", requestMessage, matchedMember.name);
        setForgotMessage(t(language, "memberResetRequestSent"));
      } else {
        await sendPasswordResetEmail(identifier);
        setForgotMessage(t(language, "forgotPasswordSent"));
      }
    } catch (error) {
      setForgotError(error instanceof Error ? error.message : t(language, "forgotPasswordFailed"));
    } finally {
      setForgotBusy(false);
    }
  }

  async function handleChangePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    setPasswordChangeError("");
    setPasswordChangeSuccess(false);
    if (newPassword.length < 6) {
      setPasswordChangeError(t(language, "passwordTooShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordChangeError(t(language, "passwordsDontMatch"));
      return;
    }
    setPasswordChangeBusy(true);
    try {
      await updatePassword(newPassword);
      setPasswordChangeSuccess(true);
      setNewPassword("");
      setConfirmPassword("");
      if (recoveryMode) navigate({ page: "settings" });
      setRecoveryMode(false);
    } catch (error) {
      setPasswordChangeError(error instanceof Error ? error.message : t(language, "passwordChangeFailed"));
    } finally {
      setPasswordChangeBusy(false);
    }
  }

  async function handleAccountProfileSubmit(event: FormEvent) {
    event.preventDefault();
    const name = accountNameDraft.trim();
    if (!name) {
      setAccountProfileError(t(language, "accountNameRequired"));
      return;
    }
    setAccountProfileBusy(true);
    setAccountProfileError("");
    setAccountProfileSuccess(false);
    try {
      const previousAvatarUrl = authProfilePhoto || null;
      let avatarUrl = authProfilePhoto || null;
      if (accountPhotoFile) {
        const compressedDataUrl = await readFileAsCompressedDataUrl(accountPhotoFile, 600, 0.8);
        const compressedBlob = await fetch(compressedDataUrl).then((response) => response.blob());
        const compressedFile = new File([compressedBlob], "profile-photo.jpg", { type: compressedBlob.type || "image/jpeg" });
        avatarUrl = await uploadAccountAvatar(compressedFile);
      }
      await updateAccountProfile(name, avatarUrl);
      if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
        try { await deleteUploadedMedia(previousAvatarUrl); }
        catch (error) { console.warn("Sajra could not permanently delete the replaced profile photo.", error); }
      }
      const email = supabaseSession?.user.email?.trim().toLowerCase();
      if (email) updateState((current) => ({
        ...current,
        users: current.users.map((user) => user.email?.trim().toLowerCase() === email ? { ...user, name } : user)
      }));
      setAccountPhotoDraft(avatarUrl || myProfileMember?.photo || "");
      setAccountPhotoFile(null);
      setAccountProfileSuccess(true);
    } catch (error) {
      setAccountProfileError(error instanceof Error ? error.message : t(language, "accountProfileSaveFailed"));
    } finally {
      setAccountProfileBusy(false);
    }
  }

  function handleAccountPhotoSelect(file?: File) {
    setAccountProfileError("");
    setAccountProfileSuccess(false);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setAccountProfileError(t(language, "accountPhotoTypeError"));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setAccountProfileError(t(language, "accountPhotoSizeError"));
      return;
    }
    setAccountPhotoFile(file);
    setAccountPhotoDraft(URL.createObjectURL(file));
  }

  function updateState(next: (current: AppState) => AppState) {
    setState((current) => next(current));
  }

  async function clearLogHistory() {
    if (!isAdmin || clearLogsBusy || !window.confirm(t(language, "confirmClearLogHistory"))) return;
    setClearLogsBusy(true);
    setClearLogsNotice("");
    setMemberLoginHistoryError("");
    try {
      await clearMemberLoginHistory();
      updateState((current) => ({ ...current, activityLog: [] }));
      setMemberLoginHistory([]);
      setLogsPage(0);
      setClearLogsNotice(t(language, "logHistoryCleared"));
    } catch (error) {
      setClearLogsNotice(error instanceof Error ? error.message : t(language, "clearLogHistoryFailed"));
    } finally {
      setClearLogsBusy(false);
    }
  }

  async function startMfaEnrollment() {
    setMfaSetupError("");
    setMfaSetupCode("");
    try {
      setMfaEnrollment(await enrollMfa());
    } catch (error) {
      setMfaSetupError(error instanceof Error ? error.message : t(language, "mfaInvalidCode"));
    }
  }

  function cancelMfaSetup() {
    setMfaEnrollment(null);
    setMfaSetupCode("");
    setMfaSetupError("");
  }

  async function confirmMfaSetup() {
    if (!mfaEnrollment) return;
    setMfaSetupBusy(true);
    setMfaSetupError("");
    try {
      await confirmMfaEnrollment(mfaEnrollment.factorId, mfaSetupCode.trim());
      setMfaEnrollment(null);
      setMfaSetupCode("");
      setMfaFactors(await listMfaFactors());
    } catch (error) {
      setMfaSetupError(error instanceof Error ? error.message : t(language, "mfaInvalidCode"));
    } finally {
      setMfaSetupBusy(false);
    }
  }

  async function disableMfa(factorId: string) {
    setMfaSetupBusy(true);
    setMfaSetupError("");
    try {
      await unenrollMfa(factorId);
      setMfaFactors(await listMfaFactors());
    } catch (error) {
      setMfaSetupError(error instanceof Error ? error.message : t(language, "mfaInvalidCode"));
    } finally {
      setMfaSetupBusy(false);
    }
  }

  function renderAccountSecuritySettings(): ReactNode {
    return (
      <div className="card" style={{ marginTop: 24, padding: 20 }}>
        <h3 style={{ marginTop: 0 }}>{t(language, "accountProfileTitle")}</h3>
        <form className="form-stack" onSubmit={handleAccountProfileSubmit}>
          <div className="account-profile-editor">
            <div className="account-profile-photo-box">
              {accountPhotoDraft ? <img src={accountPhotoDraft} alt={t(language, "accountPhotoLabel")} /> : <span>{initialsOf(accountNameDraft || myProfileName)}</span>}
              <label className="btn-ghost account-photo-picker">
                {t(language, "chooseAccountPhoto")}
                <input
                  ref={accountPhotoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => { handleAccountPhotoSelect(event.target.files?.[0]); event.currentTarget.value = ""; }}
                />
              </label>
            </div>
            <label className="account-profile-name-field">
              {t(language, "accountNameLabel")}
              <input className="field" value={accountNameDraft} maxLength={80} onChange={(event) => { setAccountNameDraft(event.target.value); setAccountProfileSuccess(false); }} autoComplete="name" />
            </label>
          </div>
          <small className="hint">{t(language, "accountPhotoHint")}</small>
          {accountProfileError ? <div className="notice danger">{accountProfileError}</div> : null}
          {accountProfileSuccess ? <div className="notice">{t(language, "accountProfileSaved")}</div> : null}
          <button className="btn" type="submit" disabled={accountProfileBusy}>
            {accountProfileBusy ? t(language, "savingChanges") : t(language, "saveAccountProfile")}
          </button>
        </form>

        <div style={{ borderTop: "1px solid var(--border)", marginTop: 24, paddingTop: 20 }}>
        <h3 style={{ marginTop: 0 }}>{t(language, "adminNavSecurity")}</h3>
        <p className="hint">{t(language, "changePasswordSubtitle")}</p>
        <div className="admin-form-narrow">
          <form className="form-stack" onSubmit={handleChangePasswordSubmit}>
            <label>
              <span className="sr-only">{t(language, "newPasswordLabel")}</span>
              <PasswordField value={newPassword} onChange={setNewPassword} autoComplete="new-password" language={language} placeholder={t(language, "newPasswordLabel")} ariaLabel={t(language, "newPasswordLabel")} />
            </label>
            <label>
              <span className="sr-only">{t(language, "confirmPasswordLabel")}</span>
              <PasswordField value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" language={language} placeholder={t(language, "confirmPasswordLabel")} ariaLabel={t(language, "confirmPasswordLabel")} />
            </label>
            {passwordChangeError ? <div className="notice danger">{passwordChangeError}</div> : null}
            {passwordChangeSuccess ? <div className="notice">{t(language, "passwordChangedSuccess")}</div> : null}
            <button className="btn" type="submit" disabled={passwordChangeBusy}>{passwordChangeBusy ? t(language, "savingPassword") : t(language, "savePasswordButton")}</button>
          </form>

          {isAdmin ? <div style={{ marginTop: 28, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
            {mfaFactors.some((factor) => factor.status === "verified") ? <p className="hint" style={{ marginTop: 6 }}>{t(language, "mfaSectionSubtitleOn")}</p> : null}
            {mfaEnrollment ? (
              <div style={{ marginTop: 12 }}>
                <p className="hint">{t(language, "mfaScanInstruction")}</p>
                {mfaEnrollment.qrCode.startsWith("data:") ? (
                  <img src={mfaEnrollment.qrCode} alt="" style={{ width: 180, height: 180, margin: "10px 0" }} />
                ) : (
                  <div style={{ width: 180, margin: "10px 0" }} dangerouslySetInnerHTML={{ __html: mfaEnrollment.qrCode }} />
                )}
                <input
                  type="text"
                  inputMode="numeric"
                  className="field"
                  value={mfaSetupCode}
                  onChange={(event) => setMfaSetupCode(event.target.value)}
                  maxLength={6}
                  style={{ maxWidth: 160 }}
                />
                {mfaSetupError ? <div className="notice danger" style={{ marginTop: 8 }}>{mfaSetupError}</div> : null}
                <div className="actions-row" style={{ marginTop: 10 }}>
                  <button className="btn" type="button" disabled={mfaSetupBusy || mfaSetupCode.trim().length < 6} onClick={() => void confirmMfaSetup()}>
                    {mfaSetupBusy ? t(language, "verifyingCode") : t(language, "mfaConfirmButton")}
                  </button>
                  <button className="btn-ghost" type="button" onClick={cancelMfaSetup}>{t(language, "mfaCancelButton")}</button>
                </div>
              </div>
            ) : mfaFactors.some((factor) => factor.status === "verified") ? (
              <div style={{ marginTop: 12 }}>
                {mfaSetupError ? <div className="notice danger" style={{ marginBottom: 8 }}>{mfaSetupError}</div> : null}
                <button
                  className="btn-ghost danger"
                  type="button"
                  disabled={mfaSetupBusy}
                  onClick={() => {
                    const factor = mfaFactors.find((item) => item.status === "verified");
                    if (factor) void disableMfa(factor.id);
                  }}
                >
                  {t(language, "mfaDisableButton")}
                </button>
              </div>
            ) : (
              <div style={{ marginTop: 12 }}>
                {mfaSetupError ? <div className="notice danger" style={{ marginBottom: 8 }}>{mfaSetupError}</div> : null}
                <button className="btn-ghost" type="button" onClick={() => void startMfaEnrollment()}>{t(language, "mfaEnableButton")}</button>
              </div>
            )}
          </div> : null}
        </div>
        </div>
      </div>
    );
  }

  // Existing profiles are editable only when an admin grants the permission.
  function openMemberEditor(member?: Member) {
    if (member ? !canEditMembers : !canAddMember) return;
    setMemberDraft(emptyMemberDraft(member));
    setSpouseSearchQuery("");
    setFatherSearchQuery("");
    setMotherSearchQuery("");
  }

  function openUserEditor(user?: User) {
    if (!isAdmin) return;
    setUserError("");
    setUserDraft(user ? emptyUserDraft(user) : emptyUserDraft());
  }

  function openGalleryEditor(image?: GalleryImage) {
    if (image ? !isAdmin : !canAddGalleryPhoto) return;
    setGalleryDraft(emptyGalleryDraft(image));
  }

  function closeEditors() {
    setMemberDraft(null);
    setUserDraft(null);
    setUserError("");
    setGalleryDraft(null);
    setSpouseSearchQuery("");
    setFatherSearchQuery("");
    setMotherSearchQuery("");
  }

  // Open to anyone, logged in or not, that's the point of a suggestion box.
  function openSuggestionEditor(member?: Member) {
    setSuggestionSent(false);
    setSuggestionError("");
    setSuggestionDraft({
      memberId: member ? String(member.id) : "",
      memberSearch: member ? fullLabel(member, language) : "",
      message: "",
      submitterName: ""
    });
  }

  function closeSuggestionEditor() {
    setSuggestionDraft(null);
  }

  async function submitSuggestion() {
    if (!suggestionDraft || !suggestionDraft.message.trim() || suggestionBusy) return;
    const memberId = suggestionDraft.memberId ? Number(suggestionDraft.memberId) : null;
    setSuggestionBusy(true);
    setSuggestionError("");
    try {
      let suggestion: Suggestion;
      if (supabaseConfigured) {
        suggestion = await submitPublicSajraAction("suggestion", { memberId, message: suggestionDraft.message.trim(), submitterName: suggestionDraft.submitterName.trim() || (isMemberLoggedIn ? String(memberProfileSession?.member.name ?? "") : null), ...(dailyMemberIdentity ? { submitterMemberId: dailyMemberIdentity.memberId, submitterMemberToken: dailyMemberIdentity.memberToken } : {}) }) as unknown as Suggestion;
        setState((current) => ({ ...current, suggestions: [suggestion, ...current.suggestions].slice(0, 200) }));
      } else {
        const member = memberId ? state.members.find((candidate) => candidate.id === memberId) : undefined;
        suggestion = { id: nextId(state.suggestions), memberId, memberName: member?.name ?? null, message: suggestionDraft.message.trim(), submitterName: suggestionDraft.submitterName.trim() || null, status: "pending", createdAt: new Date().toISOString() };
        updateState((current) => ({ ...current, suggestions: [suggestion, ...current.suggestions].slice(0, 200) }));
      }
      if (supabaseConfigured) void sendAdminAlertNotification("suggestion", suggestionDraft.message.trim(), suggestionDraft.submitterName.trim() || null);
      setSuggestionSent(true);
      setSuggestionDraft(null);
    } catch (error) {
      setSuggestionError(error instanceof Error ? error.message : t(language, "submitActionFailed"));
    } finally {
      setSuggestionBusy(false);
    }
  }

  async function submitChatFeedback(answer: string, helpful: boolean): Promise<void> {
    const message = `Chatbot feedback (${helpful ? "helpful" : "not helpful"}): ${answer.slice(0, 280)}`;
    if (supabaseConfigured) {
      const suggestion = await submitPublicSajraAction("feedback", { message }) as unknown as Suggestion;
      setState((current) => ({ ...current, suggestions: [suggestion, ...current.suggestions].slice(0, 200) }));
    } else {
      const suggestion: Suggestion = { id: nextId(state.suggestions), memberId: null, memberName: null, message, submitterName: "Anis Ai visitor feedback", status: "pending", createdAt: new Date().toISOString() };
      updateState((current) => ({ ...current, suggestions: [suggestion, ...current.suggestions].slice(0, 200) }));
    }
    if (supabaseConfigured) void sendAdminAlertNotification("suggestion", message, "Anis Ai visitor feedback");
  }
  async function resolveSuggestion(id: number) {
    if (!isAdmin) return;
    try {
      if (supabaseConfigured) {
        await resolveSajraSuggestion(id);
        setState((current) => ({ ...current, suggestions: current.suggestions.map((suggestion) => (suggestion.id === id ? { ...suggestion, status: "resolved" } : suggestion)) }));
        return;
      }
      updateState((current) => ({ ...current, suggestions: current.suggestions.map((suggestion) => (suggestion.id === id ? { ...suggestion, status: "resolved" } : suggestion)) }));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not mark this suggestion resolved.");
    }
  }

  function deleteSuggestion(id: number) {
    if (!isAdmin) return;
    updateState((current) => ({ ...current, suggestions: current.suggestions.filter((suggestion) => suggestion.id !== id) }));
  }

  // Open to anyone, logged in or not - a dua request is meant to reach the family quickly when
  // someone is ill or in difficulty, not gated behind the editor permissions Announcements use.
  function openDuaEditor() {
    setDuaSent(false);
    setDuaError("");
    setDuaDraft({ message: "", requesterName: "" });
  }

  function closeDuaEditor() {
    setDuaDraft(null);
  }

  async function submitDuaRequest() {
    if (!duaDraft || !duaDraft.message.trim() || duaBusy) return;
    setDuaBusy(true);
    setDuaError("");
    try {
      if (supabaseConfigured) {
        const duaRequest = await submitPublicSajraAction("dua", { message: duaDraft.message.trim(), requesterName: duaDraft.requesterName.trim() || null }) as unknown as DuaRequest;
        setState((current) => ({ ...current, duaRequests: [duaRequest, ...current.duaRequests].slice(0, 200) }));
      } else {
        const duaRequest: DuaRequest = { id: nextId(state.duaRequests), message: duaDraft.message.trim(), requesterName: duaDraft.requesterName.trim() || null, status: "open", createdAt: new Date().toISOString() };
        updateState((current) => ({ ...current, duaRequests: [duaRequest, ...current.duaRequests].slice(0, 200) }));
      }
      if (supabaseConfigured) void sendAdminAlertNotification("dua", duaDraft.message.trim(), duaDraft.requesterName.trim() || null);
      setDuaSent(true);
      setDuaDraft(null);
    } catch (error) {
      setDuaError(error instanceof Error ? error.message : t(language, "submitActionFailed"));
    } finally {
      setDuaBusy(false);
    }
  }

  function markDuaFulfilled(id: number) {
    if (!isAdmin) return;
    updateState((current) => ({
      ...current,
      duaRequests: current.duaRequests.map((request) => (request.id === id ? { ...request, status: "fulfilled" } : request))
    }));
  }

  function deleteDuaRequest(id: number) {
    if (!isAdmin) return;
    updateState((current) => ({ ...current, duaRequests: current.duaRequests.filter((request) => request.id !== id) }));
  }

  // Open to anyone, logged in or not - donating doesn't need an account, only picking which
  // family member (by name) is giving, same as the rest of the public submission forms.
  function openDonationForm(cause: DonationCauseKey) {
    setDonationSent(false);
    setDonationError("");
    setDonationDraft({
      cause,
      amount: "",
      donorName: isMemberLoggedIn ? (loggedInSajraMember ? displayName(loggedInSajraMember, language) : String(memberProfileSession?.member.name ?? "")) : "",
      donorContact: "",
      anonymous: false
    });
  }

  function closeDonationForm() {
    setDonationDraft(null);
  }

  async function submitDonationForm() {
    if (!donationDraft || donationBusy) return;
    const amount = Number(donationDraft.amount);
    const memberId = isMemberLoggedIn ? Number(memberProfileSession?.member.id) : null;
    if (!Number.isFinite(amount) || amount <= 0) return;
    setDonationBusy(true);
    setDonationError("");
    try {
      if (supabaseConfigured) {
        const entry = await submitDonation({ donorMemberId: memberId, memberToken: memberId ? memberProfileSession?.token : undefined, donorName: donationDraft.donorName.trim(), donorContact: donationDraft.donorContact.trim(), anonymous: donationDraft.anonymous, cause: donationDraft.cause, amount }) as AppState["donationEntries"][number];
        setState((current) => ({ ...current, donationEntries: [entry, ...current.donationEntries].slice(0, 500) }));
        if (!memberId || donationDraft.anonymous) setGuestDonationIds((current) => { const next = [entry.id, ...current].slice(0, 100); localStorage.setItem(GUEST_DONATION_IDS_KEY, JSON.stringify(next)); return next; });
        void sendAdminAlertNotification("donation", `${entry.anonymous ? "Anonymous donor" : entry.donorName} - ₹${amount} for ${t(language, donationCauseLabelKey(donationDraft.cause))}`, entry.donorName);
      } else {
        const entry: AppState["donationEntries"][number] = { id: nextId(state.donationEntries), cause: donationDraft.cause, donorMemberId: memberId, donorName: donationDraft.donorName.trim() || "Visitor", donorContact: donationDraft.donorContact.trim() || null, anonymous: donationDraft.anonymous || !donationDraft.donorName.trim(), amount, status: "pending", createdAt: new Date().toISOString() };
        updateState((current) => ({ ...current, donationEntries: [entry, ...current.donationEntries].slice(0, 500) }));
      }
      setDonationSent(true);
      setDonationDraft(null);
    } catch (error) {
      setDonationError(error instanceof Error ? error.message : t(language, "submitActionFailed"));
    } finally {
      setDonationBusy(false);
    }
  }

  function openDonationUpiApp() {
    if (!donationDraft || !state.donationSettings.upiId) return;
    const amount = Number(donationDraft.amount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const params = new URLSearchParams({
      pa: state.donationSettings.upiId.trim(),
      pn: "Apna Sajra",
      am: amount.toFixed(2),
      cu: "INR",
      tn: `Donation - ${t(language, donationCauseLabelKey(donationDraft.cause))}`
    });
    window.location.href = `upi://pay?${params.toString()}`;
  }

  function confirmDonation(id: number) {
    if (!canManageDonations) return;
    const actor = myProfileName || myUser?.name || supabaseSession?.user.email || "Admin";
    updateState((current) => {
      const donation = current.donationEntries.find((entry) => entry.id === id);
      if (!donation || donation.status === "confirmed") return current;
      const now = new Date().toISOString();
      const audit: DonationAuditEntry = { id: nextId(current.donationAuditLog), donationId: id, donorName: donation.donorName, action: "confirmed", summary: `Confirmed ₹${donation.amount} for ${t(language, donationCauseLabelKey(donation.cause))}`, actor, createdAt: now };
      return { ...current, donationEntries: current.donationEntries.map((entry) => entry.id === id ? { ...entry, status: "confirmed", confirmedAt: now, recordedBy: actor } : entry), donationAuditLog: [audit, ...current.donationAuditLog].slice(0, 1000) };
    });
  }

  function failDonation(id: number) {
    if (!canManageDonations) return;
    const actor = myProfileName || myUser?.name || supabaseSession?.user.email || "Admin";
    updateState((current) => {
      const donation = current.donationEntries.find((entry) => entry.id === id);
      if (!donation || donation.status !== "pending") return current;
      const audit: DonationAuditEntry = { id: nextId(current.donationAuditLog), donationId: id, donorName: donation.anonymous ? "Anonymous donor" : donation.donorName, action: "updated", summary: `Marked donation as failed: ₹${donation.amount}`, actor, createdAt: new Date().toISOString() };
      return { ...current, donationEntries: current.donationEntries.map((entry) => entry.id === id ? { ...entry, status: "failed", recordedBy: actor } : entry), donationAuditLog: [audit, ...current.donationAuditLog].slice(0, 1000) };
    });
  }

  function deleteDonation(id: number) {
    if (!canManageDonations) return;
    const actor = myProfileName || myUser?.name || supabaseSession?.user.email || "Admin";
    updateState((current) => {
      const donation = current.donationEntries.find((entry) => entry.id === id);
      if (!donation) return current;
      const audit: DonationAuditEntry = { id: nextId(current.donationAuditLog), donationId: id, donorName: donation.donorName, action: "deleted", summary: `Deleted ₹${donation.amount} for ${t(language, donationCauseLabelKey(donation.cause))}`, actor, createdAt: new Date().toISOString() };
      return { ...current, donationEntries: current.donationEntries.filter((entry) => entry.id !== id), donationAuditLog: [audit, ...current.donationAuditLog].slice(0, 1000) };
    });
  }

  function openManualDonation(entry?: DonationEntry) {
    setManualDonationError("");
    const donor = entry?.donorMemberId ? memberMap.get(entry.donorMemberId) : undefined;
    setManualDonationDraft(entry ? { id: entry.id, donorType: donor ? "family" : "guest", donorName: donor ? "" : entry.donorName, donorMemberId: donor ? String(donor.id) : "", memberSearch: donor ? fullLabel(donor, language) : "", cause: entry.cause, amount: String(entry.amount), paymentReference: entry.paymentReference ?? "", note: entry.note ?? "" } : { donorType: "guest", donorName: "", donorMemberId: "", memberSearch: "", cause: "", amount: "", paymentReference: "", note: "" });
  }

  async function saveManualDonation() {
    if (!manualDonationDraft || manualDonationBusy) return;
    const donorId = Number(manualDonationDraft.donorMemberId);
    const amount = Number(manualDonationDraft.amount);
    const donor = manualDonationDraft.donorType === "family" ? memberMap.get(donorId) : undefined;
    const donorName = manualDonationDraft.donorType === "family" ? (donor ? displayName(donor, language) : "") : manualDonationDraft.donorName.trim();
    if (!donorName || !manualDonationDraft.cause || !Number.isFinite(amount) || amount <= 0) {
      setManualDonationError("Choose a donor, cause, and enter an amount greater than zero.");
      return;
    }
    const cause = manualDonationDraft.cause as DonationCauseKey;
    setManualDonationBusy(true);
    setManualDonationError("");
    try {
      const actor = myProfileName || myUser?.name || supabaseSession?.user.email || "Admin";
      const now = new Date().toISOString();
      updateState((current) => {
        const previous = manualDonationDraft.id ? current.donationEntries.find((entry) => entry.id === manualDonationDraft.id) : undefined;
        const entry: DonationEntry = previous ? {
          ...previous, donorMemberId: donor?.id ?? null, donorName, cause, amount,
          paymentReference: manualDonationDraft.paymentReference.trim() || null, note: manualDonationDraft.note.trim() || null, recordedBy: actor
        } : {
          id: nextId(current.donationEntries), donorMemberId: donor?.id ?? null, donorName, cause, amount,
          status: "confirmed", createdAt: now, confirmedAt: now, paymentReference: manualDonationDraft.paymentReference.trim() || null,
          note: manualDonationDraft.note.trim() || null, recordedBy: actor
        };
        const audit: DonationAuditEntry = { id: nextId(current.donationAuditLog), donationId: entry.id, donorName: entry.donorName, action: previous ? "updated" : "added", summary: `${previous ? "Updated" : "Added offline donation"}: ₹${amount} for ${t(language, donationCauseLabelKey(entry.cause))}${entry.paymentReference ? ` · Ref ${entry.paymentReference}` : ""}`, actor, createdAt: now };
        return { ...current, donationEntries: previous ? current.donationEntries.map((item) => item.id === entry.id ? entry : item) : [entry, ...current.donationEntries].slice(0, 500), donationAuditLog: [audit, ...current.donationAuditLog].slice(0, 1000) };
      });
      setManualDonationDraft(null);
    } catch (error) {
      setManualDonationError(error instanceof Error ? error.message : "Could not save this donation.");
    } finally {
      setManualDonationBusy(false);
    }
  }

  function exportDonationsCsv() {
    const escapeCsv = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Donor", "Sajra ID", "Amount (INR)", "Cause", "Status", "Date", "Payment reference", "Note", "Recorded by"].map(escapeCsv).join(","),
      ...filteredAdminDonations.map((entry) => [entry.anonymous ? "Anonymous donor" : entry.donorName, entry.donorMemberId ? memberMap.get(entry.donorMemberId)?.uniqueId ?? "" : "", entry.amount, t(language, donationCauseLabelKey(entry.cause)), entry.status, entry.createdAt, entry.paymentReference ?? "", entry.note ?? "", entry.recordedBy ?? ""].map(escapeCsv).join(","))
    ];
    const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "sajra-donations.csv"; anchor.click(); URL.revokeObjectURL(url);
  }

  function exportDonationsPdf() {
    document.body.dataset.printDonations = "true";
    const clear = () => { delete document.body.dataset.printDonations; window.removeEventListener("afterprint", clear); };
    window.addEventListener("afterprint", clear, { once: true });
    window.print();
    window.setTimeout(clear, 1500);
  }

  function printDonationReceipt() {
    document.body.dataset.printDonationReceipt = "true";
    const clear = () => { delete document.body.dataset.printDonationReceipt; window.removeEventListener("afterprint", clear); };
    window.addEventListener("afterprint", clear, { once: true });
    window.print();
    window.setTimeout(clear, 1500);
  }

  async function shareDonationReceipt(entry: DonationEntry) {
    const receipt = [`Apna Sajra donation receipt`, `Donor: ${entry.anonymous ? "Anonymous donor" : entry.donorName}`, `Sajra ID: ${entry.donorMemberId ? memberMap.get(entry.donorMemberId)?.uniqueId ?? "-" : "-"}`, `Amount: ₹${entry.amount}`, `Cause: ${t(language, donationCauseLabelKey(entry.cause))}`, `Status: ${entry.status === "confirmed" ? "Successful" : entry.status}`, `Date: ${formatDate(entry.confirmedAt ?? entry.createdAt, language)}`, entry.paymentReference ? `Payment reference: ${entry.paymentReference}` : "", `Donation ID: SJ-${entry.id}`].filter(Boolean).join("\n");
    try {
      if (navigator.share) await navigator.share({ title: "Apna Sajra donation receipt", text: receipt });
      else { await navigator.clipboard.writeText(receipt); setDonationReceiptMessage("Receipt details copied."); }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setDonationReceiptMessage("Could not share receipt. You can still print or copy the details.");
    }
  }

  function toggleDonationCause(cause: DonationCauseKey) {
    if (!canManageDonations) return;
    const activating = !state.donationSettings.activeCauses.includes(cause);
    updateState((current) => ({
      ...current,
      donationSettings: {
        ...current.donationSettings,
        activeCauses: activating
          ? [...current.donationSettings.activeCauses, cause]
          : current.donationSettings.activeCauses.filter((key) => key !== cause)
      }
    }));
    if (activating && supabaseConfigured) {
      void sendAnnouncementNotification(`${t(language, "donationCauseOpenedPrefix")} ${t(language, donationCauseLabelKey(cause))}`);
    }
  }

  async function persistDonationPaymentSettings(qrCodeImage: string | null, upiId: string | null) {
    const previousQrUrl = stateRef.current.donationSettings.qrCodeImage;
    const next = {
      ...stateRef.current,
      donationSettings: { ...stateRef.current.donationSettings, qrCodeImage, upiId }
    };
    updateState(() => next);
    if (supabaseConfigured && !(await persistToSupabase(next))) throw new Error(t(language, "donationPaymentSaveFailed"));
    if (previousQrUrl && previousQrUrl !== qrCodeImage) {
      try { await deleteUploadedMedia(previousQrUrl); }
      catch (error) { console.warn("Sajra could not permanently delete the replaced donation QR.", error); }
    }
    setDonationDetailsMessage(t(language, "donationPaymentSaved"));
    setDonationDetailsError(false);
  }

  async function saveDonationPaymentDetails() {
    if (!canManageDonations || donationDetailsBusy) return;
    setDonationDetailsBusy(true);
    setDonationDetailsMessage("");
    try {
      let qrCodeImage = donationQrInput.trim() || stateRef.current.donationSettings.qrCodeImage || null;
      if (qrCodeImage?.startsWith("data:image/")) {
        const blob = await fetch(qrCodeImage).then((response) => response.blob());
        const file = new File([blob], "donation-qr.jpg", { type: blob.type || "image/jpeg" });
        qrCodeImage = await uploadDonationQr(file);
        setDonationQrInput(qrCodeImage);
      }
      await persistDonationPaymentSettings(qrCodeImage, donationUpiInput.trim() || null);
    } catch (error) {
      setDonationDetailsMessage(error instanceof Error ? error.message : t(language, "donationPaymentSaveFailed"));
      setDonationDetailsError(true);
    } finally {
      setDonationDetailsBusy(false);
    }
  }

  async function clearDonationPaymentDetails() {
    if (!canManageDonations || donationDetailsBusy) return;
    if (!window.confirm(t(language, "confirmClearDonationDetails"))) return;
    setDonationDetailsBusy(true);
    setDonationDetailsMessage("");
    try {
      await persistDonationPaymentSettings(null, null);
      setDonationQrInput("");
      setDonationUpiInput("");
    } catch (error) {
      setDonationDetailsMessage(error instanceof Error ? error.message : t(language, "donationPaymentSaveFailed"));
      setDonationDetailsError(true);
    } finally {
      setDonationDetailsBusy(false);
    }
  }

  async function clearDonationQrCode() {
    if (!canManageDonations || donationDetailsBusy || !stateRef.current.donationSettings.qrCodeImage) return;
    if (!window.confirm(t(language, "confirmRemoveDonationQr"))) return;
    setDonationDetailsBusy(true);
    setDonationDetailsMessage("");
    try {
      await persistDonationPaymentSettings(null, stateRef.current.donationSettings.upiId ?? null);
      setDonationQrInput("");
    } catch (error) {
      setDonationDetailsMessage(error instanceof Error ? error.message : t(language, "donationPaymentSaveFailed"));
      setDonationDetailsError(true);
    } finally {
      setDonationDetailsBusy(false);
    }
  }

  async function handleDonationQrPhoto(file?: File) {
    if (!file) return;
    setDonationDetailsMessage("");
    setDonationDetailsError(false);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setDonationDetailsMessage(t(language, "donationQrTypeError"));
      setDonationDetailsError(true);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setDonationDetailsMessage(t(language, "donationQrSizeError"));
      setDonationDetailsError(true);
      return;
    }
    try {
      const src = await readFileAsCompressedDataUrl(file, 1000, 0.82);
      setDonationQrInput(src);
    } catch {
      setDonationDetailsMessage(t(language, "donationQrTypeError"));
      setDonationDetailsError(true);
    }
  }

  // The link an admin/editor sends a member so they can confirm/update their own photo, bio and
  // contact without seeing (or being able to edit) anyone else's profile or the rest of the tree.
  async function copyUpdateLink(member: Member) {
    setUpdateLinkNotice("");
    try {
      const token = await createProfileUpdateLink(member.id);
      const url = publicPageUrl(`/update/${member.id}?token=${encodeURIComponent(token)}`);
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title: displayName(member, language), url });
      } else if (navigator.share) {
        await navigator.share({ title: displayName(member, language), url });
      } else {
        await navigator.clipboard.writeText(url);
        setUpdateLinkNotice(t(language, "updateLinkCopied"));
      }
    } catch {
      setUpdateLinkNotice("Could not create a secure profile link. Please sign in and try again.");
    }
  }

  async function createMemberSetupCode(member: Member) {
    if (!canEditMembers || memberAccessCodeBusyId) return;
    setMemberAccessCodeBusyId(member.id);
    try {
      const issued = await issueMemberProfileAccess(member.id);
      setMemberAccessCode({ uniqueId: issued.uniqueId, setupCode: issued.setupCode, name: member.name });
    } catch (error) {
      setUpdateLinkNotice(error instanceof Error ? error.message : "Could not create a member setup code.");
    } finally { setMemberAccessCodeBusyId(null); }
  }

  async function createMissingMemberSetupCodes() {
    if (!canEditMembers || memberAccessBatchBusy) return;
    if (!window.confirm("Generate one-time setup codes for every member who does not have member access yet? Download the CSV and share each code privately. Codes expire after 30 days.")) return;
    setMemberAccessBatchBusy(true); setUpdateLinkNotice("");
    try {
      const result = await issueMemberProfileAccessBatch();
      setMemberAccessBatch(result.codes.map(({ uniqueId, setupCode, name }) => ({ uniqueId, setupCode, name })));
      if (!result.codes.length) setUpdateLinkNotice("All members with a Unique ID already have access codes issued.");
    } catch (error) { setUpdateLinkNotice(error instanceof Error ? error.message : "Could not issue member setup codes."); }
    finally { setMemberAccessBatchBusy(false); }
  }

  function downloadMemberSetupCodes() {
    if (!memberAccessBatch?.length) return;
    const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const csv = ["Name,Unique ID,One-time setup code", ...memberAccessBatch.map((entry) => [entry.name, entry.uniqueId, entry.setupCode].map(escapeCsv).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "sajra-member-setup-codes.csv"; anchor.click(); URL.revokeObjectURL(url);
  }

  async function submitMemberUpdateRequest() {
    if (!updateRequestDraft || updateRequestBusy || !route.memberId || !route.updateToken || !updateLinkValid) return;
    const member = state.members.find((candidate) => candidate.id === updateRequestDraft.memberId);
    if (!member) return;
    setUpdateRequestBusy(true);
    try {
      const request = await submitProfileUpdateLink({
        memberId: member.id,
        token: route.updateToken,
        photo: updateRequestDraft.photo.trim(),
        bio: updateRequestDraft.bio.trim(),
        contact: updateRequestDraft.contact.trim(),
        profession: normalizeProfession(updateRequestDraft.professionChoice === PROFESSION_OTHER ? updateRequestDraft.professionOther : updateRequestDraft.professionChoice) ?? "",
        publications: updateRequestDraft.publications.filter((item) => item.title.trim()).map((item) => ({ ...item, title: item.title.trim().slice(0, 180), publisher: item.publisher?.trim().slice(0, 120) || null, year: item.year?.trim().slice(0, 12) || null, url: item.url?.trim().slice(0, 500) || null }))
      });
      setState((current) => ({ ...current, memberUpdateRequests: [request, ...current.memberUpdateRequests.filter((item) => item.id !== request.id)].slice(0, 200) }));
      if (supabaseConfigured) void sendAdminAlertNotification("profile_update", `${member.name} submitted a profile update for review`, member.name);
      setUpdateLinkValid(false);
      setUpdateRequestSent(true);
    } catch (error) {
      setUpdateLinkValid(false);
      setUpdateLinkNotice(error instanceof Error ? error.message : "This profile link is invalid or has expired.");
    } finally {
      setUpdateRequestBusy(false);
    }
  }

  async function reviewPendingGalleryPhoto(id: string, decision: "approved" | "rejected") {
    if (!canReviewMemberGallery || memberPhotoReviewBusyId) return;
    setMemberPhotoReviewBusyId(`${id}-${decision}`);
    setMemberPhotoReviewError("");
    try {
      await reviewMemberPhoto(id, decision);
      setPendingMemberPhotos((current) => current.filter((photo) => photo.id !== id));
      setPendingMemberPhotoCount((count) => Math.max(0, count - 1));
    } catch (error) {
      setMemberPhotoReviewError(error instanceof Error ? error.message : "Could not update the gallery photo review.");
    } finally {
      setMemberPhotoReviewBusyId("");
    }
  }

  function approveMemberUpdateRequest(id: number) {
    if (!canReviewProfileUpdates) return;
    const request = state.memberUpdateRequests.find((item) => item.id === id);
    if (!request) return;
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const request = current.memberUpdateRequests.find((item) => item.id === id);
      if (!request) return current;
      const existingMember = current.members.find((member) => member.id === request.memberId);
      if (!existingMember) {
        return { ...current, memberUpdateRequests: current.memberUpdateRequests.map((item) => (item.id === id ? { ...item, status: "rejected" } : item)) };
      }
      const updatedMember: Member = {
        ...existingMember,
        ...(request.name ? { name: request.name } : {}),
        ...(request.nameUr !== undefined ? { nameUr: request.nameUr } : {}),
        ...(request.fatherId !== undefined ? { fatherId: request.fatherId } : {}),
        ...(request.email !== undefined ? { email: request.email } : {}),
        photo: request.photo !== undefined ? request.photo : existingMember.photo,
        bio: request.bio !== undefined ? request.bio : existingMember.bio,
        contact: request.contact !== undefined ? request.contact : existingMember.contact,
        profession: request.profession !== undefined ? request.profession : existingMember.profession,
        publications: request.publications !== undefined ? request.publications : existingMember.publications
      };
      const next = {
        ...current,
        members: current.members.map((member) => (member.id === existingMember.id ? updatedMember : member)),
        memberUpdateRequests: current.memberUpdateRequests.map((item) => (item.id === id ? { ...item, status: "approved" as const } : item))
      };
      return pushActivityLog(next, { type: "member", action: "updated", label: `${updatedMember.name} (${updatedMember.uniqueId})`, actorEmail, memberBefore: existingMember, memberAfter: updatedMember });
    });
    if (supabaseConfigured) void notifyMemberUpdateDecision({ memberId: request.memberId, requestId: request.id, status: "approved" }).catch((error) => console.warn("The profile update was approved, but its member notification could not be delivered.", error));
  }

  function rejectMemberUpdateRequest(id: number) {
    if (!canReviewProfileUpdates) return;
    const request = state.memberUpdateRequests.find((item) => item.id === id);
    if (!request) return;
    updateState((current) => ({
      ...current,
      memberUpdateRequests: current.memberUpdateRequests.map((item) => (item.id === id ? { ...item, status: "rejected" } : item))
    }));
    if (supabaseConfigured) void notifyMemberUpdateDecision({ memberId: request.memberId, requestId: request.id, status: "rejected" }).catch((error) => console.warn("The profile update was rejected, but its member notification could not be delivered.", error));
  }

  function deleteMemberUpdateRequest(id: number) {
    if (!canReviewProfileUpdates) return;
    updateState((current) => ({ ...current, memberUpdateRequests: current.memberUpdateRequests.filter((item) => item.id !== id) }));
  }

  // Editors need the "Post an announcement" permission granted in the Users admin section.
  function openAnnouncementEditor() {
    if (!canAddAnnouncement) return;
    setAnnouncementNotice("");
    setAnnouncementDraft({ message: "", authorName: "", expiresAt: "" });
  }

  function closeAnnouncementEditor() {
    setAnnouncementDraft(null);
  }

  async function submitAnnouncement() {
    if (!canAddAnnouncement || !announcementDraft || !announcementDraft.message.trim() || announcementBusy) return;
    const messageText = announcementDraft.message.trim();
    setAnnouncementBusy(true);
    try {
      let publishedState: AppState | null = null;
      updateState((current) => {
        const announcement: Announcement = {
          id: nextId(current.announcements),
          message: messageText,
          authorName: announcementDraft.authorName.trim() || null,
          fromAdmin: isAdmin,
          expiresAt: announcementDraft.expiresAt || null,
          createdAt: new Date().toISOString()
        };
        const next = { ...current, announcements: [announcement, ...current.announcements].slice(0, 200) };
        publishedState = next;
        return next;
      });
      // Push immediately rather than waiting for the normal debounced autosave, so the
      // announcement reaches everyone else's browser right away instead of after ~600ms.
      if (supabaseConfigured && publishedState && !(await persistToSupabase(publishedState))) {
        setAnnouncementNotice(t(language, "saveFailed"));
        return;
      }
      closeAnnouncementEditor();
      // The announcement is already saved at this point, so a failure here (e.g. the
      // send-announcement function isn't deployed yet) doesn't undo the post, it just means
      // nobody's phone buzzed, they'd still see it if they open Notifications.
      if (supabaseConfigured) {
        try {
          await sendAnnouncementNotification(messageText);
          setAnnouncementNotice(t(language, "announcementNotificationSent"));
        } catch (error) {
          setAnnouncementNotice(`${t(language, "announcementNotificationFailed")} ${error instanceof Error ? error.message : ""}`);
        }
      }
    } finally {
      setAnnouncementBusy(false);
    }
  }

  function deleteAnnouncement(id: number) {
    if (!isAdmin) return;
    updateState((current) => ({ ...current, announcements: current.announcements.filter((announcement) => announcement.id !== id) }));
  }

  // Admins and editors with the live-stream permission can publish. The Edge Function also
  // checks this permission before sending a push to every app install.
  async function publishLive(url: string, kind: "youtube" | "upload", title: string) {
    setLiveBusy(true);
    setLiveNotice("");
    try {
      const previousStream = stateRef.current.liveStream;
      let publishedState: AppState | null = null;
      updateState((current) => {
        const next = { ...current, liveStream: { url, kind, title: title || null, updatedAt: new Date().toISOString() } };
        publishedState = next;
        return next;
      });
      if (supabaseConfigured && publishedState) {
        const saved = await persistToSupabase(publishedState);
        if (!saved) {
          setLiveNotice(t(language, "saveFailed"));
          return;
        }
        if (saved && previousStream?.kind === "upload" && previousStream.url && previousStream.url !== url) {
          try { await deleteUploadedMedia(previousStream.url); }
          catch (error) { console.warn("Sajra could not permanently delete the replaced live video.", error); }
        }
      }
      if (supabaseConfigured) {
        try {
          await sendLiveNotification(title || null);
          setLiveNotice(t(language, "liveNotificationSent"));
        } catch (error) {
          setLiveNotice(`${t(language, "liveNotificationFailed")} ${error instanceof Error ? error.message : ""}`);
        }
      } else {
        setLiveNotice(t(language, "liveLinkSaved"));
      }
    } finally {
      setLiveBusy(false);
    }
  }

  async function publishLiveStream() {
    if (!canAddLiveStreaming || liveBusy) return;
    const url = liveUrlInput.trim();
    const title = liveTitleInput.trim();
    if (!getYouTubeEmbedUrl(url)) {
      setLiveNotice(t(language, "liveInvalidUrl"));
      return;
    }
    await publishLive(url, "youtube", title);
  }

  async function uploadLiveVideoFile(file?: File) {
    if (!canAddLiveStreaming || !file || liveBusy) return;
    if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
      setLiveNotice(t(language, "liveVideoTooLarge"));
      return;
    }
    setLiveBusy(true);
    setLiveNotice("");
    try {
      const url = await uploadLiveVideo(file);
      await publishLive(url, "upload", liveTitleInput.trim());
    } catch (error) {
      setLiveBusy(false);
      setLiveNotice(`${t(language, "liveVideoUploadFailed")} ${error instanceof Error ? error.message : ""}`);
    }
  }

  function clearLiveStream() {
    if (!canAddLiveStreaming) return;
    updateState((current) => ({ ...current, liveStream: { url: null, title: null, updatedAt: new Date().toISOString() } }));
    setLiveUrlInput("");
    setLiveTitleInput("");
    setLiveNotice("");
  }

  // Anyone (no login needed) can leave a message on a member's profile, like Suggestions; only
  // an admin can remove one.
  async function submitGuestbookComment(memberId: number) {
    const message = guestbookMessage.trim();
    if (!message || guestbookBusy) return;
    const authorName = guestbookAuthorName.trim() || null;
    setGuestbookBusy(true);
    setGuestbookError("");
    try {
      if (supabaseConfigured) {
        const comment = await submitPublicSajraAction("guestbook", { memberId, message, authorName });
        setState((current) => ({ ...current, profileComments: [comment as unknown as AppState["profileComments"][number], ...current.profileComments].slice(0, 2000) }));
      } else {
        updateState((current) => ({ ...current, profileComments: [{ id: nextId(current.profileComments), memberId, message, authorName, createdAt: new Date().toISOString() }, ...current.profileComments].slice(0, 2000) }));
      }
      if (supabaseConfigured) void sendAdminAlertNotification("guestbook", message, authorName);
      setGuestbookMessage("");
      setGuestbookAuthorName("");
    } catch (error) {
      setGuestbookError(error instanceof Error ? error.message : t(language, "submitActionFailed"));
    } finally {
      setGuestbookBusy(false);
    }
  }

  function deleteGuestbookComment(id: number) {
    if (!isAdmin) return;
    updateState((current) => ({ ...current, profileComments: current.profileComments.filter((comment) => comment.id !== id) }));
  }

  function printPage() {
    if (Capacitor.isNativePlatform()) { void appPrint.print().catch(() => {}); return; }
    window.print();
  }

  async function shareMember(member: Member) {
    setShareNotice("");
    const url = publicPageUrl(`/member/${member.id}`);
    const title = displayName(member, language);
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ title, url });
      } else if (navigator.share) {
        await navigator.share({ title, url });
      } else {
        await navigator.clipboard.writeText(url);
        setShareNotice(t(language, "profileLinkCopied"));
      }
    } catch {
      // User cancelled the native share sheet - not an error worth showing.
    }
  }

  async function openQrCode(member: Member) {
    const url = publicPageUrl(`/member/${member.id}`);
    try {
      const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 2, color: { dark: "#2e5185", light: "#ffffff" } });
      setQrCodeDataUrl(dataUrl);
      setQrCodeMember(member);
    } catch {
      // Generation failed (shouldn't happen offline) - just don't open the modal.
    }
  }

  function closeQrCode() {
    setQrCodeMember(null);
    setQrCodeDataUrl("");
  }

  // "My Family" is a pure per-device preference (not tied to login or synced) - whoever is
  // using this phone/browser picks their own profile once, then gets a one-tap shortcut back to
  // their immediate family instead of searching the whole tree every time.
  function setAsMyFamily(memberId: number) {
    localStorage.setItem(MY_MEMBER_ID_KEY, String(memberId));
    setMyMemberId(memberId);
  }

  function clearMyFamily() {
    localStorage.removeItem(MY_MEMBER_ID_KEY);
    setMyMemberId(null);
  }

  function goToMyFamily() {
    if (myMemberId && state.members.some((member) => member.id === myMemberId)) {
      navigate({ page: "member", memberId: myMemberId });
      return;
    }
    setMyFamilyHint(t(language, "myFamilyNotSetHint"));
    navigate({ page: "home" });
    window.setTimeout(() => setMyFamilyHint(""), 5000);
  }

  function openLightbox(image: GalleryImage) {
    setLightboxImage(image);
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  }

  function closeLightbox() {
    setLightboxImage(null);
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  }

  function zoomInLightbox() {
    setZoomLevel((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100));
  }

  function zoomOutLightbox() {
    setZoomLevel((z) => {
      const next = Math.max(0.5, Math.round((z - 0.25) * 100) / 100);
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
      return next;
    });
  }

  function goToAdjacentImage(direction: 1 | -1) {
    if (!lightboxImage) return;
    const list = state.gallery;
    const index = list.findIndex((image) => image.id === lightboxImage.id);
    if (index === -1) return;
    const nextIndex = (index + direction + list.length) % list.length;
    setLightboxImage(list[nextIndex]);
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  }

  function lightboxTouchDistance(touches: ReactTouchEvent["touches"]) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  }

  function handleLightboxTouchStart(e: ReactTouchEvent) {
    if (e.touches.length === 2) {
      lightboxTouchRef.current = {
        mode: "pinch", startDistance: lightboxTouchDistance(e.touches), startZoom: zoomLevel,
        startX: 0, startY: 0, startPanX: panOffset.x, startPanY: panOffset.y
      };
    } else if (e.touches.length === 1 && zoomLevel > 1) {
      lightboxTouchRef.current = {
        mode: "pan", startDistance: 0, startZoom: zoomLevel,
        startX: e.touches[0].clientX, startY: e.touches[0].clientY, startPanX: panOffset.x, startPanY: panOffset.y
      };
    } else if (e.touches.length === 1) {
      lightboxTouchRef.current = {
        mode: "swipe", startDistance: 0, startZoom: zoomLevel,
        startX: e.touches[0].clientX, startY: 0, startPanX: 0, startPanY: 0
      };
    } else {
      lightboxTouchRef.current = null;
    }
  }

  function handleLightboxTouchMove(e: ReactTouchEvent) {
    const touch = lightboxTouchRef.current;
    if (!touch) return;
    if (touch.mode === "pinch" && e.touches.length === 2) {
      e.preventDefault();
      const scale = lightboxTouchDistance(e.touches) / touch.startDistance;
      const nextZoom = Math.min(4, Math.max(0.5, Math.round(touch.startZoom * scale * 100) / 100));
      setZoomLevel(nextZoom);
      if (nextZoom <= 1) setPanOffset({ x: 0, y: 0 });
    } else if (touch.mode === "pan" && e.touches.length === 1) {
      e.preventDefault();
      setPanOffset({
        x: touch.startPanX + (e.touches[0].clientX - touch.startX),
        y: touch.startPanY + (e.touches[0].clientY - touch.startY)
      });
    }
  }

  function handleLightboxTouchEnd(e: ReactTouchEvent) {
    const touch = lightboxTouchRef.current;
    lightboxTouchRef.current = null;
    if (!touch || touch.mode !== "swipe") return;
    const dx = e.changedTouches[0].clientX - touch.startX;
    if (Math.abs(dx) > 60) goToAdjacentImage(dx < 0 ? 1 : -1);
  }

  async function saveMember() {
    if (!memberDraft || !canSaveMember) return;
    const id = memberDraft.id ?? nextId(state.members);
    const existingMember = state.members.find((member) => member.id === id);

    // Same names recur a lot in this family (see the unique-id feature), so this only warns
    // instead of blocking, but a genuine duplicate entry is a mistake worth catching early.
    if (!memberDraft.id) {
      const duplicate = state.members.find((member) => member.name.trim().toLowerCase() === memberDraft.name.trim().toLowerCase());
      if (duplicate) {
        const label = `${duplicate.name}${duplicate.uniqueId ? ` (${duplicate.uniqueId})` : ""}`;
        if (!window.confirm(`${t(language, "duplicateNameConfirmPrefix")} "${label}" ${t(language, "duplicateNameConfirmSuffix")}`)) return;
      }
    }

    const spouseIds = [...new Set(memberDraft.spouseIds.filter((value) => value !== id))];

    // The age box is a convenience for an unknown exact birth date: keep the original date if the
    // displayed age wasn't touched, otherwise derive an approximate one (Jan 1 of the birth year)
    // so the rest of the app (which reads dob) keeps working without needing a separate field.
    const typedAge = memberDraft.age.trim() ? Number(memberDraft.age.trim()) : null;
    const currentAgeFromDob = existingMember ? calculateAge(existingMember.dob, existingMember.dod) : null;
    const dob =
      typedAge === null
        ? null
        : existingMember && currentAgeFromDob === typedAge
        ? existingMember.dob ?? null
        : `${new Date().getFullYear() - typedAge}-01-01`;

    // Sajra records sons as individual member profiles but, per the family's own convention,
    // daughters only as a count on their parent's profile - never by name.
    const typedDaughters = memberDraft.daughtersCount.trim() ? Number(memberDraft.daughtersCount.trim()) : null;
    const daughtersCount = typedDaughters !== null && Number.isFinite(typedDaughters) ? Math.max(0, Math.round(typedDaughters)) : null;

    const updated: Member = {
      id,
      uniqueId: existingMember?.uniqueId || nextUniqueId(state.members),
      name: memberDraft.name.trim(),
      nameUr: memberDraft.nameUr.trim() || null,
      gender: memberDraft.gender,
      dob,
      dod: memberDraft.dod || null,
      birthplace: memberDraft.birthplace.trim() || null,
      daughtersCount,
      profession: normalizeProfession(memberDraft.professionChoice === PROFESSION_OTHER ? memberDraft.professionOther : memberDraft.professionChoice),
      showInHeroSlider: canAddToSlider ? memberDraft.showInHeroSlider : Boolean(existingMember?.showInHeroSlider),
      photo: memberDraft.photo.trim() || null,
      bio: memberDraft.bio.trim() || null,
      contact: memberDraft.contact.trim() || null,
      email: existingMember?.email ?? null,
      publications: memberDraft.publications.filter((item) => item.title.trim()).map((item) => ({ ...item, title: item.title.trim().slice(0, 180), publisher: item.publisher?.trim().slice(0, 120) || null, year: item.year?.trim().slice(0, 12) || null, url: item.url?.trim().slice(0, 500) || null })),
      fatherId: memberDraft.fatherId ? Number(memberDraft.fatherId) : null,
      motherId: memberDraft.motherId ? Number(memberDraft.motherId) : null,
      spouseIds,
      createdAt: existingMember?.createdAt || new Date().toISOString()
    };
    const actorEmail = supabaseSession?.user.email ?? null;

    updateState((current) => {
      const exists = current.members.some((member) => member.id === id);
      let membersNext = exists
        ? current.members.map((member) => (member.id === id ? updated : member))
        : [...current.members, updated];

      membersNext = membersNext.map((member) => {
        if (member.id === id) return updated;
        const hadCurrent = member.spouseIds.includes(id);
        const shouldHave = spouseIds.includes(member.id);
        const nextSpouses = member.spouseIds.filter((sid) => sid !== id);
        if (shouldHave && !nextSpouses.includes(id)) nextSpouses.push(id);
        if (!shouldHave && hadCurrent) {
          return { ...member, spouseIds: nextSpouses };
        }
        if (shouldHave || hadCurrent) {
          return { ...member, spouseIds: [...new Set(nextSpouses)] };
        }
        return member;
      });

      return pushActivityLog(
        { ...current, members: membersNext },
        { type: "member", action: exists ? "updated" : "added", label: `${updated.name} (${updated.uniqueId})`, actorEmail, memberBefore: existingMember ?? null, memberAfter: updated, memberRelatedBefore: current.members.filter((member) => member.id !== id && (member.spouseIds.includes(id) || spouseIds.includes(member.id))) }
      );
    });

    closeEditors();
  }

  function deleteMember(id: number) {
    if (!isAdmin) return;
    if (!window.confirm(t(language, "confirmDeleteMember"))) return;
    const target = state.members.find((member) => member.id === id);
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const next = {
        ...current,
        members: current.members
          .filter((member) => member.id !== id)
          .map((member) => ({
            ...member,
            fatherId: member.fatherId === id ? null : member.fatherId,
            motherId: member.motherId === id ? null : member.motherId,
            spouseIds: member.spouseIds.filter((sid) => sid !== id)
          }))
      };
      if (!target) return next;
      return pushActivityLog(next, {
        type: "member",
        action: "deleted",
        label: `${target.name}${target.uniqueId ? ` (${target.uniqueId})` : ""}`,
        actorEmail,
        memberBefore: target,
        memberRelatedBefore: current.members.filter((member) => member.id !== id && (member.fatherId === id || member.motherId === id || member.spouseIds.includes(id)))
      });
    });
  }

  async function saveUser() {
    if (!userDraft || !isAdmin || userBusy) return;
    const email = userDraft.email.trim();
    const password = userDraft.password;
    const username = userDraft.username.trim() || email.split("@")[0];
    if (!username) return;

    const id = userDraft.id ?? nextId(state.users);
    const existing = state.users.find((user) => user.id === id);
    // A login account is needed when this entry gets an email it did not have (or a different one).
    const needsNewLogin = Boolean(email) && (!existing?.email || existing.email.toLowerCase() !== email.toLowerCase());

    setUserError("");
    if (needsNewLogin && !password) {
      setUserError(t(language, "userLoginRequired"));
      return;
    }
    if (!email && password) {
      setUserError(t(language, "userEmailNeededForPassword"));
      return;
    }
    if (password && password.length < 6) {
      setUserError(t(language, "passwordTooShort"));
      return;
    }

    if (email && (needsNewLogin || password || existing?.role !== userDraft.role)) {
      const request = { email, password: password || undefined, role: userDraft.role, name: userDraft.name.trim() || undefined };
      setUserBusy(true);
      try {
        try {
          await manageAuthUser({ action: needsNewLogin ? "create" : "update", ...request });
        } catch (error) {
          // The entry already had an email, but no login account was ever created for it.
          if (!needsNewLogin && password && error instanceof Error && error.message.startsWith("No login account")) {
            await manageAuthUser({ action: "create", ...request });
          } else {
            throw error;
          }
        }
      } catch (error) {
        setUserError(error instanceof Error ? error.message : String(error));
        return;
      } finally {
        setUserBusy(false);
      }
    }

    const updated: User = {
      id,
      username,
      name: userDraft.name.trim() || null,
      email: email || null,
      role: userDraft.role,
      permissions: userDraft.role === "editor"
        ? existing?.role === "editor" || existing?.role === "contributor"
          ? existing.role === "contributor"
            ? { addMember: true, editMember: true, reviewProfileUpdates: true, addGallery: true, addAnnouncement: true, ...existing.permissions }
            : existing.permissions
          : { addToSlider: false, addAnnouncement: false, addLiveStreaming: false, addGallery: false, addMember: false, editMember: false, reviewProfileUpdates: false }
        : undefined,
      createdAt: existing?.createdAt || new Date().toISOString()
    };
    const actorEmail = supabaseSession?.user.email ?? null;

    updateState((current) => {
      const exists = current.users.some((user) => user.id === id);
      const next = {
        ...current,
        users: exists
          ? current.users.map((user) => (user.id === id ? updated : user))
          : [...current.users, updated]
      };
      return pushActivityLog(next, { type: "user", action: exists ? "updated" : "added", label: updated.username, actorEmail });
    });
    closeEditors();
  }

  function setEditorPermission(userId: number, permission: keyof NonNullable<User["permissions"]>, enabled: boolean) {
    if (!isAdmin) return;
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const target = current.users.find((user) => user.id === userId && (user.role === "editor" || user.role === "contributor"));
      if (!target) return current;
      const permissions = { ...target.permissions, [permission]: enabled };
      const next = {
        ...current,
        users: current.users.map((user) => user.id === userId ? { ...user, permissions } : user)
      };
      return pushActivityLog(next, { type: "user", action: "updated", label: `${target.username} permissions`, actorEmail });
    });
  }

  async function deleteUser(id: number) {
    if (!isAdmin) return;
    if (!window.confirm(t(language, "confirmDeleteUser"))) return;
    const target = state.users.find((user) => user.id === id);
    if (target?.email) {
      try {
        await manageAuthUser({ action: "delete", email: target.email });
      } catch (error) {
        window.alert(error instanceof Error ? error.message : String(error));
        return;
      }
    }
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const next = { ...current, users: current.users.filter((user) => user.id !== id) };
      if (!target) return next;
      return pushActivityLog(next, { type: "user", action: "deleted", label: target.username, actorEmail });
    });
  }

  async function handleMemberPhoto(file?: File) {
    if (!file || !memberDraft) return;
    const src = await readFileAsCompressedDataUrl(file);
    setMemberDraft((current) => current ? { ...current, photo: src } : current);
  }

  async function handleUpdateRequestPhoto(file?: File) {
    if (!file || !updateRequestDraft) return;
    const src = await readFileAsCompressedDataUrl(file);
    setUpdateRequestDraft((current) => current ? { ...current, photo: src } : current);
  }

  async function handleGalleryFile(file?: File) {
    if (!file || !galleryDraft) return;
    const src = await readFileAsCompressedDataUrl(file, 1400, 0.85);
    setGalleryDraft((current) => current ? { ...current, src } : current);
  }

  function saveGallery() {
    if (!galleryDraft || !galleryDraft.src.trim()) return;
    const id = galleryDraft.id ?? nextId(state.gallery);
    const item: GalleryImage = {
      id,
      src: galleryDraft.src.trim(),
      caption: galleryDraft.caption.trim() || null,
      album: galleryDraft.album.trim() || null,
      uploadedAt: state.gallery.find((image) => image.id === id)?.uploadedAt || new Date().toISOString()
    };
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const exists = current.gallery.some((image) => image.id === id);
      const next = {
        ...current,
        gallery: exists
          ? current.gallery.map((image) => (image.id === id ? item : image))
          : [item, ...current.gallery]
      };
      return pushActivityLog(next, {
        type: "gallery",
        action: exists ? "updated" : "added",
        label: item.caption || t(language, "untitledPhoto"),
        actorEmail
      });
    });
    closeEditors();
  }

  function deleteGalleryItem(id: number) {
    if (!isAdmin) return;
    if (!window.confirm(t(language, "confirmDeleteGallery"))) return;
    const target = state.gallery.find((image) => image.id === id);
    const actorEmail = supabaseSession?.user.email ?? null;
    updateState((current) => {
      const next = { ...current, gallery: current.gallery.filter((item) => item.id !== id) };
      if (!target) return next;
      return pushActivityLog(next, {
        type: "gallery",
        action: "deleted",
        label: target.caption || t(language, "untitledPhoto"),
        actorEmail
      });
    });
  }

  function restoreMemberVersion(entry: AppState["activityLog"][number]) {
    if (!isAdmin || !entry.memberBefore) return;
    if (!window.confirm(`Restore ${entry.memberBefore.name} to the saved version from ${formatDate(entry.createdAt, language)}?`)) return;
    updateState((current) => {
      const restoredIds = new Set([entry.memberBefore!.id, ...(entry.memberRelatedBefore ?? []).map((member) => member.id)]);
      const members = current.members.filter((member) => !restoredIds.has(member.id));
      members.push(entry.memberBefore!, ...(entry.memberRelatedBefore ?? []));
      return pushActivityLog({ ...current, members }, { type: "member", action: "updated", label: `Restored ${entry.memberBefore!.name}`, actorEmail: supabaseSession?.user.email ?? null, memberBefore: current.members.find((member) => member.id === entry.memberBefore!.id) ?? null, memberAfter: entry.memberBefore! });
    });
  }

  function exportState() {
    const blob = new Blob([exportJson(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sajra-backup.json";
    a.click();
    URL.revokeObjectURL(url);

    const now = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP_KEY, now);
    } catch {
      // Best-effort only; the reminder just won't persist across sessions if storage is blocked.
    }
    setLastBackupAt(now);
  }

  function exportMembersCsv() {
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const byId = new Map(state.members.map((member) => [member.id, member]));
    const headers = ["row_id", "name", "name_ur", "gender", "dob", "dod", "birthplace", "profession", "daughters_count", "bio", "father_row_id", "father_unique_id", "mother_row_id", "mother_unique_id", "spouse_row_ids", "spouse_unique_ids"];
    const rows = state.members.map((member) => {
      const father = member.fatherId ? byId.get(member.fatherId) : undefined;
      const mother = member.motherId ? byId.get(member.motherId) : undefined;
      const spouses = (member.spouseIds ?? []).map((id) => byId.get(id)).filter((candidate): candidate is Member => Boolean(candidate));
      return [member.id, member.name, member.nameUr, member.gender, member.dob, member.dod, member.birthplace, member.profession, member.daughtersCount, member.bio, father?.id, father?.uniqueId, mother?.id, mother?.uniqueId, spouses.map((spouse) => spouse.id).join("|"), spouses.map((spouse) => spouse.uniqueId).filter(Boolean).join("|")];
    });
    const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "sajra-family-members.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function triggerImport() {
    importInputRef.current?.click();
  }

  async function handleImportFile(file?: File) {
    if (!file) return;
    try {
      const text = await file.text();
      const next = importJson(text);
      updateState(() => next);
      setImportError("");
    } catch {
      setImportError(t(language, "invalidBackupFile"));
    }
  }

  function triggerBulkImport() {
    setBulkImportResult(null);
    bulkImportInputRef.current?.click();
  }

  function downloadMembersCsvTemplate() {
    const blob = new Blob([membersCsvTemplate()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sajra-members-import-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkImportFile(file?: File) {
    if (!file || !canAddMember) return;
    setBulkImportBusy(true);
    try {
      const text = await file.text();
      const rows = parseMembersCsv(text);
      const actorEmail = supabaseSession?.user.email ?? null;
      // Resolved from current.members inside the updater (not the outer state.members closure),
      // so a concurrent edit/sync landing while this file was being read isn't clobbered.
      let result: { addedCount: number; errors: string[] } | null = null;
      updateState((current) => {
        const built = buildMembersFromImportRows(rows, current.members);
        result = { addedCount: built.addedCount, errors: built.errors };
        if (!built.addedCount) return current;
        return pushActivityLog(
          { ...current, members: built.members },
          { type: "member", action: "added", label: `${t(language, "bulkImportActivityLabel")} (${built.addedCount})`, actorEmail }
        );
      });
      if (result) setBulkImportResult(result);
    } catch {
      setBulkImportResult({ addedCount: 0, errors: [t(language, "invalidBackupFile")] });
    } finally {
      setBulkImportBusy(false);
      if (bulkImportInputRef.current) bulkImportInputRef.current.value = "";
    }
  }

  function resetToEmpty() {
    if (!window.confirm(t(language, "confirmResetArchive"))) return;
    const defaults = createEmptyState();
    setState(defaults);
    saveState(defaults);
  }

  const memberSearchResults = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    const newestFirst = [...state.members].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    const matches = q ? newestFirst.filter((member) =>
      [member.name, member.nameUr, member.birthplace].some((value) => value?.toLowerCase().includes(q))
    ) : newestFirst;
    return matches.slice(0, 12);
  }, [memberQuery, state.members]);

  const professionGroups = useMemo(() => groupByProfession(state.members, language), [state.members, language]);
  const activeProfessionGroup = professionGroups.find((group) => group.id === selectedProfession);

  // New members need a father already in the tree; editing an existing (e.g. root) member doesn't.
  const canSaveMember = Boolean(memberDraft?.name.trim()) && (Boolean(memberDraft?.id) || Boolean(memberDraft?.fatherId));

  const stats = useMemo(() => ({
    members: state.members.length,
    roots: roots.length,
    gallery: state.gallery.length,
    users: state.users.length,
    visitors: state.visitorCount ?? 0
  }), [roots.length, state.gallery.length, state.members.length, state.users.length, state.visitorCount]);

  const familyInsights = useMemo(() => {
    const living = state.members.filter((member) => !member.dod);
    const oldestLiving = living.reduce<Member | null>((oldest, member) => {
      const age = calculateAge(member.dob, member.dod);
      if (age === null) return oldest;
      const oldestAge = oldest ? calculateAge(oldest.dob, oldest.dod) : null;
      return oldestAge === null || age > oldestAge ? member : oldest;
    }, null);
    return {
      generations: treeDepth(buildTree(state.members)),
      male: state.members.filter((member) => member.gender === "male").length,
      female: state.members.filter((member) => member.gender === "female").length,
      oldestLiving
    };
  }, [state.members]);

  const activeAnnouncements = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return state.announcements.filter((announcement) => !announcement.expiresAt || announcement.expiresAt >= today);
  }, [state.announcements]);
  const pendingProfileUpdateCount = (canReviewProfileUpdates ? state.memberUpdateRequests.filter((request) => request.status === "pending").length : 0)
    + (canReviewMemberGallery ? pendingMemberPhotoCount : 0);
  const pendingDonationCount = canManageDonations ? pendingDonations.length : 0;
  const hasPersistentNotificationReads = (isLoggedIn || isMemberLoggedIn) && notificationReadsLoaded;
  const readNotificationKeySet = useMemo(() => new Set(notificationReadKeys), [notificationReadKeys]);
  const isAnnouncementRead = (id: number) => hasPersistentNotificationReads
    ? readNotificationKeySet.has(`announcement:${id}`)
    : seenAnnouncementIds.includes(id);
  const isFamilyEventRead = (key: string) => hasPersistentNotificationReads
    ? readNotificationKeySet.has(`event:${key}`)
    : seenFamilyEventIds.includes(key);
  const unseenAnnouncementCount = activeAnnouncements.filter((announcement) => !isAnnouncementRead(announcement.id)).length;
  // Clearing a stream also updates its timestamp, but that must not look like a
  // new visitor notification. Only an active stream can produce a live badge.
  const hasActiveLiveStream = Boolean(state.liveStream?.url?.trim());
  const unseenLiveStreamCount = hasActiveLiveStream && state.liveStream?.updatedAt && state.liveStream.updatedAt !== seenLiveStreamUpdatedAt ? 1 : 0;
  const unseenGuestbookCommentCount = state.profileComments.filter((comment) => !seenGuestbookCommentIds.includes(comment.id)).length;
  const unseenFamilyEvents = familyCalendarEvents.filter((event) =>
    event.date.toDateString() === new Date().toDateString() && !isFamilyEventRead(`${event.id}-${event.date.getFullYear()}`)
  );
  const unseenDonationCauseCount = state.donationSettings.activeCauses.filter((cause) => !seenDonationCauseKeys.includes(cause)).length;
  const unseenAdminSuggestionCount = state.suggestions.filter((suggestion) => suggestion.status === "pending" && !seenAdminSuggestionIds.includes(suggestion.id)).length;
  const pendingSuggestionCount = state.suggestions.filter((suggestion) => suggestion.status === "pending").length;
  const unseenChatbotFeedbackCount = state.suggestions.filter((suggestion) =>
    (suggestion.message.startsWith("Chatbot feedback (helpful): ") || suggestion.message.startsWith("Chatbot feedback (not helpful): ")) &&
    !seenChatbotFeedbackIds.includes(suggestion.id)
  ).length;
  // The Alerts-page badge must only count entries the Alerts page can actually show
  // and mark read. Admin review queues keep their own badges in their admin sections.
  const notificationBadgeCount = unseenAnnouncementCount + unseenFamilyEvents.length + memberResolutionAlerts.filter((alert) => !alert.readAt).length;
  const notificationBellBadgeCount = isLoggedIn
    ? unseenAdminSuggestionCount + unseenChatbotFeedbackCount + unseenGuestbookCommentCount + openDuaRequests.length + pendingDonationCount + pendingProfileUpdateCount
    : unseenAnnouncementCount + unseenLiveStreamCount + unseenFamilyEvents.length + unseenDonationCauseCount + memberResolutionAlerts.filter((alert) => !alert.readAt).length + (Capacitor.isNativePlatform() && appUpdateAvailable ? 1 : 0);
  const adminNavMenuItems: { key: AdminSection; label: string; badge?: number }[] = isLoggedIn ? [
    { key: "overview", label: t(language, "adminNavOverview") },
    ...(isAdmin ? [{ key: "familyMeetings" as const, label: language === "ur" ? "خاندانی ویڈیو میٹنگ" : "Family video meeting" }] : []),
    { key: "members", label: t(language, "membersLabel") },
    ...(isAdmin ? [{ key: "users" as const, label: t(language, "usersLabel") }] : []),
    { key: "gallery", label: t(language, "adminNavGallery") },
    { key: "suggestions", label: t(language, "adminNavSuggestions"), badge: pendingSuggestionCount },
    ...(canReviewProfileUpdates || canReviewMemberGallery ? [{ key: "profileUpdates" as const, label: t(language, "adminNavProfileUpdates"), badge: pendingProfileUpdateCount }] : []),
    ...(canManageDonations ? [{ key: "donations" as const, label: t(language, "adminNavDonations"), badge: pendingDonationCount }] : []),
    ...(isAdmin ? [{ key: "logs" as const, label: t(language, "adminNavLogs") }] : []),
    { key: "quality", label: t(language, "adminNavQuality") },
    ...(isAdmin ? [{ key: "backup" as const, label: t(language, "backupCardTitle") }] : []),
    ...(canManageAnalytics ? [{ key: "analytics" as const, label: t(language, "adminNavAnalytics") }] : [])
  ] : [];

  const nativeHomeQuickLinks: { key: string; label: string; badge?: number; onClick: () => void }[] = [
    ...(isLoggedIn ? adminNavMenuItems.map((item) => ({
      key: `admin-${item.key}`,
      label: item.key === "overview" ? t(language, "navDashboardLabel") : item.key === "members" ? t(language, "addMemberButton") : item.key === "users" ? t(language, "addUserButton") : item.key === "gallery" ? t(language, "addGalleryPhotoButton") : item.key === "donations" ? "Add Donations" : item.label,
      badge: item.badge,
      onClick: () => { navigate({ page: "admin" }); setAdminSection(item.key); setPasswordChangeError(""); setPasswordChangeSuccess(false); }
    })) : []),
    ...(!isLoggedIn ? [{ key: "dua", label: t(language, "postDuaButton"), onClick: () => navigate({ page: "dua" }) }] : []),
    { key: "home", label: NAV_LABELS[language].home, onClick: () => navigate({ page: "home" }) },
    { key: "open-tree", label: t(language, "openFamilyTreeButton"), onClick: () => navigate({ page: "tree" }) },
    { key: "roots", label: NAV_LABELS[language].roots, onClick: () => navigate({ page: "roots" }) },
    ...(!isLoggedIn ? [{ key: "gallery", label: NAV_LABELS[language].gallery, onClick: () => navigate({ page: "gallery" }) }] : []),
    { key: "quiz", label: t(language, canManageFamilyFeatures ? "homeAddInamiMuqablaLabel" : "homeInamiMuqablaLabel"), onClick: () => navigate({ page: "quiz" }) },
    { key: "sajraDaily", label: t(language, "homeDailyChallengeLabel"), onClick: () => navigate({ page: "sajraDaily" }) },
    ...(canManageFamilyFeatures ? [{ key: "ads", label: language === "ur" ? "کاروباری اشتہارات" : "Add business", onClick: () => navigate({ page: "ads" }) }] : []),
    { key: "committee", label: t(language, isLoggedIn ? "homeAddCommitteeLabel" : "homeFamilyCommitteeLabel"), onClick: () => navigate({ page: "committees" }) },
    { key: "notifications", label: isLoggedIn ? t(language, "postAnnouncementButton") : t(language, "navNotificationsLabel"), badge: notificationBadgeCount, onClick: () => navigate({ page: "notifications" }) },
    ...(!isLoggedIn && state.donationSettings.activeCauses.length ? [{ key: "donations", label: t(language, "navDonationsLabel"), onClick: () => navigate({ page: "donations" }) }] : []),
    { key: "live", label: isLoggedIn && canAddLiveStreaming ? t(language, "addLiveStreamingLabel") : t(language, "navLiveLabel"), badge: unseenLiveStreamCount, onClick: () => navigate({ page: "live" }) },
    ...(isMemberLoggedIn ? [{ key: "call", label: language === "ur" ? "خاندانی ویڈیو کال" : "Family video call", onClick: () => navigate({ page: "call" }) }] : []),
    { key: "guide", label: NAV_LABELS[language].guide, onClick: () => navigate({ page: "guide" }) },
    { key: "about", label: NAV_LABELS[language].about, onClick: () => navigate({ page: "about" }) },
    ...(isLoggedIn || Capacitor.isNativePlatform() || isMemberLoggedIn ? [{ key: "settings", label: t(language, "navSettingsLabel"), badge: Capacitor.isNativePlatform() && appUpdateAvailable ? 1 : 0, onClick: () => navigate({ page: "settings" }) }] : []),
    { key: "calendar", label: language === "ur" ? "ہجری کیلنڈر" : "Hijri calendar", onClick: () => { setHijriCalendarDate(new Date()); setHijriCalendarOpen(true); } },
    { key: "language", label: language === "ur" ? "English" : "اردو", onClick: () => setState((current) => ({ ...current, language: current.language === "ur" ? "en" : "ur" })) },
    { key: "theme", label: state.theme === "dark" ? (language === "ur" ? "لائٹ موڈ" : "Light mode") : (language === "ur" ? "ڈارک موڈ" : "Dark mode"), onClick: () => setState((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" })) },
    { key: "auth", label: isHeaderLoggedIn ? t(language, "logoutButton") : t(language, "navLoginLabel"), onClick: () => isHeaderLoggedIn ? logout() : navigate({ page: "admin" }) }
  ];
  if (isLoggedIn && Capacitor.isNativePlatform()) {
    const adminHomeOrder = ["admin-overview", "admin-members", "admin-users", "admin-gallery", "admin-suggestions", "admin-profileUpdates", "admin-quality", "admin-logs", "admin-donations", "quiz", "sajraDaily", "ads", "committee", "live", "open-tree", "roots", "admin-analytics", "calendar", "language", "theme", "admin-backup"];
    const orderIndex = new Map(adminHomeOrder.map((key, index) => [key, index]));
    nativeHomeQuickLinks.sort((left, right) => (orderIndex.get(left.key) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(right.key) ?? Number.MAX_SAFE_INTEGER));
  }

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    const check = () => { void checkForAppUpdate().then((available) => { if (!cancelled) setAppUpdateAvailable(available); }); };
    check();
    const interval = window.setInterval(check, 30 * 60 * 1000);
    window.addEventListener("focus", check);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (route.page !== "notifications") return;
    const ids = activeAnnouncements.map((announcement) => announcement.id);
    setSeenAnnouncementIds((previous) => {
      const next = [...new Set([...previous, ...ids])].slice(-500);
      localStorage.setItem("sajra-seen-announcements", JSON.stringify(next));
      return next;
    });
    const eventKeys = familyCalendarEvents.map((event) => `${event.id}-${event.date.getFullYear()}`);
    setSeenFamilyEventIds((previous) => {
      const next = [...new Set([...previous, ...eventKeys])].slice(-500);
      localStorage.setItem("sajra-seen-family-events", JSON.stringify(next));
      return next;
    });
    if (isLoggedIn || isMemberLoggedIn) {
      const keys = [...ids.map((id) => `announcement:${id}`), ...eventKeys.map((key) => `event:${key}`)];
      setNotificationReadKeys((previous) => [...new Set([...previous, ...keys])].slice(-1000));
      void markNotificationReadKeys(
        keys,
        isMemberLoggedIn ? Number(memberProfileSession?.member.id) : undefined,
        isMemberLoggedIn ? memberProfileSession?.token : undefined
      ).catch((error) => console.warn("Could not save Alerts read status.", error));
    }
  }, [route.page, activeAnnouncements, familyCalendarEvents, isLoggedIn, isMemberLoggedIn, memberProfileSession?.member.id, memberProfileSession?.token]);

  useEffect(() => {
    if (route.page !== "live" || !state.liveStream?.updatedAt) return;
    const updatedAt = state.liveStream.updatedAt;
    localStorage.setItem("sajra-seen-live-updated-at", updatedAt);
    setSeenLiveStreamUpdatedAt(updatedAt);
  }, [route.page, state.liveStream?.updatedAt]);

  useEffect(() => {
    if (route.page !== "admin" || adminSection !== "suggestions") return;
    const ids = state.suggestions
      .filter((suggestion) => suggestion.message.startsWith("Chatbot feedback (helpful): ") || suggestion.message.startsWith("Chatbot feedback (not helpful): "))
      .map((suggestion) => suggestion.id);
    setSeenChatbotFeedbackIds((previous) => {
      const next = [...new Set([...previous, ...ids])].slice(-500);
      localStorage.setItem("sajra-seen-chatbot-feedback", JSON.stringify(next));
      return next;
    });
    const allIds = state.suggestions.map((suggestion) => suggestion.id);
    setSeenAdminSuggestionIds((previous) => {
      const next = [...new Set([...previous, ...allIds])].slice(-1000);
      localStorage.setItem("sajra-seen-admin-suggestions", JSON.stringify(next));
      return next;
    });
  }, [route.page, adminSection, state.suggestions]);

  useEffect(() => {
    if (route.page !== "member" || !selectedMember) return;
    const ids = state.profileComments.filter((comment) => comment.memberId === selectedMember.id).map((comment) => comment.id);
    setSeenGuestbookCommentIds((previous) => {
      const next = [...new Set([...previous, ...ids])].slice(-1000);
      localStorage.setItem("sajra-seen-guestbook-comments", JSON.stringify(next));
      return next;
    });
  }, [route.page, selectedMember?.id, state.profileComments]);

  useEffect(() => {
    if (route.page !== "donations") return;
    setSeenDonationCauseKeys((previous) => {
      const next = [...new Set([...previous, ...state.donationSettings.activeCauses])];
      localStorage.setItem("sajra-seen-donation-causes", JSON.stringify(next));
      return next;
    });
  }, [route.page, state.donationSettings.activeCauses]);

  const content = (() => {
    // A recovery link signs the user in with a temporary session, so this must not depend on !isLoggedIn.
    if (route.page === "admin" && recoveryMode) {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "signInEyebrow")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "recoveryModeTitle")}</h2>
              <p className="section-subtitle">{t(language, "recoveryModeSubtitle")}</p>
            </div>
          </div>
          <div className="login-panel-single">
            <Card title={t(language, "recoveryModeTitle")}>
              <form className="form-stack" onSubmit={handleChangePasswordSubmit}>
                <label>
                  {t(language, "newPasswordLabel")}
                  <PasswordField value={newPassword} onChange={setNewPassword} autoComplete="new-password" language={language} />
                </label>
                <label>
                  {t(language, "confirmPasswordLabel")}
                  <PasswordField value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" language={language} />
                </label>
                {passwordChangeError ? <div className="notice danger">{passwordChangeError}</div> : null}
                <button className="btn" type="submit" disabled={passwordChangeBusy}>{passwordChangeBusy ? t(language, "savingPassword") : t(language, "savePasswordButton")}</button>
              </form>
            </Card>
          </div>
        </section>
      );
    }

    if (!isLoggedIn && route.page === "admin") {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "signInEyebrow")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{mfaPending ? t(language, "mfaChallengeTitle") : forgotPasswordOpen ? t(language, "forgotPasswordTitle") : t(language, "signInTitle")}</h2>
              {(mfaPending ? t(language, "mfaChallengeSubtitle") : forgotPasswordOpen ? t(language, "forgotPasswordSubtitle") : t(language, "signInSubtitle")) ? <p className="section-subtitle">{mfaPending ? t(language, "mfaChallengeSubtitle") : forgotPasswordOpen ? t(language, "forgotPasswordSubtitle") : t(language, "signInSubtitle")}</p> : null}
            </div>
          </div>
          <div className="login-panel-single">
            {mfaPending ? (
              <Card title={t(language, "mfaChallengeTitle")}>
                <form className="form-stack" onSubmit={handleMfaChallengeSubmit}>
                  <label>
                    {t(language, "mfaCodeLabel")}
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      className="field"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      maxLength={6}
                    />
                  </label>
                  {mfaError ? <div className="notice danger">{mfaError}</div> : null}
                  <button className="btn" type="submit" disabled={mfaBusy || mfaCode.trim().length < 6}>
                    {mfaBusy ? t(language, "verifyingCode") : t(language, "verifyCodeButton")}
                  </button>
                </form>
              </Card>
            ) : forgotPasswordOpen ? (
              <Card title={t(language, "forgotPasswordTitle")}>
                <form className="form-stack" onSubmit={handleForgotPasswordSubmit}>
                  <input type="text" className="field" value={forgotIdentifier} onChange={(e) => setForgotIdentifier(e.target.value)} autoComplete="username" placeholder={t(language, "forgotIdentifierPlaceholder")} maxLength={254} aria-label={t(language, "forgotIdentifierPlaceholder")} required />
                  {forgotError ? <div className="notice danger">{forgotError}</div> : null}
                  {forgotMessage ? <div className="notice">{forgotMessage}</div> : null}
                  <button className="btn" type="submit" disabled={forgotBusy || !forgotIdentifier.trim()}>{forgotBusy ? t(language, "sendingResetLink") : forgotIdentifier.includes("@") ? t(language, "sendResetLinkButton") : t(language, "sendMemberResetRequest")}</button>
                  <button
                    className="btn-ghost"
                    type="button"
                    onClick={() => { setForgotPasswordOpen(false); setForgotError(""); setForgotMessage(""); }}
                  >
                    {t(language, "backToLoginButton")}
                  </button>
                </form>
              </Card>
            ) : (
              <Card title={t(language, "loginCardTitle")} subtitle={t(language, "loginCardSubtitle")}>
                {memberSetupRequired ? <form className="form-stack" onSubmit={(event) => void handleMemberSetupPassword(event)}>
                  <h3>{t(language, "memberSetupPasswordTitle")}</h3>
                  <label>{t(language, "memberNewPasswordLabel")}<PasswordField value={memberSetupPassword} onChange={setMemberSetupPassword} autoComplete="new-password" language={language} /></label>
                  <label>{t(language, "memberConfirmPasswordLabel")}<PasswordField value={memberSetupConfirmPassword} onChange={setMemberSetupConfirmPassword} autoComplete="new-password" language={language} /></label>
                  {loginError ? <div className="notice danger">{loginError}</div> : null}
                  <button className="btn" type="submit" disabled={loginBusy || !memberSetupPassword || !memberSetupConfirmPassword}>{loginBusy ? t(language, "signingIn") : t(language, "loginButton")}</button>
                </form> : <form className="form-stack" onSubmit={handleLoginSubmit}>
                  <label>
                    <strong>Email</strong>
                    <input type="text" inputMode="email" className="field" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} autoComplete="username" placeholder={t(language, "loginIdentifierPlaceholder")} aria-label="Email" required />
                  </label>
                  <label>
                    <strong>Password</strong>
                    <PasswordField value={loginPassword} onChange={setLoginPassword} autoComplete="current-password" language={language} placeholder={t(language, "loginPasswordPlaceholder")} ariaLabel={t(language, "loginPasswordPlaceholder")} />
                  </label>
                  <div className="login-credential-actions">
                    <label className="remember-me-row">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setRememberMe(checked);
                          if (!checked) persistRememberedLogin("", "", false);
                        }}
                      />
                      <span>{t(language, "rememberMeLabel")}</span>
                    </label>
                    <button
                      className="link-btn"
                      type="button"
                      onClick={() => { setForgotPasswordOpen(true); setForgotIdentifier(loginEmail); setForgotError(""); setForgotMessage(""); }}
                    >
                      {t(language, "forgotPasswordLink")}
                    </button>
                  </div>
                  {loginError ? <div className="notice danger">{loginError}</div> : null}
                  <button className="btn" type="submit" disabled={loginBusy || !loginEmail.trim() || !loginPassword}>{loginBusy ? t(language, "signingIn") : t(language, "loginButton")}</button>
                </form>}
              </Card>
            )}
          </div>
        </section>
      );
    }

    if (route.page === "memberProfile") return <MemberSelfService members={state.members} language={language} onSubmitted={(request) => {
      setState((current) => ({ ...current, memberUpdateRequests: [request, ...current.memberUpdateRequests.filter((item) => item.id !== request.id)].slice(0, 200) }));
      if (supabaseConfigured) void sendAdminAlertNotification("profile_update", `${request.memberName} submitted a profile update for review`, request.memberName);
    }} onSessionChange={setMemberProfileSession} onAuthenticated={(memberId) => { setMemberProfileSession(readMemberProfileSession()); navigate({ page: "member", memberId }); }} onRequestLogin={() => navigate({ page: "admin" })} />;
    if (route.page === "branch" && selectedMember) return <BranchPage member={selectedMember} members={state.members} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />;
    if (route.page === "notifications") {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "notificationsEyebrow")}</span>
              <h1 className="section-title" style={{ marginTop: 12 }}>{t(language, "notificationsTitle")}</h1>
            </div>
            {canAddAnnouncement ? <button className="btn announcement-post-button" type="button" onClick={openAnnouncementEditor}>{t(language, "postAnnouncementButton")}</button> : null}
          </div>
          {announcementNotice ? <p className="hint">{announcementNotice}</p> : null}
          {activeAnnouncements.length || familyCalendarEvents.length || memberResolutionAlerts.length ? (
            <div className="list">
              {memberResolutionAlerts.map((alert) => (
                <article key={`member-resolution-${alert.id}`} className="card announcement-card">
                  <div className="announcement-card-body">
                    <strong className="announcement-message">{alert.title}</strong>
                    <span className="chip announcement-admin-badge">{language === "ur" ? "تجویز کی تازہ کاری" : "Suggestion update"}</span>
                    <p className="announcement-message">{alert.message}</p>
                    <div className="tree-sub">{formatDate(alert.createdAt, language)}</div>
                  </div>
                </article>
              ))}
              {activeAnnouncements.map((announcement) => {
                const body = <>
                  {announcement.fromAdmin ? <span className="chip announcement-admin-badge">{t(language, "adminOption")}</span> : null}
                  <p className="announcement-message">{announcement.message}</p>
                  <div className="tree-sub">{formatDate(announcement.createdAt, language)} | {announcement.authorName || t(language, "anonymousSubmitter")}</div>
                </>;
                return <div key={`announcement-${announcement.id}`} className={`card announcement-card${announcement.targetPage ? " actionable-notification-card" : ""}`}>
                  {announcement.targetPage ? <button type="button" className="announcement-card-body announcement-card-link" onClick={() => navigate({ page: announcement.targetPage! })}>{body}</button> : <div className="announcement-card-body">{body}</div>}
                  {isAdmin ? <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteAnnouncement(announcement.id)} /> : null}
                </div>;
              })}
              {familyCalendarEvents.map((event) => (
                <button key={`calendar-${event.id}`} type="button" className="card announcement-card calendar-notification-card" onClick={() => navigate({ page: "member", memberId: event.member.id })}>
                  <div className="announcement-card-body">
                    <span className={`chip announcement-admin-badge calendar-event-chip ${event.kind}`}>
                      {event.kind === "birthday" ? t(language, "calendarBirthdayLabel") : t(language, "calendarRemembranceLabel")}
                    </span>
                    <p className="announcement-message">
                      {event.kind === "birthday"
                        ? `${displayName(event.member, language)} ${t(language, "calendarBirthdayMessage")}`
                        : `${displayName(event.member, language)} ${t(language, "calendarRemembranceMessage")}`}
                    </p>
                    <div className="tree-sub">
                      {event.date.toLocaleDateString(language === "ur" ? "ur-PK" : "en", { day: "numeric", month: "short", year: "numeric" })}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">{t(language, "noNotificationsYet")}</div>
          )}
        </section>
      );
    }
    if (route.page === "member") {
      const member = selectedMember;
      const ancestorChain = member ? getAncestorChain(state.members, member.id) : [];
      return (
        <section className="section member-profile-section">
          {member ? (
            <>
              <div className="profile-layout member-profile-layout">
                <img className={`member-photo hero-photo member-profile-photo${member.dod ? " avatar-in-memory" : ""}`} src={photoSrc(member.photo)} alt={displayName(member, language)} />
                <div>
                  <div className="member-profile-identity-row">
                    {member.uniqueId ? <span className="eyebrow">Sajra ID: {member.uniqueId}</span> : null}
                    {memberProfileSession && !memberProfileSession.setupRequired && Number(memberProfileSession.member.id) === member.id ? <div className="member-profile-auth-actions">
                      <IconActionButton icon="edit" label={language === "ur" ? "پروفائل میں ترمیم" : "Edit my profile"} onClick={() => navigate({ page: "memberProfile" })} />
                      <IconActionButton icon="logout" label={language === "ur" ? "لاگ آؤٹ" : "Log out"} className="btn-ghost" onClick={logoutMemberProfile} />
                    </div> : null}
                  </div>
                  {member.dod ? <span className="in-memory-badge">{t(language, "inLovingMemoryLabel")}</span> : null}
                  <h1 className="section-title" style={{ marginTop: 12 }}>
                    {member.profession?.trim() ? `${professionShortLabel(language, member.profession.trim())} ` : ""}
                    {displayName(member, language)}
                  </h1>
                  <p className="section-subtitle" style={{ marginTop: 12 }}>
                    {member.birthplace || t(language, "noBirthplace")}
                    {member.dob ? ` | ${t(language, "bornWord")} ${formatDate(member.dob, language)} (${formatHijriDate(member.dob, language)})` : ""}
                    {member.dod ? ` | ${t(language, "diedWord")} ${formatDate(member.dod, language)} (${formatHijriDate(member.dod, language)})` : ""}
                    {calculateAge(member.dob, member.dod) !== null ? ` | ${t(language, "ageWord")} ${formatNumber(calculateAge(member.dob, member.dod)!, language)}` : ""}
                    {member.daughtersCount != null ? ` | ${t(language, "daughtersCountLabel")}: ${formatNumber(member.daughtersCount, language)}` : ""}
                  </p>
                </div>
              </div>

              {ancestorChain.length > 1 ? (
                <div className="silsila-chain no-print">
                  <span className="silsila-label">{t(language, "silsilaLabel")}</span>
                  <div className="silsila-chain-row" ref={silsilaRowRef}>
                    {ancestorChain.map((ancestor, index) => (
                      <span key={ancestor.id} className="silsila-chain-item">
                        {ancestor.id === member.id ? (
                          <strong className="silsila-chain-current">{displayName(ancestor, language)}</strong>
                        ) : (
                          <button type="button" className="silsila-chain-link" onClick={() => navigate({ page: "member", memberId: ancestor.id })}>
                            {displayName(ancestor, language)}
                          </button>
                        )}
                        {index < ancestorChain.length - 1 ? <span className="silsila-chain-arrow" aria-hidden="true">{"→"}</span> : null}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="profile-actions-bio">
                <div className="profile-meta no-print">
                  <IconActionButton icon="tree" className="btn" label={t(language, "openTreeButton")} onClick={() => navigate({ page: "tree" })} />
                  {canEditMembers ? <IconActionButton icon="edit" label={t(language, "editMemberButton")} onClick={() => openMemberEditor(member)} /> : null}
                  <IconActionButton icon="print" label={t(language, "printProfileButton")} onClick={printPage} />
                  <IconActionButton icon="suggest" label={t(language, "suggestCorrectionButton")} onClick={() => openSuggestionEditor(member)} />
                  <IconActionButton icon="branch" label={t(language, "shareFamilyBranchButton")} onClick={() => navigate({ page: "branch", memberId: member.id })} />
                  <IconActionButton icon="share" label={t(language, "shareProfileButton")} onClick={() => void shareMember(member)} />
                  <IconActionButton icon="qr" label={t(language, "showQrCodeButton")} onClick={() => void openQrCode(member)} />
                  {canEditMembers ? <IconActionButton icon="copy" label={t(language, "copyUpdateLinkButton")} onClick={() => void copyUpdateLink(member)} /> : null}
                  {myMemberId === member.id ? (
                    <IconActionButton icon="family" className="btn-ghost active" label={t(language, "thisIsMeLabel")} onClick={clearMyFamily} pressed />
                  ) : (
                    <IconActionButton icon="family" label={t(language, "setAsMyFamilyButton")} onClick={() => setAsMyFamily(member.id)} />
                  )}
                  <MemberGallery member={member} language={language} memberToken={isMemberLoggedIn && memberSessionId === member.id ? memberProfileSession?.token : undefined} canUpload={Boolean(isMemberLoggedIn && memberSessionId === member.id)} canDelete={canReviewMemberGallery || Boolean(isMemberLoggedIn && memberSessionId === member.id)} onSubmitted={() => void sendAdminAlertNotification("member_gallery", `A photo was submitted for ${displayName(member, language)} (Sajra ID ${member.uniqueId ?? member.id}).`, null)} />
                </div>
                {suggestionSent ? <p className="hint no-print">{t(language, "suggestionSentMessage")}</p> : null}
                {shareNotice ? <p className="hint no-print">{shareNotice}</p> : null}
                {updateLinkNotice ? <p className="hint no-print">{updateLinkNotice}</p> : null}
                {member.bio ? <section className="member-biography"><h2>{t(language, "biographyTitle")}</h2><p>{member.bio}</p></section> : null}
                {member.contact || member.email ? <div className="member-profile-contact-list">
                  {member.contact ? <div className="tree-sub member-contact-item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z" /></svg><span>{member.contact}</span></div> : null}
                  {member.email ? <div className="tree-sub member-contact-item"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg><span>{member.email}</span></div> : null}
                </div> : null}
                {member.publications?.length ? <section className="member-publications" aria-labelledby="member-publications-title">
                  <h2 id="member-publications-title">{t(language, "publicationsTitle")}</h2>
                  <div className="member-publications-list">{member.publications.filter((item) => item.title?.trim()).map((item, index) => <article className="member-publication-card" key={item.title + "-" + index}>
                    <div className="member-publication-cover">{safePublicationUrl(item.coverUrl) ? <img src={safePublicationUrl(item.coverUrl)!} alt={item.title + " " + t(language, "bookCoverPreviewAlt")} loading="lazy" /> : <span aria-hidden="true">📖</span>}</div>
                    <div className="member-publication-details"><strong>{item.title}</strong>
                      {(item.publisher || item.year) ? <span>{[item.publisher, item.year].filter(Boolean).join(" · ")}</span> : null}
                      {safePublicationUrl(item.url) ? <a href={safePublicationUrl(item.url)!} target="_blank" rel="noreferrer">{t(language, "publicationViewLink")}</a> : null}
                      {bookDownloadUrl(item) ? <a className="btn publication-download-button" href={bookDownloadUrl(item)!} download>{t(language, "downloadBookButton")}</a> : null}
                    </div>
                  </article>)}</div>
                </section> : null}
                {(canEditMembers || (isMemberLoggedIn && memberSessionId === member.id)) && state.memberUpdateRequests.some((request) => request.memberId === member.id) ? <section className="member-change-history card">
                  <div className="section-head"><div><span className="eyebrow">{language === "ur" ? "پروفائل ریکارڈ" : "PROFILE RECORD"}</span><h2 className="section-title" style={{ marginTop: 12 }}>{language === "ur" ? "پروفائل کی تبدیلیوں کی تاریخ" : "Profile change history"}</h2></div></div>
                  <div className="member-change-history-list">{state.memberUpdateRequests.filter((request) => request.memberId === member.id).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map((request) => <article key={request.id}>
                    <strong>{request.status === "approved" ? (language === "ur" ? "منظور" : "Approved") : request.status === "rejected" ? (language === "ur" ? "نامنظور" : "Not approved") : (language === "ur" ? "زیرِ جائزہ" : "Pending review")}</strong>
                    <time dateTime={request.createdAt}>{formatDate(request.createdAt, language)}</time>
                    <p>{[request.name, request.profession, request.bio].filter((value) => typeof value === "string" && value.trim()).join(" · ") || (language === "ur" ? "پروفائل میں تبدیلی کی درخواست" : "Profile update request")}</p>
                  </article>)}</div>
                </section> : null}
              </div>
              <div className="card-grid profile-relations-grid" style={{ marginTop: 20 }}>
                <Card title={t(language, "parentsTitle")} subtitle={t(language, "parentsSubtitle")}>
                  {getParents(state.members, member).length ? (
                    <div className="member-grid profile-relations-inner">
                      {getParents(state.members, member).map((parent) => (
                        <MemberCard key={parent.id} member={parent} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
                      ))}
                    </div>
                  ) : <div className="empty">{t(language, "noParents")}</div>}
                </Card>
                <Card title={t(language, "spousesTitle")} subtitle={t(language, "spousesSubtitle")}>
                  {getSpouses(state.members, member).length ? (
                    <div className="member-grid profile-relations-inner">
                      {getSpouses(state.members, member).map((spouse) => (
                        <MemberCard key={spouse.id} member={spouse} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
                      ))}
                    </div>
                  ) : <div className="empty">{t(language, "noSpouses")}</div>}
                </Card>
                <Card title={t(language, "childrenTitle")} subtitle={t(language, "childrenSubtitle")}>
                  {getChildren(state.members, member.id).length ? (
                    <div className="member-grid profile-relations-inner">
                      {getChildren(state.members, member.id).sort(sortMembers).map((child) => (
                        <MemberCard key={child.id} member={child} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
                      ))}
                    </div>
                  ) : <div className="empty">{t(language, "noChildren")}</div>}
                </Card>
              </div>

              <div className="no-print" style={{ marginTop: 28, paddingTop: 20, borderTop: "1px solid var(--border, #ddd)" }}>
                <span className="eyebrow">{t(language, "eyebrowGuestbook")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "guestbookTitle")}</h2>
                <p className="section-subtitle" style={{ marginTop: 12 }}>{t(language, "guestbookSubtitle")}</p>
                <div className="form-grid" style={{ marginTop: 14 }}>
                  <label className="span-12">
                    <span className="sr-only">{t(language, "guestbookMessageLabel")}</span>
                    <textarea
                      className="textarea"
                      placeholder={t(language, "guestbookMessagePlaceholder")}
                      value={guestbookMessage}
                      onChange={(e) => setGuestbookMessage(e.target.value)}
                    />
                  </label>
                  <label className="span-6">
                    <span className="sr-only">{t(language, "suggestionNameLabel")}</span>
                    <input
                      className="field"
                      placeholder={t(language, "suggestionNamePlaceholder")}
                      value={guestbookAuthorName}
                      onChange={(e) => setGuestbookAuthorName(e.target.value)}
                    />
                  </label>
                </div>
                <div className="actions-row" style={{ marginTop: 12 }}>
                  <button className="btn" type="button" disabled={!guestbookMessage.trim() || guestbookBusy} onClick={() => void submitGuestbookComment(member.id)}>
                    {guestbookBusy ? t(language, "sendingSuggestion") : t(language, "guestbookPostButton")}
                  </button>
                </div>
                {guestbookError ? <p className="hint error-hint">{guestbookError}</p> : null}

                {state.profileComments.filter((comment) => comment.memberId === member.id).length ? (
                  <div className="list" style={{ marginTop: 18 }}>
                    {state.profileComments.filter((comment) => comment.memberId === member.id).map((comment) => (
                      <div key={comment.id} className="card announcement-card">
                        <div className="announcement-card-body">
                          <p className="announcement-message">{comment.message}</p>
                          <div className="tree-sub">
                            {formatDate(comment.createdAt, language)} | {comment.authorName || t(language, "anonymousSubmitter")}
                          </div>
                        </div>
                        {isAdmin ? (
                          <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteGuestbookComment(comment.id)} />
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty" style={{ marginTop: 18 }}>{t(language, "noGuestbookEntries")}</div>
                )}
              </div>
            </>
          ) : (
            <div className="empty">
              {t(language, "memberNotFound")}
            </div>
          )}
        </section>
      );
    }

    if (route.page === "tree") {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "eyebrowFamilyTree")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "exploreLineageTitle")}</h2>
              <p className="section-subtitle">{t(language, "exploreLineageSubtitle")}</p>
            </div>
          </div>

          {state.members.length ? (
            <FamilyTreeD3
              members={state.members}
              language={language}
              onOpenMember={(id) => navigate({ page: "member", memberId: id })}
            />
          ) : (
            <div className="empty">{t(language, "noMembersYet")}</div>
          )}
        </section>
      );
    }

    if (route.page === "gallery") {
      const galleryAlbums = [...new Set(state.gallery.map((image) => image.album?.trim()).filter((album): album is string => Boolean(album)))].sort((a, b) => a.localeCompare(b));
      const visibleGallery = state.gallery.filter((image) => !galleryAlbumFilter || image.album?.trim() === galleryAlbumFilter);
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "eyebrowGallery")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "capturedMemoriesTitle")}</h2>
              <p className="section-subtitle">{t(language, "gallerySubtitle")}</p>
            </div>
            {canAddGalleryPhoto ? <button className="btn" type="button" onClick={() => openGalleryEditor()}>{t(language, "addPhotoButton")}</button> : null}
          </div>
          {galleryAlbums.length ? <div className="gallery-album-controls" aria-label={language === "ur" ? "تصویری البمز" : "Gallery albums"}>
            <button type="button" className={`btn-ghost${galleryAlbumFilter ? "" : " active"}`} onClick={() => setGalleryAlbumFilter("")}>{language === "ur" ? "تمام" : "All photos"}</button>
            {galleryAlbums.map((album) => <button type="button" className={`btn-ghost${galleryAlbumFilter === album ? " active" : ""}`} key={album} onClick={() => setGalleryAlbumFilter(album)}>{album}</button>)}
          </div> : null}
          {visibleGallery.length ? (
            <div className="gallery-grid">
              {visibleGallery.map((image) => (
                <article className="gallery-card" key={image.id}>
                  <button type="button" className="gallery-thumb-btn" onClick={() => openLightbox(image)}>
                    <img className="gallery-photo" src={photoSrc(image.src)} alt={image.caption ?? t(language, "galleryImageAlt")} />
                  </button>
                  <div className="gallery-meta">
                    <div className="tree-name">{image.caption || t(language, "untitledPhoto")}</div>
                    <div className="tree-sub">{formatDate(image.uploadedAt, language)}</div>
                    {image.album?.trim() ? <span className="gallery-album-tag">{image.album}</span> : null}
                  </div>
                  {isAdmin ? (
                    <div className="actions-row">
                      <IconActionButton icon="edit" label={t(language, "editButton")} onClick={() => openGalleryEditor(image)} />
                      <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteGalleryItem(image.id)} />
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="empty">{t(language, "noPhotosYet")}</div>
          )}
        </section>
      );
    }

    if (route.page === "admin") {
      const sortedUsers = [...state.users].sort((a, b) => a.username.localeCompare(b.username));
      const sectionSubtitles: Record<AdminSection, string> = {
        overview: t(language, "adminOverviewSubtitle"),
        familyMeetings: language === "ur" ? "تمام خاندانی ویڈیو میٹنگز اور شرکاء کی فہرست دیکھیں۔" : "Review scheduled and past family video meetings and manage their records.",
        members: t(language, "membersCardSubtitle"),
        users: t(language, "usersCardSubtitle"),
        gallery: t(language, "galleryAdminSubtitle"),
        suggestions: t(language, "suggestionsSubtitle"),
        profileUpdates: t(language, "profileUpdatesSubtitle"),
        donations: t(language, "donationsAdminSubtitle"),
        logs: t(language, "logHistorySubtitle"),
        quality: t(language, "adminQualitySubtitle"),
        backup: t(language, "backupCardSubtitle"),
        analytics: t(language, "analyticsSubtitle")
      };
      const sections = adminNavMenuItems.map((item) => ({ ...item, subtitle: sectionSubtitles[item.key] }));
      const activeSection = sections.find((section) => section.key === adminSection) ?? sections[0];

      let sectionActions: ReactNode = null;
      if (activeSection.key === "members") {
        sectionActions = canAddMember ? (
          <div className="actions-row">
            <button className="btn" type="button" onClick={() => openMemberEditor()}>{t(language, "addMemberButton")}</button>
            <button className="btn-ghost" type="button" onClick={triggerBulkImport}>{t(language, "bulkImportButton")}</button>
          </div>
        ) : null;
      } else if (activeSection.key === "users") {
        sectionActions = <button className="btn" type="button" onClick={() => openUserEditor()}>{t(language, "addUserButton")}</button>;
      } else if (activeSection.key === "donations" && canManageDonations) {
        sectionActions = <div className="actions-row"><button className="btn" type="button" onClick={() => openManualDonation()}>{language === "ur" ? "آف لائن عطیہ شامل کریں" : "Add offline donation"}</button><button className="btn-ghost" type="button" onClick={() => setDonationDetailsOpen(true)}>{language === "ur" ? "ادائیگی کی تفصیل" : "Payment details"}</button></div>;
      } else if (activeSection.key === "gallery") {
        sectionActions = canAddGalleryPhoto ? <button className="btn" type="button" onClick={() => openGalleryEditor()}>{t(language, "addGalleryPhotoButton")}</button> : null;
      }

      let sectionBody: ReactNode = null;
      if (activeSection.key === "overview") {
        sectionBody = (
          <>
            <div className="stat-grid">
              <StatCard value={stats.members} language={language} label={t(language, "membersLabel")} />
              <StatCard value={stats.roots} language={language} label={t(language, "rootsLabel")} />
              <StatCard value={stats.gallery} language={language} label={t(language, "galleryItemsLabel")} />
              <StatCard value={stats.users} language={language} label={t(language, "usersLabel")} />
              {isAdmin ? <StatCard value={stats.visitors} language={language} label={t(language, "totalVisitorsLabel")} /> : null}
            </div>
            <div style={{ marginTop: 18 }}>
              <div className="section-head">
                <div>
                  <span className="eyebrow">{t(language, "eyebrowFamilyTree")}</span>
                  <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "exploreLineageTitle")}</h2>
                  <p className="section-subtitle">{t(language, "exploreLineageSubtitle")}</p>
                </div>
              </div>
              {state.members.length ? (
                <FamilyTreeD3
                  members={state.members}
                  language={language}
                  onOpenMember={(id) => navigate({ page: "member", memberId: id })}
                />
              ) : (
                <div className="empty">{t(language, "noMembersYet")}</div>
              )}
            </div>
          </>
        );
      } else if (activeSection.key === "familyMeetings" && isAdmin) {
        sectionBody = <AdminFamilyMeetings language={language} />;
      } else if (activeSection.key === "quality") {
        sectionBody = qualityIssues.length ? <div className="list">{qualityIssues.map((issue) => <div className="card data-quality-item" key={issue.id}><div><strong>{issue.kind.replace(/-/g, " ")}</strong><p>{issue.detail}</p></div><button className="btn-ghost" type="button" onClick={() => navigate({ page: "member", memberId: issue.memberId })}>{t(language, "openMemberButton")}</button></div>)}</div> : <div className="empty">{t(language, "noDataQualityIssues")}</div>;
      } else if (activeSection.key === "members") {
        sectionBody = (
          <>
            <input ref={bulkImportInputRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => void handleBulkImportFile(e.target.files?.[0])} />
            {updateLinkNotice ? <p className="hint">{updateLinkNotice}</p> : null}
            {canAddMember ? (
              <div className="notice" style={{ marginBottom: 16 }}>
                <div className="actions-row">
                  <button className="btn-ghost" type="button" onClick={downloadMembersCsvTemplate}>{t(language, "bulkImportTemplateButton")}</button>
                </div>
                {bulkImportBusy ? <p className="hint">{t(language, "loadingLabel")}</p> : null}
                {bulkImportResult ? (
                  <div className={`notice ${bulkImportResult.errors.length ? "danger" : "success"}`} style={{ marginTop: 10 }}>
                    <p>{t(language, "bulkImportResultPrefix")} {bulkImportResult.addedCount}</p>
                    {bulkImportResult.errors.length ? (
                      <ul className="bulk-import-errors">
                        {bulkImportResult.errors.map((message, index) => <li key={index}>{message}</li>)}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {canEditMembers ? <div className="card member-access-tools"><div><strong>Member profile access</strong><p className="hint">Generate one-time setup codes for new members.</p></div><button className="btn-ghost" type="button" disabled={memberAccessBatchBusy} onClick={() => void createMissingMemberSetupCodes()}>{memberAccessBatchBusy ? "Generating…" : "Generate codes"}</button>{memberAccessBatch?.length ? <div className="member-access-batch-result"><span>{memberAccessBatch.length} setup codes created. Download and share each privately; this list disappears if you refresh.</span><button className="btn" type="button" onClick={downloadMemberSetupCodes}>Download CSV</button><button className="btn-ghost" type="button" onClick={() => setMemberAccessBatch(null)}>Clear</button></div> : null}</div> : null}
            <input className="field admin-search" placeholder={t(language, "searchMembersPlaceholder")} value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} />
            {memberAccessCode ? <div className="notice member-setup-code-notice"><strong>{memberAccessCode.name} · {memberAccessCode.uniqueId}</strong><p>One-time setup code (share privately; it will not be shown again):</p><code>{memberAccessCode.setupCode}</code><div className="actions-row"><button className="btn-ghost" type="button" onClick={() => void navigator.clipboard.writeText(`${memberAccessCode.uniqueId}\n${memberAccessCode.setupCode}`)}>Copy ID and code</button><button className="btn-ghost" type="button" onClick={() => setMemberAccessCode(null)}>Close</button></div></div> : null}
            {updateLinkNotice ? <p className="notice danger">{updateLinkNotice}</p> : null}
            <div className="list">
              {memberSearchResults.map((member) => (
                <div key={member.id} className="card" style={{ padding: 14 }}>
                  <div className="tree-head">
                    <div>
                      <div className="tree-name">
                        {displayName(member, language)}
                        {member.uniqueId ? <span className="id-badge">{member.uniqueId}</span> : null}
                      </div>
                      <div className="tree-sub">
                        {member.birthplace || t(language, "noBirthplace")}
                        {member.profession?.trim() ? ` | ${professionLabel(language, member.profession.trim())}` : ""}
                      </div>
                    </div>
                    <div className="actions-row">
                      <IconActionButton icon="open" label={t(language, "openButton")} onClick={() => navigate({ page: "member", memberId: member.id })} />
                      {canEditMembers ? <IconActionButton icon="edit" label={t(language, "editButton")} onClick={() => openMemberEditor(member)} /> : null}
                      {canEditMembers ? <IconActionButton icon="copy" label={t(language, "copyUpdateLinkButton")} onClick={() => void copyUpdateLink(member)} /> : null}
                      {canEditMembers ? <button className="btn-ghost member-setup-code-button" type="button" disabled={memberAccessCodeBusyId === member.id} onClick={() => void createMemberSetupCode(member)}>{memberAccessCodeBusyId === member.id ? "Creating…" : "Issue setup code"}</button> : null}
                      {isAdmin ? <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteMember(member.id)} /> : null}
                    </div>
                  </div>
                </div>
              ))}
              {!memberSearchResults.length ? <div className="empty">{t(language, "noMemberMatches")}</div> : null}
            </div>
          </>
        );
      } else if (activeSection.key === "users") {
        sectionBody = (
          <div className="list">
            {sortedUsers.map((user) => (
              <div key={user.id} className="card" style={{ padding: 14 }}>
                <div className="tree-head">
                  <div>
                    <button type="button" className="tree-name tree-name-btn" onClick={() => openUserEditor(user)} title={t(language, "clickToEditHint")}>
                      {user.username}
                    </button>
                    <div className="tree-sub">
                      {t(language, "userIdPrefix")}: {user.id} | {user.name || t(language, "noName")} | {t(language, user.role === "admin" ? "adminOption" : "editorOption")}
                    </div>
                  </div>
                  <div className="actions-row">
                    <IconActionButton icon="edit" label={t(language, "editButton")} onClick={() => openUserEditor(user)} />
                    <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteUser(user.id)} />
                  </div>
                </div>
                {isAdmin && (user.role === "editor" || user.role === "contributor") ? (
                  <div className="editor-permissions-grid admin-user-permissions">
                    <strong>{t(language, "editorPermissionsTitle")}</strong>
                    <div className="admin-user-permissions-options">
                      {EDITOR_PERMISSION_OPTIONS.map(({ key, labelKey }) => (
                        <label key={key} className="editor-permission-row">
                          <input type="checkbox" checked={user.permissions?.[key] === true || (user.role === "contributor" && user.permissions?.[key] === undefined && ["addMember", "editMember", "reviewProfileUpdates", "addGallery", "addAnnouncement"].includes(key))} onChange={(event) => setEditorPermission(user.id, key, event.target.checked)} />
                          <span>{t(language, labelKey)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        );
      } else if (activeSection.key === "gallery") {
        sectionBody = <>
          {state.gallery.length ? (
          <div className="list">
            {state.gallery.map((image) => (
              <div key={image.id} className="card" style={{ padding: 14 }}>
                <div className="tree-head">
                  <div className="admin-gallery-item">
                    <img className="admin-thumb" src={photoSrc(image.src)} alt={image.caption ?? t(language, "galleryImageAlt")} />
                    <div>
                      <div className="tree-name">{image.caption || t(language, "untitledPhoto")}</div>
                      <div className="tree-sub">{formatDate(image.uploadedAt, language)}</div>
                    </div>
                  </div>
                  {isAdmin ? (
                    <div className="actions-row">
                      <IconActionButton icon="edit" label={t(language, "editButton")} onClick={() => openGalleryEditor(image)} />
                      <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteGalleryItem(image.id)} />
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          ) : (
          <div className="empty">{t(language, "noPhotosYet")}</div>
          )}
        </>;
      } else if (activeSection.key === "suggestions") {
        sectionBody = state.suggestions.length ? (
          <div className="list">
            {state.suggestions.map((suggestion) => (
              <div key={suggestion.id} className="card admin-suggestion-card" style={{ opacity: suggestion.status === "resolved" ? 0.6 : 1 }}>
                <div className="admin-suggestion-content">
                  <div className="tree-name">
                    {suggestion.memberName ? `${t(language, "aboutPrefix")} ${suggestion.memberName}` : t(language, "generalSuggestionLabel")}
                  </div>
                  {suggestion.message.startsWith("Chatbot feedback (helpful): ") ? <span className="admin-suggestion-kind is-helpful">Chatbot feedback · Helpful</span> : null}
                  {suggestion.message.startsWith("Chatbot feedback (not helpful): ") ? <span className="admin-suggestion-kind is-unhelpful">Chatbot feedback · Not helpful</span> : null}
                  <p className="admin-suggestion-message">{cleanSuggestionMessage(suggestion.message)}</p>
                  <div className="tree-sub admin-suggestion-meta">
                    {formatDate(suggestion.createdAt, language)} | {suggestion.submitterName || t(language, "anonymousSubmitter")}
                    {suggestion.status === "resolved" ? ` | ${t(language, "suggestionResolvedLabel")}` : ""}
                  </div>
                </div>
                <div className="actions-row admin-suggestion-actions">
                    {suggestion.status === "pending" ? (
                      <button className="btn-ghost" type="button" onClick={() => resolveSuggestion(suggestion.id)}>{t(language, "markResolvedButton")}</button>
                    ) : null}
                    <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteSuggestion(suggestion.id)} />
                  </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">{t(language, "noSuggestionsYet")}</div>
        );
      } else if (activeSection.key === "profileUpdates") {
        const profileUpdateRequests = canReviewProfileUpdates ? state.memberUpdateRequests : [];
        sectionBody = <>
          {memberPhotoReviewError ? <p className="notice danger" role="alert">{memberPhotoReviewError}</p> : null}
          {canReviewProfileUpdates && profileUpdateRequests.length || canReviewMemberGallery && pendingMemberPhotos.length ? (
          <div className="list">
            {profileUpdateRequests.map((request) => (
              <div key={request.id} className="card admin-suggestion-card admin-profile-update-card" style={{ opacity: request.status === "pending" ? 1 : 0.6 }}>
                <div className="admin-suggestion-content">
                  <div className="tree-name">{request.memberName}{request.name && request.name !== request.memberName ? ` → ${request.name}` : ""}</div>
                  <div className={`admin-profile-update-body${request.photo ? "" : " no-photo"}`}>
                    {(request.photo || state.members.find((member) => member.id === request.memberId)?.photo) ? <img className="avatar admin-profile-update-avatar" src={photoSrc(request.photo || state.members.find((member) => member.id === request.memberId)?.photo || null)} alt={request.memberName} /> : null}
                    <div className="admin-profile-update-details">
                      {request.nameUr ? <p className="tree-sub">Urdu name: {request.nameUr}</p> : null}
                      {request.fatherId !== undefined ? <p className="tree-sub">Father: {request.fatherId == null ? "Not listed" : state.members.find((member) => member.id === request.fatherId)?.name ?? `Member #${request.fatherId}`}</p> : null}
                      {request.email ? <p className="tree-sub">Email (public profile): {request.email}</p> : null}
                      {request.bio ? <p className="admin-suggestion-message">{request.bio}</p> : null}
                      {request.contact ? <p className="tree-sub">{t(language, "contactLabel")}: {request.contact}</p> : null}
                      {request.profession ? <p className="tree-sub">{t(language, "professionLabel")}: {professionLabel(language, request.profession)}</p> : null}
                      {request.publications?.filter((item) => item.title?.trim()).map((item, index) => <div className="admin-publication-review admin-profile-update-publication" key={item.title + "-" + index}>
                        {safePublicationUrl(item.coverUrl) ? <img src={safePublicationUrl(item.coverUrl)!} alt={item.title + " " + t(language, "bookCoverPreviewAlt")} loading="lazy" /> : null}
                        <div><p className="tree-sub"><strong>{item.title}</strong>{[item.publisher, item.year].filter(Boolean).length ? ` — ${[item.publisher, item.year].filter(Boolean).join(" · ")}` : ""}</p>
                          {safePublicationUrl(item.url) ? <a href={safePublicationUrl(item.url)!} target="_blank" rel="noreferrer">{t(language, "publicationViewLink")}</a> : null}
                          {safePublicationUrl(item.fileUrl) ? <a href={bookDownloadUrl(item)!} target="_blank" rel="noreferrer">{t(language, "downloadBookButton")}</a> : null}
                        </div>
                      </div>)}
                    </div>
                  </div>
                  <div className="tree-sub admin-suggestion-meta">
                    {formatDate(request.createdAt, language)}
                    {request.status !== "pending" ? ` | ${request.status === "approved" ? t(language, "updateRequestApprovedLabel") : t(language, "updateRequestRejectedLabel")}` : ""}
                  </div>
                </div>
                {canReviewMemberGallery && profileUpdateRequests.findIndex((item) => item.memberId === request.memberId) === profileUpdateRequests.indexOf(request) ? (
                  <div className="admin-profile-gallery-pending-list">
                    {pendingMemberPhotos.filter((photo) => photo.memberId === request.memberId).map((photo) => (
                      <section className="admin-profile-gallery-pending-item" key={photo.id}>
                        <div className="admin-gallery-approval-media">
                          <strong>Family gallery submission</strong>
                          {photo.mediaUrl ? (photo.mediaType === "video"
                            ? <video className="feature-photo" src={photo.mediaUrl} controls playsInline preload="metadata" aria-label={photo.caption ?? "Submitted family video"} />
                            : <img className="feature-photo" src={photo.mediaUrl} alt={photo.caption ?? "Submitted member photo"} loading="lazy" />) : null}
                          {photo.caption ? <p>{photo.caption}</p> : null}
                        </div>
                        <div className="actions-row admin-gallery-approval-actions">
                          <button className="btn" type="button" disabled={Boolean(memberPhotoReviewBusyId)} onClick={() => void reviewPendingGalleryPhoto(photo.id, "approved")}>
                            {memberPhotoReviewBusyId === `${photo.id}-approved` ? "Approving…" : t(language, "approveButton")}
                          </button>
                          <button className="btn-ghost danger" type="button" disabled={Boolean(memberPhotoReviewBusyId)} onClick={() => void reviewPendingGalleryPhoto(photo.id, "rejected")}>
                            {memberPhotoReviewBusyId === `${photo.id}-rejected` ? "Rejecting…" : t(language, "rejectButton")}
                          </button>
                        </div>
                      </section>
                    ))}
                  </div>
                ) : null}
                <div className="actions-row admin-suggestion-actions admin-profile-update-actions">
                  {request.status === "pending" ? (
                    <>
                      <button className="btn-ghost" type="button" onClick={() => approveMemberUpdateRequest(request.id)}>{t(language, "approveButton")}</button>
                      <button className="btn-ghost" type="button" onClick={() => rejectMemberUpdateRequest(request.id)}>{t(language, "rejectButton")}</button>
                    </>
                  ) : null}
                  <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteMemberUpdateRequest(request.id)} />
                </div>
              </div>
            ))}
            {canReviewMemberGallery ? pendingMemberPhotos
              .filter((photo) => !profileUpdateRequests.some((request) => request.memberId === photo.memberId))
              .map((photo) => {
                const member = state.members.find((item) => item.id === photo.memberId);
                return (
                  <article className="card admin-suggestion-card admin-profile-update-card admin-profile-gallery-only-card" key={`gallery-${photo.id}`}>
                    <div className="admin-gallery-approval-member">
                      <img className="avatar" src={photoSrc(member?.photo ?? null)} alt={member?.name ?? "Family member"} />
                      <div><strong>{member?.name ?? `Member #${photo.memberId}`}</strong>{member?.uniqueId ? <span>{member.uniqueId}</span> : null}</div>
                    </div>
                    <section className="admin-profile-gallery-pending-item">
                      <div className="admin-gallery-approval-media">
                        <strong>Family gallery submission</strong>
                        {photo.mediaUrl ? (photo.mediaType === "video"
                          ? <video className="feature-photo" src={photo.mediaUrl} controls playsInline preload="metadata" aria-label={photo.caption ?? "Submitted family video"} />
                          : <img className="feature-photo" src={photo.mediaUrl} alt={photo.caption ?? "Submitted member photo"} loading="lazy" />) : null}
                        {photo.caption ? <p>{photo.caption}</p> : null}
                      </div>
                      <div className="actions-row admin-gallery-approval-actions">
                        <button className="btn" type="button" disabled={Boolean(memberPhotoReviewBusyId)} onClick={() => void reviewPendingGalleryPhoto(photo.id, "approved")}>
                          {memberPhotoReviewBusyId === `${photo.id}-approved` ? "Approving…" : t(language, "approveButton")}
                        </button>
                        <button className="btn-ghost danger" type="button" disabled={Boolean(memberPhotoReviewBusyId)} onClick={() => void reviewPendingGalleryPhoto(photo.id, "rejected")}>
                          {memberPhotoReviewBusyId === `${photo.id}-rejected` ? "Rejecting…" : t(language, "rejectButton")}
                        </button>
                      </div>
                    </section>
                  </article>
                );
              }) : null}
          </div>
          ) : canReviewProfileUpdates || canReviewMemberGallery ? (
          <div className="empty">{t(language, "noProfileUpdatesYet")}</div>
          ) : null}
        </>;
      } else if (activeSection.key === "donations") {
        const donationStatusLabel = (status: DonationEntry["status"]) => status === "confirmed" ? "Successful" : status === "failed" ? "Failed" : "Pending";
        sectionBody = (
          <>
            <div className="card" style={{ padding: 16, marginBottom: 18 }}>
              <strong>{t(language, "donationCausesTitle")}</strong>
              <div className="donation-cause-toggle-list">
                {DONATION_CAUSE_KEYS.map((cause) => (
                  <div key={cause} className="donation-admin-cause-config">
                    <label className="donation-cause-toggle"><input type="checkbox" checked={state.donationSettings.activeCauses.includes(cause)} onChange={() => toggleDonationCause(cause)} /><span>{t(language, donationCauseLabelKey(cause))}</span></label>
                    <input className="field" aria-label={`${t(language, donationCauseLabelKey(cause))} target amount`} type="number" min="0" step="100" placeholder="Target ₹ (0 = no target)" value={state.donationSettings.targetAmounts?.[cause] ?? ""} onChange={(event) => updateState((current) => ({ ...current, donationSettings: { ...current.donationSettings, targetAmounts: { ...current.donationSettings.targetAmounts, [cause]: Number(event.target.value) || 0 } } }))} />
                    <input className="field" aria-label={`${t(language, donationCauseLabelKey(cause))} need`} maxLength={180} placeholder="What is needed?" value={state.donationSettings.causeNeeds?.[cause] ?? ""} onChange={(event) => updateState((current) => ({ ...current, donationSettings: { ...current.donationSettings, causeNeeds: { ...current.donationSettings.causeNeeds, [cause]: event.target.value } } }))} />
                  </div>
                ))}
              </div>
            </div>
            {donationDetailsOpen ? <Modal title="Open Causes Payment details" subtitle={t(language, "donationPaymentDetailsHint")} onClose={() => setDonationDetailsOpen(false)}>
              <div className="form-grid">
                <label className="span-12">
                  <span className="sr-only">{t(language, "donationUpiIdLabel")}</span>
                  <input className="field" placeholder={t(language, "donationUpiIdLabel")} value={donationUpiInput} onChange={(e) => setDonationUpiInput(e.target.value)} />
                </label>
                <label className="span-12">
                  <span className="sr-only">{t(language, "donationQrUploadLabel")}</span>
                  <input className="field" type="file" accept="image/jpeg,image/png,image/webp" aria-label={t(language, "donationQrUploadLabel")} onChange={(e) => { void handleDonationQrPhoto(e.target.files?.[0]); e.currentTarget.value = ""; }} />
                </label>
                {donationQrInput ? <div className="span-12 donation-qr-box" style={{ marginTop: 4 }}><img src={donationQrInput} alt={t(language, "donationQrAlt")} /></div> : null}
              </div>
              <div className="actions-row" style={{ marginTop: 14 }}>
                <button className="btn" type="button" disabled={donationDetailsBusy} onClick={() => void saveDonationPaymentDetails()}>{donationDetailsBusy ? t(language, "savingChanges") : t(language, "saveButton")}</button>
                {state.donationSettings.qrCodeImage ? <button className="btn-ghost danger" type="button" disabled={donationDetailsBusy} onClick={() => void clearDonationQrCode()}>{t(language, "removeDonationQrButton")}</button> : null}
                <button className="btn-ghost danger" type="button" disabled={donationDetailsBusy} onClick={() => void clearDonationPaymentDetails()}>{t(language, "clearButton")}</button>
              </div>
              {donationDetailsMessage ? <div className={`notice${donationDetailsError ? " danger" : ""}`} style={{ marginTop: 12 }}>{donationDetailsMessage}</div> : null}
            </Modal> : null}
            <div className="donation-admin-summary" aria-label="Donation summary">
              <article className="card donation-summary-card"><span>{language === "ur" ? "کل تصدیق شدہ" : "Confirmed total"}</span><strong>₹{formatNumber(totalDonationAmount, language)}</strong></article>
              <article className="card donation-summary-card"><span>{language === "ur" ? "اس ماہ" : "Confirmed this month"}</span><strong>₹{formatNumber(monthDonationAmount, language)}</strong></article>
              <article className="card donation-summary-card"><span>{language === "ur" ? "زیرِ تصدیق" : "Pending review"}</span><strong>{formatNumber(pendingDonations.length, language)} · ₹{formatNumber(pendingDonationAmount, language)}</strong></article>
            </div>
            {syncStatus === "loading" ? <div className="card donation-sync-state loading-shimmer" role="status">{language === "ur" ? "عطیات لوڈ ہو رہے ہیں…" : "Loading donation records…"}</div> : null}
            {syncStatus === "error" ? <div className="notice danger donation-sync-state" role="alert"><span>{language === "ur" ? "کلاؤڈ سے رابطہ نہیں ہوا؛ محفوظ مقامی ریکارڈ دکھ رہے ہیں۔" : "Could not refresh cloud data. Showing saved records."}</span><button className="btn-ghost" type="button" onClick={() => void refreshFromSupabase(true)}>{language === "ur" ? "دوبارہ کوشش" : "Retry"}</button></div> : null}
            <div className="donation-admin-toolbar">
              <label className="donation-admin-search"><span className="sr-only">Search donations by member or reference</span><input className="field" type="search" value={donationSearch} onChange={(event) => setDonationSearch(event.target.value)} placeholder={language === "ur" ? "نام، سجرہ ID یا حوالہ تلاش کریں" : "Search member, Sajra ID or reference"} /></label>
              <select className="field" aria-label="Filter donation status" value={donationStatusFilter} onChange={(event) => setDonationStatusFilter(event.target.value as typeof donationStatusFilter)}><option value="all">{language === "ur" ? "تمام حالتیں" : "All statuses"}</option><option value="pending">Pending</option><option value="confirmed">Successful</option><option value="failed">Failed</option></select>
              <select className="field" aria-label="Filter donation cause" value={donationCauseFilter} onChange={(event) => setDonationCauseFilter(event.target.value as typeof donationCauseFilter)}><option value="all">{language === "ur" ? "تمام مقاصد" : "All causes"}</option>{DONATION_CAUSE_KEYS.map((cause) => <option key={cause} value={cause}>{t(language, donationCauseLabelKey(cause))}</option>)}</select>
              <label><span>{language === "ur" ? "سے" : "From"}</span><input className="field" type="date" value={donationFromDate} onChange={(event) => setDonationFromDate(event.target.value)} /></label>
              <label><span>{language === "ur" ? "تک" : "To"}</span><input className="field" type="date" value={donationToDate} onChange={(event) => setDonationToDate(event.target.value)} /></label>
              <div className="actions-row"><button className="btn-ghost" type="button" onClick={exportDonationsCsv} disabled={!filteredAdminDonations.length}>{language === "ur" ? "CSV برآمد کریں" : "Export CSV"}</button><button className="btn-ghost" type="button" onClick={exportDonationsPdf} disabled={!filteredAdminDonations.length}>{language === "ur" ? "PDF / پرنٹ" : "PDF / Print"}</button></div>
            </div>
            <div className="donation-admin-list-heading"><h3 className="section-title" style={{ fontSize: "1.05rem", margin: 0 }}>{language === "ur" ? "عطیات" : "Donation records"}</h3><span className="tree-sub">{formatNumber(filteredAdminDonations.length, language)} {language === "ur" ? "ریکارڈ" : "records"}</span></div>
            {filteredAdminDonations.length ? <div className="donation-admin-record-list">{filteredAdminDonations.map((entry) => {
              const member = entry.donorMemberId ? memberMap.get(entry.donorMemberId) : undefined;
              return <article key={entry.id} className="card donation-admin-record">
                <div className="donation-admin-record-top"><div><strong className="tree-name">{entry.anonymous ? "Anonymous donor" : entry.donorName}</strong><span className="donation-status-pill" data-status={entry.status}>{donationStatusLabel(entry.status)}</span><div className="tree-sub">{member?.uniqueId ? `${member.uniqueId} · ` : ""}{t(language, donationCauseLabelKey(entry.cause))} · {formatDate(entry.createdAt, language)}</div></div><strong className="donation-record-amount">₹{formatNumber(entry.amount, language)}</strong></div>
                <div className="donation-record-details"><span>{language === "ur" ? "حوالہ" : "Payment reference"}: {entry.paymentReference || "—"}</span>{entry.note ? <span>{language === "ur" ? "نوٹ" : "Note"}: {entry.note}</span> : null}{entry.recordedBy ? <span>{language === "ur" ? "درج کیا" : "Recorded by"}: {entry.recordedBy}</span> : null}{entry.confirmedAt ? <span>{language === "ur" ? "تصدیق" : "Confirmed"}: {formatDate(entry.confirmedAt, language)}</span> : null}</div>
                <div className="actions-row donation-record-actions">{entry.status === "confirmed" ? <button className="btn-ghost" type="button" onClick={() => { setDonationReceiptMessage(""); setDonationReceipt(entry); }}>Receipt</button> : null}{entry.status === "pending" ? <><button className="btn-ghost" type="button" onClick={() => confirmDonation(entry.id)}>Confirm successful</button><button className="btn-ghost danger" type="button" onClick={() => failDonation(entry.id)}>Mark failed</button></> : null}<button className="btn-ghost" type="button" onClick={() => openManualDonation(entry)}>{language === "ur" ? "ترمیم" : "Edit"}</button><IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => { if (window.confirm(language === "ur" ? "یہ عطیہ حذف کریں؟" : "Delete this donation record?")) deleteDonation(entry.id); }} /></div>
              </article>;
            })}</div> : <div className="empty">{state.donationEntries.length ? (language === "ur" ? "ان فلٹرز کے مطابق کوئی عطیہ نہیں ملا۔" : "No donations match these filters.") : t(language, "noDonationsYet")}</div>}
            <section className="donation-audit-panel"><div className="donation-admin-list-heading"><h3 className="section-title" style={{ fontSize: "1.05rem", margin: 0 }}>{language === "ur" ? "حالیہ تبدیلیاں" : "Recent changes"}</h3><span className="tree-sub">{language === "ur" ? "آخری 12 کارروائیاں" : "Last 12 actions"}</span></div>{state.donationAuditLog.length ? <ul>{state.donationAuditLog.slice(0, 12).map((entry) => <li key={entry.id}><span><strong>{entry.donorName}</strong> · {entry.summary}<small>{entry.actor} · {formatDate(entry.createdAt, language)}</small></span><IconActionButton icon="delete" className="btn-ghost danger" label={`Delete recent change for ${entry.donorName}`} onClick={() => { if (window.confirm(`Delete this recent change for ${entry.donorName}?`)) updateState((current) => ({ ...current, donationAuditLog: current.donationAuditLog.filter((item) => item.id !== entry.id) })); }} /></li>)}</ul> : <p className="hint">{language === "ur" ? "ابھی کوئی تبدیلی نہیں ہوئی۔" : "No donation changes recorded yet."}</p>}</section>
            <div id="donation-print-export"><h1>Apna Sajra · Donation records</h1><p>Exported {formatDate(new Date().toISOString(), language)} · {filteredAdminDonations.length} records</p><table><thead><tr><th>Donor</th><th>Sajra ID</th><th>Amount</th><th>Cause</th><th>Status</th><th>Date</th><th>Reference</th></tr></thead><tbody>{filteredAdminDonations.map((entry) => <tr key={entry.id}><td>{entry.anonymous ? "Anonymous donor" : entry.donorName}</td><td>{entry.donorMemberId ? memberMap.get(entry.donorMemberId)?.uniqueId ?? "—" : "—"}</td><td>₹{entry.amount}</td><td>{t(language, donationCauseLabelKey(entry.cause))}</td><td>{donationStatusLabel(entry.status)}</td><td>{formatDate(entry.createdAt, language)}</td><td>{entry.paymentReference ?? "—"}</td></tr>)}</tbody></table></div>
            {manualDonationDraft ? <Modal title={manualDonationDraft.id ? (language === "ur" ? "عطیہ ترمیم کریں" : "Edit donation") : (language === "ur" ? "آف لائن عطیہ شامل کریں" : "Add offline donation")} subtitle={language === "ur" ? "کیش یا آف لائن موصول شدہ عطیہ درج کریں۔" : "Record a cash or offline donation already received."} onClose={() => { if (!manualDonationBusy) setManualDonationDraft(null); }}>
              <div className="form-grid"><label className="span-6"><span className="sr-only">Donor type</span><select className="field" aria-label="Donor type" value={manualDonationDraft.donorType} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, donorType: event.target.value as "guest" | "family", donorMemberId: "", memberSearch: "", donorName: "" } : current)}><option value="guest">Guest</option><option value="family">Family member</option></select></label>
                {manualDonationDraft.donorType === "guest" ? <label className="span-6"><span className="sr-only">Guest name</span><input className="field" aria-label="Guest name" maxLength={120} value={manualDonationDraft.donorName} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, donorName: event.target.value } : current)} placeholder="Guest name" /></label> : <label className="span-6 manual-donation-member-search"><span className="sr-only">Search family member</span><input className="field" aria-label="Search family member" value={manualDonationDraft.memberSearch} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, memberSearch: event.target.value, donorMemberId: "" } : current)} placeholder="Search family member" />{manualDonationDraft.memberSearch.trim() && !manualDonationDraft.donorMemberId ? <div className="autocomplete-list">{members.filter((member) => `${fullLabel(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(manualDonationDraft.memberSearch.trim().toLowerCase())).slice(0, 8).map((member) => <button type="button" className="autocomplete-item" key={member.id} onMouseDown={(event) => event.preventDefault()} onClick={() => setManualDonationDraft((current) => current ? { ...current, donorMemberId: String(member.id), memberSearch: `${fullLabel(member, language)}${member.uniqueId ? ` · ${member.uniqueId}` : ""}` } : current)}>{fullLabel(member, language)}{member.uniqueId ? ` · ${member.uniqueId}` : ""}</button>)}{!members.some((member) => `${fullLabel(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(manualDonationDraft.memberSearch.trim().toLowerCase())) ? <div className="autocomplete-item" aria-live="polite">No members found</div> : null}</div> : null}</label>}
                <label className="span-6"><span className="sr-only">Cause</span><select className="field" aria-label="Cause" value={manualDonationDraft.cause} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, cause: event.target.value as DonationCauseKey | "" } : current)}><option value="">Cause</option>{DONATION_CAUSE_KEYS.map((cause) => <option key={cause} value={cause}>{t(language, donationCauseLabelKey(cause))}</option>)}</select></label>
                <label className="span-6"><span className="sr-only">Amount (₹)</span><input className="field" aria-label="Amount (₹)" placeholder="Amount (₹)" type="number" min="1" step="0.01" value={manualDonationDraft.amount} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, amount: event.target.value } : current)} /></label>
                <label className="span-12"><span>{language === "ur" ? "ادائیگی حوالہ (اختیاری)" : "Payment reference (optional)"}</span><input className="field" maxLength={80} value={manualDonationDraft.paymentReference} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, paymentReference: event.target.value } : current)} placeholder="UTR / receipt number" /></label>
                <label className="span-12"><span className="sr-only">Note (optional)</span><textarea className="textarea" aria-label="Note (optional)" placeholder="Note (optional)" maxLength={300} value={manualDonationDraft.note} onChange={(event) => setManualDonationDraft((current) => current ? { ...current, note: event.target.value } : current)} /></label>
              </div>{manualDonationError ? <p className="hint error-hint" role="alert">{manualDonationError}</p> : null}<div className="actions-row" style={{ marginTop: 14 }}><button className="btn" type="button" disabled={manualDonationBusy} onClick={() => void saveManualDonation()}>{manualDonationBusy ? (language === "ur" ? "محفوظ ہو رہا ہے…" : "Saving…") : (language === "ur" ? "محفوظ کریں" : "Save donation")}</button><button className="btn-ghost" type="button" disabled={manualDonationBusy} onClick={() => setManualDonationDraft(null)}>{t(language, "cancelButton")}</button></div>
            </Modal> : null}
            {donationReceipt ? <Modal title={language === "ur" ? "عطیہ رسید" : "Donation receipt"} subtitle={`SJ-${donationReceipt.id}`} onClose={() => setDonationReceipt(null)}><div className="donation-receipt"><strong>Apna Sajra</strong><p>{language === "ur" ? "عطیہ دینے والے" : "Donor"}: {donationReceipt.donorName}</p><p>Sajra ID: {donationReceipt.donorMemberId ? memberMap.get(donationReceipt.donorMemberId)?.uniqueId ?? "—" : "Visitor"}</p><p>{language === "ur" ? "رقم" : "Amount"}: ₹{formatNumber(donationReceipt.amount, language)}</p><p>{language === "ur" ? "مقصد" : "Cause"}: {t(language, donationCauseLabelKey(donationReceipt.cause))}</p><p>{language === "ur" ? "حالت" : "Status"}: {donationStatusLabel(donationReceipt.status)}</p><p>{language === "ur" ? "تاریخ" : "Date"}: {formatDate(donationReceipt.confirmedAt ?? donationReceipt.createdAt, language)}</p>{donationReceipt.paymentReference ? <p>Reference: {donationReceipt.paymentReference}</p> : null}</div>{donationReceiptMessage ? <p className="hint" role="status">{donationReceiptMessage}</p> : null}<div className="actions-row" style={{ marginTop: 16 }}><button className="btn" type="button" onClick={() => void shareDonationReceipt(donationReceipt)}>{language === "ur" ? "رسید شیئر کریں" : "Share receipt"}</button><button className="btn-ghost" type="button" onClick={printDonationReceipt}>Download / Print receipt</button></div></Modal> : null}
            {donationReceipt ? <div id="donation-receipt-print"><h1>Apna Sajra · Donation receipt</h1><p>Receipt: SJ-{donationReceipt.id}</p><p>Donor: {donationReceipt.donorName}</p><p>Sajra ID: {donationReceipt.donorMemberId ? memberMap.get(donationReceipt.donorMemberId)?.uniqueId ?? "—" : "Visitor"}</p><p>Amount: ₹{formatNumber(donationReceipt.amount, language)}</p><p>Cause: {t(language, donationCauseLabelKey(donationReceipt.cause))}</p><p>Status: Successful</p><p>Date: {formatDate(donationReceipt.confirmedAt ?? donationReceipt.createdAt, language)}</p>{donationReceipt.paymentReference ? <p>Reference: {donationReceipt.paymentReference}</p> : null}</div> : null}
          </>
        );
      } else if (activeSection.key === "logs") {
        const typeLabelKeys = { member: "logTypeMember", user: "logTypeUser", gallery: "logTypeGallery" } as const;
        const actionLabelKeys = { added: "logActionAdded", updated: "logActionUpdated", deleted: "logActionDeleted", loggedIn: "logActionLoggedIn" } as const;
        const LOGS_PAGE_SIZE = 15;
        const memberLoginLogs: ActivityLogEntry[] = memberLoginHistory.map((entry) => ({
          id: -Number(entry.id),
          type: "member" as const,
          action: "loggedIn" as const,
          label: entry.memberName,
          actorEmail: entry.uniqueId,
          createdAt: entry.loggedInAt
        }));
        const allLogs = [...state.activityLog, ...memberLoginLogs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        const search = logsSearch.trim().toLocaleLowerCase();
        const combinedLogs = allLogs.filter((entry) => {
          if (logsType !== "all" && entry.type !== logsType) return false;
          const date = entry.createdAt.slice(0, 10);
          if (logsFrom && date < logsFrom) return false;
          if (logsTo && date > logsTo) return false;
          if (!search) return true;
          const user = state.users.find((candidate) => candidate.email?.trim().toLowerCase() === entry.actorEmail?.trim().toLowerCase());
          return [entry.label, entry.actorEmail, user?.name, user?.username, t(language, actionLabelKeys[entry.action]), t(language, typeLabelKeys[entry.type])]
            .some((value) => value?.toLocaleLowerCase().includes(search));
        });
        const logsTotalPages = Math.max(1, Math.ceil(combinedLogs.length / LOGS_PAGE_SIZE));
        const logsCurrentPage = Math.min(logsPage, logsTotalPages - 1);
        const pagedLogs = combinedLogs.slice(logsCurrentPage * LOGS_PAGE_SIZE, (logsCurrentPage + 1) * LOGS_PAGE_SIZE);
        sectionBody = (
          <>
          <div className="actions-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <span className="tree-sub">{t(language, "logHistorySubtitle")}</span>
            {isAdmin ? <button className="btn-ghost danger" type="button" disabled={clearLogsBusy || memberLoginHistoryLoading || (!allLogs.length && !memberLoginHistoryError)} onClick={() => void clearLogHistory()}>{clearLogsBusy ? t(language, "loadingLabel") : t(language, "clearLogHistoryButton")}</button> : null}
          </div>
          {clearLogsNotice ? <div className={clearLogsNotice === t(language, "logHistoryCleared") ? "notice" : "notice danger"}>{clearLogsNotice}</div> : null}
          <div className="actions-row admin-log-filters">
            <label className="admin-log-search"><span className="sr-only">{t(language, "logSearchLabel")}</span><input className="field" type="search" value={logsSearch} onChange={(event) => setLogsSearch(event.target.value)} placeholder={t(language, "logSearchPlaceholder")} /></label>
            <label><span className="sr-only">{t(language, "logTypeFilterLabel")}</span><select className="field" value={logsType} onChange={(event) => setLogsType(event.target.value as typeof logsType)}><option value="all">{t(language, "allLogTypesLabel")}</option><option value="member">{t(language, "logTypeMember")}</option><option value="user">{t(language, "logTypeUser")}</option><option value="gallery">{t(language, "logTypeGallery")}</option></select></label>
            <label><span className="sr-only">{t(language, "logFromDateLabel")}</span><input className="field" type="date" aria-label={t(language, "logFromDateLabel")} value={logsFrom} max={logsTo || undefined} onChange={(event) => setLogsFrom(event.target.value)} /></label>
            <label><span className="sr-only">{t(language, "logToDateLabel")}</span><input className="field" type="date" aria-label={t(language, "logToDateLabel")} value={logsTo} min={logsFrom || undefined} onChange={(event) => setLogsTo(event.target.value)} /></label>
            {(logsSearch || logsType !== "all" || logsFrom || logsTo) ? <button className="btn-ghost" type="button" onClick={() => { setLogsSearch(""); setLogsType("all"); setLogsFrom(""); setLogsTo(""); }}>{t(language, "clearFiltersButton")}</button> : null}
          </div>
          {memberLoginHistoryLoading ? <div className="empty loading-shimmer" role="status">{t(language, "loadingLabel")}</div> : null}
          {memberLoginHistoryError ? <div className="notice danger">{memberLoginHistoryError}</div> : null}
          {combinedLogs.length ? <div className="list">
            {pagedLogs.map((entry) => (
              <div key={entry.id} className="card" style={{ padding: 14 }}>
                <div className="tree-head">
                  <div>
                    <div className="tree-name">
                      {t(language, actionLabelKeys[entry.action])} {t(language, typeLabelKeys[entry.type])}: {entry.label}
                    </div>
                    <div className="tree-sub">
                      {formatDate(entry.createdAt, language)} | {entry.actorEmail ? (state.users.find((user) => user.email?.trim().toLowerCase() === entry.actorEmail?.trim().toLowerCase())?.name || state.users.find((user) => user.email?.trim().toLowerCase() === entry.actorEmail?.trim().toLowerCase())?.username || entry.actorEmail) : t(language, "systemActor")}
                    </div>
                    {entry.type === "member" && entry.memberBefore ? <details className="activity-change-details"><summary>{t(language, "savedVersionPrefix")} {entry.memberBefore.name}</summary><ul>{["name", "profession", "birthplace", "dob", "dod", "fatherId", "motherId"].map((field) => { const before = String((entry.memberBefore as unknown as Record<string, unknown>)[field] ?? "-"); const after = String((entry.memberAfter as unknown as Record<string, unknown> | null)?.[field] ?? "-"); return before !== after ? <li key={field}><strong>{field}</strong>: {before} -&gt; {after}</li> : null; })}</ul><button className="btn-ghost" type="button" onClick={() => restoreMemberVersion(entry)}>{t(language, "restoreVersionButton")}</button></details> : null}
                  </div>
                </div>
              </div>
            ))}
          </div> : <div className="empty">{allLogs.length ? t(language, "noLogMatches") : t(language, "noLogEntries")}</div>}
          {logsTotalPages > 1 ? (
            <div className="actions-row" style={{ marginTop: 14, justifyContent: "center" }}>
              <button className="btn-ghost" type="button" disabled={logsCurrentPage === 0} onClick={() => setLogsPage(logsCurrentPage - 1)}>{t(language, "previousButtonLabel")}</button>
              <span className="tree-sub">{formatNumber(logsCurrentPage + 1, language)} / {formatNumber(logsTotalPages, language)}</span>
              <button className="btn-ghost" type="button" disabled={logsCurrentPage >= logsTotalPages - 1} onClick={() => setLogsPage(logsCurrentPage + 1)}>{t(language, "nextButtonLabel")}</button>
            </div>
          ) : null}
          </>
        );
      } else if (activeSection.key === "backup") {
        const daysSinceBackup = lastBackupAt ? Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86400000) : null;
        const needsBackupReminder = daysSinceBackup === null || daysSinceBackup > BACKUP_REMINDER_DAYS;
        sectionBody = (
          <div className="list backup-actions">
            {needsBackupReminder ? (
              <div className="notice">
                {daysSinceBackup === null
                  ? t(language, "backupReminderNever")
                  : `${t(language, "backupReminderTitle")} ${t(language, "backupReminderPrefix")} ${formatDate(lastBackupAt, language)}`}
              </div>
            ) : null}
            <button className="btn" type="button" onClick={exportState}>{t(language, "downloadBackupButton")}</button>
            <button className="btn-ghost" type="button" onClick={exportMembersCsv}>{t(language, "exportMembersCsvButton")}</button>
            <button className="btn-ghost" type="button" onClick={triggerImport}>{t(language, "importBackupButton")}</button>
            <button className="btn-ghost" type="button" onClick={() => navigate({ page: "familyBook" })}>{t(language, "generateFamilyBookButton")}</button>
            <button className="btn-ghost danger" type="button" onClick={resetToEmpty}>{t(language, "resetArchiveButton")}</button>
            {importError ? <div className="notice danger">{importError}</div> : null}
            <input ref={importInputRef} type="file" accept="application/json,.json" hidden onChange={(e) => handleImportFile(e.target.files?.[0])} />
          </div>
        );
      } else if (activeSection.key === "analytics") {
        const maxDayCount = Math.max(1, ...(visitStats?.last7Days.map((day) => day.count) ?? [0]));
        sectionBody = !supabaseConfigured ? (
          <div className="empty">{t(language, "analyticsOfflineHint")}</div>
        ) : visitStatsLoading && !visitStats ? (
          <div className="empty loading-shimmer" role="status">{t(language, "loadingLabel")}</div>
        ) : visitStatsError ? (
          <div className="notice danger">{visitStatsError}</div>
        ) : (
          <>
            <div className="stat-grid">
              <StatCard value={state.visitorCount ?? 0} language={language} label={t(language, "totalVisitorsLabel")} />
              <StatCard value={visitStats?.today ?? 0} language={language} label={t(language, "todayVisitsLabel")} />
              <StatCard value={visitStats?.activeNow ?? 0} language={language} label={t(language, "activeNowLabel")} />
            </div>
            <LiveVisitorMap
              cities={liveCities}
              loading={liveCitiesLoading}
              error={liveCitiesError}
              language={language}
              onRefresh={() => { void fetchLiveVisitorCities().then(setLiveCities).catch((error) => setLiveCitiesError(error instanceof Error ? error.message : String(error))); }}
            />
            <div className="card" style={{ marginTop: 18, padding: 18 }}>
              <strong>{t(language, "visitsLast7DaysLabel")}</strong>
              <div className="analytics-bar-chart">
                {(visitStats?.last7Days ?? []).map((day) => (
                  <div key={day.date} className="analytics-bar-col">
                    <span className="analytics-bar-value">{formatNumber(day.count, language)}</span>
                    <div className="analytics-bar" style={{ height: `${Math.max(4, (day.count / maxDayCount) * 100)}%` }} />
                    <small>{new Date(`${day.date}T00:00:00`).toLocaleDateString(language === "ur" ? "ur-PK" : "en", { weekday: "short" })}</small>
                  </div>
                ))}
              </div>
            </div>
          </>
        );
      }

      return (
        <div className="admin-layout admin-layout-no-sidebar">
          <section className="section admin-main">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t(language, "eyebrowAdminConsole")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{activeSection.label}</h2>
                <p className="section-subtitle">{activeSection.subtitle}</p>
              </div>
              {sectionActions ? <div className="actions-row">{sectionActions}</div> : null}
            </div>
            {sectionBody}
          </section>
        </div>
      );
    }

    if (route.page === "about") {
      return (
        <section className="section">
          <span className="eyebrow">{t(language, "eyebrowAbout")}</span>
          <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "aboutTitle")}</h2>
          <p className="section-subtitle" style={{ marginTop: 12 }}>
            {t(language, "aboutParagraph")}
          </p>
          <div className="notice" style={{ marginTop: 18 }}>
            {t(language, "aboutNotice")}
          </div>
        </section>
      );
    }

    if (route.page === "settings") {
      return (
        <section className="section">
          <span className="eyebrow">{t(language, "eyebrowSettings")}</span>
          <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "settingsTitle")}</h2>
          <p className="section-subtitle" style={{ marginTop: 12 }}>{Capacitor.isNativePlatform() ? t(language, "settingsSubtitle") : t(language, "changePasswordSubtitle")}</p>
          <section className="card accessibility-settings" aria-labelledby="accessibility-settings-title">
            <h3 id="accessibility-settings-title">{language === "ur" ? "رسائی کی سہولت" : "Accessibility"}</h3>
            <label><span>{language === "ur" ? "متن کا سائز" : "Text size"}</span><select className="field" value={textScale} onChange={(event) => setTextScale(Number(event.target.value))}><option value="1">{language === "ur" ? "معیاری" : "Standard"}</option><option value="1.1">{language === "ur" ? "بڑا" : "Large"}</option><option value="1.2">{language === "ur" ? "زیادہ بڑا" : "Extra large"}</option></select></label>
            <label className="accessibility-motion-toggle"><input type="checkbox" checked={reduceMotion} onChange={(event) => setReduceMotion(event.target.checked)} /><span>{language === "ur" ? "حرکت کم کریں" : "Reduce motion"}</span></label>
          </section>
          {Capacitor.isNativePlatform() ? <AppUpdaterCard language={language} isAdmin={isAdmin} canReceiveAdminAlerts={isLoggedIn && (isAdmin || userRole === "editor" || userRole === "contributor")} /> : null}
          {isLoggedIn ? renderAccountSecuritySettings() : null}
          {isMemberLoggedIn && memberProfileSession ? <MemberPasswordSettings language={language} session={memberProfileSession} onSessionChange={setMemberProfileSession} /> : null}
          {isHeaderLoggedIn ? <div className="actions-row member-settings-logout"><button type="button" className="btn-ghost" onClick={isLoggedIn ? logout : logoutMemberProfile}>{t(language, "logoutButton")}</button></div> : null}
        </section>
      );
    }

    if (route.page === "call") return <FamilyCallsPage language={language} members={members} roomCode={route.roomCode} isAuthenticated={isMemberLoggedIn} memberId={isMemberLoggedIn ? memberSessionId : undefined} memberToken={isMemberLoggedIn ? memberProfileSession?.token : undefined} userName={navProfileName} onJoin={(roomCode) => navigate({ page: "call", roomCode })} onRequireLogin={() => navigate({ page: "admin" })} onLeave={() => navigate({ page: "home" })} />;

    if (route.page === "live") {
      const isUploadedVideo = state.liveStream?.kind === "upload" && Boolean(state.liveStream.url);
      const embedUrl = !isUploadedVideo && state.liveStream?.url ? getYouTubeEmbedUrl(state.liveStream.url) : null;
      return (
        <section className="section">
          <div className="section-head"><div>
            <span className="eyebrow">{t(language, "eyebrowLive")}</span>
            <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "liveTitle")}</h2>
            <p className="section-subtitle" style={{ marginTop: 12 }}>{t(language, "liveSubtitle")}</p>
          </div>{canAddLiveStreaming ? <button className="btn" type="button" onClick={() => { setLiveSetupOpen(true); setLiveNotice(""); }}>Add Live Streaming</button> : null}</div>

          {embedUrl || isUploadedVideo ? (
            <div className="card" style={{ marginTop: 18 }}>
              {state.liveStream?.title ? <h3 style={{ marginTop: 0 }}>{state.liveStream.title}</h3> : null}
              <div className="live-video-wrap">
                {isUploadedVideo ? (
                  <video src={state.liveStream!.url!} controls playsInline style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
                ) : (
                  <iframe
                    src={embedUrl!}
                    title={state.liveStream?.title || t(language, "liveTitle")}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    allowFullScreen
                  />
                )}
              </div>
              {state.liveStream?.updatedAt ? <div className="tree-sub" style={{ marginTop: 10 }}>{formatDate(state.liveStream.updatedAt, language)}</div> : null}
              {canAddLiveStreaming ? (
                <button className="btn-ghost danger" type="button" style={{ marginTop: 10 }} onClick={clearLiveStream}>{t(language, "liveRemoveButton")}</button>
              ) : null}
            </div>
          ) : (
            <div className="empty" style={{ marginTop: 18 }}>{t(language, "liveNoStreamBody")}</div>
          )}

          {canAddLiveStreaming && liveSetupOpen ? (
            <Modal title={t(language, "liveAdminSectionTitle")} onClose={() => setLiveSetupOpen(false)}>
            <div className="notice">
              <div className="form-grid" style={{ marginTop: 12 }}>
                <label className="span-12">
                  <span className="sr-only">{t(language, "liveTitleLabel")}</span>
                  <input
                    className="field"
                    placeholder={t(language, "liveTitlePlaceholder")}
                    value={liveTitleInput}
                    onChange={(e) => setLiveTitleInput(e.target.value)}
                  />
                </label>
                <label className="span-12">
                  <span className="sr-only">{t(language, "liveUrlLabel")}</span>
                  <input
                    className="field"
                    placeholder={t(language, "liveUrlPlaceholder")}
                    value={liveUrlInput}
                    onChange={(e) => setLiveUrlInput(e.target.value)}
                  />
                </label>
              </div>
              <div className="actions-row" style={{ marginTop: 12 }}>
                <button className="btn" type="button" disabled={!liveUrlInput.trim() || liveBusy} onClick={() => void publishLiveStream()}>
                  {liveBusy ? t(language, "sendingSuggestion") : t(language, "livePublishButton")}
                </button>
              </div>

              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--border, #ddd)" }}>
                <strong style={{ fontSize: "0.9rem" }}>{t(language, "liveOrUploadTitle")}</strong>
                <p className="hint" style={{ margin: "4px 0 10px" }}>{t(language, "liveOrUploadHint")}</p>
                <input
                  className="field"
                  type="file"
                  accept="video/*"
                  disabled={liveBusy}
                  onChange={(e) => void uploadLiveVideoFile(e.target.files?.[0])}
                />
              </div>

              {liveNotice ? <p className="hint" style={{ marginTop: 10 }}>{liveNotice}</p> : null}
            </div>
            </Modal>
          ) : null}
        </section>
      );
    }

    if (route.page === "guide") {
      return (
        <section className="section guide-section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "guideEyebrow")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "guideTitle")}</h2>
            </div>
          </div>
          <div className="guide-grid">
            <div className="guide-step">
              <span className="guide-step-number">1</span>
              <div className="tree-name">{t(language, "guideStep1Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep1Text")}</p>
            </div>
            <div className="guide-step">
              <span className="guide-step-number">2</span>
              <div className="tree-name">{t(language, "guideStep2Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep2Text")}</p>
            </div>
            <div className="guide-step">
              <span className="guide-step-number">3</span>
              <div className="tree-name">{t(language, "guideStep3Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep3Text")}</p>
            </div>
            <div className="guide-step">
              <span className="guide-step-number">4</span>
              <div className="tree-name">{t(language, "guideStep4Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep4Text")}</p>
            </div>
            <div className="guide-step">
              <span className="guide-step-number">5</span>
              <div className="tree-name">{t(language, "guideStep5Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep5Text")}</p>
            </div>
            <div className="guide-step">
              <span className="guide-step-number">6</span>
              <div className="tree-name">{t(language, "guideStep6Title")}</div>
              <p className="guide-step-text">{t(language, "guideStep6Text")}</p>
            </div>
          </div>
        </section>
      );
    }

    if (route.page === "roots") {
      return (
        <section className="section roots-elders-section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "eyebrowFounding")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "rootsEldersTitle")}</h2>
            </div>
            <button className="btn-ghost" type="button" onClick={() => navigate({ page: "tree" })}>{t(language, "openTreeLink")}</button>
          </div>
          {roots.length ? (
            <div className="roots-elders-grid">
              {roots.map((member) => (
                <MemberCard key={member.id} member={member} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
              ))}
            </div>
          ) : (
            <div className="empty">
              {t(language, "noRootsYet")}
            </div>
          )}
        </section>
      );
    }

    if (route.page === "sajraDaily") {
      return <SajraDaily isStaff={canManageFamilyFeatures} isAdminEditor={isLoggedIn} language={language} member={dailyMemberIdentity} />;
    }

    if (route.page === "ads") return canManageFamilyFeatures ? <BusinessAdsPage language={language} /> : <section className="section"><div className="notice danger">Sign in with an admin or permitted editor account to manage ads.</div></section>;

    if (route.page === "quiz" || route.page === "committees") {
      return <FamilyFeaturePages page={route.page} members={state.members} isStaff={canManageFamilyFeatures} canManage={canManageFamilyFeatures} memberId={isMemberLoggedIn && !memberProfileSession?.setupRequired ? Number(memberProfileSession?.member.id) : undefined} memberToken={isMemberLoggedIn && !memberProfileSession?.setupRequired ? memberProfileSession?.token : undefined} language={language} onBroadcast={broadcastFamilyFeature} onAdminAlert={(message) => void sendAdminAlertNotification("committee_join", message, null)} />;
    }

    if (route.page === "memory") {
      return (
        <section className="section in-memory-section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "eyebrowInMemory")}</span>
              <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "inMemoryTitle")}</h2>
              <p className="section-subtitle">{t(language, "inMemorySubtitle")}</p>
            </div>
          </div>
          {deceasedMembers.length ? (
            <div className="roots-elders-grid">
              {deceasedMembers.map((member) => (
                <MemberCard key={member.id} member={member} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
              ))}
            </div>
          ) : (
            <div className="empty">{t(language, "noInMemoryYet")}</div>
          )}
        </section>
      );
    }

    if (route.page === "dua") {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "eyebrowDua")}</span>
              <h1 className="section-title" style={{ marginTop: 12 }}>{t(language, "duaBoardTitle")}</h1>
              <p className="section-subtitle">{t(language, "duaBoardSubtitle")}</p>
            </div>
            <button className="btn" type="button" onClick={openDuaEditor}>{t(language, "postDuaButton")}</button>
          </div>
          {duaSent ? <p className="hint">{t(language, "duaSentMessage")}</p> : null}
          {openDuaRequests.length ? (
            <div className="list">
              {openDuaRequests.map((request) => (
                <div key={request.id} className="card announcement-card">
                  <div className="announcement-card-body">
                    <p className="announcement-message">{request.message}</p>
                    <div className="tree-sub">
                      {formatDate(request.createdAt, language)} | {request.requesterName || t(language, "anonymousSubmitter")}
                    </div>
                  </div>
                  {isAdmin ? (
                    <div className="actions-row">
                      <button className="btn-ghost" type="button" onClick={() => markDuaFulfilled(request.id)}>{t(language, "markDuaFulfilledButton")}</button>
                      <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteDuaRequest(request.id)} />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">{t(language, "noDuaRequestsYet")}</div>
          )}
          {fulfilledDuaRequests.length ? (
            <>
              <h2 className="section-title" style={{ marginTop: 28, fontSize: "1.1rem" }}>{t(language, "duaFulfilledTitle")}</h2>
              <div className="list">
                {fulfilledDuaRequests.map((request) => (
                  <div key={request.id} className="card announcement-card dua-fulfilled-card">
                    <div className="announcement-card-body">
                      <p className="announcement-message">{request.message}</p>
                      <div className="tree-sub">
                        {formatDate(request.createdAt, language)} | {request.requesterName || t(language, "anonymousSubmitter")}
                      </div>
                    </div>
                    {isAdmin ? <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => deleteDuaRequest(request.id)} /> : null}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </section>
      );
    }

    if (route.page === "update") {
      const targetMember = route.memberId ? state.members.find((candidate) => candidate.id === route.memberId) : undefined;
      if (!targetMember || (!updateLinkValid && !updateRequestSent) || !updateRequestDraft || updateRequestDraft.memberId !== targetMember.id) {
        return (
          <section className="section">
            <div className="empty">{updateLinkNotice || t(language, "updateLinkInvalid")}</div>
          </section>
        );
      }
      return (
        <section className="section profile-update-section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "updateYourProfileEyebrow")}</span>
              <h1 className="section-title" style={{ marginTop: 12 }}>{displayName(targetMember, language)}</h1>
              <p className="section-subtitle">{t(language, "updateYourProfileSubtitle")}</p>
            </div>
          </div>
          {updateRequestSent ? (
            <div className="notice success">{t(language, "updateRequestSentMessage")}</div>
          ) : (
            <div className="profile-update-form">
              <div className="profile-update-photo card">
                <img className="profile-update-avatar" src={photoSrc(updateRequestDraft.photo)} alt={displayName(targetMember, language)} />
                <label className="profile-update-label">
                  <span>{t(language, "uploadPhotoLabel")}</span>
                  <input type="file" accept="image/*" aria-label={t(language, "uploadPhotoLabel")} onChange={(e) => void handleUpdateRequestPhoto(e.target.files?.[0])} />
                </label>
              </div>
              <label className="profile-update-label">
                <span>{t(language, "professionLabel")}</span>
                <select className="select" value={updateRequestDraft.professionChoice} onChange={(e) => setUpdateRequestDraft((current) => current ? { ...current, professionChoice: e.target.value } : current)}>
                  <option value="">{t(language, "professionLabel")}, {t(language, "professionNone")}</option>
                  {PROFESSION_KEYS.map((key) => {
                    const short = professionShortLabel(language, key);
                    const full = professionLabel(language, key);
                    return <option key={key} value={key}>{short !== full ? `${short}   ${full}` : full}</option>;
                  })}
                  <option value={PROFESSION_OTHER}>{t(language, "professionOther")}</option>
                </select>
                {updateRequestDraft.professionChoice === PROFESSION_OTHER ? <input className="field" maxLength={80} placeholder={t(language, "professionOtherPlaceholder")} value={updateRequestDraft.professionOther} onChange={(e) => setUpdateRequestDraft((current) => current ? { ...current, professionOther: e.target.value } : current)} /> : null}
              </label>

              <label className="profile-update-label profile-update-bio">
                <span>{t(language, "bioLabel")}</span>
                <textarea className="textarea" placeholder={t(language, "bioLabel")} value={updateRequestDraft.bio} onChange={(e) => setUpdateRequestDraft((current) => current ? { ...current, bio: e.target.value } : current)} />
              </label>
              <section className="profile-publications-editor profile-update-bio">
                <div className="section-head"><div><h2>{t(language, "publicationsTitle")}</h2></div>
                  <button className="btn-ghost" type="button" disabled={updateRequestDraft.publications.length >= 12} onClick={() => setUpdateRequestDraft((current) => current ? { ...current, publications: [...current.publications, { title: "" }] } : current)}>{t(language, "addPublicationButton")}</button>
                </div>
                {updateRequestDraft.publications.map((item, index) => <PublicationFields key={index} item={item} language={language} onChange={(next) => setUpdateRequestDraft((current) => current ? { ...current, publications: current.publications.map((publication, i) => i === index ? next : publication) } : current)} onRemove={() => setUpdateRequestDraft((current) => current ? { ...current, publications: current.publications.filter((_, i) => i !== index) } : current)} onUploadAsset={uploadPublicationAsset} />)}
              </section>
              <div className="profile-update-actions">
                <button className="btn" type="button" disabled={updateRequestBusy || !updateLinkValid} onClick={() => void submitMemberUpdateRequest()}>
                  {updateRequestBusy ? t(language, "sendingSuggestion") : t(language, "sendUpdateRequestButton")}
                </button>
                <p className="hint">{t(language, "updateRequestPendingHint")}</p>
              </div>
            </div>
          )}
        </section>
      );
    }

    if (route.page === "familyBook") {
      return (
        <section className="section family-book-section">
          <div className="section-head no-print">
            <div>
              <span className="eyebrow">{t(language, "familyBookEyebrow")}</span>
              <h1 className="section-title" style={{ marginTop: 12 }}>{t(language, "familyBookTitle")}</h1>
              <p className="section-subtitle">{t(language, "familyBookHint")}</p>
            </div>
            <button className="btn" type="button" onClick={printPage}>{t(language, "printProfileButton")}</button>
          </div>

          <div className="family-book-cover">
            <h1>{displayAppName(state.appName, language)}</h1>
            <p>{t(language, "familyBookTitle")}</p>
            <p className="family-book-cover-meta">{formatDate(new Date().toISOString(), language)} | {t(language, "membersLabel")}: {formatNumber(state.members.length, language)}</p>
          </div>

          {familyBookGroups.map((group) => (
            <div key={group.generation} className="family-book-generation">
              <h2 className="family-book-generation-title">{t(language, "familyBookGenerationLabel")} {group.generation}</h2>
              <div className="family-book-entries">
                {group.members.map((member) => {
                  const parents = getParents(state.members, member);
                  const spouses = getSpouses(state.members, member);
                  const children = getChildren(state.members, member.id);
                  return (
                    <div key={member.id} className="family-book-entry">
                      <img className="avatar" src={photoSrc(member.photo)} alt={displayName(member, language)} />
                      <div className="family-book-entry-body">
                        <div className="tree-name">
                          {displayName(member, language)}
                          {member.uniqueId ? <span className="id-badge">{member.uniqueId}</span> : null}
                        </div>
                        <div className="tree-sub">
                          {member.birthplace || t(language, "noBirthplace")}
                          {member.profession?.trim() ? ` | ${professionLabel(language, member.profession.trim())}` : ""}
                        </div>
                        {member.dob ? <div className="tree-sub">{t(language, "bornWord")} {formatDate(member.dob, language)} ({formatHijriDate(member.dob, language)})</div> : null}
                        {member.dod ? <div className="tree-sub">{t(language, "diedWord")} {formatDate(member.dod, language)} ({formatHijriDate(member.dod, language)})</div> : null}
                        {parents.length ? <div className="tree-sub">{t(language, "parentsTitle")}: {parents.map((parent) => displayName(parent, language)).join(", ")}</div> : null}
                        {spouses.length ? <div className="tree-sub">{t(language, "spousesSuffix")}: {spouses.map((spouse) => displayName(spouse, language)).join(", ")}</div> : null}
                        {children.length ? <div className="tree-sub">{t(language, "childrenSuffix")}: {children.map((child) => displayName(child, language)).join(", ")}</div> : null}
                        {member.daughtersCount != null ? <div className="tree-sub">{t(language, "daughtersCountLabel")}: {formatNumber(member.daughtersCount, language)}</div> : null}
                        {member.bio ? <p className="family-book-bio">{member.bio}</p> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      );
    }

    if (route.page === "donations") {
      return (
        <section className="section">
          <div className="section-head">
            <div>
              <span className="eyebrow">{t(language, "donationsEyebrow")}</span>
              <h1 className="section-title" style={{ marginTop: 12 }}>{t(language, "donationsTitle")}</h1>
              <p className="section-subtitle">{t(language, "donationsSubtitle")}</p>
            </div>
          </div>
          {donationSent ? <p className="hint">{t(language, "donationSentMessage")}</p> : null}
          {DONATION_CAUSE_KEYS.length ? (
            <div className="donation-cause-grid">
              {DONATION_CAUSE_KEYS.map((cause) => {
                const target = Number(state.donationSettings.targetAmounts?.[cause] ?? 0);
                const raised = confirmedDonationTotals[cause];
                const reached = target > 0 && raised >= target;
                const isOpen = state.donationSettings.activeCauses.includes(cause) && !reached;
                return <div key={cause} className="card donation-cause-card">
                  <div className="donation-cause-heading"><strong>{t(language, donationCauseLabelKey(cause))}</strong><span className="donation-status-pill" data-status={isOpen ? "confirmed" : "failed"}>{isOpen ? "Open" : reached ? "Goal reached" : "Closed"}</span></div>
                  <p className="donation-cause-need">{state.donationSettings.causeNeeds?.[cause]?.trim() || "Support this family cause."}</p>
                  <div className="donation-cause-amounts"><span>Raised <strong>₹{formatNumber(raised, language)}</strong></span><span>Target <strong>{target > 0 ? `₹${formatNumber(target, language)}` : "Not set"}</strong></span></div>
                  {target > 0 ? <div className="donation-progress" role="progressbar" aria-label={`${t(language, donationCauseLabelKey(cause))} fundraising progress`} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(raised, target)}><span style={{ width: `${Math.min(raised / target * 100, 100)}%` }} /></div> : null}
                  <button className={isOpen ? "btn" : "btn-ghost"} type="button" disabled={!isOpen} onClick={() => openDonationForm(cause)}>{isOpen ? t(language, "donateButton") : "Donations closed"}</button>
                </div>;
              })}
            </div>
          ) : (
            <div className="empty">{t(language, "noDonationCausesActive")}</div>
          )}

          {isMemberLoggedIn || guestDonationIds.length ? <section className="donation-my-history"><div className="section-head" style={{ marginTop: 28 }}><div><h2 className="section-title" style={{ fontSize: "1.15rem" }}>{isMemberLoggedIn ? "My Donations" : "Your donation"}</h2><p className="section-subtitle">Your donation status and confirmed receipts.</p></div></div>{myDonationEntries.length ? <div className="donation-my-list">{myDonationEntries.map((entry) => <article key={entry.id} className="card donation-my-entry"><div><strong>{t(language, donationCauseLabelKey(entry.cause))}</strong><span className="donation-status-pill" data-status={entry.status}>{entry.status === "confirmed" ? "Successful" : entry.status === "failed" ? "Failed" : "Pending"}</span><small>{formatDate(entry.createdAt, language)}</small></div><strong>₹{formatNumber(entry.amount, language)}</strong>{entry.status === "confirmed" ? <button className="btn-ghost" type="button" onClick={() => { setDonationReceiptMessage(""); setDonationReceipt(entry); }}>Receipt</button> : null}</article>)}</div> : <div className="empty">Your donation record is being synced. Please refresh in a moment.</div>}</section> : null}

          <div className="section-head" style={{ marginTop: 32 }}>
            <div>
              <h2 className="section-title" style={{ fontSize: "1.15rem" }}>{t(language, "donationListTitle")}</h2>
              <p className="section-subtitle">{t(language, "donationTotalPrefix")} ₹{formatNumber(totalDonationAmount, language)}</p>
            </div>
          </div>
          {confirmedDonations.length ? (
            DONATION_CAUSE_KEYS.filter((cause) => confirmedDonationsByCause[cause].length).map((cause) => (
              <div key={cause} style={{ marginTop: 20 }}>
                <h3 className="section-title" style={{ fontSize: "1rem", marginBottom: 8 }}>
                  {t(language, donationCauseLabelKey(cause))} ({t(language, "donationTotalPrefix")} ₹{formatNumber(confirmedDonationsByCause[cause].reduce((sum, entry) => sum + entry.amount, 0), language)})
                </h3>
                <div className="list">
                  {confirmedDonationsByCause[cause].map((entry) => (
                    <div key={entry.id} className="card donation-entry-row">
                      <div>
                        <div className="tree-name">{entry.anonymous ? "Anonymous donor" : entry.donorName}</div>
                        <div className="tree-sub">{formatDate(entry.createdAt, language)}</div>
                      </div>
                      <strong>₹{formatNumber(entry.amount, language)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="empty">{t(language, "noDonationsYet")}</div>
          )}
          {donationReceipt ? <Modal title="Donation receipt" subtitle={`SJ-${donationReceipt.id}`} onClose={() => setDonationReceipt(null)}><div className="donation-receipt"><strong>Apna Sajra</strong><p>Donor: {donationReceipt.anonymous ? "Anonymous donor" : donationReceipt.donorName}</p><p>Amount: ₹{formatNumber(donationReceipt.amount, language)}</p><p>Cause: {t(language, donationCauseLabelKey(donationReceipt.cause))}</p><p>Status: Successful</p><p>Date: {formatDate(donationReceipt.confirmedAt ?? donationReceipt.createdAt, language)}</p></div>{donationReceiptMessage ? <p className="hint" role="status">{donationReceiptMessage}</p> : null}<div className="actions-row" style={{ marginTop: 16 }}><button className="btn" type="button" onClick={() => void shareDonationReceipt(donationReceipt)}>Share receipt</button><button className="btn-ghost" type="button" onClick={printDonationReceipt}>Download / Print receipt</button></div></Modal> : null}
          {donationReceipt ? <div id="donation-receipt-print"><h1>Apna Sajra · Donation receipt</h1><p>Receipt: SJ-{donationReceipt.id}</p><p>Donor: {donationReceipt.anonymous ? "Anonymous donor" : donationReceipt.donorName}</p><p>Amount: ₹{formatNumber(donationReceipt.amount, language)}</p><p>Cause: {t(language, donationCauseLabelKey(donationReceipt.cause))}</p><p>Status: Successful</p><p>Date: {formatDate(donationReceipt.confirmedAt ?? donationReceipt.createdAt, language)}</p></div> : null}
        </section>
      );
    }

    return (
      <>
        {!Capacitor.isNativePlatform() ? (
          <div className="download-app-banner no-print">
            <div>
              <strong>{t(language, "downloadAppBannerTitle")}</strong>
              <p>{t(language, "downloadAppBannerSubtitle")}</p>
            </div>
            <a className="btn" href="https://github.com/larrysm786786/sajra/releases/latest/download/Sajra.apk">{t(language, "downloadAppButton")}</a>
          </div>
        ) : null}
        <section className={`hero${Capacitor.isNativePlatform() ? " native-archive-hero" : ""}`}>
          <div className="home-slider-search">
            <div className="hero-search">
              <input id="home-member-search" ref={homeSearchInputRef} className="field" placeholder="Search member" value={homeSearchQuery} onChange={(e) => setHomeSearchQuery(e.target.value)} onFocus={() => setHomeSearchOpen(true)} onBlur={() => setHomeSearchOpen(false)} />
              <span className="home-slider-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.2 4.2"/></svg></span>
              {homeSearchOpen && homeSearchQuery.trim() ? (
                <div className="autocomplete-list">
                  {state.members.filter((member) => {
                    const needle = homeSearchQuery.trim().toLowerCase();
                    const searchable = [fullLabel(member, language), member.uniqueId, member.birthplace, member.profession].filter(Boolean).join(" ").toLowerCase();
                    return searchable.includes(needle);
                  }).slice(0, 8).map((member) => (
                    <button key={member.id} type="button" className="autocomplete-item" onMouseDown={(e) => { e.preventDefault(); setHomeSearchQuery(""); navigate({ page: "member", memberId: member.id }); }}>
                      {fullLabel(member, language)}{member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          {Capacitor.isNativePlatform() ? (
            <NativeArchiveSlider members={state.members} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
          ) : <>
            <span className="eyebrow">{t(language, "eyebrowHero")}</span>
            <h1 className="hero-legacy-title">{t(language, "heroLegacyTitleLine1")}<br />{t(language, "heroLegacyTitleLine2")}</h1>
            <p className="hero-legacy-copy">{t(language, "heroLegacyCopy")}</p>
            <ProfessionPhotoSlider members={state.members} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
          </>}
        </section>

        <SajraDailyPreview isStaff={isLoggedIn} language={language} member={dailyMemberIdentity} onOpen={() => navigate({ page: "sajraDaily" })} />

        {Capacitor.isNativePlatform() ? (
          <section className="native-home-menu section" aria-label={language === "ur" ? "ایپ مینو" : "App menu"}>
            <div className="native-home-menu-grid">
              {nativeHomeQuickLinks.filter((item) => !["home", "settings", "notifications", "guide", "about", "auth", "language", "theme"].includes(item.key)).map((item) => (
                <button key={item.key} type="button" className="native-home-menu-item" onClick={item.onClick} aria-label={item.label}>
                  <span className="native-home-menu-icon"><HomeMenuIcon itemKey={item.key} />{item.badge ? <span className="native-home-menu-badge">{item.badge > 99 ? "99+" : formatNumber(item.badge, language)}</span> : null}</span>
                  <span className="native-home-menu-label">{item.label}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {todayMemories.length ? <section className="section today-memories-section"><div className="section-head"><div><span className="eyebrow">{t(language, "familyMemoriesEyebrow")}</span><h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "onThisDayTitle")}</h2></div><button className="btn-ghost" onClick={() => navigate({ page: "notifications" })}>{t(language, "openFamilyCalendarButton")}</button></div><div className="today-memory-grid">{todayMemories.map((memory) => <button className="card today-memory-card" key={memory.id} onClick={() => memory.member ? navigate({ page: "member", memberId: memory.member.id }) : navigate({ page: "gallery" })}>{memory.image ? <img src={photoSrc(memory.image.src)} alt="" /> : null}<span><strong>{memory.title}</strong><small>{memory.kind.replace(/-/g, " ")}</small></span></button>)}</div></section> : null}
        {deceasedMembers.length ? (
          <section className="section in-memory-preview">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t(language, "eyebrowInMemory")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "inMemoryTitle")}</h2>
              </div>
              <button className="btn-ghost" onClick={() => navigate({ page: "memory" })}>{t(language, "viewAllButton")}</button>
            </div>
            <div className="member-grid">
              {deceasedMembers.slice(0, 6).map((member) => (
                <MemberCard key={member.id} member={member} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
              ))}
            </div>
          </section>
        ) : null}
        {(!Capacitor.isNativePlatform() || suggestionSent || myFamilyHint) ? <section className="hero-tools section">
          {!Capacitor.isNativePlatform() ? <div className="hero-actions">
            <button className="btn" type="button" onClick={() => navigate({ page: "tree" })}>{t(language, "openFamilyTreeButton")}</button>
          </div> : null}
          {suggestionSent ? <p className="hint">{t(language, "suggestionSentMessage")}</p> : null}
          {myFamilyHint ? <p className="hint">{myFamilyHint}</p> : null}
        </section> : null}

        {state.members.length ? (
          <section className="section">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t(language, "eyebrowInsights")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "insightsTitle")}</h2>
                <p className="section-subtitle">{t(language, "insightsSubtitle")}</p>
              </div>
            </div>
            <div className="stat-grid">
              <StatCard value={stats.members} language={language} label={t(language, "membersLabel")} />
              <StatCard value={familyInsights.generations} language={language} label={t(language, "generationsLabel")} />
              <StatCard value={familyInsights.male} language={language} label={t(language, "genderMale")} />
              <StatCard value={familyInsights.female} language={language} label={t(language, "genderFemale")} />
              {familyInsights.oldestLiving ? (
                <StatCard
                  value={calculateAge(familyInsights.oldestLiving.dob, familyInsights.oldestLiving.dod) ?? "-"}
                  language={language}
                  label={t(language, "oldestLivingLabel")}
                  hint={displayName(familyInsights.oldestLiving, language)}
                />
              ) : null}
            </div>
          </section>
        ) : null}

        {professionGroups.length ? (
          <section className="section">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t(language, "eyebrowProfessions")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "professionsTitle")}</h2>
                <p className="section-subtitle">{t(language, "professionsSubtitle")}</p>
              </div>
            </div>
            <div className="profession-grid">
              {professionGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  className={`stat-card profession-card${group.id === activeProfessionGroup?.id ? " active" : ""}`}
                  aria-pressed={group.id === activeProfessionGroup?.id}
                  onClick={() => setSelectedProfession((current) => (current === group.id ? null : group.id))}
                >
                  <span className="stat-value">{formatNumber(group.members.length, language)}</span>
                  <span className="muted" style={{ fontWeight: 700 }}>{group.label}</span>
                </button>
              ))}
            </div>
            {activeProfessionGroup ? (
              <div className="member-grid profession-members">
                {[...activeProfessionGroup.members].sort(sortMembers).map((member) => (
                  <MemberCard key={member.id} member={member} language={language} onOpen={(id) => navigate({ page: "member", memberId: id })} />
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {state.members.length > 1 ? (
          <section className="section">
            <div className="section-head">
              <div>
                <span className="eyebrow">{t(language, "eyebrowFamilyTree")}</span>
                <h2 className="section-title" style={{ marginTop: 12 }}>{t(language, "findSomeoneTitle")}</h2>
                <p className="section-subtitle">{t(language, "findSomeoneSubtitle")}</p>
              </div>
            </div>
            <div className="card-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div style={{ position: "relative" }}>
                <div className="muted" style={{ marginBottom: 8, fontWeight: 700 }}>{t(language, "relativeALabel")}</div>
                <input
                  className="field"
                  placeholder={t(language, "searchMembersPlaceholder")}
                  value={relativeASearch}
                  onChange={(e) => { setRelativeASearch(e.target.value); setRelativeAId(""); }}
                />
                {relativeASearch.trim() && !relativeAId ? (
                  <div className="autocomplete-list">
                    {state.members
                      .filter((member) => fullLabel(member, language).toLowerCase().includes(relativeASearch.trim().toLowerCase()))
                      .slice(0, 8)
                      .map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="autocomplete-item"
                          onMouseDown={(e) => { e.preventDefault(); setRelativeAId(String(member.id)); setRelativeASearch(fullLabel(member, language)); }}
                        >
                          {fullLabel(member, language)}
                          {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
              <div style={{ position: "relative" }}>
                <div className="muted" style={{ marginBottom: 8, fontWeight: 700 }}>{t(language, "relativeBLabel")}</div>
                <input
                  className="field"
                  placeholder={t(language, "searchMembersPlaceholder")}
                  value={relativeBSearch}
                  onChange={(e) => { setRelativeBSearch(e.target.value); setRelativeBId(""); }}
                />
                {relativeBSearch.trim() && !relativeBId ? (
                  <div className="autocomplete-list">
                    {state.members
                      .filter((member) => fullLabel(member, language).toLowerCase().includes(relativeBSearch.trim().toLowerCase()))
                      .slice(0, 8)
                      .map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="autocomplete-item"
                          onMouseDown={(e) => { e.preventDefault(); setRelativeBId(String(member.id)); setRelativeBSearch(fullLabel(member, language)); }}
                        >
                          {fullLabel(member, language)}
                          {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            </div>
            {relativeAId && relativeBId ? (
              <div className="notice" style={{ marginTop: 16 }}>
                {(() => {
                  const idA = Number(relativeAId);
                  const idB = Number(relativeBId);
                  const memberA = memberMap.get(idA);
                  const memberB = memberMap.get(idB);
                  if (!memberA || !memberB) return null;
                  const relation = findRelation(state.members, idA, idB);
                  if (relation === "same" || relation === "none") {
                    return <p>{t(language, RELATION_LABEL_KEYS[relation])}</p>;
                  }
                  return <p>{displayName(memberB, language)} {t(language, RELATION_LABEL_KEYS[relation])} {displayName(memberA, language)}.</p>;
                })()}
              </div>
            ) : null}
          </section>
        ) : null}
      </>
    );
  })();

  // On mobile, the hamburger menu contains direct links to every admin section and the
  // permitted quick actions. The same section links live in the desktop navbar dropdown.
  const isNativeApp = Capacitor.isNativePlatform();
  const isEditorUser = isLoggedIn && (userRole === "editor" || userRole === "contributor");
  const isDesktopEditorUser = isEditorUser && !isNativeApp;
  const isDesktopAdminUser = isAdmin && !isNativeApp;
  const isDesktopStaffUser = isDesktopEditorUser || isDesktopAdminUser;
  const nativeAdminLabels: Partial<Record<AdminSection, string>> = {
    members: t(language, "addMemberButton"),
    users: t(language, "addUserButton"),
    gallery: t(language, "addGalleryPhotoButton")
  };
  const editorMenuLinks: { key: string; label: string; badge?: number; onClick: () => void }[] = isEditorUser ? [
    { key: "overview", label: t(language, "adminNavOverview"), onClick: () => { navigate({ page: "admin" }); setAdminSection("overview"); } },
    ...(canAddMember || canEditMembers ? [{ key: "members", label: t(language, "addMemberButton"), onClick: () => { navigate({ page: "admin" }); setAdminSection("members"); } }] : []),
    ...(canAddGalleryPhoto || canReviewMemberGallery ? [{ key: "gallery", label: t(language, "addGalleryPhotoButton"), onClick: () => { navigate({ page: "admin" }); setAdminSection("gallery"); } }] : []),
    { key: "suggestions", label: t(language, "adminNavSuggestions"), badge: pendingSuggestionCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("suggestions"); } },
    ...(canReviewProfileUpdates || canReviewMemberGallery ? [{ key: "profileUpdates", label: t(language, "adminNavProfileUpdates"), badge: pendingProfileUpdateCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("profileUpdates"); } }] : []),
    ...(canManageDonations ? [{ key: "donations", label: t(language, "adminNavDonations"), badge: pendingDonationCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("donations"); } }] : []),
    { key: "quality", label: t(language, "adminNavQuality"), onClick: () => { navigate({ page: "admin" }); setAdminSection("quality"); } },
    ...(canManageAnalytics ? [{ key: "analytics", label: t(language, "adminNavAnalytics"), onClick: () => { navigate({ page: "admin" }); setAdminSection("analytics"); } }] : []),
    ...(canManageFamilyFeatures ? [{ key: "family-quiz", label: "Add Inami muqabla", onClick: () => navigate({ page: "quiz" }) }, { key: "family-committee", label: "Family committee", onClick: () => navigate({ page: "committees" }) }] : []),
    ...(canManageFamilyFeatures ? [{ key: "ads", label: "Add business", onClick: () => navigate({ page: "ads" }) }] : []),
    { key: "sajra-daily", label: "Daily Challenge", onClick: () => navigate({ page: "sajraDaily" }) },
    ...(canAddAnnouncement ? [{ key: "announcement", label: t(language, "postAnnouncementButton"), badge: notificationBadgeCount, onClick: () => navigate({ page: "notifications" }) }] : []),
    { key: "live", label: t(language, "navLiveLabel"), badge: unseenLiveStreamCount, onClick: () => navigate({ page: "live" }) },
    { key: "settings", label: t(language, "navSettingsLabel"), badge: isNativeApp && appUpdateAvailable ? 1 : 0, onClick: () => navigate({ page: "settings" }) }
  ] : [];
  const desktopAdminMenuLinks: { key: string; label: string; badge?: number; onClick: () => void }[] = isDesktopAdminUser ? [
    { key: "overview", label: "Dashboard", onClick: () => { navigate({ page: "admin" }); setAdminSection("overview"); } },
    { key: "family-meetings", label: "Family video meeting", onClick: () => { navigate({ page: "admin" }); setAdminSection("familyMeetings"); } },
    { key: "members", label: "Add Members", onClick: () => { navigate({ page: "admin" }); setAdminSection("members"); } },
    { key: "users", label: "Add Users", onClick: () => { navigate({ page: "admin" }); setAdminSection("users"); } },
    { key: "gallery", label: "Add Photos", onClick: () => { navigate({ page: "admin" }); setAdminSection("gallery"); } },
    { key: "suggestions", label: t(language, "adminNavSuggestions"), badge: pendingSuggestionCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("suggestions"); } },
    { key: "profileUpdates", label: t(language, "adminNavProfileUpdates"), badge: pendingProfileUpdateCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("profileUpdates"); } },
    { key: "quality", label: "Data quality", onClick: () => { navigate({ page: "admin" }); setAdminSection("quality"); } },
    { key: "logs", label: "Log History", onClick: () => { navigate({ page: "admin" }); setAdminSection("logs"); } },
    { key: "donations", label: "Add Donations", badge: pendingDonationCount, onClick: () => { navigate({ page: "admin" }); setAdminSection("donations"); } },
    { key: "family-quiz", label: "Add Inami muqabla", onClick: () => navigate({ page: "quiz" }) },
    { key: "sajra-daily", label: "Daily Challenge", onClick: () => navigate({ page: "sajraDaily" }) },
    { key: "ads", label: "Add business", onClick: () => navigate({ page: "ads" }) },
    { key: "family-committee", label: "Add Committee", onClick: () => navigate({ page: "committees" }) },
    { key: "live", label: "Add Live Streaming", badge: unseenLiveStreamCount, onClick: () => navigate({ page: "live" }) },
    { key: "tree", label: "Family Tree", onClick: () => navigate({ page: "tree" }) },
    { key: "my-family", label: "My Family", onClick: () => {
      if (isMemberLoggedIn && memberProfileSession) navigate({ page: "member", memberId: Number(memberProfileSession.member.id) });
      else goToMyFamily();
    } },
    { key: "roots", label: NAV_LABELS[language].roots, onClick: () => navigate({ page: "roots" }) },
    { key: "analytics", label: "Analytics", onClick: () => { navigate({ page: "admin" }); setAdminSection("analytics"); } },
    { key: "calendar", label: "Hijri Calendar", onClick: () => { setHijriCalendarDate(new Date()); setHijriCalendarOpen(true); } },
    { key: "language", label: "Language", onClick: () => setState((current) => ({ ...current, language: current.language === "ur" ? "en" : "ur" })) },
    { key: "theme", label: "Theme", onClick: () => setState((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" })) },
    { key: "backup", label: t(language, "backupCardTitle"), onClick: () => { navigate({ page: "admin" }); setAdminSection("backup"); } }
  ] : [];
  const mobileAdminLinks: { key: string; label: string; onClick: () => void; badge?: number }[] = isDesktopAdminUser
    ? desktopAdminMenuLinks
    : isLoggedIn
    ? [
        ...adminNavMenuItems.map((item) => ({
          key: `admin-${item.key}`,
          label: nativeAdminLabels[item.key] ?? item.label,
          badge: item.badge,
          onClick: () => { navigate({ page: "admin" }); setAdminSection(item.key); setPasswordChangeError(""); setPasswordChangeSuccess(false); }
        })),
        ...(canManageFamilyFeatures ? [
    { key: "family-quiz", label: "Add Inami muqabla", onClick: () => navigate({ page: "quiz" }) },
    { key: "sajra-daily", label: "Daily Challenge", onClick: () => navigate({ page: "sajraDaily" }) },
    { key: "ads", label: "Add business", onClick: () => navigate({ page: "ads" }) },
          { key: "family-committee", label: language === "ur" ? "خاندانی کمیٹی" : "Family Committee", onClick: () => navigate({ page: "committees" }) },
        ] : []),
        { key: "notifications", label: t(language, "postAnnouncementButton"), badge: notificationBadgeCount, onClick: () => navigate({ page: "notifications" }) },
        { key: "live", label: canAddLiveStreaming ? t(language, "addLiveStreamingLabel") : t(language, "navLiveLabel"), badge: unseenLiveStreamCount, onClick: () => navigate({ page: "live" }) },
        { key: "settings", label: t(language, "navSettingsLabel"), badge: isNativeApp && appUpdateAvailable ? 1 : 0, onClick: () => navigate({ page: "settings" }) }
      ]
    : [];

  const bellNotifications: BellNotification[] = isLoggedIn
    ? [
        ...(canReviewProfileUpdates ? state.memberUpdateRequests.filter((request) => request.status === "pending").map((request) => ({
          id: `profile-update-${request.id}`, title: t(language, "adminNavProfileUpdates"), message: request.memberName,
          createdAt: request.createdAt, onClick: () => { navigate({ page: "admin" }); setAdminSection("profileUpdates"); }
        })) : []),
        ...(canReviewMemberGallery && pendingMemberPhotoCount ? [{ id: "member-gallery-review", title: t(language, "adminNavProfileUpdates"), message: `${pendingMemberPhotoCount} member photo${pendingMemberPhotoCount === 1 ? "" : "s"} waiting for review`, onClick: () => { navigate({ page: "admin" }); setAdminSection("profileUpdates"); } }] : []),
        ...(canManageDonations ? pendingDonations.map((entry) => ({
          id: `donation-${entry.id}`, title: t(language, "donationsTitle"), message: `${entry.donorName} · ${t(language, donationCauseLabelKey(entry.cause))}`,
          createdAt: entry.createdAt, onClick: () => { navigate({ page: "admin" }); setAdminSection("donations"); }
        })) : []),
        ...state.suggestions.filter((suggestion) => suggestion.status === "pending" && (
          seenAdminSuggestionIds.includes(suggestion.id)
            ? suggestion.message.startsWith("Chatbot feedback (") && !seenChatbotFeedbackIds.includes(suggestion.id)
            : true
        )).map((suggestion) => ({
          id: `suggestion-${suggestion.id}`, title: t(language, "adminNavSuggestions"),
          message: `${suggestion.submitterName || suggestion.memberName || ""} - ${suggestion.message}`,
          createdAt: suggestion.createdAt, onClick: () => { navigate({ page: "admin" }); setAdminSection("suggestions"); }
        })),
        ...openDuaRequests.map((request) => ({
          id: `dua-${request.id}`, title: t(language, "duaBoardTitle"), message: `${request.requesterName || ""}${request.requesterName ? " · " : ""}${request.message}`,
          createdAt: request.createdAt, onClick: () => navigate({ page: "dua" })
        })),
        ...state.profileComments.filter((comment) => !seenGuestbookCommentIds.includes(comment.id)).map((comment) => ({
          id: `guestbook-${comment.id}`, title: t(language, "guestbookTitle"),
          message: `${comment.authorName || ""}${comment.authorName ? " · " : ""}${comment.message}`,
          createdAt: comment.createdAt, onClick: () => navigate({ page: "member", memberId: comment.memberId })
        }))
      ]
    : [
        ...memberResolutionAlerts.map((alert) => ({
          id: `member-resolution-${alert.id}`, title: language === "ur" ? "تجویز کی تازہ کاری" : "Suggestion update", message: alert.message,
          createdAt: alert.createdAt, onClick: () => navigate({ page: "notifications" })
        })),
        ...activeAnnouncements.map((announcement) => ({
          id: `announcement-${announcement.id}`, title: t(language, "navNotificationsLabel"), message: announcement.message,
          createdAt: announcement.createdAt, onClick: () => navigate({ page: announcement.targetPage ?? "notifications" })
        })),
        ...unseenFamilyEvents.map((event) => ({
          id: `event-${event.id}-${event.date.getFullYear()}`,
          title: event.kind === "birthday" ? t(language, "calendarBirthdayLabel") : t(language, "calendarRemembranceLabel"),
          message: displayName(event.member, language), createdAt: event.date.toISOString(), onClick: () => navigate({ page: "notifications" })
        })),
        ...(unseenLiveStreamCount && hasActiveLiveStream ? [{ id: `live-${state.liveStream?.updatedAt}`, title: t(language, "liveTitle"), message: state.liveStream?.title || state.liveStream?.url || "", createdAt: state.liveStream?.updatedAt || undefined, onClick: () => navigate({ page: "live" }) }] : []),
        ...state.donationSettings.activeCauses.filter((cause) => !seenDonationCauseKeys.includes(cause)).map((cause) => ({
          id: `cause-${cause}`, title: t(language, "donationsTitle"), message: t(language, donationCauseLabelKey(cause)), createdAt: undefined, onClick: () => navigate({ page: "donations" })
        })),
        ...(Capacitor.isNativePlatform() && appUpdateAvailable ? [{ id: "app-update", title: t(language, "navSettingsLabel"), message: "Check for updates", createdAt: undefined, onClick: () => navigate({ page: "settings" }) }] : [])
      ]
      .sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0))
      .slice(0, 30);

  function openBellNotifications() {
    setMobileNavOpen(false);
    setNotificationListOpen((open) => !open);
  }

  function openBellNotification(notification: BellNotification) {
    setNotificationListOpen(false);
    notification.onClick();
  }

  function focusHomeSearch() {
    setNotificationListOpen(false);
    setMobileNavOpen(false);
    navigate({ page: "home" });
    setHomeSearchOpen(true);
    window.setTimeout(() => homeSearchInputRef.current?.focus(), 80);
  }

  const calendarMonthStart = new Date(hijriCalendarDate.getFullYear(), hijriCalendarDate.getMonth(), 1);
  const calendarMonthDays = new Date(calendarMonthStart.getFullYear(), calendarMonthStart.getMonth() + 1, 0).getDate();
  const calendarDays = Array.from({ length: calendarMonthDays }, (_, index) => new Date(calendarMonthStart.getFullYear(), calendarMonthStart.getMonth(), index + 1));
  const calendarHeading = calendarMonthStart.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const firstHijriParts = hijriParts(calendarDays[0]);
  const lastHijriParts = hijriParts(calendarDays[calendarDays.length - 1]);
  const firstHijriMonth = HIJRI_URDU_MONTHS[firstHijriParts.month];
  const lastHijriMonth = HIJRI_URDU_MONTHS[lastHijriParts.month];
  const firstHijriYear = firstHijriParts.year;
  const lastHijriYear = lastHijriParts.year;
  const calendarHijriHeading = `${firstHijriMonth}${firstHijriMonth !== lastHijriMonth ? ` – ${lastHijriMonth}` : ""} ${firstHijriYear !== lastHijriYear ? `${toUrduDigits(firstHijriYear)}–` : ""}${toUrduDigits(lastHijriYear)} ہجری`;
  const calendarObservances = useMemo(() => getCalendarObservances(calendarMonthStart.getFullYear()), [calendarMonthStart.getFullYear()]);
  const calendarObservancesByDate = useMemo(() => {
    const byDate = new Map<string, CalendarObservance[]>();
    for (const observance of calendarObservances) byDate.set(observance.date, [...(byDate.get(observance.date) ?? []), observance]);
    return byDate;
  }, [calendarObservances]);
  const calendarMonthObservances = calendarObservances.filter((observance) => observance.date.startsWith(`${calendarMonthStart.getFullYear()}-${String(calendarMonthStart.getMonth() + 1).padStart(2, "0")}-`));
  const englishWeekdayFormatter = new Intl.DateTimeFormat("en", { weekday: "short" });
  const calendarWeekdays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(2024, 0, 7 + index);
    return englishWeekdayFormatter.format(day);
  });

  return (
    <div className={`app-shell${isNativeApp ? " native-app-shell" : ""}`} onTouchStart={handlePullTouchStart} onTouchMove={handlePullTouchMove} onTouchEnd={handlePullTouchEnd}>
      {pullStatus !== "idle" || pullDistance > 0 ? (
        <div
          className={`pull-refresh-indicator${pullStatus !== "idle" ? ` ${pullStatus}` : ""}`}
          style={pullStatus === "idle" ? { opacity: Math.min(1, pullDistance / 70), transform: `translateX(-50%) scale(${0.6 + Math.min(1, pullDistance / 70) * 0.4})` } : undefined}
        >
          <span className={`pull-refresh-spinner${pullStatus === "refreshing" ? " spinning" : ""}`} />
          {pullStatus === "done" ? t(language, "dataRefreshed") : pullStatus === "error" ? t(language, "saveFailed") : pullStatus === "refreshing" ? t(language, "refreshingData") : null}
        </div>
      ) : null}
      <header className="topbar">
        <a className="brand" href="#/home">
          <div className="brand-mark"><img src={import.meta.env.BASE_URL + "logo.jpg"} alt="" /></div>
          <div className="brand-title">
            <strong>{displayAppName(state.appName, language)}</strong>
          </div>
        </a>
        <span className="visitor-counter visitor-counter-mobile" title={t(language, "totalVisitorsLabel")} aria-label={`${t(language, "totalVisitorsLabel")}: ${state.visitorCount ?? 0}`}>
          <EyeIcon />
          {formatNumber(state.visitorCount ?? 0, language)}
        </span>
        {!isNativeApp ? <div className="notification-bell-wrap">
          <button
            type="button"
            className="notification-bell-btn"
            aria-label={t(language, "navNotificationsLabel")}
            title={t(language, "navNotificationsLabel")}
            aria-expanded={notificationListOpen}
            onClick={openBellNotifications}
          >
            <BellIcon />
            {notificationBellBadgeCount > 0 ? <span className="notification-bell-badge">{notificationBellBadgeCount > 99 ? "99+" : formatNumber(notificationBellBadgeCount, language)}</span> : null}
          </button>
          {notificationListOpen ? <>
            <button className="notification-list-dismiss" type="button" aria-label={language === "ur" ? "اطلاعات بند کریں" : "Close notifications"} onClick={() => setNotificationListOpen(false)} />
            <section className="notification-list-panel" aria-label={t(language, "navNotificationsLabel")}>
              <div className="notification-list-heading">
                <strong>{t(language, "navNotificationsLabel")}</strong>
                <button type="button" className="popup-close-button" onClick={() => setNotificationListOpen(false)} aria-label={language === "ur" ? "بند کریں" : "Close"}>×</button>
              </div>
              <div className="notification-list-items">
                {bellNotifications.length ? bellNotifications.map((notification) => (
                  <button className="notification-list-item" key={notification.id} type="button" onClick={() => openBellNotification(notification)}>
                    <strong>{notification.title}</strong>
                    <span>{notification.message}</span>
                    {notification.createdAt ? <small>{formatDate(notification.createdAt, language)}</small> : null}
                  </button>
                )) : <p className="notification-list-empty">{language === "ur" ? "ابھی کوئی نئی اطلاع نہیں ہے۔" : "No notifications right now."}</p>}
              </div>
            </section>
          </> : null}
        </div> : null}
        <button
          type="button"
          className={`hamburger-btn${mobileNavOpen ? " open" : ""}${isNativeApp ? " native-more-btn" : ""}`}
          aria-label={mobileNavOpen ? t(language, "ariaCloseMenu") : t(language, "ariaOpenMenu")}
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav className={`topnav${mobileNavOpen ? " open" : ""}${isLoggedIn ? " topnav-authed" : ""}${isNativeApp ? " native-menu-popover" : ""}`}>
          {isNativeApp ? (
            <div className="native-menu-options">
              <NavLink active={route.page === "guide"} onClick={() => { navigate({ page: "guide" }); setMobileNavOpen(false); }}><HomeMenuIcon itemKey="guide" />{NAV_LABELS[language].guide}</NavLink>
              <NavLink active={route.page === "about"} onClick={() => { navigate({ page: "about" }); setMobileNavOpen(false); }}><HomeMenuIcon itemKey="about" />{NAV_LABELS[language].about}</NavLink>
              <button type="button" className="navlink native-menu-option" onClick={() => setState((current) => ({ ...current, language: current.language === "ur" ? "en" : "ur" }))}><span><HomeMenuIcon itemKey="language" />{language === "ur" ? "English" : "Urdu"}</span></button>
              <button type="button" className="navlink native-menu-option" onClick={() => setState((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" }))}><span><HomeMenuIcon itemKey="theme" />{state.theme === "dark" ? "Light mode" : "Dark mode"}</span></button>
              <NavLink active={route.page === "settings"} badge={appUpdateAvailable ? 1 : 0} language={language} onClick={() => { navigate({ page: "settings" }); setMobileNavOpen(false); }}><HomeMenuIcon itemKey="settings" />{t(language, "navSettingsLabel")}</NavLink>
              {isHeaderLoggedIn ? <button
                type="button"
                className="navlink native-menu-auth"
                onClick={() => {
                  setMobileNavOpen(false);
                  if (isLoggedIn) logout();
                  else logoutMemberProfile();
                }}
              >
                {t(language, "logoutButton")}
              </button> : null}
            </div>
          ) : <>
          {isLoggedIn || isMemberLoggedIn ? (
            <button type="button" className="nav-profile-card" onClick={() => {
              if (isMemberLoggedIn && memberProfileSession) navigate({ page: "member", memberId: Number(memberProfileSession.member.id) });
              else goToMyFamily();
              setMobileNavOpen(false);
            }}>
              {navProfilePhoto ? (
                <img className="nav-profile-avatar" src={photoSrc(navProfilePhoto)} alt="" />
              ) : (
                <span className="nav-profile-avatar nav-profile-initials">{initialsOf(navProfileName || (isMemberLoggedIn ? (language === "ur" ? "سجرہ رکن" : "Sajra member") : t(language, isAdmin ? "adminOption" : "editorOption")))}</span>
              )}
              <span className="nav-profile-text">
                <span className="nav-profile-name">{navProfileName || (isMemberLoggedIn ? (language === "ur" ? "سجرہ رکن" : "Sajra member") : t(language, isAdmin ? "adminOption" : "editorOption"))}</span>
                <span className="nav-profile-role">
                  {isMemberLoggedIn
                    ? `${language === "ur" ? "سجرہ رکن" : "Sajra member"}${loggedInSajraMember?.uniqueId ? ` · ${loggedInSajraMember.uniqueId}` : ""}`
                    : t(language, isAdmin ? "adminOption" : "editorOption")}
                </span>
              </span>
            </button>
          ) : null}
          {isLoggedIn && !isDesktopStaffUser ? (
            <details className="topnav-admin-dropdown">
              <summary className="navlink">{t(language, "adminNavMenuLabel")} <span aria-hidden="true">⌄</span></summary>
              <div className="topnav-admin-dropdown-menu" role="menu" aria-label={t(language, "adminSidebarAria")}>
                {adminNavMenuItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    className={`navlink${route.page === "admin" && adminSection === item.key ? " active" : ""}`}
                    onClick={(event) => {
                      const dropdown = event.currentTarget.closest("details");
                      if (dropdown) dropdown.open = false;
                      navigate({ page: "admin" });
                      setAdminSection(item.key);
                      setPasswordChangeError("");
                      setPasswordChangeSuccess(false);
                    }}
                  >
                    <span>{item.label}</span>
                    {item.badge && item.badge > 0 ? <span className="nav-badge">{item.badge > 99 ? "99+" : formatNumber(item.badge, language)}</span> : null}
                  </button>
                ))}
              </div>
            </details>
          ) : null}
          {isDesktopEditorUser ? (
            <div className="topnav-staff-desktop-links">
              {editorMenuLinks.map((item) => (
                <button key={item.key} type="button" className="navlink" onClick={item.onClick}>
                  <span>{item.label}</span>
                  {item.badge ? <span className="nav-badge">{item.badge > 99 ? "99+" : formatNumber(item.badge, language)}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
          {isDesktopAdminUser ? (
            <div className="topnav-staff-desktop-links">
              {desktopAdminMenuLinks.map((item) => (
                <button key={item.key} type="button" className="navlink" onClick={item.onClick}>
                  <span>{item.label}</span>
                  {item.badge ? <span className="nav-badge">{item.badge > 99 ? "99+" : formatNumber(item.badge, language)}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
          {isLoggedIn ? (
            <div className="topnav-admin-links">
              {mobileAdminLinks.map((link) => (
                <button
                  key={link.key}
                  type="button"
                  className="navlink"
                  onClick={() => { link.onClick(); setMobileNavOpen(false); }}
                >
                  <span>{link.label}</span>{link.badge ? <span className="nav-badge">{link.badge > 99 ? "99+" : formatNumber(link.badge, language)}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
          <div className={`topnav-public-links${isDesktopStaffUser ? " topnav-staff-public-links" : ""}`}>
            <NavLink active={route.page === "home"} onClick={() => navigate({ page: "home" })}>{NAV_LABELS[language].home}</NavLink>
            {!isLoggedIn ? <NavLink active={route.page === "dua"} onClick={() => { navigate({ page: "dua" }); setMobileNavOpen(false); }}>{t(language, "postDuaButton")}</NavLink> : null}
            <NavLink active={route.page === "tree"} onClick={() => navigate({ page: "tree" })}>{NAV_LABELS[language].tree}</NavLink>
            <NavLink active={route.page === "member" && route.memberId === myMemberId} onClick={() => { goToMyFamily(); setMobileNavOpen(false); }}>{t(language, "myFamilyNavLabel")}</NavLink>
            <NavLink active={route.page === "roots"} onClick={() => navigate({ page: "roots" })}>{NAV_LABELS[language].roots}</NavLink>
            <NavLink active={route.page === "gallery"} onClick={() => navigate({ page: "gallery" })}>{NAV_LABELS[language].gallery}</NavLink>
            <NavLink active={familyReelsOpen} onClick={() => { setFamilyReelsOpen(true); setMobileNavOpen(false); }}>Apna Reels</NavLink>
            <NavLink active={route.page === "quiz"} onClick={() => navigate({ page: "quiz" })}>{canManageFamilyFeatures ? "Add Inami muqabla" : "Inami muqabla"}</NavLink>
            <NavLink active={route.page === "sajraDaily"} onClick={() => navigate({ page: "sajraDaily" })}>Daily Challenge</NavLink>
            <NavLink active={route.page === "committees"} onClick={() => navigate({ page: "committees" })}>{language === "ur" ? "Committee" : "Committee"}</NavLink>
            <NavLink active={route.page === "notifications"} badge={notificationBadgeCount} language={language} onClick={() => navigate({ page: "notifications" })}>{t(language, "navNotificationsLabel")}</NavLink>
            {state.donationSettings.activeCauses.length ? <NavLink active={route.page === "donations"} onClick={() => navigate({ page: "donations" })}>{t(language, "navDonationsLabel")}</NavLink> : null}
            <NavLink active={route.page === "live"} badge={unseenLiveStreamCount} language={language} onClick={() => navigate({ page: "live" })}>{canAddLiveStreaming ? t(language, "addLiveStreamingLabel") : t(language, "navLiveLabel")}</NavLink>
            {isMemberLoggedIn ? <NavLink active={route.page === "call"} onClick={() => navigate({ page: "call" })}>{language === "ur" ? "خاندانی ویڈیو کال" : "Family video call"}</NavLink> : null}
            <NavLink active={route.page === "guide"} onClick={() => navigate({ page: "guide" })}>{NAV_LABELS[language].guide}</NavLink>
            <NavLink active={route.page === "about"} onClick={() => navigate({ page: "about" })}>{NAV_LABELS[language].about}</NavLink>
            {isLoggedIn || isNativeApp || isMemberLoggedIn ? <NavLink active={route.page === "settings"} badge={isNativeApp && appUpdateAvailable ? 1 : 0} language={language} onClick={() => navigate({ page: "settings" })}>{t(language, "navSettingsLabel")}</NavLink> : null}
          </div>
          <div className="topnav-actions-mobile">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setState((current) => ({ ...current, language: current.language === "ur" ? "en" : "ur" }))}
            >
              {state.language === "ur" ? "EN" : "اردو"}
            </button>
            <button type="button" className="icon-btn" onClick={() => setState((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" }))}>
              {state.theme === "dark" ? "☾" : "☀"}
            </button>
            <button
              type="button"
              className="icon-btn hijri-calendar-trigger"
              aria-label={language === "ur" ? "ہجری کیلنڈر کھولیں" : "Open Hijri calendar"}
              title={language === "ur" ? "ہجری کیلنڈر" : "Hijri calendar"}
              onClick={() => { setMobileNavOpen(false); setHijriCalendarDate(new Date()); setHijriCalendarOpen(true); }}
            >
              <CalendarIcon />
            </button>
            {isHeaderLoggedIn ? (
              <button type="button" className="toggle" onClick={logout}>{t(language, "logoutButton")}</button>
            ) : (
              <button type="button" className="toggle" onClick={() => navigate({ page: "admin" })}>{t(language, "navLoginLabel")}</button>
            )}
          </div>
          </>}
        </nav>
        <div className="header-actions">
          <span className="visitor-counter" title={t(language, "totalVisitorsLabel")} aria-label={`${t(language, "totalVisitorsLabel")}: ${state.visitorCount ?? 0}`}>
            <EyeIcon />
            {formatNumber(state.visitorCount ?? 0, language)}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setState((current) => ({ ...current, language: current.language === "ur" ? "en" : "ur" }))}
          >
            {state.language === "ur" ? "EN" : "اردو"}
          </button>
          <button type="button" className="icon-btn" onClick={() => setState((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" }))}>
            {state.theme === "dark" ? "☾" : "☀"}
          </button>
          {isHeaderLoggedIn ? (
            <button type="button" className="toggle" onClick={logout}>{t(language, "logoutButton")}</button>
          ) : (
            <button type="button" className="toggle" onClick={() => navigate({ page: "admin" })}>{t(language, "navLoginLabel")}</button>
          )}
        </div>
      </header>

      <div id="quiz-header-countdown-slot" />
      <HeaderQuizCountdown language={language} />

      {mobileNavOpen && !isNativeApp ? <div className="nav-backdrop" onClick={() => setMobileNavOpen(false)} /> : null}

      <div
        key={`${route.page}${route.page === "admin" ? `-${adminSection}` : ""}`}
        className="app-page-transition"
      >
        {content}
      </div>
      {!isOnline ? <div className="offline-cache-banner" role="status"><strong>{language === "ur" ? "آف لائن موڈ" : "Offline mode"}</strong><span>{language === "ur" ? "محفوظ شدہ خاندانی معلومات دکھائی جا رہی ہیں؛ رابطہ واپس آنے پر مطابقت ہو جائے گی۔" : "Showing saved family data. Changes will sync when the connection returns."}</span></div> : null}
      {isNativeApp ? <nav className="native-bottom-bar" aria-label={language === "ur" ? "ایپ نیویگیشن" : "App navigation"}>
        <button type="button" className={`native-bottom-item native-bottom-home${route.page === "home" ? " active" : ""}`} aria-label={language === "ur" ? "ہوم" : "Home"} title={language === "ur" ? "ہوم" : "Home"} onClick={() => navigate({ page: "home" })}>
          <HomeNavIcon /><span className="native-bottom-label">{language === "ur" ? "ہوم" : "Home"}</span>
        </button>
        <button type="button" className={`native-bottom-item native-bottom-calendar${hijriCalendarOpen ? " active" : ""}`} aria-label={language === "ur" ? "کیلنڈر" : "Calendar"} title={language === "ur" ? "کیلنڈر" : "Calendar"} onClick={() => { setHijriCalendarDate(new Date()); setHijriCalendarOpen(true); }}>
          <CalendarIcon /><span className="native-bottom-label">{language === "ur" ? "کیلنڈر" : "Calendar"}</span>
        </button>
        <button type="button" className={`native-bottom-item native-bottom-reels${familyReelsOpen ? " active" : ""}`} aria-label="Apna Reels" title="Apna Reels" aria-haspopup="dialog" aria-expanded={familyReelsOpen} onClick={() => setFamilyReelsOpen(true)}>
          <ReelsNavIcon /><span className="native-bottom-label">{language === "ur" ? "اپنا ریلز" : "Apna Reels"}</span>
        </button>
        <button type="button" className="native-bottom-item native-bottom-search" aria-label={language === "ur" ? "تلاش" : "Search"} title={language === "ur" ? "تلاش" : "Search"} onClick={focusHomeSearch}>
          <SearchNavIcon /><span className="native-bottom-label">{language === "ur" ? "تلاش" : "Search"}</span>
        </button>
        <button type="button" className={`native-bottom-item native-bottom-alerts${route.page === "notifications" ? " active" : ""}`} aria-label={language === "ur" ? "اطلاعات" : "Alerts"} title={language === "ur" ? "اطلاعات" : "Alerts"} onClick={() => { setNotificationListOpen(false); navigate({ page: "notifications" }); }}>
          <span className="native-bottom-icon-wrap"><BellIcon />{notificationBadgeCount > 0 ? <span className="native-bottom-badge">{notificationBadgeCount > 99 ? "99+" : formatNumber(notificationBadgeCount, language)}</span> : null}</span><span className="native-bottom-label">{language === "ur" ? "اطلاعات" : "Alerts"}</span>
        </button>
        <button type="button" className={`native-bottom-item native-bottom-settings${route.page === "settings" ? " active" : ""}`} aria-label={language === "ur" ? "ترتیبات" : "Settings"} title={language === "ur" ? "ترتیبات" : "Settings"} onClick={() => navigate({ page: "settings" })}>
          <SettingsNavIcon /><span className="native-bottom-label">{language === "ur" ? "ترتیبات" : "Settings"}</span>
        </button>
        <button type="button" className={`native-bottom-item native-bottom-auth${isMemberLoggedIn && route.page === "member" && Number(route.memberId) === Number(memberProfileSession?.member.id) ? " active" : ""}`} aria-label={isMemberLoggedIn ? (language === "ur" ? "میرا پروفائل" : "My profile") : isHeaderLoggedIn ? t(language, "settingsTitle") : t(language, "navLoginLabel")} title={isMemberLoggedIn ? (language === "ur" ? "میرا پروفائل" : "My profile") : isHeaderLoggedIn ? t(language, "settingsTitle") : t(language, "navLoginLabel")} onClick={() => {
          if (isMemberLoggedIn && memberProfileSession) navigate({ page: "member", memberId: Number(memberProfileSession.member.id) });
          else if (isHeaderLoggedIn) navigate({ page: "settings" });
          else navigate({ page: "admin" });
        }}>
          <span className={`native-bottom-auth-avatar${isHeaderLoggedIn ? " is-authenticated" : ""}`}>
            {isHeaderLoggedIn ? (navProfilePhoto ? <img src={photoSrc(navProfilePhoto)} alt="" /> : <span>{initialsOf(navProfileName || t(language, isAdmin ? "adminOption" : isMemberLoggedIn ? "membersLabel" : "editorOption"))}</span>) : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0M19 8h4m-2-2v4" /></svg>}
          </span>
          {!isHeaderLoggedIn ? <span className="native-bottom-label">{t(language, "navLoginLabel")}</span> : null}
        </button>
        <button type="button" className={`native-bottom-item native-bottom-tree${route.page === "tree" ? " active" : ""}`} aria-label={t(language, "openFamilyTreeButton")} title={t(language, "openFamilyTreeButton")} onClick={() => navigate({ page: "tree" })}>
          <HomeMenuIcon itemKey="open-tree" /><span className="native-bottom-label">{t(language, "openFamilyTreeButton")}</span>
        </button>
      </nav> : null}
      <SajraChat appName={state.appName} language={language} members={state.members} onOpenMember={(id) => navigate({ page: "member", memberId: id })} onFeedback={submitChatFeedback} />

      {supabaseConfigured && (syncStatus === "error" || syncStatus === "conflict") ? (
        <p className="footer-note">
          {syncStatus === "error"
            ? `${t(language, "syncIssuePrefix")} ${t(language, syncMessageKey)} ${t(language, "syncIssueSuffix")}`
            : t(language, syncMessageKey)}
        </p>
      ) : null}

      {isLoggedIn && saveToast ? (
        <div className={`sync-toast ${saveToast.tone}`} role="status" aria-live="polite">{t(language, saveToast.key)}</div>
      ) : null}

      {familyReelsOpen ? <FamilyReels language={language} onClose={() => setFamilyReelsOpen(false)} onOpenMember={(id) => { setFamilyReelsOpen(false); navigate({ page: "member", memberId: id }); }} /> : null}
      {!canManageFamilyFeatures && route.page !== "ads" ? <AppFullscreenAd /> : null}

      {hijriCalendarOpen ? (
        <Modal className="hijri-calendar-modal" title="English · Hijri Calendar" subtitle={`Today: ${formatHijriUrdu(new Date())}`} onClose={() => setHijriCalendarOpen(false)}>
          <div className="hijri-calendar">
            <div className="hijri-calendar-toolbar">
              <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => {
                setHijriCalendarDate(new Date(calendarMonthStart.getFullYear(), calendarMonthStart.getMonth() - 1, 1));
              }}>‹</button>
              <div className="hijri-calendar-month-label">
                <strong>{calendarHeading}</strong>
                <span dir="rtl">{calendarHijriHeading}</span>
              </div>
              <button type="button" className="icon-btn" aria-label="Next month" onClick={() => {
                setHijriCalendarDate(new Date(calendarMonthStart.getFullYear(), calendarMonthStart.getMonth() + 1, 1));
              }}>›</button>
            </div>
            <div className="hijri-calendar-grid" role="grid" aria-label={calendarHeading}>
              {calendarWeekdays.map((weekday, index) => <span className="hijri-calendar-weekday" role="columnheader" key={`${weekday}-${index}`}>{weekday}</span>)}
              {Array.from({ length: calendarMonthStart.getDay() }, (_, index) => <span className="hijri-calendar-empty" key={`empty-${index}`} />)}
              {calendarDays.map((day) => {
                const hijriDay = toUrduDigits(hijriParts(day).day);
                const today = day.toDateString() === new Date().toDateString();
                const observances = calendarObservancesByDate.get(localDateKey(day)) ?? [];
                return (
                  <span className={`hijri-calendar-day${today ? " today" : ""}${observances.some((observance) => observance.kind === "hijri") ? " has-hijri" : ""}${observances.some((observance) => observance.kind === "holiday") ? " has-holiday" : ""}`} role="gridcell" aria-current={today ? "date" : undefined} key={day.toISOString()} title={`${formatHijriUrdu(day)}${observances.length ? ` · ${observances.map((observance) => observance.label).join(" · ")}` : ""}`}>
                    <span>{day.getDate()}</span>
                    <small dir="rtl">{hijriDay}</small>
                    {observances.length ? <i aria-hidden="true" /> : null}
                  </span>
                );
              })}
            </div>
            <div className="hijri-calendar-legend"><span><i className="legend-hijri" /> Islamic observance</span><span><i className="legend-holiday" /> Central Govt holiday</span></div>
            <section className="hijri-calendar-events" aria-label="Calendar observances and holidays">
              <h3>Observances &amp; government holidays</h3>
              {calendarMonthObservances.length ? calendarMonthObservances.map((observance) => {
                const [year, month, day] = observance.date.split("-").map(Number);
                const date = new Date(year, month - 1, day);
                return <div className={`hijri-calendar-event ${observance.kind}`} key={`${observance.date}-${observance.label}`}>
                  <time dateTime={observance.date}>{date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</time>
                  <span>{observance.label}</span>
                </div>;
              }) : <p className="hijri-calendar-no-events">No listed observances this month.</p>}
            </section>
          </div>
        </Modal>
      ) : null}

      {memberDraft ? (
        <Modal
          title={memberDraft.id ? t(language, "editMemberModalTitle") : t(language, "addMemberModalTitle")}
          subtitle={t(language, "memberModalSubtitle")}
          onClose={closeEditors}
        >
          <div className="form-grid">
            {memberDraft.id ? (
              <div className="span-12 muted" style={{ fontWeight: 700 }}>{t(language, "userIdPrefix")}: {state.members.find((m) => m.id === memberDraft.id)?.uniqueId}</div>
            ) : null}
            <label className="span-6">
              <span className="sr-only">{t(language, "nameLabel")}</span>
              <input className="field" placeholder={t(language, "nameLabel")} value={memberDraft.name} onChange={(e) => setMemberDraft((current) => current ? { ...current, name: e.target.value } : current)} />
            </label>
            <label className="span-4">
              <span className="sr-only">{t(language, "genderLabel")}</span>
              <select className="select" aria-label={t(language, "genderLabel")} value={memberDraft.gender} onChange={(e) => setMemberDraft((current) => current ? { ...current, gender: e.target.value as Gender } : current)}>
                <option value="male">{t(language, "genderMale")}</option>
                <option value="female">{t(language, "genderFemale")}</option>
              </select>
            </label>
            <label className="span-4">
              <span className="sr-only">{t(language, "ageWord")}</span>
              <input
                className="field"
                type="number"
                min="0"
                max="130"
                placeholder={t(language, "ageWord")}
                aria-label={t(language, "ageWord")}
                value={memberDraft.age}
                onChange={(e) => setMemberDraft((current) => current ? { ...current, age: e.target.value } : current)}
              />
            </label>
            <label className="span-6">
              <span className="sr-only">{t(language, "birthplaceLabel")}</span>
              <input className="field" placeholder={t(language, "birthplaceLabel")} value={memberDraft.birthplace} onChange={(e) => setMemberDraft((current) => current ? { ...current, birthplace: e.target.value } : current)} />
            </label>
            <label className="span-6">
              <span className="sr-only">{t(language, "daughtersCountLabel")}</span>
              <input
                className="field"
                type="number"
                min="0"
                max="30"
                placeholder={t(language, "daughtersCountLabel")}
                aria-label={t(language, "daughtersCountLabel")}
                value={memberDraft.daughtersCount}
                onChange={(e) => setMemberDraft((current) => current ? { ...current, daughtersCount: e.target.value } : current)}
              />
              <small className="muted">{t(language, "daughtersCountHint")}</small>
            </label>
            <label className="span-6">
              <span className="sr-only">{t(language, "professionLabel")}</span>
              <select className="select" aria-label={t(language, "professionLabel")} value={memberDraft.professionChoice} onChange={(e) => setMemberDraft((current) => current ? { ...current, professionChoice: e.target.value } : current)}>
                <option value="">{t(language, "professionLabel")}, {t(language, "professionNone")}</option>
                {PROFESSION_KEYS.map((key) => {
                  const short = professionShortLabel(language, key);
                  const full = professionLabel(language, key);
                  return (
                    <option key={key} value={key}>{short !== full ? `${short}   ${full}` : full}</option>
                  );
                })}
                <option value={PROFESSION_OTHER}>{t(language, "professionOther")}</option>
              </select>
            </label>
            {memberDraft.professionChoice === PROFESSION_OTHER ? (
              <label className="span-6">
                <span className="sr-only">{t(language, "professionOtherPlaceholder")}</span>
                <input className="field" placeholder={t(language, "professionOtherPlaceholder")} value={memberDraft.professionOther} onChange={(e) => setMemberDraft((current) => current ? { ...current, professionOther: e.target.value } : current)} />
              </label>
            ) : null}
            <label className="span-6">
              <span className="sr-only">{t(language, "photoUrlLabel")}</span>
              <input className="field" placeholder={t(language, "photoUrlLabel")} value={memberDraft.photo} onChange={(e) => setMemberDraft((current) => current ? { ...current, photo: e.target.value } : current)} />
            </label>
            <label className="span-12">
              <span className="sr-only">{t(language, "uploadPhotoLabel")}</span>
              <input
                className="field"
                type="file"
                accept="image/*"
                aria-label={t(language, "uploadPhotoLabel")}
                onChange={(e) => handleMemberPhoto(e.target.files?.[0])}
              />
            </label>
            {canAddToSlider ? <label className="span-12 hero-slider-admin-toggle"><span><strong>{t(language, "heroSliderToggleLabel")}</strong></span><input type="checkbox" checked={memberDraft.showInHeroSlider} disabled={!memberDraft.showInHeroSlider && !(Boolean(memberDraft.photo.trim()) && isSliderProfession(normalizeProfession(memberDraft.professionChoice === PROFESSION_OTHER ? memberDraft.professionOther : memberDraft.professionChoice)))} onChange={(event) => setMemberDraft((current) => current ? { ...current, showInHeroSlider: event.target.checked } : current)} /></label> : null}
            <label className="span-12">
              <span className="sr-only">{t(language, "bioLabel")}</span>
              <textarea className="textarea" placeholder={t(language, "bioLabel")} value={memberDraft.bio} onChange={(e) => setMemberDraft((current) => current ? { ...current, bio: e.target.value } : current)} />
            </label>
            <div className="span-6">
              <div className="muted" style={{ marginBottom: 10, fontWeight: 700 }}>{t(language, "fatherLabel")}</div>
              {memberDraft.fatherId ? (
                (() => {
                  const father = state.members.find((candidate) => candidate.id === Number(memberDraft.fatherId));
                  if (!father) return null;
                  return (
                    <div className="member-chip-list" style={{ marginBottom: 10 }}>
                      <button
                        type="button"
                        className="member-chip active"
                        onClick={() => setMemberDraft((current) => current ? { ...current, fatherId: "" } : current)}
                      >
                        {fullLabel(father, language)} {father.uniqueId ? `(${father.uniqueId})` : ""} x
                      </button>
                    </div>
                  );
                })()
              ) : null}
              <div style={{ position: "relative" }}>
                <input
                  className="field"
                  placeholder={t(language, "searchMembersPlaceholder")}
                  value={fatherSearchQuery}
                  onChange={(e) => setFatherSearchQuery(e.target.value)}
                />
                {fatherSearchQuery.trim() ? (
                  <div className="autocomplete-list">
                    {state.members
                      .filter((member) =>
                        member.gender === "male" &&
                        member.id !== memberDraft.id &&
                        `${fullLabel(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(fatherSearchQuery.trim().toLowerCase())
                      )
                      .slice(0, 8)
                      .map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="autocomplete-item"
                          onClick={() => {
                            setMemberDraft((current) => current ? { ...current, fatherId: String(member.id) } : current);
                            setFatherSearchQuery("");
                          }}
                        >
                          {fullLabel(member, language)}
                          {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="span-6">
              <div className="muted" style={{ marginBottom: 10, fontWeight: 700 }}>{t(language, "motherLabel")}</div>
              {memberDraft.motherId ? (
                (() => {
                  const mother = state.members.find((candidate) => candidate.id === Number(memberDraft.motherId));
                  if (!mother) return null;
                  return (
                    <div className="member-chip-list" style={{ marginBottom: 10 }}>
                      <button
                        type="button"
                        className="member-chip active"
                        onClick={() => setMemberDraft((current) => current ? { ...current, motherId: "" } : current)}
                      >
                        {fullLabel(mother, language)} {mother.uniqueId ? `(${mother.uniqueId})` : ""} x
                      </button>
                    </div>
                  );
                })()
              ) : null}
              <div style={{ position: "relative" }}>
                <input
                  className="field"
                  placeholder={t(language, "searchMembersPlaceholder")}
                  value={motherSearchQuery}
                  onChange={(e) => setMotherSearchQuery(e.target.value)}
                />
                {motherSearchQuery.trim() ? (
                  <div className="autocomplete-list">
                    {state.members
                      .filter((member) =>
                        member.gender === "female" &&
                        member.id !== memberDraft.id &&
                        fullLabel(member, language).toLowerCase().includes(motherSearchQuery.trim().toLowerCase())
                      )
                      .slice(0, 8)
                      .map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="autocomplete-item"
                          onClick={() => {
                            setMemberDraft((current) => current ? { ...current, motherId: String(member.id) } : current);
                            setMotherSearchQuery("");
                          }}
                        >
                          {fullLabel(member, language)}
                          {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="span-12">
              <div className="muted" style={{ marginBottom: 10, fontWeight: 700 }}>{t(language, "spousesFieldLabel")}</div>
              <div className="member-chip-list" style={{ marginBottom: memberDraft.spouseIds.length ? 10 : 0 }}>
                {memberDraft.spouseIds.map((id) => {
                  const member = state.members.find((candidate) => candidate.id === id);
                  if (!member) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      className="member-chip active"
                      onClick={() => setMemberDraft((current) => current ? {
                        ...current,
                        spouseIds: current.spouseIds.filter((sid) => sid !== id)
                      } : current)}
                    >
                      {fullLabel(member, language)} x
                    </button>
                  );
                })}
              </div>
              <div style={{ position: "relative" }}>
                <input
                  className="field"
                  placeholder={t(language, "searchMembersPlaceholder")}
                  value={spouseSearchQuery}
                  onChange={(e) => setSpouseSearchQuery(e.target.value)}
                />
                {spouseSearchQuery.trim() ? (
                  <div className="autocomplete-list">
                    {state.members
                      .filter((member) =>
                        member.id !== memberDraft.id &&
                        !memberDraft.spouseIds.includes(member.id) &&
                        fullLabel(member, language).toLowerCase().includes(spouseSearchQuery.trim().toLowerCase())
                      )
                      .slice(0, 8)
                      .map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          className="autocomplete-item"
                          onClick={() => {
                            setMemberDraft((current) => current ? { ...current, spouseIds: [...current.spouseIds, member.id] } : current);
                            setSpouseSearchQuery("");
                          }}
                        >
                          {fullLabel(member, language)}
                          {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          {!canSaveMember && memberDraft.id ? <p className="hint" style={{ marginTop: 10 }}>{t(language, "nameRequiredHint")}</p> : null}
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={!canSaveMember} onClick={saveMember}>{t(language, "saveMemberButton")}</button>
            <button className="btn-ghost" type="button" onClick={closeEditors}>{t(language, "cancelButton")}</button>
            {memberDraft.id && isAdmin ? <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} onClick={() => { deleteMember(memberDraft.id!); closeEditors(); }} /> : null}
          </div>
        </Modal>
      ) : null}

      {userDraft ? (
        <Modal
          title={userDraft.id ? t(language, "editUserModalTitle") : t(language, "addUserModalTitle")}
          subtitle={t(language, "userModalSubtitle")}
          onClose={closeEditors}
        >
          <div className="form-grid">
            <label className="span-6">
              {t(language, "usernameLabel")}
              <input className="field" value={userDraft.username} onChange={(e) => setUserDraft((current) => current ? { ...current, username: e.target.value } : current)} />
            </label>
            <label className="span-6">
              {t(language, "nameLabel")}
              <input className="field" value={userDraft.name} onChange={(e) => setUserDraft((current) => current ? { ...current, name: e.target.value } : current)} />
            </label>
            <label className="span-6">
              {t(language, "emailLabel")}
              <input type="email" className="field" autoComplete="off" value={userDraft.email} onChange={(e) => setUserDraft((current) => current ? { ...current, email: e.target.value } : current)} />
            </label>
            <label className="span-6">
              {t(language, "roleLabel")}
              <select className="select" value={userDraft.role} onChange={(e) => setUserDraft((current) => current ? { ...current, role: e.target.value as Role } : current)}>
                <option value="editor">{t(language, "editorOption")}</option>
                <option value="admin">{t(language, "adminOption")}</option>
              </select>
            </label>
            <label className="span-12">
              {t(language, userDraft.id ? "userPasswordEditLabel" : "userPasswordLabel")}
              <PasswordField
                value={userDraft.password}
                onChange={(value) => setUserDraft((current) => current ? { ...current, password: value } : current)}
                autoComplete="new-password"
                language={language}
              />
            </label>
            {userError ? <div className="notice danger span-12">{userError}</div> : null}
          </div>
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={userBusy} onClick={() => void saveUser()}>{userBusy ? t(language, "savingUser") : t(language, "saveUserButton")}</button>
            <button className="btn-ghost" type="button" onClick={closeEditors}>{t(language, "cancelButton")}</button>
            {userDraft.id ? <IconActionButton icon="delete" className="btn-ghost danger" label={t(language, "deleteButton")} disabled={userBusy} onClick={() => { void deleteUser(userDraft.id!); closeEditors(); }} /> : null}
          </div>
        </Modal>
      ) : null}

      {galleryDraft ? (
        <Modal
          title={galleryDraft.id ? t(language, "editGalleryModalTitle") : t(language, "addGalleryModalTitle")}
          subtitle={t(language, "galleryModalSubtitle")}
          onClose={closeEditors}
        >
          <div className="form-grid">
            <label className="span-12">
              {t(language, "photoUrlDataLabel")}
              <input className="field" value={galleryDraft.src} onChange={(e) => setGalleryDraft((current) => current ? { ...current, src: e.target.value } : current)} />
            </label>
            <label className="span-12">
              {t(language, "uploadImageLabel")}
              <input className="field" type="file" accept="image/*" onChange={(e) => handleGalleryFile(e.target.files?.[0])} />
            </label>
            <label className="span-12">
              {t(language, "captionLabel")}
              <input className="field" value={galleryDraft.caption} onChange={(e) => setGalleryDraft((current) => current ? { ...current, caption: e.target.value } : current)} />
            </label>
            <label className="span-12">
              {language === "ur" ? "البم / تقریب" : "Album / event"}
              <input className="field" value={galleryDraft.album} onChange={(e) => setGalleryDraft((current) => current ? { ...current, album: e.target.value } : current)} placeholder={language === "ur" ? "مثلاً: عید 2026" : "For example: Eid 2026"} maxLength={60} />
            </label>
          </div>
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" onClick={saveGallery}>{t(language, "savePhotoButton")}</button>
            <button className="btn-ghost" type="button" onClick={closeEditors}>{t(language, "cancelButton")}</button>
          </div>
        </Modal>
      ) : null}

      {suggestionDraft ? (
        <Modal title={t(language, "suggestEditModalTitle")} subtitle={t(language, "suggestEditModalSubtitle")} onClose={closeSuggestionEditor}>
          <div className="form-grid">
            <div className="span-12" style={{ position: "relative" }}>
              <div className="muted" style={{ marginBottom: 8, fontWeight: 700 }}>{t(language, "suggestionAboutLabel")}</div>
              <input
                className="field"
                placeholder={t(language, "suggestionAboutPlaceholder")}
                value={suggestionDraft.memberSearch}
                onChange={(e) => setSuggestionDraft((current) => current ? { ...current, memberSearch: e.target.value, memberId: "" } : current)}
              />
              {suggestionDraft.memberSearch.trim() && !suggestionDraft.memberId ? (
                <div className="autocomplete-list">
                  {state.members
                    .filter((member) => fullLabel(member, language).toLowerCase().includes(suggestionDraft.memberSearch.trim().toLowerCase()))
                    .slice(0, 8)
                    .map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="autocomplete-item"
                        onMouseDown={(e) => { e.preventDefault(); setSuggestionDraft((current) => current ? { ...current, memberId: String(member.id), memberSearch: fullLabel(member, language) } : current); }}
                      >
                        {fullLabel(member, language)}
                        {member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}
                      </button>
                    ))}
                </div>
              ) : null}
            </div>
            <label className="span-12">
              <span className="sr-only">{t(language, "suggestionMessageLabel")}</span>
              <textarea
                className="textarea"
                placeholder={t(language, "suggestionMessagePlaceholder")}
                value={suggestionDraft.message}
                onChange={(e) => setSuggestionDraft((current) => current ? { ...current, message: e.target.value } : current)}
              />
            </label>
            <label className="span-12">
              <span className="sr-only">{t(language, "suggestionNameLabel")}</span>
              <input
                className="field"
                placeholder={t(language, "suggestionNamePlaceholder")}
                value={suggestionDraft.submitterName}
                onChange={(e) => setSuggestionDraft((current) => current ? { ...current, submitterName: e.target.value } : current)}
              />
            </label>
          </div>
          {suggestionError ? <p className="hint error-hint">{suggestionError}</p> : null}
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={!suggestionDraft.message.trim() || suggestionBusy} onClick={() => void submitSuggestion()}>
              {suggestionBusy ? t(language, "sendingSuggestion") : t(language, "sendSuggestionButton")}
            </button>
            <button className="btn-ghost" type="button" onClick={closeSuggestionEditor}>{t(language, "cancelButton")}</button>
          </div>
        </Modal>
      ) : null}

      {duaDraft ? (
        <Modal title={t(language, "postDuaModalTitle")} subtitle={t(language, "postDuaModalSubtitle")} onClose={closeDuaEditor}>
          <div className="form-grid">
            <label className="span-12">
              <span className="sr-only">{t(language, "duaMessageLabel")}</span>
              <textarea
                className="textarea"
                placeholder={t(language, "duaMessagePlaceholder")}
                value={duaDraft.message}
                onChange={(e) => setDuaDraft((current) => current ? { ...current, message: e.target.value } : current)}
              />
            </label>
            <label className="span-12">
              <span className="sr-only">{t(language, "duaNameLabel")}</span>
              <input
                className="field"
                placeholder={t(language, "duaNamePlaceholder")}
                value={duaDraft.requesterName}
                onChange={(e) => setDuaDraft((current) => current ? { ...current, requesterName: e.target.value } : current)}
              />
            </label>
          </div>
          {duaError ? <p className="hint error-hint">{duaError}</p> : null}
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={!duaDraft.message.trim() || duaBusy} onClick={() => void submitDuaRequest()}>
              {duaBusy ? t(language, "sendingSuggestion") : t(language, "postDuaButton")}
            </button>
            <button className="btn-ghost" type="button" onClick={closeDuaEditor}>{t(language, "cancelButton")}</button>
          </div>
        </Modal>
      ) : null}

      {donationDraft ? (
        <Modal title={t(language, "donateModalTitle")} subtitle={t(language, donationCauseLabelKey(donationDraft.cause))} onClose={closeDonationForm}>
          <div className="form-grid">
            {isMemberLoggedIn ? <div className="span-12 donation-member-note"><strong>{loggedInSajraMember ? displayName(loggedInSajraMember, language) : donationDraft.donorName}</strong><span>{loggedInSajraMember?.uniqueId ?? "Family member"}</span></div> : <><label className="span-12"><span>Name (optional)</span><input className="field" maxLength={100} placeholder="Your name for the receipt" value={donationDraft.donorName} onChange={(event) => setDonationDraft((current) => current ? { ...current, donorName: event.target.value } : current)} /></label><label className="span-12"><span>Contact (optional)</span><input className="field" maxLength={100} placeholder="Phone or email for your receipt" value={donationDraft.donorContact} onChange={(event) => setDonationDraft((current) => current ? { ...current, donorContact: event.target.value } : current)} /></label></>}
            <label className="span-12" style={{ marginTop: 10 }}>
              <span>Donation amount (₹)</span><div className="donation-amount-picker">{[100, 500, 1000].map((amount) => <button key={amount} className={`donation-quick-amount${Number(donationDraft.amount) === amount ? " selected" : ""}`} type="button" onClick={() => setDonationDraft((current) => current ? { ...current, amount: String(amount) } : current)}>₹{formatNumber(amount, language)}</button>)}</div><input
                className="field"
                type="number"
                min="1"
                placeholder={t(language, "donationAmountPlaceholder")}
                aria-label={t(language, "donationAmountLabel")}
                value={donationDraft.amount}
                onChange={(e) => setDonationDraft((current) => current ? { ...current, amount: e.target.value } : current)}
              />
            </label>
            <label className="span-12 donation-anonymous-choice"><input type="checkbox" checked={donationDraft.anonymous} onChange={(event) => setDonationDraft((current) => current ? { ...current, anonymous: event.target.checked } : current)} /><span>Show my donation as anonymous in the public list</span></label>
            {state.donationSettings.upiId && Number(donationDraft.amount) > 0 ? (
              <div className="span-12">
                <button className="btn" type="button" onClick={openDonationUpiApp}>
                  {t(language, "donationPayWithUpiButton")}
                </button>
              </div>
            ) : null}
            {state.donationSettings.qrCodeImage || state.donationSettings.upiId ? (
              <div className="span-12 donation-qr-box">
                {state.donationSettings.qrCodeImage ? <img src={state.donationSettings.qrCodeImage} alt={t(language, "donationQrAlt")} /> : null}
                {state.donationSettings.upiId ? <p className="hint">{t(language, "donationUpiIdLabel")}: <strong>{state.donationSettings.upiId}</strong></p> : null}
                {!Capacitor.isNativePlatform() ? <p className="hint">{t(language, "donationPayThenSubmitHint")}</p> : null}
              </div>
            ) : null}
          </div>
          {donationError ? <p className="hint error-hint">{donationError}</p> : null}
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={!donationDraft.amount || Number(donationDraft.amount) <= 0 || donationBusy} onClick={() => void submitDonationForm()}>
              {donationBusy ? t(language, "sendingSuggestion") : t(language, "donationSubmitButton")}
            </button>
            <button className="btn-ghost" type="button" onClick={closeDonationForm}>{t(language, "cancelButton")}</button>
          </div>
        </Modal>
      ) : null}

      {qrCodeMember ? (
        <Modal title={t(language, "qrCodeModalTitle")} subtitle={displayName(qrCodeMember, language)} onClose={closeQrCode}>
          <div style={{ textAlign: "center" }}>
            {qrCodeDataUrl ? <img src={qrCodeDataUrl} alt={t(language, "qrCodeModalTitle")} style={{ width: 220, height: 220, borderRadius: 12 }} /> : null}
            <p className="hint" style={{ marginTop: 12 }}>{t(language, "qrCodeModalSubtitle")}</p>
            {qrCodeDataUrl ? (
              <a
                className="btn-ghost"
                href={qrCodeDataUrl}
                download={`sajra-${qrCodeMember.uniqueId || qrCodeMember.id}.png`}
                style={{ marginTop: 10, display: "inline-block" }}
              >
                {t(language, "downloadQrButton")}
              </a>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {announcementDraft ? (
        <Modal title={t(language, "postAnnouncementModalTitle")} subtitle={t(language, "postAnnouncementModalSubtitle")} onClose={closeAnnouncementEditor}>
          <div className="form-grid">
            <label className="span-12">
              <span className="sr-only">{t(language, "announcementMessageLabel")}</span>
              <textarea
                className="textarea"
                placeholder={t(language, "announcementMessagePlaceholder")}
                value={announcementDraft.message}
                onChange={(e) => setAnnouncementDraft((current) => current ? { ...current, message: e.target.value } : current)}
              />
            </label>
            <label className="span-6">
              <span className="sr-only">{t(language, "suggestionNameLabel")}</span>
              <input
                className="field"
                placeholder={t(language, "suggestionNamePlaceholder")}
                value={announcementDraft.authorName}
                onChange={(e) => setAnnouncementDraft((current) => current ? { ...current, authorName: e.target.value } : current)}
              />
            </label>
            <label className="span-6">
              <span className="sr-only">{t(language, "announcementExpiryLabel")}</span>
              <input
                className="field"
                type="date"
                aria-label={t(language, "announcementExpiryLabel")}
                value={announcementDraft.expiresAt}
                onChange={(e) => setAnnouncementDraft((current) => current ? { ...current, expiresAt: e.target.value } : current)}
              />
              <small className="muted">{t(language, "announcementExpiryHint")}</small>
            </label>
          </div>
          <div className="actions-row" style={{ marginTop: 18 }}>
            <button className="btn" type="button" disabled={!announcementDraft.message.trim() || announcementBusy} onClick={() => void submitAnnouncement()}>
              {announcementBusy ? t(language, "sendingSuggestion") : t(language, "postAnnouncementButton")}
            </button>
            <button className="btn-ghost" type="button" onClick={closeAnnouncementEditor}>{t(language, "cancelButton")}</button>
          </div>
        </Modal>
      ) : null}

      {lightboxImage ? (
        <div className="lightbox-backdrop" onClick={closeLightbox}>
          <div className="lightbox-toolbar" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="icon-btn" aria-label={t(language, "zoomOutLabel")} onClick={zoomOutLightbox}>−</button>
            <button type="button" className="icon-btn" onClick={() => { setZoomLevel(1); setPanOffset({ x: 0, y: 0 }); }}>{Math.round(zoomLevel * 100)}%</button>
            <button type="button" className="icon-btn" aria-label={t(language, "zoomInLabel")} onClick={zoomInLightbox}>+</button>
            <button type="button" className="close-btn popup-close-button" aria-label={t(language, "closeLabel")} onClick={closeLightbox}>×</button>
          </div>
          {state.gallery.length > 1 ? (
            <button type="button" className="lightbox-nav lightbox-nav-prev" aria-label={t(language, "previousLabel")} onClick={(e) => { e.stopPropagation(); goToAdjacentImage(-1); }}>‹</button>
          ) : null}
          <div
            className="lightbox-viewport"
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => {
              e.preventDefault();
              setZoomLevel((z) => Math.min(4, Math.max(0.5, Math.round((z - e.deltaY * 0.001) * 100) / 100)));
            }}
            onTouchStart={handleLightboxTouchStart}
            onTouchMove={handleLightboxTouchMove}
            onTouchEnd={handleLightboxTouchEnd}
          >
            <img
              src={photoSrc(lightboxImage.src)}
              alt={lightboxImage.caption ?? t(language, "galleryImageAlt")}
              style={{ transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})` }}
            />
          </div>
          {state.gallery.length > 1 ? (
            <button type="button" className="lightbox-nav lightbox-nav-next" aria-label={t(language, "nextLabel")} onClick={(e) => { e.stopPropagation(); goToAdjacentImage(1); }}>›</button>
          ) : null}
          {lightboxImage.caption ? (
            <div className="lightbox-caption" onClick={(e) => e.stopPropagation()}>{lightboxImage.caption}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
