import { Capacitor } from "@capacitor/core";
import type { ActivityAction, ActivityType, AppState, Gender, GalleryImage, Member, TreeNode, User } from "./types";
import { SAJRA_SEED_STATE } from "./seedState";
import { normalizeProfession } from "./professions";

/**
 * A shareable/scannable link always has to be the real public site, never window.location -
 * inside the Android app that's an internal WebView origin (e.g. https://localhost), which isn't
 * reachable from anywhere else and makes shared links and QR codes silently useless there.
 */
export function publicPageUrl(hashPath: string): string {
  const base = Capacitor.isNativePlatform() ? "https://larrysm786786.github.io/sajra/" : `${window.location.origin}${window.location.pathname}`;
  return `${base}#${hashPath}`;
}

export const STORAGE_KEY = "sajra-react-state-v1";

export function createEmptyState(): AppState {
  return {
    appName: "Apna Sajra",
    language: "en",
    theme: "light",
    members: [],
    users: [
      {
        id: 1,
        username: "admin",
        name: "Administrator",
        email: null,
        role: "admin",
        createdAt: new Date().toISOString()
      }
    ],
    gallery: [],
    activityLog: [],
    visitorCount: 0,
    suggestions: [],
    announcements: [],
    liveStream: { url: null, title: null, updatedAt: null },
    profileComments: [],
    duaRequests: [],
    memberUpdateRequests: [],
    donationSettings: { activeCauses: [], qrCodeImage: null, upiId: null },
    donationEntries: []
  };
}

function finalizeState(state: AppState): AppState {
  return {
    ...state,
    members: assignMissingUniqueIds(state.members),
    activityLog: Array.isArray(state.activityLog) ? state.activityLog : [],
    visitorCount: typeof state.visitorCount === "number" ? state.visitorCount : 0,
    suggestions: Array.isArray(state.suggestions) ? state.suggestions : [],
    announcements: Array.isArray(state.announcements) ? state.announcements : [],
    liveStream: state.liveStream && typeof state.liveStream === "object" ? state.liveStream : { url: null, title: null, updatedAt: null },
    profileComments: Array.isArray(state.profileComments) ? state.profileComments : [],
    duaRequests: Array.isArray(state.duaRequests) ? state.duaRequests : [],
    memberUpdateRequests: Array.isArray(state.memberUpdateRequests) ? state.memberUpdateRequests : [],
    donationSettings: state.donationSettings && typeof state.donationSettings === "object"
      ? { activeCauses: Array.isArray(state.donationSettings.activeCauses) ? state.donationSettings.activeCauses : [], qrCodeImage: state.donationSettings.qrCodeImage ?? null, upiId: state.donationSettings.upiId ?? null }
      : { activeCauses: [], qrCodeImage: null, upiId: null },
    donationEntries: Array.isArray(state.donationEntries) ? state.donationEntries : []
  };
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return finalizeState(cloneState(SAJRA_SEED_STATE));
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return finalizeState({
      ...cloneState(SAJRA_SEED_STATE),
      ...parsed,
      members: Array.isArray(parsed.members) ? parsed.members.map(normalizeMember) : [],
      users: Array.isArray(parsed.users) ? parsed.users.map(normalizeUser) : cloneState(SAJRA_SEED_STATE).users,
      gallery: Array.isArray(parsed.gallery) ? parsed.gallery.map(normalizeGalleryImage) : []
    });
  } catch {
    return finalizeState(cloneState(SAJRA_SEED_STATE));
  }
}

/**
 * This local copy (photos and all) is just an instant-load/offline cache - Supabase is the real
 * source of truth. With 250+ members and their photos, the JSON can pass the browser's ~5-10MB
 * localStorage quota; setItem throws synchronously when it does, and since this runs inside a
 * plain useEffect with no Error Boundary around the app, an uncaught throw here used to take the
 * whole page down to a blank white screen on the very next render - most visibly right after
 * adding a member's photo, the single biggest addition to that JSON. Best-effort only: if the
 * local cache can't be written, the app keeps working purely off Supabase.
 */
