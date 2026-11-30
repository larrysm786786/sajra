import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { Language, Member, MemberUpdateRequest } from "./types";
import { memberProfileLogin, setMemberProfilePassword, submitMemberSelfProfile } from "./supabase";
import { displayName, readFileAsCompressedDataUrl } from "./lib";
import { MemberGallery } from "./FamilyFeaturePages";

export const MEMBER_PROFILE_SESSION_KEY = "sajra-member-profile-session";

export type MemberProfileSession = {
  token: string;
  expiresAt: number;
  setupRequired: boolean;
  member: Record<string, unknown>;
};

export function readMemberProfileSession(): MemberProfileSession | null {
  try {
    const stored = sessionStorage.getItem(MEMBER_PROFILE_SESSION_KEY);
    if (!stored) return null;
    const value = JSON.parse(stored) as MemberProfileSession;
    if (!value.token || !value.expiresAt || value.expiresAt <= Date.now() || !value.member?.id) {
      sessionStorage.removeItem(MEMBER_PROFILE_SESSION_KEY);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

const copy = {
  en: {
    title: "Update my profile", memberLoginTitle: "Member login",
    intro: "Sign in with your Sajra Unique ID and password or one-time setup code. Submitted changes go to an admin/editor for review.",
    id: "Sajra Unique ID", credential: "Password or one-time setup code", signIn: "Log in", setPassword: "Create your password",
    changePassword: "Change my password", newPassword: "New password (10 characters minimum)", confirmPassword: "Confirm password",
    savePassword: "Save password", back: "Back", resetHelp: "Forgot your password? Ask an admin/editor for a new one-time setup code.",
    name: "Name", urduName: "Name in Urdu", father: "Father name", fatherSearch: "Type a father's name or Sajra ID",
    none: "Not listed / no father change", email: "Email address (shown publicly on your profile)", phone: "Contact number (shown publicly on your profile)",
    photo: "Profile photo", bio: "About me", submit: "Send for admin review", sent: "Your profile changes were sent to the admin/editor for review.",
    logout: "Log out", choosePhoto: "Choose photo", generic: "Could not complete this action.", idPlaceholder: "e.g. S00150",
    credentialPlaceholder: "Enter your password or setup code", namePlaceholder: "Enter your name", urduPlaceholder: "Enter your name in Urdu",
    emailPlaceholder: "name@example.com", phonePlaceholder: "Add a phone number", bioPlaceholder: "Write a short introduction", noFather: "No father listed / no change"
  },
  ur: {
    title: "میرا پروفائل اپ ڈیٹ کریں", memberLoginTitle: "ممبر لاگ اِن",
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

export function MemberSelfService({
  members, language, onSubmitted, onPhotoSubmitted, onAuthenticated, onSessionChange, loginOnly = false
}: {
  members: Member[]; language: Language; onSubmitted: (request: MemberUpdateRequest) => void;
  onPhotoSubmitted?: (member: Member) => void; onAuthenticated?: (memberId: number) => void;
  onSessionChange?: (session: MemberProfileSession | null) => void; loginOnly?: boolean;
}) {
  const c = copy[language];
  const [auth, setAuth] = useState<MemberProfileSession | null>(() => readMemberProfileSession());
  const [uniqueId, setUniqueId] = useState(""); const [credential, setCredential] = useState("");
  const [setupRequired, setSetupRequired] = useState(() => auth?.setupRequired ?? false);
  const [password, setPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState(() => String(auth?.member.name ?? "")); const [nameUr, setNameUr] = useState(() => String(auth?.member.nameUr ?? ""));
  const [fatherId, setFatherId] = useState(() => auth?.member.fatherId == null ? "" : String(auth.member.fatherId));
  const [fatherQuery, setFatherQuery] = useState("");
  const [email, setEmail] = useState(() => String(auth?.member.email ?? "")); const [contact, setContact] = useState(() => String(auth?.member.contact ?? ""));
  const [photo, setPhoto] = useState(() => String(auth?.member.photo ?? "")); const [bio, setBio] = useState(() => String(auth?.member.bio ?? ""));
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [sent, setSent] = useState(false); const [showPasswordChange, setShowPasswordChange] = useState(false);
  const profile = auth?.member ?? null;
  const session = auth?.token ?? "";

  useEffect(() => {
    if (!auth) return;
    const timer = window.setTimeout(() => {
      persistSession(null);
      setSetupRequired(false);
    }, Math.max(0, auth.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [auth]);

  function persistSession(next: MemberProfileSession | null) {
    setAuth(next);
    try {
      if (next) sessionStorage.setItem(MEMBER_PROFILE_SESSION_KEY, JSON.stringify(next));
      else sessionStorage.removeItem(MEMBER_PROFILE_SESSION_KEY);
    } catch { /* The active page remains usable if browser storage is unavailable. */ }
    onSessionChange?.(next);
  }

  function continueToOwnProfile(member: Record<string, unknown>) {
    const id = Number(member.id);
    if (Number.isSafeInteger(id) && id > 0) onAuthenticated?.(id);
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await memberProfileLogin(uniqueId.trim(), credential);
      const member = result.member;
      const next: MemberProfileSession = { token: result.sessionToken, expiresAt: Date.now() + 29 * 60 * 1000, setupRequired: result.setupRequired, member };
      persistSession(next); setSetupRequired(result.setupRequired);
      setName(String(member.name ?? "")); setNameUr(String(member.nameUr ?? "")); setFatherId(member.fatherId == null ? "" : String(member.fatherId));
      setEmail(String(member.email ?? "")); setContact(String(member.contact ?? "")); setPhoto(String(member.photo ?? "")); setBio(String(member.bio ?? ""));
      setCredential("");
      if (!result.setupRequired) continueToOwnProfile(member);
    } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    finally { setBusy(false); }
  }

  async function handlePassword(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (password !== confirmPassword) throw new Error("Passwords do not match.");
      if (!session || !profile) throw new Error("Please sign in again.");
      await setMemberProfilePassword(session, password);
      const next = { ...auth!, setupRequired: false };
      persistSession(next); setSetupRequired(false); setShowPasswordChange(false); setPassword(""); setConfirmPassword("");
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
      const request = await submitMemberSelfProfile({ sessionToken: session, name: name.trim(), nameUr: nameUr.trim(), fatherId: fatherId ? Number(fatherId) : null, email: email.trim(), contact: contact.trim(), photo, bio: bio.trim(), profession: String(profile.profession ?? "") });
      onSubmitted(request); setSent(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    finally { setBusy(false); }
  }

  function logout() {
    persistSession(null); setUniqueId(""); setCredential(""); setPassword(""); setConfirmPassword(""); setSent(false);
    setShowPasswordChange(false); setSetupRequired(false); setError("");
  }

  const signInForm = <form className="member-self-service-form" onSubmit={(event) => void handleLogin(event)}>
    <label>{c.id}<input className="field" autoComplete="username" required value={uniqueId} onChange={(event) => setUniqueId(event.target.value.toUpperCase())} placeholder={c.idPlaceholder} /></label>
    <label>{c.credential}<input className="field" type="password" autoComplete="current-password" required minLength={8} value={credential} onChange={(event) => setCredential(event.target.value)} placeholder={c.credentialPlaceholder} /></label>
    <p className="hint">{c.resetHelp}</p><button className="btn" disabled={busy}>{busy ? "…" : c.signIn}</button>
  </form>;

  if (loginOnly) return <section className="member-self-login" dir={language === "ur" ? "rtl" : "ltr"}>
    <h2>{c.memberLoginTitle}</h2><p className="section-subtitle">{c.intro}</p>{error ? <p className="notice danger" role="alert">{error}</p> : null}
    {setupRequired ? <form className="member-self-service-form" onSubmit={(event) => void handlePassword(event)}>
      <h3>{c.setPassword}</h3><label>{c.newPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>{c.confirmPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      <button className="btn" disabled={busy}>{busy ? "…" : c.savePassword}</button>
    </form> : signInForm}
  </section>;

  return <section className="section profile-update-section member-self-service" dir={language === "ur" ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title">{c.title}</h1></div>{session ? <button className="btn-ghost" type="button" onClick={logout}>{c.logout}</button> : null}</div>
    <p className="section-subtitle">{c.intro}</p>
    {error ? <p className="notice danger" role="alert">{error}</p> : null}
    {!session ? <div className="card member-self-login-card"><h2>{c.memberLoginTitle}</h2>{signInForm}</div> : setupRequired || showPasswordChange ? <form className="card member-self-service-form" onSubmit={(event) => void handlePassword(event)}>
      <h2>{setupRequired ? c.setPassword : c.changePassword}</h2><label>{c.newPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>{c.confirmPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      <button className="btn" disabled={busy}>{busy ? "…" : c.savePassword}</button>{!setupRequired ? <button type="button" className="btn-ghost" onClick={() => { setShowPasswordChange(false); setPassword(""); setConfirmPassword(""); }}>{c.back}</button> : null}
    </form> : sent ? <p className="notice success">{c.sent}</p> : profile ? <form className="card member-self-service-form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="member-self-photo"><img src={photo || "/logo/logo.jpg"} alt="" /><label className="btn-ghost">{c.choosePhoto}<input type="file" accept="image/*" onChange={(event) => void handlePhoto(event)} /></label></div>
      <label>{c.name}<input className="field" required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} placeholder={c.namePlaceholder} /></label>
      <label>{c.urduName}<input className="field" maxLength={160} value={nameUr} onChange={(event) => setNameUr(event.target.value)} placeholder={c.urduPlaceholder} /></label>
      <label>{c.father}
        {fatherId ? <div className="member-chip-list"><button type="button" className="member-chip active" onClick={() => setFatherId("")}>{members.find((member) => member.id === Number(fatherId)) ? displayName(members.find((member) => member.id === Number(fatherId))!, language) : c.father} ×</button></div> : null}
        <div className="member-self-father-search"><input className="field" value={fatherQuery} onChange={(event) => setFatherQuery(event.target.value)} placeholder={c.fatherSearch} aria-autocomplete="list" aria-expanded={Boolean(fatherQuery.trim())} />
          {fatherQuery.trim() ? <div className="autocomplete-list" role="listbox">{members.filter((member) => member.gender === "male" && member.id !== Number(profile.id) && `${displayName(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(fatherQuery.trim().toLowerCase())).slice(0, 8).map((member) => <button type="button" role="option" className="autocomplete-item" key={member.id} onClick={() => { setFatherId(String(member.id)); setFatherQuery(""); }}><span>{displayName(member, language)}</span>{member.uniqueId ? <span className="autocomplete-id">{member.uniqueId}</span> : null}</button>)}{!members.some((member) => member.gender === "male" && member.id !== Number(profile.id) && `${displayName(member, language)} ${member.uniqueId ?? ""}`.toLowerCase().includes(fatherQuery.trim().toLowerCase())) ? <span className="autocomplete-empty">No matching father found</span> : null}</div> : null}
        </div>
        {!fatherId ? <small className="muted">{c.noFather}</small> : null}
      </label>
      <label>{c.email}<input className="field" type="email" maxLength={200} value={email} onChange={(event) => setEmail(event.target.value)} placeholder={c.emailPlaceholder} /></label>
      <label>{c.phone}<input className="field" type="tel" maxLength={200} value={contact} onChange={(event) => setContact(event.target.value)} placeholder={c.phonePlaceholder} /></label>
      <label>{c.bio}<textarea className="textarea" maxLength={5000} value={bio} onChange={(event) => setBio(event.target.value)} placeholder={c.bioPlaceholder} /></label>
      <button className="btn" disabled={busy}>{busy ? "…" : c.submit}</button>
    </form> : null}
    {session && !setupRequired && !showPasswordChange && !sent ? <button type="button" className="btn-ghost member-password-change-trigger" onClick={() => { setShowPasswordChange(true); setError(""); }}>{c.changePassword}</button> : null}
    {session && !setupRequired && !showPasswordChange && profile ? (() => {
      const member = members.find((entry) => entry.id === Number(profile.id));
      return member ? <div className="member-self-gallery"><MemberGallery member={member} language={language} onSubmitted={() => onPhotoSubmitted?.(member)} /></div> : null;
    })() : null}
  </section>;
}
