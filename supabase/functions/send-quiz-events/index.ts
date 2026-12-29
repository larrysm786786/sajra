// Sends one push notification when a scheduled Inami Muqabla opens.
// Deploy with Verify JWT disabled, then add a one-minute Supabase Cron trigger with
// the same x-cron-secret header value as the CRON_SECRET project secret.
// FCM_SERVICE_ACCOUNT_JSON and CRON_SECRET are reused from send-daily-events.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

type ServiceAccount = { client_email: string; private_key: string; project_id: string };
type Competition = { id: string; title: string; starts_at: string };
type DailyChallenge = { id: string; title: string; starts_at: string };

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getGoogleAccessToken(serviceAccount: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64url(encoder.encode(JSON.stringify({ iss: serviceAccount.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const input = `${header}.${claims}`;
  const pem = serviceAccount.private_key.replace("-----BEGIN PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "").replace(/\s/g, "");
  const keyBytes = Uint8Array.from(atob(pem), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(input));
  const assertion = `${input}.${base64url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!response.ok) throw new Error("Firebase authentication failed.");
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new Error("Firebase did not return an access token.");
  return result.access_token;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!url || !serviceRoleKey || !cronSecret || !serviceAccountJson) return respond({ error: "Function is not configured." }, 500);
  if (request.headers.get("x-cron-secret") !== cronSecret) return respond({ error: "Unauthorized." }, 401);

  const admin = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const now = new Date().toISOString();
  const { data: due, error: queryError } = await admin.from("quiz_competitions")
    .select("id,title,starts_at")
    .eq("status", "open")
    .lte("starts_at", now)
    .gt("ends_at", now)
    .is("start_notification_sent_at", null)
    .order("starts_at", { ascending: true })
    .limit(30);
  if (queryError) return respond({ error: "Could not load scheduled competitions." }, 500);
  const { data: dueChallenges, error: challengeError } = await admin.from("sajra_daily_activities")
    .select("id,title,starts_at")
    .eq("kind", "quiz")
    .eq("is_published", true)
    .lte("starts_at", now)
    .gt("ends_at", now)
    .is("start_notification_sent_at", null)
    .order("starts_at", { ascending: true })
    .limit(30);
  if (challengeError) return respond({ error: "Could not load scheduled Daily Challenges." }, 500);
  if (!due?.length && !dueChallenges?.length) return respond({ ok: true, sent: 0 });

  const claimed: Competition[] = [];
  for (const item of due as Competition[]) {
    const { data, error } = await admin.from("quiz_competitions")
      .update({ start_notification_sent_at: now })
      .eq("id", item.id)
      .eq("status", "open")
      .is("start_notification_sent_at", null)
      .select("id,title,starts_at")
      .maybeSingle();
    if (!error && data) claimed.push(data as Competition);
  }
  const claimedChallenges: DailyChallenge[] = [];
  for (const item of (dueChallenges ?? []) as DailyChallenge[]) {
    const { data, error } = await admin.from("sajra_daily_activities")
      .update({ start_notification_sent_at: now })
      .eq("id", item.id)
      .eq("is_published", true)
      .gt("ends_at", now)
      .is("start_notification_sent_at", null)
      .select("id,title,starts_at")
      .maybeSingle();
    if (!error && data) claimedChallenges.push(data as DailyChallenge);
  }
  if (!claimed.length && !claimedChallenges.length) return respond({ ok: true, sent: 0 });

  try {
    const serviceAccount = JSON.parse(serviceAccountJson) as ServiceAccount;
    const accessToken = await getGoogleAccessToken(serviceAccount);
    const competitionTitles = claimed.slice(0, 2).map((item) => item.title).join(", ");
    const challengeTitles = claimedChallenges.slice(0, 2).map((item) => item.title).join(", ");
    const details = [competitionTitles ? `Inami Muqabla: ${competitionTitles}` : "", challengeTitles ? `Daily Challenge: ${challengeTitles}` : ""].filter(Boolean).join(" | ");
    const total = claimed.length + claimedChallenges.length;
    const extra = total > 4 ? ` | +${total - 4} more` : "";
    const body = `${details} is open now. Open Apna Sajra to take part.${extra}`.slice(0, 180);
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { topic: "sajra_announcements", data: { type: "announcement", title: claimed.length && claimedChallenges.length ? "Daily Challenge and muqabla are live" : claimedChallenges.length ? "Daily Challenge is live" : "Inami muqabla is live", body, route: claimedChallenges.length ? "sajraDaily" : "inami" } } })
    });
    if (!response.ok) {
      await admin.from("quiz_competitions").update({ start_notification_sent_at: null }).in("id", claimed.map((item) => item.id));
      if (claimedChallenges.length) await admin.from("sajra_daily_activities").update({ start_notification_sent_at: null }).in("id", claimedChallenges.map((item) => item.id));
      return respond({ error: "Could not send the competition start notification." }, 502);
    }
    return respond({ ok: true, sent: total });
  } catch {
    await admin.from("quiz_competitions").update({ start_notification_sent_at: null }).in("id", claimed.map((item) => item.id));
    if (claimedChallenges.length) await admin.from("sajra_daily_activities").update({ start_notification_sent_at: null }).in("id", claimedChallenges.map((item) => item.id));
    return respond({ error: "Could not send the competition start notification." }, 500);
  }
});
