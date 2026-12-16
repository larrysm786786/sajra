import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { BookPublication, Language, Member, MemberUpdateRequest } from "./types";
import { setMemberProfilePassword, submitMemberSelfProfile, uploadPublicationAsset } from "./supabase";
import { displayName, readFileAsCompressedDataUrl } from "./lib";
import { submitMemberPhoto, uploadFamilyFeatureMedia } from "./familyFeatures";
import { t } from "./i18n";

export const MEMBER_PROFILE_SESSION_KEY = "sajra-member-profile-session";
export const MEMBER_PROFILE_SESSION_DURATION_MS = 29 * 24 * 60 * 60 * 1000;

export type MemberProfileSession = {
  token: string;
  expiresAt: number;
  setupRequired: boolean;
  member: Record<string, unknown>;
};

export function readMemberProfileSession(): MemberProfileSession | null {
  try {
    const stored = localStorage.getItem(MEMBER_PROFILE_SESSION_KEY) ?? sessionStorage.getItem(MEMBER_PROFILE_SESSION_KEY);
    if (!stored) return null;
    const value = JSON.parse(stored) as MemberProfileSession;
    if (!value.token || !value.expiresAt || value.expiresAt <= Date.now() || !value.member?.id) {
      clearMemberProfileSession();
      return null;
    }
    persistMemberProfileSession(value);
    return value;
  } catch {
    return null;
  }
}

export function persistMemberProfileSession(session: MemberProfileSession | null) {
  try {
    if (session) localStorage.setItem(MEMBER_PROFILE_SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(MEMBER_PROFILE_SESSION_KEY);
  } catch { /* Fall back to this WebView session if persistent storage is unavailable. */ }
  try {
    if (session) sessionStorage.setItem(MEMBER_PROFILE_SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(MEMBER_PROFILE_SESSION_KEY);
  } catch { /* Keep the in-memory session active when storage is blocked. */ }
}

export function clearMemberProfileSession() {
  try { localStorage.removeItem(MEMBER_PROFILE_SESSION_KEY); } catch { /* Best effort. */ }
  try { sessionStorage.removeItem(MEMBER_PROFILE_SESSION_KEY); } catch { /* Best effort. */ }
}

const copy = {
  en: {
    title: "Update my profile", memberLoginTitle: "Member login", sharedLoginPrompt: "Please use the shared login page to sign in with your email or Sajra Unique ID.",
    intro: "Sign in with your Sajra Unique ID and password or one-time setup code. Submitted changes go to an admin/editor for review.",
    id: "Sajra Unique ID", credential: "Password or one-time setup code", signIn: "Log in", setPassword: "Create your password",
    changePassword: "Change my password", newPassword: "New password (10 characters minimum)", confirmPassword: "Confirm password",
    savePassword: "Save password", back: "Back", resetHelp: "Forgot your password? Ask an admin/editor for a new one-time setup code.",
    name: "Name", urduName: "Name in Urdu", father: "Father name", fatherSearch: "Type a father's name or Sajra ID",
    none: "Not listed / no father change", email: "Email address (shown publicly on your profile)", phone: "Contact number (shown publicly on your profile)",
    photo: "Profile photo", familyPhoto: "Add a family gallery photo or video (optional)", familyPhotoCaption: "Photo caption (optional)", familyPhotoSent: "Your family photo or video was also sent for review.", bio: "About me", submit: "Submit for admin review", sent: "Your profile changes were sent to the admin/editor for review.",
    logout: "Log out", choosePhoto: "Choose photo", generic: "Could not complete this action.", idPlaceholder: "e.g. S00150",
    credentialPlaceholder: "Enter your password or setup code", namePlaceholder: "Enter your name", urduPlaceholder: "Enter your name in Urdu",
    emailPlaceholder: "name@example.com", phonePlaceholder: "Add a phone number", bioPlaceholder: "Write a short introduction", noFather: "No father listed / no change"
  },
  ur: {
    familyPhoto: "گیلری کے لیے خاندانی تصویر شامل کریں (اختیاری)", familyPhotoCaption: "تصویر کا کیپشن (اختیاری)", familyPhotoSent: "آپ کی خاندانی تصویر بھی جائزے کے لیے بھیج دی گئی ہے۔",
    title: "میرا پروفائل اپ ڈیٹ کریں", memberLoginTitle: "ممبر لاگ اِن", sharedLoginPrompt: "لاگ اِن کے لیے مشترکہ لاگ اِن صفحے پر ای میل یا سجرہ یونیک آئی ڈی سے داخل ہوں۔",
    intro: "اپنی سجرہ آئی ڈی اور پاس ورڈ یا ایک بار استعمال ہونے والے کوڈ سے لاگ اِن کریں۔ تبدیلیاں منظوری کے لیے ایڈمن/ایڈیٹر کو بھیجی جائیں گی۔",
    id: "سجرہ منفرد آئی ڈی", credential: "پاس ورڈ یا ایک بار استعمال ہونے والا کوڈ", signIn: "لاگ اِن", setPassword: "اپنا پاس ورڈ بنائیں",
    changePassword: "پاس ورڈ تبدیل کریں", newPassword: "نیا پاس ورڈ (کم از کم 10 حروف)", confirmPassword: "پاس ورڈ کی تصدیق کریں",
    savePassword: "پاس ورڈ محفوظ کریں", back: "واپس", resetHelp: "پاس ورڈ بھول گئے؟ ایڈمن/ایڈیٹر سے نیا یک وقتی کوڈ لیں۔",
    name: "نام", urduName: "اردو نام", father: "والد کا نام", fatherSearch: "والد کا نام یا سجرہ آئی ڈی لکھیں",
    none: "فہرست میں نہیں / تبدیلی نہیں", email: "ای میل (عوامی پروفائل پر دکھائی جائے گی)", phone: "رابطہ نمبر (عوامی پروفائل پر دکھایا جائے گا)",
    photo: "پروفائل تصویر", bio: "تعارف", submit: "ایڈمن کی منظوری کے لیے بھیجیں", sent: "آپ کی تبدیلیاں منظوری کے لیے بھیج دی گئی ہیں۔",
    logout: "لاگ آؤٹ", choosePhoto: "تصویر منتخب کریں", generic: "یہ عمل مکمل نہیں ہو سکا۔", idPlaceholder: "مثال: S00150",
    credentialPlaceholder: "پاس ورڈ یا سیٹ اپ کوڈ درج کریں", namePlaceholder: "اپنا نام لکھیں", urduPlaceholder: "اپنا اردو نام لکھیں",
    emailPlaceholder: "name@example.com", phonePlaceholder: "فون نمبر درج کریں", bioPlaceholder: "اپنا مختصر تعارف لکھیں", noFather: "والد درج نہیں / تبدیلی نہیں"
  }
};

async function compressPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > 12 * 1024 * 1024) throw new Error("Choose an image smaller than 12 MB.");
  const result = await readFileAsCompressedDataUrl(file, 1200, 0.78);
  if (result.length > 1_450_000) throw new Error("This image is still too large. Choose a smaller image.");
  return result;
}