export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota exceeded or storage blocked - not fatal, Supabase already has (or will get) this save.
  }
}

export function nextId<T extends { id: number }>(items: T[]): number {
  return items.length ? Math.max(...items.map((item) => item.id)) + 1 : 1;
}

export function formatDate(value?: string | null, language: AppState["language"] = "en"): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  // The "-u-nu-arabext" extension forces the Extended Arabic-Indic digit shapes Urdu actually uses
  // (۰۱۲۳...) - the "ur" locale's own default numbering system still renders plain 0-9, and plain
  // "-u-nu-arab" gives the different Arabic-Indic shapes (٠١٢٣...) used for Arabic, not Urdu.
  return date.toLocaleDateString(language === "ur" ? "ur-u-nu-arabext" : "en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/** Renders a plain number (age, count, id) in Urdu's own digit shapes (۰۱۲۳...) for Urdu, Latin digits otherwise. */
export function formatNumber(value: number | string, language: AppState["language"] = "en"): string {
  if (language !== "ur") return String(value);
  return new Intl.NumberFormat("ur-u-nu-arabext", { useGrouping: false }).format(Number(value));
}

export function calculateAge(dob?: string | null, dod?: string | null): number | null {
  if (!dob) return null;
  const born = new Date(dob);
  const end = dod ? new Date(dod) : new Date();
  if (Number.isNaN(born.getTime()) || Number.isNaN(end.getTime())) return null;
  let age = end.getFullYear() - born.getFullYear();
  const month = end.getMonth() - born.getMonth();
  if (month < 0 || (month === 0 && end.getDate() < born.getDate())) age -= 1;
  return age;
}

const HIJRI_MONTHS_EN = [
  "Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Awwal", "Jumada al-Thani",
  "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhu al-Qidah", "Dhu al-Hijjah"
];
const HIJRI_MONTHS_UR = [
  "محرم", "صفر", "ربیع الاول", "ربیع الثانی", "جمادی الاول", "جمادی الثانی",
  "رجب", "شعبان", "رمضان", "شوال", "ذیقعد", "ذوالحجہ"
];

/**
 * Tabular ("Kuwaiti algorithm") Gregorian-to-Hijri conversion - an arithmetic approximation, not
 * based on actual moon sighting, so it can land a day off from a locally-announced Hijri date.
 * That's the standard tradeoff every generic Hijri-date display (not tied to one country's
 * religious authority) makes, since there's no single globally-agreed sighting to defer to.
 */
export function gregorianToHijri(value?: string | null): { day: number; month: number; year: number } | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  let jdn = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  jdn = jdn - 1948440 + 10632;
  const n = Math.floor((jdn - 1) / 10631);
  jdn = jdn - 10631 * n + 354;
  const j = Math.floor((10985 - jdn) / 5316) * Math.floor((50 * jdn) / 17719) + Math.floor(jdn / 5670) * Math.floor((43 * jdn) / 15238);
  jdn = jdn - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
  const month = Math.floor((24 * jdn) / 709);
  const day = jdn - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return { day, month, year };
}

export function formatHijriDate(value?: string | null, language: AppState["language"] = "en"): string {
  const hijri = gregorianToHijri(value);
  if (!hijri) return "";
  const monthName = (language === "ur" ? HIJRI_MONTHS_UR : HIJRI_MONTHS_EN)[hijri.month - 1] ?? "";
  return language === "ur"
    ? `${formatNumber(hijri.day, language)} ${monthName} ${formatNumber(hijri.year, language)} ہجری`
    : `${hijri.day} ${monthName} ${hijri.year} AH`;
}

export function displayName(member: Member, language: AppState["language"] = "en"): string {
  if (language === "en") return member.name;
  return member.nameUr?.trim() ? member.nameUr : transliterateNameToUrdu(member.name);
}

