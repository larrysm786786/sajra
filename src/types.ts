export type Language = "en" | "ur";
export type Theme = "light" | "dark";
export type Gender = "male" | "female";
export type Role = "admin" | "editor" | "contributor";
export type ViewKey = "home" | "tree" | "gallery" | "admin" | "member" | "branch" | "notifications" | "about" | "guide" | "roots" | "settings" | "live" | "memory" | "dua" | "update" | "memberProfile" | "familyBook" | "donations" | "quiz" | "committees" | "sajraDaily" | "ads" | "call";

export interface BookPublication {
  title: string;
  publisher?: string | null;
  year?: string | null;
  url?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  coverUrl?: string | null;
}

export interface Member {
  id: number;
  /** Stable, human-shareable identifier (e.g. "S00001"). Assigned once at creation and never reused. */
  uniqueId?: string | null;
  name: string;
  nameUr?: string | null;
  gender: Gender;
  dob?: string | null;
  dod?: string | null;
  birthplace?: string | null;
  /** A preset key from professions.ts (e.g. "doctor") or free text for anything else. */
  profession?: string | null;
  /** Whether an admin selected this member for the homepage professional photo slider. */
  showInHeroSlider?: boolean;
  /** How many daughters this member had, recorded as a count only (Sajra records sons individually but not daughters by name). */
  daughtersCount?: number | null;
  photo?: string | null;
  bio?: string | null;
  /** Free-form phone/WhatsApp/email, shown on the profile; set by the member themselves via the "update your own profile" link, or by an admin/editor. */
  contact?: string | null;
  email?: string | null;
  /** Optional books and other works displayed publicly on this member's profile. */
  publications?: BookPublication[];
  fatherId?: number | null;
  motherId?: number | null;
  spouseIds: number[];
  createdAt: string;
}

export interface BookPublication {
  title: string;
  publisher?: string | null;
  year?: string | null;
  /** External publisher or book information link. */
  url?: string | null;
  /** Public Supabase Storage URL for an uploaded PDF book. */
  fileUrl?: string | null;
  fileName?: string | null;
  /** Public Supabase Storage URL for the cover thumbnail. */
  coverUrl?: string | null;
}

/**
 * Abilities an admin can grant to a specific editor account, checked against its directory entry.
 */
export interface UserPermissions {
  addToSlider?: boolean;
  addAnnouncement?: boolean;
  addLiveStreaming?: boolean;
  addGallery?: boolean;
  addMember?: boolean;
  editMember?: boolean;
  reviewProfileUpdates?: boolean;
  manageDonations?: boolean;
  manageAnalytics?: boolean;
  manageFamilyFeatures?: boolean;
  reviewMemberGallery?: boolean;
}

/**
 * A directory label only, it does NOT grant login access. Real
 * authentication is handled entirely by Supabase Auth (see supabase.ts).
 * This just records who is considered an admin/editor for display purposes.
 */
export interface User {
  id: number;
  username: string;
  name?: string | null;
  email?: string | null;
  role: Role;
  permissions?: UserPermissions;
  createdAt: string;
}

export interface GalleryImage {
  id: number;
  src: string;
  caption?: string | null;
  album?: string | null;
  uploadedAt: string;
}

export type ActivityType = "member" | "user" | "gallery";
export type ActivityAction = "added" | "updated" | "deleted" | "loggedIn";

export interface ActivityLogEntry {
  id: number;
  type: ActivityType;
  action: ActivityAction;
  label: string;
  actorEmail?: string | null;
  memberBefore?: Member | null;
  memberAfter?: Member | null;
  memberRelatedBefore?: Member[];
  createdAt: string;
}

/** A correction or addition proposed by anyone (no login needed), for an admin to review. */
export interface Suggestion {
  id: number;
  memberId?: number | null;
  /** Snapshot of the member's name at submission time, kept even if the member is later renamed/removed. */
  memberName?: string | null;
  message: string;
  submitterName?: string | null;
  status: "pending" | "resolved";
  createdAt: string;
}

