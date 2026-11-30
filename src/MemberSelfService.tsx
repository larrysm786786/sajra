import { useState, type ChangeEvent, type FormEvent } from "react";
import type { Language, Member, MemberUpdateRequest } from "./types";
import { memberProfileLogin, setMemberProfilePassword, submitMemberSelfProfile } from "./supabase";
import { readFileAsCompressedDataUrl } from "./lib";
import { MemberGallery } from "./FamilyFeaturePages";

const copy = {
  en: { title: "Update my profile", intro: "Sign in with your Sajra ID and setup code or password. Changes are reviewed before they appear on your profile.", id: "Sajra Unique ID", credential: "Setup code or password", signIn: "Continue", setPassword: "Create your password", changePassword: "Change my password", newPassword: "New password (10 characters minimum)", confirmPassword: "Confirm password", savePassword: "Save password", back: "Back to profile", resetHelp: "Forgot your password? Ask an admin/editor for a new one-time setup code.", name: "Name", urduName: "Name in Urdu", father: "Father", none: "Not listed / no change", email: "Email address (shown publicly on your profile)", phone: "Contact number (shown publicly on your profile)", photo: "Profile photo", bio: "About me", submit: "Send for admin review", sent: "Your profile changes were sent to the admin/editor for review.", requestAgain: "Sign out", choosePhoto: "Choose photo", generic: "Could not complete this action." },
  ur: { title: "میرا پروفائل اپ ڈیٹ کریں", intro: "اپنی سجرا آئی ڈی اور سیٹ اپ کوڈ یا پاس ورڈ سے داخل ہوں۔ تبدیلیاں پروفائل پر دکھانے سے پہلے جانچی جائیں گی۔", id: "سجرا منفرد آئی ڈی", credential: "سیٹ اپ کوڈ یا پاس ورڈ", signIn: "جاری رکھیں", setPassword: "اپنا پاس ورڈ بنائیں", changePassword: "میرا پاس ورڈ تبدیل کریں", newPassword: "نیا پاس ورڈ (کم از کم 10 حروف)", confirmPassword: "پاس ورڈ کی تصدیق کریں", savePassword: "پاس ورڈ محفوظ کریں", back: "پروفائل پر واپس جائیں", resetHelp: "پاس ورڈ بھول گئے؟ ایڈمن/ایڈیٹر سے نیا ایک بار استعمال ہونے والا کوڈ لیں۔", name: "نام", urduName: "اردو نام", father: "والد", none: "فہرست میں نہیں / تبدیلی نہیں", email: "ای میل (آپ کے عوامی پروفائل پر دکھائی جائے گی)", phone: "رابطہ نمبر (آپ کے عوامی پروفائل پر دکھایا جائے گا)", photo: "پروفائل تصویر", bio: "میرے بارے میں", submit: "ایڈمن سے منظوری کے لیے بھیجیں", sent: "آپ کی تبدیلیاں ایڈمن/ایڈیٹر کو جانچ کے لیے بھیج دی گئی ہیں۔", requestAgain: "لاگ آؤٹ", choosePhoto: "تصویر منتخب کریں", generic: "یہ عمل مکمل نہیں ہو سکا۔" }
};

async function compressPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > 12 * 1024 * 1024) throw new Error("Choose an image smaller than 12 MB.");
  const result = await readFileAsCompressedDataUrl(file, 1200, 0.78);
  if (result.length > 1_450_000) throw new Error("This image is still too large. Choose a smaller image.");
  return result;
}