/** A readable Urdu-script fallback for member names that have no manually entered Urdu spelling. */
function transliterateNameToUrdu(name: string): string {
  const digraphs: Record<string, string> = {
    kh: "خ", gh: "غ", sh: "ش", ch: "چ", th: "تھ", dh: "دھ", ph: "ف", bh: "بھ",
    zh: "ژ", aa: "ا", ee: "ی", oo: "و", ou: "و", ai: "ے", ei: "ے",
  };
  const letters: Record<string, string> = {
    a: "ا", b: "ب", c: "ک", d: "د", e: "ی", f: "ف", g: "گ", h: "ہ", i: "ی",
    j: "ج", k: "ک", l: "ل", m: "م", n: "ن", o: "و", p: "پ", q: "ق", r: "ر",
    s: "س", t: "ت", u: "و", v: "و", w: "و", x: "کس", y: "ی", z: "ز",
  };
  const input = name.toLowerCase();
  let output = "";
  for (let i = 0; i < input.length;) {
    const pair = input.slice(i, i + 2);
    if (digraphs[pair]) {
      output += digraphs[pair];
      i += 2;
      continue;
    }
    const char = input[i];
    output += letters[char] ?? char;
    i += 1;
  }
  return output;
}

function uniqueIdNumber(uniqueId?: string | null): number {
  const match = /^S(\d+)$/.exec(uniqueId ?? "");
  return match ? Number(match[1]) : 0;
}

export function formatUniqueId(n: number): string {
  return `S${String(n).padStart(5, "0")}`;
}

export function nextUniqueId(members: Member[]): string {
  const max = members.reduce((acc, member) => Math.max(acc, uniqueIdNumber(member.uniqueId)), 0);
  return formatUniqueId(max + 1);
}

/** Backfills a stable S00001-style id for any member that doesn't have one yet, in id order. */
export function assignMissingUniqueIds(members: Member[]): Member[] {
  let next = members.reduce((acc, member) => Math.max(acc, uniqueIdNumber(member.uniqueId)), 0);
  const missingIds = [...members]
    .filter((member) => !member.uniqueId)
    .sort((a, b) => a.id - b.id)
    .map((member) => member.id);
  if (!missingIds.length) return members;

  const assigned = new Map<number, string>();
  missingIds.forEach((id) => {
    next += 1;
    assigned.set(id, formatUniqueId(next));
  });

  return members.map((member) => (assigned.has(member.id) ? { ...member, uniqueId: assigned.get(member.id) } : member));
}

/** Appends an entry to the activity log, keeping only the most recent 200. */
export function pushActivityLog(
  state: AppState,
  entry: { type: ActivityType; action: ActivityAction; label: string; actorEmail?: string | null; memberBefore?: Member | null; memberAfter?: Member | null; memberRelatedBefore?: Member[] }
): AppState {
  // Activity history should describe edits, not keep a second copy of media files or
  // preserve storage links after an admin permanently removes those files.
  const withoutMedia = (member: Member | null | undefined): Member | null | undefined => member ? {
    ...member,
    photo: null,
    publications: (member.publications ?? []).map((publication) => ({ ...publication, fileUrl: null, coverUrl: null }))
  } : member;
  const cleanEntry = (item: AppState["activityLog"][number]) => ({
    ...item,
    memberBefore: withoutMedia(item.memberBefore),
    memberAfter: withoutMedia(item.memberAfter),
    memberRelatedBefore: item.memberRelatedBefore?.map((member) => withoutMedia(member) as Member)
  });
  const id = nextId(state.activityLog);
  const activityLog = [cleanEntry({ id, createdAt: new Date().toISOString(), ...entry }), ...state.activityLog.map(cleanEntry)].slice(0, 200);
  return { ...state, activityLog };
}

export function photoSrc(value?: string | null): string {
  return value?.trim() ? value : "https://placehold.co/240x240?text=Sajra";
}

export function isRoot(member: Member): boolean {
  return !member.fatherId && !member.motherId;
}

export function getParents(members: Member[], member: Member): Member[] {
  return [member.fatherId, member.motherId]
    .filter((id): id is number => Boolean(id))
    .map((id) => members.find((candidate) => candidate.id === id))
    .filter((candidate): candidate is Member => Boolean(candidate));
}