/** A notice posted by an admin or any visitor, shown to everyone on the home page. */
export interface Announcement {
  id: number;
  message: string;
  authorName?: string | null;
  /** Optional destination for feature announcements shown in the Notifications page and bell. */
  targetPage?: "quiz" | "committees";
  /** True for staff-created notices, shown with an "Admin" badge. */
  fromAdmin: boolean;
  /** ISO date; the announcement stops showing after this day if set. */
  expiresAt?: string | null;
  createdAt: string;
}

/** A message left on a member's profile (a memory, a birthday wish). Anyone can post one; only admins can remove one. */
export interface ProfileComment {
  id: number;
  memberId: number;
  message: string;
  authorName?: string | null;
  createdAt: string;
}

/**
 * A member's self-submitted change to their own photo/bio/contact, via the no-login "update your
 * own profile" link an admin/editor sends them. Needs an admin/editor to apply it before it
 * changes the real member record - the link itself grants no direct write access.
 */
export interface MemberUpdateRequest {
  id: number;
  memberId: number;
  /** Snapshot of the member's name at submission time, kept even if the member is later renamed. */
  memberName: string;
  name?: string | null;
  nameUr?: string | null;
  fatherId?: number | null;
  email?: string | null;
  photo?: string | null;
  bio?: string | null;
  contact?: string | null;
  profession?: string | null;
  publications?: BookPublication[];
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

/** A prayer request posted when someone is ill or in difficulty - separate from Announcements, open to anyone to post. */
export interface DuaRequest {
  id: number;
  message: string;
  requesterName?: string | null;
  status: "open" | "fulfilled";
  createdAt: string;
}

/** The current live video link (e.g. a YouTube stream of a family function), admin-only to set. */
export interface LiveStream {
  url: string | null;
  /** "youtube" embeds url as a YouTube player; "upload" plays it directly as a video file. */
  kind?: "youtube" | "upload" | null;
  title?: string | null;
  updatedAt: string | null;
}

/** The 5 fixed donation causes an admin/editor can open or close for public giving. */
export type DonationCauseKey = "sickMember" | "masjid" | "madarsa" | "iftari" | "sehri";

/**
 * Admin-set payment details (UPI QR and/or UPI ID) and which causes are currently open.
 * The app never processes the payment itself: donors pay in their UPI app, then report it here for
 * an admin/editor to confirm against the receiving account.
 */
export interface DonationSettings {
  activeCauses: DonationCauseKey[];
  /** Optional fundraising goal for each cause; zero or unset means no fixed target. */
  targetAmounts?: Partial<Record<DonationCauseKey, number>>;
  /** Short admin supplied explanation of each cause. */
  causeNeeds?: Partial<Record<DonationCauseKey, string>>;
  qrCodeImage?: string | null;
  upiId?: string | null;
}

/**
 * One donor's claimed payment for a cause. Starts "pending" (self-reported, unverified) and only
 * counts toward the public total/list once an admin/editor checks their own UPI account and marks
 * it "confirmed" - the app has no way to verify a payment happened on its own.
 */
export interface DonationEntry {
  id: number;
  cause: DonationCauseKey;
  donorMemberId?: number | null;
  /** Snapshot of the donor's name at submission time. */
  donorName: string;
  amount: number;
  status: "pending" | "confirmed" | "failed";
  anonymous?: boolean;
  donorContact?: string | null;
  createdAt: string;
  confirmedAt?: string | null;
  paymentReference?: string | null;
  note?: string | null;
  recordedBy?: string | null;
}

export interface DonationAuditEntry {
  id: number;
  donationId: number;
  donorName: string;
  action: "added" | "updated" | "confirmed" | "deleted";
  summary: string;
  actor: string;
  createdAt: string;
}

export interface AppState {
  appName: string;
  language: Language;
  theme: Theme;
  members: Member[];
  users: User[];
  gallery: GalleryImage[];
  activityLog: ActivityLogEntry[];
  visitorCount: number;
  suggestions: Suggestion[];
  announcements: Announcement[];
  liveStream: LiveStream;
  profileComments: ProfileComment[];
  duaRequests: DuaRequest[];
  memberUpdateRequests: MemberUpdateRequest[];
  donationSettings: DonationSettings;
  donationEntries: DonationEntry[];
  donationAuditLog: DonationAuditEntry[];
}

export interface TreeNode {
  member: Member;
  children: TreeNode[];
}
