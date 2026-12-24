import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invokeBusinessAd, listBusinessAds, uploadFamilyFeatureMedia, type BusinessAd } from "./familyFeatures";
import { FeatureModal } from "./Modal";

function localDateTime(value: Date) {
  const offset = value.getTimezoneOffset();
  return new Date(value.getTime() - offset * 60000).toISOString().slice(0, 16);
}

const emptyForm = () => ({
  businessName: "",
  videoUrl: "",
  ctaLabel: "",
  ctaUrl: "",
  duration: 30,
  startsAt: localDateTime(new Date()),
  endsAt: localDateTime(new Date(Date.now() + 30 * 86400000)),
  placements: ["reels"]
});

export function BusinessAdsPage({ language }: { language: "en" | "ur" }) {
  const ur = language === "ur";
  const [ads, setAds] = useState<BusinessAd[]>([]);
  const [open, setOpen] = useState(false);
  const [editingAd, setEditingAd] = useState<BusinessAd | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(emptyForm);

  async function refresh() {
    try { setAds(await listBusinessAds(true)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load ads."); }
  }
  useEffect(() => { void refresh(); }, []);

  function openNewAd() {
    setEditingAd(null); setForm(emptyForm()); setMediaFile(null); if (fileInput.current) fileInput.current.value = ""; setError(""); setMessage(""); setOpen(true);
  }
  function openEditAd(ad: BusinessAd) {
    setEditingAd(ad);
    setForm({ businessName: ad.businessName, videoUrl: ad.mediaPath ? "" : ad.videoUrl ?? "", ctaLabel: ad.ctaLabel ?? "", ctaUrl: ad.ctaUrl ?? "", duration: ad.durationSeconds, startsAt: localDateTime(new Date(ad.startsAt)), endsAt: localDateTime(new Date(ad.endsAt)), placements: [...ad.placements] });
    setMediaFile(null); if (fileInput.current) fileInput.current.value = "";
    setError(""); setMessage(""); setOpen(true);
  }
  function togglePlacement(value: string) {
    setForm(current => ({ ...current, placements: current.placements.includes(value) ? current.placements.filter(item => item !== value) : [...current.placements, value] }));
  }
  async function saveAd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const uploaded = mediaFile ? await uploadFamilyFeatureMedia(mediaFile, "business_ad") : null;
      const mediaPath = uploaded?.path ?? (editingAd?.mediaPath && !form.videoUrl ? editingAd.mediaPath : "");
      const payload = { businessName: form.businessName, videoUrl: mediaPath ? "" : form.videoUrl, mediaPath, mediaType: uploaded ? (uploaded.type.startsWith("image/") ? "image" : "video") : editingAd?.mediaType ?? "video", ctaLabel: form.ctaLabel, ctaUrl: form.ctaUrl, placements: form.placements, durationSeconds: form.duration, startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString() };
      await invokeBusinessAd(editingAd ? "update_business_ad" : "create_business_ad", editingAd ? { ...payload, id: editingAd.id } : payload);
      setMessage(editingAd ? ("Ad updated.") : ("Ad is active."));
      setOpen(false); setEditingAd(null); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save this ad."); }
    finally { setBusy(false); }
  }
  async function setStatus(ad: BusinessAd, active: boolean) {
    setBusy(true); setError(""); setMessage("");
    try {
      await invokeBusinessAd("set_business_ad_status", { id: ad.id, active });
      setAds(current => current.map(item => item.id === ad.id ? { ...item, active } : item));
      setMessage(active ? "Ad activated." : "Ad paused.");
      await refresh();
    }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update this ad."); }
    finally { setBusy(false); }
  }
  async function remove(ad: BusinessAd) {
    if (!window.confirm("Permanently delete this ad?")) return;
    setBusy(true); setError("");
    try { await invokeBusinessAd("delete_business_ad", { id: ad.id }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not delete this ad."); }
    finally { setBusy(false); }
  }

  return <section className="section business-ads-page">
    <div className="section-head"><div><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{"Add business"}</h1><p className="section-subtitle">{"Manage video ads shown between Apna Reels or once full-screen in the app."}</p></div><button type="button" className="btn" onClick={openNewAd}>{"Add ad"}</button></div>
    {error ? <div className="notice danger" role="alert">{error}</div> : null}{message ? <div className="notice" role="status">{message}</div> : null}
    <div className="business-ad-guidance card"><strong>{"Ad rules"}</strong><p>{"Both placements allow Skip after 5 seconds and close automatically at the selected duration. Use a direct HTTPS video URL."}</p></div>
    {ads.length ? <div className="list">{ads.map(ad => <article className="card business-ad-row" key={ad.id}><div><h2>{ad.businessName}</h2><p>{ad.placements.map(p => p === "reels" ? "Apna Reels" : "Full-screen app").join(" · ")} · {ad.durationSeconds}s · {ad.active ? "Active" : "Paused"}</p><small>{new Date(ad.startsAt).toLocaleString()} — {new Date(ad.endsAt).toLocaleString()}</small></div><div className="actions-row"><button type="button" className="btn-ghost business-ad-icon-action" aria-label={`Edit ${ad.businessName}`} title="Edit ad" disabled={busy} onClick={() => openEditAd(ad)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5V20h3.5L18 9.5 14.5 6 4 16.5Zm16.7-9.8a.9.9 0 0 0 0-1.3l-2.1-2.1a.9.9 0 0 0-1.3 0l-1.7 1.7 3.4 3.4 1.7-1.7Z" fill="currentColor"/></svg></button><button type="button" className="btn-ghost" disabled={busy} onClick={() => void setStatus(ad, !ad.active)}>{ad.active ? "Pause" : "Activate"}</button><button type="button" className="btn-ghost danger business-ad-icon-action" aria-label={`Delete ${ad.businessName}`} title="Delete ad" disabled={busy} onClick={() => void remove(ad)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l1 2h4v2H3V5h4l1-2Zm-2 6h12l-.8 12H6.8L6 9Zm3 2v7h2v-7H9Zm4 0v7h2v-7h-2Z" fill="currentColor"/></svg></button></div></article>)}</div> : <div className="empty">No business ads have been added yet.</div>}
    {open ? <FeatureModal title={editingAd ? ("Edit business ad") : ("Add business ad")} subtitle={"Add the business video and choose where it appears."} onClose={() => { if (!busy) { setOpen(false); setEditingAd(null); } }}><form className="form-grid business-ad-form" onSubmit={event => void saveAd(event)}>
      <label className="span-12"><span>{"Business name"}</span><input className="field" required maxLength={100} value={form.businessName} onChange={e => setForm(current => ({ ...current, businessName: e.target.value }))} placeholder="For example: Azmi Furniture" /></label>
      <label className="span-12"><span>HTTPS video URL (optional if uploading a file)</span><input className="field" type="url" pattern="https://.*" value={form.videoUrl} onChange={e => { const value = e.target.value; setForm(current => ({ ...current, videoUrl: value })); if (value) { setMediaFile(null); if (fileInput.current) fileInput.current.value = ""; } }} placeholder="https://example.com/ad.mp4" /></label>
      <label className="span-12"><span>Upload image or video (optional)</span><input ref={fileInput} className="field" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/x-m4v" onChange={e => { const next = e.target.files?.[0] ?? null; setMediaFile(next); if (next) setForm(current => ({ ...current, videoUrl: "" })); }} /><small>Images up to 8 MB; videos up to 50 MB. Uploading a new file replaces the current media.</small></label>
      <div className="span-12 business-ad-placements"><strong>{"Choose placements"}</strong><label><input type="checkbox" checked={form.placements.includes("reels")} onChange={() => togglePlacement("reels")} /> Apna Reels</label><label><input type="checkbox" checked={form.placements.includes("app_fullscreen")} onChange={() => togglePlacement("app_fullscreen")} /> {"Full-screen app ad"}</label></div>
      <label><span>{"Ad duration (seconds)"}</span><input className="field" type="number" min={6} max={120} value={form.duration} onChange={e => setForm(current => ({ ...current, duration: Number(e.target.value) }))} /></label>
      <label><span>{"Skip available after"}</span><input className="field" value={"5 seconds"} readOnly /></label>
      <label><span>{"Starts at"}</span><input className="field" type="datetime-local" required value={form.startsAt} onChange={e => setForm(current => ({ ...current, startsAt: e.target.value }))} /></label>
      <label><span>{"Ends at"}</span><input className="field" type="datetime-local" required value={form.endsAt} onChange={e => setForm(current => ({ ...current, endsAt: e.target.value }))} /></label>
      <label><span>{"Call-to-action label (optional)"}</span><input className="field" maxLength={40} value={form.ctaLabel} onChange={e => setForm(current => ({ ...current, ctaLabel: e.target.value }))} placeholder="Visit business" /></label>
      <label><span>{"Business link (optional)"}</span><input className="field" type="url" value={form.ctaUrl} onChange={e => setForm(current => ({ ...current, ctaUrl: e.target.value }))} placeholder="https://example.com" /></label>
      {error ? <div className="span-12 notice danger" role="alert">{error}</div> : null}
      <div className="span-12 actions-row"><button type="submit" className="btn" disabled={busy || !form.placements.length}>{busy ? (editingAd ? "Saving..." : "Publishing...") : editingAd ? ("Save changes") : ("Publish ad")}</button><button type="button" className="btn-ghost" disabled={busy} onClick={() => { setOpen(false); setEditingAd(null); }}>{"Cancel"}</button></div>
    </form></FeatureModal> : null}
  </section>;
}

export function BusinessVideoAd({ ad, onDismiss, fullscreen = false }: { ad: BusinessAd; onDismiss: () => void; fullscreen?: boolean }) {
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [mediaStarted, setMediaStarted] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dismissRef = useRef(onDismiss); dismissRef.current = onDismiss;
  function startVideoWithSound() {
    const video = videoRef.current;
    if (!video) return;
    void video.play().catch(() => {
      // Some browsers reject audible autoplay. Keep playback going and expose the sound control.
      if (!video.muted) {
        video.muted = true;
        setMuted(true);
        void video.play().catch(() => setMediaFailed(true));
      } else setMediaFailed(true);
    });
  }
  useEffect(() => {
    if (!mediaStarted) return;
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000);
    const close = window.setTimeout(() => dismissRef.current(), ad.durationSeconds * 1000);
    return () => { window.clearInterval(timer); window.clearTimeout(close); };
  }, [ad.id, ad.durationSeconds, mediaStarted]);
  return <article className={`business-video-ad${fullscreen ? " is-fullscreen" : ""}`} aria-label={`Advertisement from ${ad.businessName}`}>
    {ad.mediaType === "image" ? <img className="business-video-ad-media" src={ad.videoUrl ?? ""} alt={`${ad.businessName} advertisement`} onLoad={() => setMediaStarted(true)} onError={() => { setMediaFailed(true); setMediaStarted(true); }} /> : <video ref={videoRef} className="business-video-ad-media" src={ad.videoUrl ?? ""} autoPlay muted={muted} playsInline preload="auto" loop={fullscreen} onCanPlay={startVideoWithSound} onPlaying={() => setMediaStarted(true)} onError={() => { setMediaFailed(true); setMediaStarted(true); }} onEnded={fullscreen ? undefined : onDismiss} />}
    <div className="business-video-ad-shade"/><div className="business-video-ad-brand"><span>Sponsored</span><strong>{ad.businessName}</strong>{ad.ctaLabel && ad.ctaUrl ? <a href={ad.ctaUrl} target="_blank" rel="noreferrer">{ad.ctaLabel}</a> : null}</div>
    {mediaFailed ? <div className="business-video-ad-error" role="status">This ad media could not be loaded.</div> : null}
    <div className="business-video-ad-countdown">{mediaStarted ? `Ad · ${Math.max(0, ad.durationSeconds - seconds)}s` : "Ad loading"}</div>
    {ad.mediaType !== "image" ? <button type="button" className="business-video-ad-sound" aria-label={muted ? "Unmute ad" : "Mute ad"} onClick={() => setMuted(current => !current)}>{muted ? "Unmute" : "Mute"}</button> : null}
    {mediaStarted && seconds >= 5 ? <button type="button" className="business-video-ad-skip" onClick={onDismiss}>Skip ad ›</button> : <span className="business-video-ad-skip-wait">{mediaStarted ? `Skip in ${5 - seconds}s` : "Ad loading"}</span>}
  </article>;
}
export function AppFullscreenAd() {
  const [ad, setAd] = useState<BusinessAd | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let showTimer: number | undefined;
    let refreshTimer: number | undefined;
    let scheduled = false;
    try { if (sessionStorage.getItem("sajra-fullscreen-ad-shown-v1")) return; } catch { /* Continue when storage is unavailable. */ }
    const checkForAd = async () => {
      if (cancelled || scheduled) return;
      try {
        const items = await listBusinessAds(false);
        const selected = items.find(item => item.active && item.placements.includes("app_fullscreen") && Date.parse(item.startsAt) <= Date.now() && Date.parse(item.endsAt) > Date.now());
        if (!selected || cancelled) return;
        scheduled = true;
        showTimer = window.setTimeout(() => {
          void listBusinessAds(false).then(latest => {
            if (cancelled) return;
            const current = latest.find(item => item.id === selected.id && item.active && item.placements.includes("app_fullscreen") && Date.parse(item.startsAt) <= Date.now() && Date.parse(item.endsAt) > Date.now());
            if (!current) { scheduled = false; return; }
            if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
            setAd(current); setOpen(true);
          }).catch(() => { scheduled = false; });
        }, 12000);
      } catch { /* Retry in case the connection is temporarily unavailable. */ }
    };
    void checkForAd();
    refreshTimer = window.setInterval(() => void checkForAd(), 2 * 60_000);
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") void checkForAd(); };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => { cancelled = true; if (showTimer !== undefined) window.clearTimeout(showTimer); if (refreshTimer !== undefined) window.clearInterval(refreshTimer); window.removeEventListener("focus", refreshWhenVisible); document.removeEventListener("visibilitychange", refreshWhenVisible); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);
  if (!open || !ad) return null;
  return createPortal(<div className="business-ad-overlay" role="dialog" aria-modal="true" aria-label={`Sponsored advertisement from ${ad.businessName}`}><BusinessVideoAd ad={ad} fullscreen onDismiss={() => { setOpen(false); try { sessionStorage.setItem("sajra-fullscreen-ad-shown-v1", "1"); } catch { /* Best effort. */ } }} /></div>, document.body);
}