export function getSpouses(members: Member[], member: Member): Member[] {
  return member.spouseIds
    .map((id) => members.find((candidate) => candidate.id === id))
    .filter((candidate): candidate is Member => Boolean(candidate));
}

export function getChildren(members: Member[], memberId: number): Member[] {
  return members.filter((member) => member.fatherId === memberId || member.motherId === memberId);
}

export type RelationType =
  | "same"
  | "spouse"
  | "parent"
  | "child"
  | "sibling"
  | "grandparent"
  | "grandchild"
  | "auntUncle"
  | "nieceNephew"
  | "cousin"
  | "ancestor"
  | "descendant"
  | "none";

/**
 * Blood/marriage relation of `idB` to `idA` (read as "B is <type> of A"), found via their nearest
 * common ancestor. Only walks father/mother links, so in-law relationships beyond a direct spouse
 * aren't detected.
 */
export function findRelation(members: Member[], idA: number, idB: number): RelationType {
  if (idA === idB) return "same";
  const byId = new Map(members.map((member) => [member.id, member]));
  const a = byId.get(idA);
  const b = byId.get(idB);
  if (!a || !b) return "none";
  if (a.spouseIds.includes(idB) || b.spouseIds.includes(idA)) return "spouse";

  function ancestorDistances(id: number): Map<number, number> {
    const distances = new Map<number, number>();
    let frontier = [id];
    let dist = 0;
    while (frontier.length) {
      const next: number[] = [];
      for (const current of frontier) {
        if (distances.has(current)) continue;
        distances.set(current, dist);
        const member = byId.get(current);
        if (member?.fatherId) next.push(member.fatherId);
        if (member?.motherId) next.push(member.motherId);
      }
      frontier = next;
      dist += 1;
    }
    return distances;
  }

  const ancestorsOfA = ancestorDistances(idA);
  const ancestorsOfB = ancestorDistances(idB);

  let closest: { dA: number; dB: number } | null = null;
  for (const [id, dA] of ancestorsOfA) {
    const dB = ancestorsOfB.get(id);
    if (dB === undefined) continue;
    if (!closest || dA + dB < closest.dA + closest.dB) closest = { dA, dB };
  }
  if (!closest) return "none";
  const { dA, dB } = closest;

  if (dB === 0) return dA === 1 ? "parent" : dA === 2 ? "grandparent" : "ancestor";
  if (dA === 0) return dB === 1 ? "child" : dB === 2 ? "grandchild" : "descendant";
  if (dA === 1 && dB === 1) return "sibling";
  if (dA === 1 && dB === 2) return "nieceNephew";
  if (dA === 2 && dB === 1) return "auntUncle";
  return "cousin";
}

export type DataIssueKind = "duplicate-id" | "missing-parent" | "self-parent" | "same-parent" | "missing-spouse" | "self-spouse" | "invalid-dates" | "parent-cycle";
export interface DataQualityIssue { id: string; memberId: number; kind: DataIssueKind; detail: string; }

