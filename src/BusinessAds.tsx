import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invokeBusinessAd, listBusinessAds, type BusinessAd } from "./familyFeatures";
import { FeatureModal } from "./Modal";

function localDateTime(value: Date) {
  const offset = value.getTimezoneOffset();
  return new Date(value.getTime() - offset * 60000).toISOString().slice(0, 16);
}

export function BusinessAdsPage({ language }: { language: "en" | "ur" }) {
  const ur = language === "ur";
  const [ads, setAds] = useState<BusinessAd[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [duration, setDuration] = useState(30);
  const [startsAt, setStartsAt] = useState(() => localDateTime(new Date()));
  const [endsAt, setEndsAt] = useState(() => localDateTime(new Date(Date.now() + 30 * 86400000)));
  const [placements, setPlacements] = useState<string[]>(["reels"]);
  async function refresh() { try { setAds(await listBusinessAds(true)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Could not load ads."); } }
  useEffect(() => { void refresh(); }, []);
  function togglePlacement(value: string) { setPlacements(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]); }
  async function createAd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await invokeBusinessAd("create_business_ad", { businessName, videoUrl, ctaLabel, ctaUrl, placements, durationSeconds: duration, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() });
      setMessage(ur ? "Ø§Ø´ØªÛØ§Ø± Ø´Ø§Ø¦Ø¹ ÛÙˆ Ú¯ÛŒØ§Û”" : "Ad is active."); setOpen(false); setBusinessName(""); setVideoUrl(""); setCtaLabel(""); setCtaUrl(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save this ad."); }
    finally { setBusy(false); }
  }
  async function setStatus(ad: BusinessAd, active: boolean) {
    setBusy(true); setError("");
    try { await invokeBusinessAd("set_business_ad_status", { id: ad.id, active }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update this ad."); }
    finally { setBusy(false); }
  }
  async function remove(ad: BusinessAd) {
    if (!window.confirm(ur ? "ÛŒÛ Ø§Ø´ØªÛØ§Ø± Ù…Ø³ØªÙ‚Ù„ Ø·ÙˆØ± Ù¾Ø± Ø­Ø°Ù Ú©Ø±ÛŒÚºØŸ" : "Permanently delete this ad?")) return;
    setBusy(true); setError("");
    try { await invokeBusinessAd("delete_business_ad", { id: ad.id }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not delete this ad."); }
    finally { setBusy(false); }
  }
  return <section className="section business-ads-page">
    <div className="section-head"><div><span className="eyebrow">APNA SAJRA</span><h1 className="section-title" style={{ marginTop: 12 }}>{ur ? "Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ú©Ø§Ø±ÙˆØ¨Ø§Ø±ÛŒ Ø§Ø´ØªÛØ§Ø±Ø§Øª" : "Family Business Ads"}</h1><p className="section-subtitle">{ur ? "Ø±ÛŒÙ„Ø² ÛŒØ§ Ø§ÛŒÙ¾ ÙÙ„ Ø§Ø³Ú©Ø±ÛŒÙ† Ø§Ø´ØªÛØ§Ø± Ú©Ø§ Ø§Ù†ØªØ¸Ø§Ù… Ú©Ø±ÛŒÚºÛ”" : "Manage video ads shown between Apna Reels or once full-screen in the app."}</p></div><button type="button" className="btn" onClick={() => setOpen(true)}>{ur ? "Ø§Ø´ØªÛØ§Ø± Ø´Ø§Ù…Ù„ Ú©Ø±ÛŒÚº" : "Add ad"}</button></div>
    {error ? <div className="notice danger" role="alert">{error}</div> : null}{message ? <div className="notice" role="status">{message}</div> : null}
    <div className="business-ad-guidance card"><strong>{ur ? "Ø§Ø´ØªÛØ§Ø± Ú©ÛŒØ³Û’ Ú†Ù„Û’ Ú¯Ø§" : "Ad rules"}</strong><p>{ur ? "Ø¯ÙˆÙ†ÙˆÚº Ø¬Ú¯ÛÙˆÚº Ù¾Ø± 5 Ø³ÛŒÚ©Ù†Úˆ Ú©Û’ Ø¨Ø¹Ø¯ Skip Ø¯Ø³ØªÛŒØ§Ø¨ ÛÙˆÚ¯Ø§Û” Ø§Ø´ØªÛØ§Ø± Ù…Ù‚Ø±Ø±Û Ù…Ø¯Øª Ú©Û’ Ø¨Ø¹Ø¯ Ø®ÙˆØ¯ Ø¨Ù†Ø¯ ÛÙˆÚ¯Ø§Û” ØµØ±Ù HTTPS ÙˆÛŒÚˆÛŒÙˆ Ù„Ù†Ú© Ø§Ø³ØªØ¹Ù…Ø§Ù„ Ú©Ø±ÛŒÚºÛ”" : "Both placements allow Skip after 5 seconds and close automatically at the selected duration. Use a direct HTTPS video URL."}</p></div>
    {ads.length ? <div className="list">{ads.map(ad => <article className="card business-ad-row" key={ad.id}><div><h2>{ad.businessName}</h2><p>{ad.placements.map(p => p === "reels" ? "Apna Reels" : "Full-screen app").join(" Â· ")} Â· {ad.durationSeconds}s Â· {ad.active ? "Active" : "Paused"}</p><small>{new Date(ad.startsAt).toLocaleString()} â€” {new Date(ad.endsAt).toLocaleString()}</small></div><div className="actions-row"><button type="button" className="btn-ghost" disabled={busy} onClick={() => void setStatus(ad, !ad.active)}>{ad.active ? "Pause" : "Activate"}</button><button type="button" className="btn-ghost danger" disabled={busy} onClick={() => void remove(ad)}>Delete</button></div></article>)}</div> : <div className="empty">{ur ? "Ø§Ø¨Ú¾ÛŒ Ú©ÙˆØ¦ÛŒ Ø§Ø´ØªÛØ§Ø± Ù…ÙˆØ¬ÙˆØ¯ Ù†ÛÛŒÚºÛ”" : "No business ads have been added yet."}</div>}
    {open ? <FeatureModal title={ur ? "Ø®Ø§Ù†Ø¯Ø§Ù†ÛŒ Ú©Ø§Ø±ÙˆØ¨Ø§Ø±ÛŒ Ø§Ø´ØªÛØ§Ø±" : "Add family business ad"} subtitle={ur ? "ÙˆÛŒÚˆÛŒÙˆ Ø§ÙˆØ± Ø¯Ú©Ú¾Ø§Ù†Û’ Ú©ÛŒ Ø¬Ú¯Û Ù…Ù†ØªØ®Ø¨ Ú©Ø±ÛŒÚºÛ”" : "Add the business video and choose where it appears."} onClose={() => !busy && setOpen(false)}><form className="form-grid business-ad-form" onSubmit={event => void createAd(event)}>
      <label className="span-12"><span>{ur ? "Ú©Ø§Ø±ÙˆØ¨Ø§Ø± Ú©Ø§ Ù†Ø§Ù…" : "Business name"}</span><input className="field" required maxLength={100} value={businessName} onChange={e => setBusinessName(e.target.value)} placeholder="For example: Azmi Furniture" /></label>
      <label className="span-12"><span>{ur ? "HTTPS ÙˆÛŒÚˆÛŒÙˆ URL" : "HTTPS video URL"}</span><input className="field" required type="url" pattern="https://.*" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://example.com/ad.mp4" /></label>
      <div className="span-12 business-ad-placements"><strong>{ur ? "Ú©ÛØ§Úº Ø¯Ú©Ú¾Ø§Ø¦ÛŒÚº" : "Choose placements"}</strong><label><input type="checkbox" checked={placements.includes("reels")} onChange={() => togglePlacement("reels")} /> Apna Reels</label><label><input type="checkbox" checked={placements.includes("app_fullscreen")} onChange={() => togglePlacement("app_fullscreen")} /> Full-screen app ad</label></div>
      <label><span>{ur ? "ÙˆÛŒÚˆÛŒÙˆ Ø¯ÙˆØ±Ø§Ù†ÛŒÛ (Ø³ÛŒÚ©Ù†Úˆ)" : "Ad duration (seconds)"}</span><input className="field" type="number" min={6} max={120} value={duration} onChange={e => setDuration(Number(e.target.value))} /></label>
      <label><span>{ur ? "Skip Ú©Û’ Ø¨Ø¹Ø¯" : "Skip available after"}</span><input className="field" value="5 seconds" readOnly /></label>
      <label><span>{ur ? "Ø´Ø±ÙˆØ¹ ÛÙˆÙ†Û’ Ú©Ø§ ÙˆÙ‚Øª" : "Starts at"}</span><input className="field" type="datetime-local" required value={startsAt} onChange={e => setStartsAt(e.target.value)} /></label>
      <label><span>{ur ? "Ø®ØªÙ… ÛÙˆÙ†Û’ Ú©Ø§ ÙˆÙ‚Øª" : "Ends at"}</span><input className="field" type="datetime-local" required value={endsAt} onChange={e => setEndsAt(e.target.value)} /></label>
      <label><span>{ur ? "Ø¨Ù¹Ù† Ú©Ø§ Ù…ØªÙ† (Ø§Ø®ØªÛŒØ§Ø±ÛŒ)" : "Call-to-action label (optional)"}</span><input className="field" maxLength={40} value={ctaLabel} onChange={e => setCtaLabel(e.target.value)} placeholder="Visit business" /></label>
      <label><span>{ur ? "Ú©Ø§Ø±ÙˆØ¨Ø§Ø± Ú©Ø§ Ù„Ù†Ú© (Ø§Ø®ØªÛŒØ§Ø±ÛŒ)" : "Business link (optional)"}</span><input className="field" type="url" value={ctaUrl} onChange={e => setCtaUrl(e.target.value)} placeholder="https://example.com" /></label>
      <div className="span-12 actions-row"><button type="submit" className="btn" disabled={busy || !placements.length}>{busy ? "Saving..." : "Publish ad"}</button><button type="button" className="btn-ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
    </form></FeatureModal> : null}
  </section>;
}

export function BusinessVideoAd({ ad, onDismiss, fullscreen = false }: { ad: BusinessAd; onDismiss: () => void; fullscreen?: boolean }) {
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(true);
  const dismissRef = useRef(onDismiss); dismissRef.current = onDismiss;
  useEffect(() => { const timer = window.setInterval(() => setSeconds(value => value + 1), 1000); const close = window.setTimeout(() => dismissRef.current(), ad.durationSeconds * 1000); return () => { window.clearInterval(timer); window.clearTimeout(close); }; }, [ad.id, ad.durationSeconds]);
  return <article className={`business-video-ad${fullscreen ? " is-fullscreen" : ""}`} aria-label={`Advertisement from ${ad.businessName}`}><video className="business-video-ad-media" src={ad.videoUrl} autoPlay muted={muted} playsInline preload="auto" onEnded={onDismiss} /><div className="business-video-ad-shade"/><div className="business-video-ad-brand"><span>Sponsored</span><strong>{ad.businessName}</strong>{ad.ctaLabel && ad.ctaUrl ? <a href={ad.ctaUrl} target="_blank" rel="noreferrer">{ad.ctaLabel}</a> : null}</div><div className="business-video-ad-countdown">Ad Â· {Math.max(0, ad.durationSeconds - seconds)}s</div><button type="button" className="business-video-ad-sound" aria-label={muted ? "Unmute ad" : "Mute ad"} onClick={() => setMuted(current => !current)}>{muted ? "Unmute" : "Mute"}</button>{seconds >= 5 ? <button type="button" className="business-video-ad-skip" onClick={onDismiss}>Skip ad â€º</button> : <span className="business-video-ad-skip-wait">Skip in {5 - seconds}s</span>}</article>;
}

export function AppFullscreenAd() {
  const [ad, setAd] = useState<BusinessAd | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    try { if (sessionStorage.getItem("sajra-fullscreen-ad-shown-v1")) return; } catch { /* Continue when storage is unavailable. */ }
    void listBusinessAds(false).then(items => {
      const selected = items.find(item => item.active && item.placements.includes("app_fullscreen"));
      if (!selected || cancelled) return;
      const timer = window.setTimeout(() => { if (cancelled) return; setAd(selected); setOpen(true); try { sessionStorage.setItem("sajra-fullscreen-ad-shown-v1", "1"); } catch { /* Best effort. */ } }, 12000);
      return () => window.clearTimeout(timer);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!open || !ad) return null;
  return createPortal(<div className="business-ad-overlay"><BusinessVideoAd ad={ad} fullscreen onDismiss={() => setOpen(false)} /></div>, document.body);
}