function SelfPublicationEditor({ publications, onChange, language, onBusyChange }: { publications: BookPublication[]; onChange: (items: BookPublication[]) => void; language: Language; onBusyChange: (busy: boolean) => void }) {
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState("");
  function update(index: number, patch: Partial<BookPublication>) { onChange(publications.map((item, i) => i === index ? { ...item, ...patch } : item)); }
  async function upload(index: number, file: File | undefined, kind: "book" | "cover") {
    if (!file) return;
    setUploading(index); onBusyChange(true); setError("");
    try { const url = await uploadPublicationAsset(file, kind); update(index, kind === "book" ? { fileUrl: url, fileName: file.name } : { coverUrl: url }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not upload this file."); }
    finally { setUploading(null); onBusyChange(false); }
  }
  return <section className="member-publications-editor member-self-publications-editor">
    <div className="section-head"><div><h2>{t(language, "publicationsTitle")}</h2></div><button className="btn-ghost" type="button" disabled={publications.length >= 12 || uploading !== null} onClick={() => onChange([...publications, { title: "" }])}>{t(language, "addPublicationButton")}</button></div>
    {publications.map((item, index) => <div className="publication-fields card" key={`publication-${index}`}>
      <label><span>{t(language, "publicationNameLabel")}</span><input className="field" maxLength={180} value={item.title} onChange={(event) => update(index, { title: event.target.value })} /></label>
      <label><span>{t(language, "publicationPublisherLabel")}</span><input className="field" maxLength={120} value={item.publisher ?? ""} onChange={(event) => update(index, { publisher: event.target.value })} /></label>
      <label><span>{t(language, "publicationYearLabel")}</span><input className="field" maxLength={12} value={item.year ?? ""} onChange={(event) => update(index, { year: event.target.value })} /></label>
      <label><span>{t(language, "publicationUrlLabel")}</span><input className="field" type="url" maxLength={500} value={item.url ?? ""} onChange={(event) => update(index, { url: event.target.value })} /></label>
      <label><span>{t(language, "uploadBookFileLabel")}</span><input className="field" type="file" accept="application/pdf,.pdf" disabled={uploading !== null} onChange={(event) => { void upload(index, event.currentTarget.files?.[0], "book"); event.currentTarget.value = ""; }} /><small className="muted">{t(language, "bookUploadHint")}</small></label>
      <label><span>{t(language, "uploadBookCoverLabel")}</span><input className="field" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading !== null} onChange={(event) => { void upload(index, event.currentTarget.files?.[0], "cover"); event.currentTarget.value = ""; }} /><small className="muted">{t(language, "bookCoverUploadHint")}</small></label>
      {item.fileName ? <div className="publication-asset-status"><span>{t(language, "bookFileAttachedLabel")}: {item.fileName}</span><button className="btn-ghost danger" type="button" onClick={() => update(index, { fileUrl: null, fileName: null })}>{t(language, "removeBookFileButton")}</button></div> : null}
      {item.coverUrl ? <div className="publication-cover-preview"><img src={item.coverUrl} alt={t(language, "bookCoverPreviewAlt")} /><button className="btn-ghost danger" type="button" onClick={() => update(index, { coverUrl: null })}>{t(language, "removeBookCoverButton")}</button></div> : null}
      <button className="btn-ghost danger" type="button" disabled={uploading === index} onClick={() => onChange(publications.filter((_, i) => i !== index))}>{t(language, "removePublicationButton")}</button>
    </div>)}
    {uploading !== null ? <p className="muted">{t(language, "uploadingBookFile")}</p> : null}{error ? <p className="notice danger" role="alert">{error}</p> : null}
  </section>;
}

export function MemberSelfService({
  members, language, onSubmitted, onPhotoSubmitted, onAuthenticated, onSessionChange, onRequestLogin
}: {
  members: Member[]; language: Language; onSubmitted: (request: MemberUpdateRequest) => void;
  onPhotoSubmitted?: (member: Member) => void; onAuthenticated?: (memberId: number) => void;
  onSessionChange?: (session: MemberProfileSession | null) => void; onRequestLogin?: () => void;
}) {
  const c = copy[language];
  const [auth, setAuth] = useState<MemberProfileSession | null>(() => readMemberProfileSession());
  const [setupRequired, setSetupRequired] = useState(() => auth?.setupRequired ?? false);
  const [password, setPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState(() => String(auth?.member.name ?? "")); const [nameUr, setNameUr] = useState(() => String(auth?.member.nameUr ?? ""));
  const [fatherId, setFatherId] = useState(() => auth?.member.fatherId == null ? "" : String(auth.member.fatherId));
  const [fatherQuery, setFatherQuery] = useState("");
  const [email, setEmail] = useState(() => String(auth?.member.email ?? "")); const [contact, setContact] = useState(() => String(auth?.member.contact ?? ""));
  const [photo, setPhoto] = useState(() => String(auth?.member.photo ?? "")); const [bio, setBio] = useState(() => String(auth?.member.bio ?? ""));
  const [publications, setPublications] = useState<BookPublication[]>(() => Array.isArray(auth?.member.publications) ? auth.member.publications as BookPublication[] : []);
  const [publicationBusy, setPublicationBusy] = useState(false);
  const [familyPhoto, setFamilyPhoto] = useState<File | null>(null); const [familyPhotoCaption, setFamilyPhotoCaption] = useState(""); const [familyPhotoWasSent, setFamilyPhotoWasSent] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [sent, setSent] = useState(false);
  const profile = auth?.member ?? null;
  const session = auth?.token ?? "";
  const familyPhotoCaptionWords = familyPhotoCaption.trim() ? familyPhotoCaption.trim().split(/\s+/).length : 0;

  useEffect(() => {
    if (!auth) return;
    const timer = window.setTimeout(() => {
      if (auth.expiresAt <= Date.now()) {
        persistSession(null);
        setSetupRequired(false);
      }
    }, Math.min(Math.max(0, auth.expiresAt - Date.now()), 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [auth]);

  function persistSession(next: MemberProfileSession | null) {
    setAuth(next);
    persistMemberProfileSession(next);
    onSessionChange?.(next);
  }

  function continueToOwnProfile(member: Record<string, unknown>) {
    const id = Number(member.id);
    if (Number.isSafeInteger(id) && id > 0) onAuthenticated?.(id);
  }

  async function handlePassword(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (password !== confirmPassword) throw new Error("Passwords do not match.");
      if (!session || !profile) throw new Error("Please sign in again.");
      await setMemberProfilePassword(session, password);
      const next = { ...auth!, setupRequired: false };
      persistSession(next); setSetupRequired(false); setPassword(""); setConfirmPassword("");
      continueToOwnProfile(profile);
    } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    finally { setBusy(false); }
  }

  async function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setError(""); try { setPhoto(await compressPhoto(file)); } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    event.target.value = "";
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (!profile || !session) throw new Error("Please sign in again.");
      if (publicationBusy) throw new Error("Wait for the book or cover upload to finish.");
      if (familyPhoto) {
        if (familyPhotoCaptionWords > 15) throw new Error("Photo caption can be up to 15 words.");
        const memberId = Number(profile.id);
        const upload = await uploadFamilyFeatureMedia(familyPhoto, "member_photo", memberId, session);
        await submitMemberPhoto({ memberId, memberToken: session, caption: familyPhotoCaption.trim(), mediaPath: upload.path, mediaType: upload.type });
        setFamilyPhoto(null); setFamilyPhotoCaption(""); setFamilyPhotoWasSent(true);
        const member = members.find((entry) => entry.id === memberId);
        if (member) onPhotoSubmitted?.(member);
      }
      const request = await submitMemberSelfProfile({ sessionToken: session, name: name.trim(), nameUr: nameUr.trim(), fatherId: fatherId ? Number(fatherId) : null, email: email.trim(), contact: contact.trim(), photo, bio: bio.trim(), profession: String(profile.profession ?? ""), publications: publications.filter((item) => item.title.trim()).map((item) => ({ ...item, title: item.title.trim().slice(0, 180), publisher: item.publisher?.trim().slice(0, 120) || null, year: item.year?.trim().slice(0, 12) || null, url: item.url?.trim().slice(0, 500) || null })) });
      onSubmitted(request); setSent(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    finally { setBusy(false); }
  }

  return <section className="section profile-update-section member-self-service" dir={language === "ur" ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title" style={{ marginTop: 12 }}>{c.title}</h1></div></div>
    <p className="section-subtitle">{c.intro}</p>
    {error ? <p className="notice danger" role="alert">{error}</p> : null}
    {!session ? <div><p className="notice">{c.sharedLoginPrompt}</p><button type="button" className="btn" onClick={onRequestLogin}>{c.signIn}</button></div> : setupRequired ? <form className="card member-self-service-form" onSubmit={(event) => void handlePassword(event)}>
      <h2>{setupRequired ? c.setPassword : c.changePassword}</h2><label>{c.newPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>{c.confirmPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      <button className="btn" disabled={busy}>{busy ? (language === "ur" ? "محفوظ ہو رہا ہے..." : "Saving...") : c.savePassword}</button>
    </form> : sent ? <p className="notice success">{c.sent}{familyPhotoWasSent ? ` ${c.familyPhotoSent}` : ""}</p> : profile ? <div className="member-self-edit-stack"><form className="notice member-self-service-form member-profile-edit-form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="member-self-photo"><img src={photo || "/logo/logo.jpg"} alt="" /><label className="btn-ghost">{c.choosePhoto}<input type="file" accept="image/*" onChange={(event) => void handlePhoto(event)} /></label></div>
      <label><span className="sr-only">{c.name}</span><input className="field" required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} placeholder={c.namePlaceholder} /></label>
      <label><span className="sr-only">{c.urduName}</span><input className="field" maxLength={160} value={nameUr} onChange={(event) => setNameUr(event.target.value)} placeholder={c.urduPlaceholder} /></label>
      <label><span className="sr-only">{c.father}</span>
        {fatherId ? <div className="member-chip-list"><button type="button" className="member-chip active" onClick={() => setFatherId("")}>{members.find((member) => member.id === Number(fatherId)) ? displayName(members.find((member) => member.id === Number(fatherId))!, language) : c.father} ×</button></div> : null}
        <div className="member-self-father-search"><input className="field" value={fatherQuery} onChange={(event) => setFatherQuery(event.target.value)} placeholder={c.fatherSearch} aria-autocomplete="list" aria-expanded={Boolean(fatherQuery.trim())} />
          {fatherQuery.trim() ? <div className="autocomplete-list" role="listbox">{members.filter((member) => member.gender === "male" && member.id !== Number(profile.id) && `${displayName(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(fatherQuery.trim().toLowerCase())).slice(0, 8).map((member) => <button type="button" role="option" className="autocomplete-item" key={member.id} onClick={() => { setFatherId(String(member.id)); setFatherQuery(""); }}><span>{displayName(member, language)}</span>{member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}</button>)}{!members.some((member) => member.gender === "male" && member.id !== Number(profile.id) && `${displayName(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(fatherQuery.trim().toLowerCase())) ? <span className="autocomplete-empty">No matching father found</span> : null}</div> : null}
        </div>
        {!fatherId ? <small className="muted">{c.noFather}</small> : null}
      </label>
      <label><span className="sr-only">{c.email}</span><input className="field" type="email" maxLength={200} value={email} onChange={(event) => setEmail(event.target.value)} placeholder={c.emailPlaceholder} /></label>
      <label><span className="sr-only">{c.phone}</span><input className="field" type="tel" maxLength={200} value={contact} onChange={(event) => setContact(event.target.value)} placeholder={c.phonePlaceholder} /></label>
      <label><span className="sr-only">{c.bio}</span><textarea className="field textarea" maxLength={5000} value={bio} onChange={(event) => setBio(event.target.value)} placeholder={c.bioPlaceholder} /></label>
      <section className="member-self-gallery-upload">
        <h2>{c.familyPhoto}</h2>
        <label><span className="sr-only">{c.familyPhoto}</span><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/3gpp,video/3gpp2,video/x-m4v" onChange={(event) => setFamilyPhoto(event.target.files?.[0] ?? null)} /></label>
        <small className="muted">Photos up to 8 MB; videos up to 50 MB.</small>
        <label><span className="sr-only">{c.familyPhotoCaption}</span><input className="field" maxLength={300} value={familyPhotoCaption} onChange={(event) => { const value = event.target.value; if (!value.trim() || value.trim().split(/\s+/).length <= 15) setFamilyPhotoCaption(value); }} placeholder={c.familyPhotoCaption} /></label>
        <small className="muted">Maximum 15 words ({familyPhotoCaptionWords}/15).</small>
        {familyPhoto ? <p className="muted">{familyPhoto.name}</p> : null}
        {familyPhotoWasSent ? <p className="notice success">{c.familyPhotoSent}</p> : null}
      </section>
      <SelfPublicationEditor publications={publications} onChange={setPublications} language={language} onBusyChange={setPublicationBusy} />
      <button className="btn" disabled={busy || publicationBusy}>{busy ? (language === "ur" ? "جمع ہو رہا ہے..." : "Submitting...") : publicationBusy ? (language === "ur" ? "اپ لوڈ مکمل ہونے کا انتظار کریں..." : "Waiting for upload...") : c.submit}</button>
    </form></div> : null}
  </section>;
}

export function MemberPasswordSettings({ language, session, onSessionChange }: {
  language: Language;
  session: MemberProfileSession;
  onSessionChange: (session: MemberProfileSession | null) => void;
}) {
  const c = copy[language];
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setSaved(false);
    try {
      if (password !== confirmPassword) throw new Error("Passwords do not match.");
      await setMemberProfilePassword(session.token, password);
      const updated = { ...session, setupRequired: false };
      persistMemberProfileSession(updated);
      onSessionChange(updated);
      setPassword(""); setConfirmPassword(""); setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : c.generic);
    } finally {
      setBusy(false);
    }
  }

  return <form className="notice member-self-service-form member-password-change-panel" onSubmit={(event) => void handleSubmit(event)}>
    <h2>{c.changePassword}</h2>
    <label>{c.newPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    <label>{c.confirmPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
    {error ? <p className="notice danger" role="alert">{error}</p> : null}
    {saved ? <p className="notice success">{t(language, "passwordChangedSuccess")}</p> : null}
    <div className="actions-row"><button className="btn" disabled={busy}>{busy ? (language === "ur" ? "محفوظ ہو رہا ہے..." : "Saving...") : c.savePassword}</button></div>
  </form>;
}