export function findDataQualityIssues(members: Member[]): DataQualityIssue[] {
  const issues: DataQualityIssue[] = [];
  const add = (member: Member, kind: DataIssueKind, detail: string) => issues.push({ id: `${kind}-${member.id}-${issues.length}`, memberId: member.id, kind, detail });
  const ids = new Map<string, Member[]>();
  const byId = new Map(members.map((member) => [member.id, member]));
  for (const member of members) {
    const uniqueId = member.uniqueId?.trim().toUpperCase();
    if (uniqueId) ids.set(uniqueId, [...(ids.get(uniqueId) ?? []), member]);
  }
  for (const group of ids.values()) if (group.length > 1) for (const member of group) add(member, "duplicate-id", `Unique ID ${member.uniqueId} is shared by ${group.length} members.`);
  for (const member of members) {
    for (const [label, parentId] of [["father", member.fatherId], ["mother", member.motherId]] as const) {
      if (parentId && !byId.has(parentId)) add(member, "missing-parent", `${label === "father" ? "Father" : "Mother"} link points to a member that no longer exists.`);
      else if (parentId === member.id) add(member, "self-parent", `${label === "father" ? "Father" : "Mother"} cannot be the member themself.`);
    }
    if (member.fatherId && member.fatherId === member.motherId) add(member, "same-parent", "Father and mother link to the same person.");
    for (const spouseId of member.spouseIds ?? []) {
      if (spouseId === member.id) add(member, "self-spouse", "Member is linked as their own spouse.");
      else if (!byId.has(spouseId)) add(member, "missing-spouse", "Spouse link points to a member that no longer exists.");
    }
    if (member.dob && member.dod && member.dob > member.dod) add(member, "invalid-dates", "Date of birth is after date of death.");
    const seen = new Set<number>([member.id]);
    let frontier = [member.id];
    let cycleFound = false;
    while (frontier.length && !cycleFound) {
      const next: number[] = [];
      for (const currentId of frontier) {
        const current = byId.get(currentId);
        for (const parentId of [current?.fatherId, current?.motherId]) {
          if (!parentId || !byId.has(parentId)) continue;
          if (parentId === member.id) { add(member, "parent-cycle", "Parent links create a circular family-tree path."); cycleFound = true; break; }
          if (!seen.has(parentId)) { seen.add(parentId); next.push(parentId); }
        }
        if (cycleFound) break;
      }
      frontier = next;
    }
  }
  return issues;
}

export type FamilyEventKind = "birthday" | "death-anniversary";
export interface FamilyCalendarEvent { id: string; member: Member; kind: FamilyEventKind; date: Date; }
function nextAnnualDate(value: string, now: Date): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const makeDate = (year: number) => new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let date = makeDate(now.getFullYear());
  if (date < today) date = makeDate(now.getFullYear() + 1);
  return date;
}
export function getFamilyCalendarEvents(members: Member[], now = new Date(), days = 365): FamilyCalendarEvent[] {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const events: FamilyCalendarEvent[] = [];
  for (const member of members) {
    for (const [kind, value] of [["birthday", member.dob], ["death-anniversary", member.dod]] as const) {
      if (!value) continue;
      const date = nextAnnualDate(value, now);
      if (date && date <= end) events.push({ id: `${kind}-${member.id}`, member, kind, date });
    }
  }
  return events.sort((a, b) => a.date.getTime() - b.date.getTime() || a.member.name.localeCompare(b.member.name));
}
export function getTodayFamilyMemories(members: Member[], gallery: GalleryImage[], now = new Date()): Array<{ id: string; title: string; member?: Member; image?: GalleryImage; kind: FamilyEventKind | "photo-anniversary" }> {
  const month = now.getMonth();
  const day = now.getDate();
  const memories: Array<{ id: string; title: string; member?: Member; image?: GalleryImage; kind: FamilyEventKind | "photo-anniversary" }> = [];
  for (const member of members) {
    if (member.dob) { const date = nextAnnualDate(member.dob, now); if (date?.getMonth() === month && date.getDate() === day) memories.push({ id: `birthday-${member.id}`, title: `${member.name} - birthday`, member, kind: "birthday" }); }
    if (member.dod) { const date = nextAnnualDate(member.dod, now); if (date?.getMonth() === month && date.getDate() === day) memories.push({ id: `death-${member.id}`, title: `${member.name} - remembrance day`, member, kind: "death-anniversary" }); }
  }
  for (const image of gallery) {
    const date = new Date(image.uploadedAt);
    if (!Number.isNaN(date.getTime()) && date.getMonth() === month && date.getDate() === day) memories.push({ id: `photo-${image.id}`, title: image.caption || "Family photograph", image, kind: "photo-anniversary" });
  }
  return memories;
}
export function buildTree(members: Member[]): TreeNode[] {
  const byParent = new Map<number, Member[]>();
  const roots: Member[] = [];

  members.forEach((member) => {
    const parentId = member.fatherId || member.motherId;
    if (parentId) {
      const list = byParent.get(parentId) ?? [];
      list.push(member);
      byParent.set(parentId, list);
    } else {
      roots.push(member);
    }
  });

  const walk = (member: Member): TreeNode => ({
    member,
    children: (byParent.get(member.id) ?? []).map(walk)
  });

  return roots.sort(sortMembers).map(walk);
}