export function MemberSelfService({ members, language, onSubmitted, onPhotoSubmitted }: { members: Member[]; language: Language; onSubmitted: (request: MemberUpdateRequest) => void; onPhotoSubmitted?: (member: Member) => void }) {
  const c = copy[language];
  const [uniqueId, setUniqueId] = useState(""); const [credential, setCredential] = useState("");
  const [session, setSession] = useState(""); const [setupRequired, setSetupRequired] = useState(false); const [password, setPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState("");
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null); const [name, setName] = useState(""); const [nameUr, setNameUr] = useState(""); const [fatherId, setFatherId] = useState(""); const [email, setEmail] = useState(""); const [contact, setContact] = useState(""); const [photo, setPhoto] = useState(""); const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [sent, setSent] = useState(false); const [showPasswordChange, setShowPasswordChange] = useState(false);

  async function handleLogin(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await memberProfileLogin(uniqueId, credential);
      const member = result.member;
      setProfile(member); setSession(result.sessionToken); setSetupRequired(result.setupRequired);
      setName(String(member.name ?? "")); setNameUr(String(member.nameUr ?? "")); setFatherId(member.fatherId == null ? "" : String(member.fatherId)); setEmail(String(member.email ?? "")); setContact(String(member.contact ?? "")); setPhoto(String(member.photo ?? "")); setBio(String(member.bio ?? ""));
    } catch (cause) { setError(cause instanceof Error ? cause.message : c.generic); }
    finally { setBusy(false); }
  }

  async function handlePassword(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (password !== confirmPassword) throw new Error("Passwords do not match.");
      await setMemberProfilePassword(session, password); setSetupRequired(false); setShowPasswordChange(false); setCredential(""); setPassword(""); setConfirmPassword("");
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

  function logout() { setSession(""); setProfile(null); setCredential(""); setPassword(""); setConfirmPassword(""); setSent(false); setShowPasswordChange(false); setSetupRequired(false); setError(""); }

  return <section className="section profile-update-section member-self-service" dir={language === "ur" ? "rtl" : "ltr"}>
    <div className="section-head"><div><span className="eyebrow">Apna Sajra</span><h1 className="section-title">{c.title}</h1></div>{session ? <button className="btn-ghost" type="button" onClick={logout}>{c.requestAgain}</button> : null}</div>
    <p className="section-subtitle">{c.intro}</p>
    {error ? <p className="notice danger" role="alert">{error}</p> : null}
    {!session ? <form className="card member-self-service-form" onSubmit={(event) => void handleLogin(event)}>
      <label>{c.id}<input className="field" autoComplete="username" required value={uniqueId} onChange={(event) => setUniqueId(event.target.value.toUpperCase())} placeholder="S00150" /></label>
      <label>{c.credential}<input className="field" type="password" autoComplete="current-password" required minLength={8} value={credential} onChange={(event) => setCredential(event.target.value)} /></label>
      <p className="hint">{c.resetHelp}</p><button className="btn" disabled={busy}>{busy ? "…" : c.signIn}</button>
    </form> : setupRequired || showPasswordChange ? <form className="card member-self-service-form" onSubmit={(event) => void handlePassword(event)}>
      <h2>{c.setPassword}</h2><label>{c.newPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>{c.confirmPassword}<input className="field" type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
      <button className="btn" disabled={busy}>{busy ? "…" : c.savePassword}</button>{!setupRequired ? <button type="button" className="btn-ghost" onClick={() => { setShowPasswordChange(false); setPassword(""); setConfirmPassword(""); }}>{c.back}</button> : null}
    </form> : sent ? <p className="notice success">{c.sent}</p> : profile ? <form className="card member-self-service-form" onSubmit={(event) => void handleSubmit(event)}>
      <div className="member-self-photo"><img src={photo || "/logo/logo.jpg"} alt="" /><label className="btn-ghost">{c.choosePhoto}<input type="file" accept="image/*" onChange={(event) => void handlePhoto(event)} /></label></div>
      <label>{c.name}<input className="field" required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>{c.urduName}<input className="field" maxLength={160} value={nameUr} onChange={(event) => setNameUr(event.target.value)} /></label>
      <label>{c.father}<select className="select" value={fatherId} onChange={(event) => setFatherId(event.target.value)}><option value="">{c.none}</option>{members.filter((member) => member.gender === "male" && member.id !== Number(profile.id)).map((member) => <option key={member.id} value={member.id}>{member.name} {member.uniqueId ? `· ${member.uniqueId}` : ""}</option>)}</select></label>
      <label>{c.email}<input className="field" type="email" maxLength={200} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>{c.phone}<input className="field" type="tel" maxLength={200} value={contact} onChange={(event) => setContact(event.target.value)} /></label>
      <label>{c.bio}<textarea className="textarea" maxLength={5000} value={bio} onChange={(event) => setBio(event.target.value)} /></label>
      <button className="btn" disabled={busy}>{busy ? "…" : c.submit}</button>
    </form> : null}
    {session && !setupRequired && !showPasswordChange && !sent ? <button type="button" className="btn-ghost member-password-change-trigger" onClick={() => { setShowPasswordChange(true); setError(""); }}>{c.changePassword}</button> : null}
    {session && !setupRequired && !showPasswordChange && profile ? (() => {
      const member = members.find((entry) => entry.id === Number(profile.id));
      return member ? <div className="member-self-gallery"><MemberGallery member={member} language={language} onSubmitted={() => onPhotoSubmitted?.(member)} /></div> : null;
    })() : null}
  </section>;
}