/** Number of generations in the tree (root = 1). */
export function treeDepth(nodes: TreeNode[]): number {
  if (!nodes.length) return 0;
  return 1 + Math.max(...nodes.map((node) => treeDepth(node.children)));
}

/**
 * The direct lineage ("silsila") from the family's founding ancestor down to this member,
 * following the same single-parent-per-generation link buildTree uses (fatherId, falling back
 * to motherId) rather than both parents, so it lines up with how the tree itself is structured.
 * Returns oldest ancestor first, the member themself last.
 */
export function getAncestorChain(members: Member[], memberId: number): Member[] {
  const byId = new Map(members.map((member) => [member.id, member]));
  const chain: Member[] = [];
  const seen = new Set<number>();
  let current = byId.get(memberId);
  while (current && !seen.has(current.id)) {
    chain.push(current);
    seen.add(current.id);
    const parentId = current.fatherId || current.motherId;
    current = parentId ? byId.get(parentId) : undefined;
  }
  return chain.reverse();
}

export interface GenerationGroup {
  generation: number;
  members: Member[];
}

/**
 * Groups every member by generation (1 = a founding ancestor, counting up from there), using the
 * same single-parent-per-generation lineage as getAncestorChain/buildTree, for the printable
 * Family Book - reading it top to bottom tells the family's story roughly oldest-to-youngest.
 */
export function groupMembersByGeneration(members: Member[]): GenerationGroup[] {
  const groups = new Map<number, Member[]>();
  members.forEach((member) => {
    const generation = getAncestorChain(members, member.id).length || 1;
    const list = groups.get(generation) ?? [];
    list.push(member);
    groups.set(generation, list);
  });
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([generation, list]) => ({ generation, members: [...list].sort(sortMembers) }));
}

export function sortMembers(a: Member, b: Member): number {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
}

export function normalizeMember(member: Member): Member {
  return {
    ...member,
    spouseIds: Array.isArray(member.spouseIds) ? [...new Set(member.spouseIds)] : []
  };
}

export function normalizeUser(user: User): User {
  return {
    ...user
  };
}

export function normalizeGalleryImage(image: GalleryImage): GalleryImage {
  return {
    ...image
  };
}

export function exportJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export function importJson(raw: string): AppState {
  const parsed = JSON.parse(raw) as Partial<AppState>;
  const defaults = createEmptyState();
  return finalizeState({
    ...defaults,
    ...parsed,
    members: Array.isArray(parsed.members) ? parsed.members.map(normalizeMember) : [],
    users: Array.isArray(parsed.users) ? parsed.users.map(normalizeUser) : defaults.users,
    gallery: Array.isArray(parsed.gallery) ? parsed.gallery.map(normalizeGalleryImage) : []
  });
}

/** Parses RFC4180-ish CSV text (quoted fields, embedded commas/newlines, "" escaping) into rows of cells. */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    if (inQuotes) {
      if (char === '"') {
        if (normalized[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') { inQuotes = true; continue; }
    if (char === ",") { row.push(field); field = ""; continue; }
    if (char === "\n") { row.push(field); rows.push(row); row = []; field = ""; continue; }
    field += char;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/** Column names recognised by {@link buildMembersFromImportRows}, used both to parse and to build the downloadable template. */
export const MEMBERS_IMPORT_COLUMNS = [
  "row_id", "name", "name_ur", "gender", "dob", "dod", "birthplace", "profession",
  "daughters_count", "bio", "father_row_id", "father_unique_id", "mother_row_id", "mother_unique_id",
  "spouse_row_ids", "spouse_unique_ids"
] as const;

export function membersCsvTemplate(): string {
  const sample = [
    ["1", "Example Father", "", "male", "1950-01-01", "", "Example City", "farmer", "", "", "", "", "", "", "", ""],
    ["2", "Example Son", "", "male", "1978-05-10", "", "Example City", "", "", "", "1", "", "", "", "", ""]
  ];
  return [MEMBERS_IMPORT_COLUMNS.join(","), ...sample.map((row) => row.join(","))].join("\n");
}

/** Turns a parsed CSV's data rows into {header: value} objects, matching header spelling to {@link MEMBERS_IMPORT_COLUMNS}. */
export function parseMembersCsv(text: string): Array<Record<string, string>> {
  const table = parseCsvRows(text);
  if (!table.length) return [];
  const header = table[0].map((cell) => cell.trim().toLowerCase().replace(/\s+/g, "_"));
  return table.slice(1).map((cells) => {
    const entry: Record<string, string> = {};
    header.forEach((key, index) => { entry[key] = (cells[index] ?? "").trim(); });
    return entry;
  });
}

function splitImportRefs(value?: string): string[] {
  return (value ?? "").split(/[|,;]/).map((v) => v.trim()).filter(Boolean);
}

export interface MemberImportResult {
  /** The full, updated member list (existing members plus the newly imported ones) to save as-is. */
  members: Member[];
  addedCount: number;
  /** One message per row that was skipped or had a reference that couldn't be resolved. */
  errors: string[];
}

/**
 * Appends members parsed from an admin-supplied CSV to the existing tree. Each row can link to its
 * father/mother/spouse either by another row's row_id (for people being added in this same file)
 * or by an existing member's Sajra id like "S00012" (for attaching new people to the tree already
 * here) - never by name, since names repeat too often in this family to resolve unambiguously.
 */
export function buildMembersFromImportRows(rows: Array<Record<string, string>>, existingMembers: Member[]): MemberImportResult {
  const errors: string[] = [];
  const members: Member[] = [...existingMembers];
  const byUniqueId = new Map<string, number>();
  members.forEach((member) => { if (member.uniqueId) byUniqueId.set(member.uniqueId.toLowerCase(), member.id); });
  const rowIdToMemberId = new Map<string, number>();

  interface PendingLink {
    id: number;
    lineNo: number;
    name: string;
    fatherRowId: string;
    fatherUniqueId: string;
    motherRowId: string;
    motherUniqueId: string;
    spouseRowIds: string[];
    spouseUniqueIds: string[];
  }
  const pendingLinks: PendingLink[] = [];

  rows.forEach((row, index) => {
    const lineNo = index + 2;
    const name = (row.name ?? "").trim();
    if (!name) { errors.push(`Row ${lineNo}: missing a name, row skipped.`); return; }

    const genderRaw = (row.gender ?? "").trim().toLowerCase();
    const gender: Gender | null = genderRaw === "male" || genderRaw === "m" ? "male" : genderRaw === "female" || genderRaw === "f" ? "female" : null;
    if (!gender) { errors.push(`Row ${lineNo} (${name}): gender must be "male" or "female", row skipped.`); return; }

    const dobRaw = (row.dob ?? "").trim();
    const dobValid = !dobRaw || !Number.isNaN(new Date(dobRaw).getTime());
    if (dobRaw && !dobValid) errors.push(`Row ${lineNo} (${name}): dob "${dobRaw}" isn't a valid date, left blank.`);

    const dodRaw = (row.dod ?? "").trim();
    const dodValid = !dodRaw || !Number.isNaN(new Date(dodRaw).getTime());
    if (dodRaw && !dodValid) errors.push(`Row ${lineNo} (${name}): dod "${dodRaw}" isn't a valid date, left blank.`);

    const daughtersRaw = (row.daughters_count ?? "").trim();
    const daughtersNum = daughtersRaw ? Number(daughtersRaw) : null;
    const daughtersCount = daughtersNum !== null && Number.isFinite(daughtersNum) ? Math.max(0, Math.round(daughtersNum)) : null;

    const id = nextId(members);
    const uniqueId = nextUniqueId(members);
    const newMember: Member = {
      id,
      uniqueId,
      name,
      nameUr: (row.name_ur ?? "").trim() || null,
      gender,
      dob: dobValid && dobRaw ? dobRaw : null,
      dod: dodValid && dodRaw ? dodRaw : null,
      birthplace: (row.birthplace ?? "").trim() || null,
      profession: normalizeProfession(row.profession ?? ""),
      daughtersCount,
      photo: null,
      bio: (row.bio ?? "").trim() || null,
      fatherId: null,
      motherId: null,
      spouseIds: [],
      createdAt: new Date().toISOString()
    };
    members.push(newMember);
    byUniqueId.set(uniqueId.toLowerCase(), id);
    const rowId = (row.row_id ?? "").trim();
    if (rowId) rowIdToMemberId.set(rowId, id);

    pendingLinks.push({
      id,
      lineNo,
      name,
      fatherRowId: (row.father_row_id ?? "").trim(),
      fatherUniqueId: (row.father_unique_id ?? "").trim(),
      motherRowId: (row.mother_row_id ?? "").trim(),
      motherUniqueId: (row.mother_unique_id ?? "").trim(),
      spouseRowIds: splitImportRefs(row.spouse_row_ids),
      spouseUniqueIds: splitImportRefs(row.spouse_unique_ids)
    });
  });

  function resolveRef(rowRef: string, uniqueRef: string, label: string, link: PendingLink): number | null {
    if (rowRef) {
      const resolved = rowIdToMemberId.get(rowRef);
      if (resolved) return resolved;
      errors.push(`Row ${link.lineNo} (${link.name}): ${label}_row_id "${rowRef}" doesn't match any row_id in this file.`);
      return null;
    }
    if (uniqueRef) {
      const resolved = byUniqueId.get(uniqueRef.toLowerCase());
      if (resolved) return resolved;
      errors.push(`Row ${link.lineNo} (${link.name}): ${label}_unique_id "${uniqueRef}" doesn't match any existing member.`);
      return null;
    }
    return null;
  }

  function patchMemberAt(id: number, patch: Partial<Member>) {
    const index = members.findIndex((member) => member.id === id);
    if (index !== -1) members[index] = { ...members[index], ...patch };
  }

  pendingLinks.forEach((link) => {
    const fatherId = resolveRef(link.fatherRowId, link.fatherUniqueId, "father", link);
    const motherId = resolveRef(link.motherRowId, link.motherUniqueId, "mother", link);
    if (fatherId) patchMemberAt(link.id, { fatherId });
    if (motherId) patchMemberAt(link.id, { motherId });

    const spouseIds = new Set<number>();
    link.spouseRowIds.forEach((ref) => {
      const resolved = rowIdToMemberId.get(ref);
      if (resolved) spouseIds.add(resolved);
      else errors.push(`Row ${link.lineNo} (${link.name}): spouse_row_id "${ref}" doesn't match any row_id in this file.`);
    });
    link.spouseUniqueIds.forEach((ref) => {
      const resolved = byUniqueId.get(ref.toLowerCase());
      if (resolved) spouseIds.add(resolved);
      else errors.push(`Row ${link.lineNo} (${link.name}): spouse_unique_id "${ref}" doesn't match any existing member.`);
    });
    spouseIds.delete(link.id);
    if (spouseIds.size) {
      patchMemberAt(link.id, { spouseIds: [...spouseIds] });
      spouseIds.forEach((sid) => {
        const spouse = members.find((member) => member.id === sid);
        if (spouse && !spouse.spouseIds.includes(link.id)) patchMemberAt(sid, { spouseIds: [...spouse.spouseIds, link.id] });
      });
    }
  });

  return { members, addedCount: pendingLinks.length, errors };
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read file"));
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes and re-encodes an image to keep the whole app-state JSON blob
 * (stored as one Supabase row) from growing unbounded as photos are added.
 */
export async function readFileAsCompressedDataUrl(file: File, maxDimension = 800, quality = 0.82): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
    return dataUrl;
  }

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const scale = maxDimension / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function cloneState(state: AppState): AppState {
  return JSON.parse(JSON.stringify(state)) as AppState;
}
