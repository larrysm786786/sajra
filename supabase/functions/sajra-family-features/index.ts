import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const bucket = "sajra-private-family-media";
type Json = Record<string, unknown>;
function respond(body: Json, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } }); }
function fail(message: string, status = 400) { return respond({ error: message }, status); }
function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function uuid(value: unknown) { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function hashToken(token: string): Promise<string> { return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)).then((hash) => Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")); }
function base64url(bytes: Uint8Array) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function firebaseAccessToken(serviceAccount: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000), encoder = new TextEncoder();
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64url(encoder.encode(JSON.stringify({ iss: serviceAccount.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const input = `${header}.${claims}`;
  const pem = serviceAccount.private_key.replace("-----BEGIN PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "").replace(/\s/g, "");
  const keyBytes = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(input));
  const assertion = `${input}.${base64url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  if (!response.ok) throw new Error("Firebase authentication failed.");
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new Error("Firebase did not return an access token.");
  return result.access_token;
}
const DAILY_QUESTION_BATCH_SIZE = 5;
function indiaDayNumber(value: string | number) {
  const shifted = new Date(new Date(value).getTime() + 330 * 60 * 1000);
  return Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 86400000);
}
function dailyQuestionBatch(questionCount: number, startsAt: string, durationDays?: number | null, now = Date.now(), questionDays?: number[]) {
  const configuredDays = typeof durationDays === "number" && Number.isInteger(durationDays) && durationDays > 0 ? durationDays : null;
  const daysPerCycle = configuredDays ?? Math.max(1, Math.ceil(questionCount / DAILY_QUESTION_BATCH_SIZE));
  const daysSinceStart = Math.max(0, indiaDayNumber(now) - indiaDayNumber(startsAt));
  const dayInCycle = Math.min(daysSinceStart, daysPerCycle - 1);
  const cycleNumber = 0;
  const startIndex = configuredDays ? Math.floor(dayInCycle * questionCount / daysPerCycle) : dayInCycle * DAILY_QUESTION_BATCH_SIZE;
  const endIndex = configuredDays ? Math.floor((dayInCycle + 1) * questionCount / daysPerCycle) : Math.min(questionCount, startIndex + DAILY_QUESTION_BATCH_SIZE);
  const isFinal = daysSinceStart >= daysPerCycle;
  const scheduled = questionDays?.length === questionCount && questionDays.every((day) => Number.isInteger(day) && day >= 0 && day < daysPerCycle);
  const questionIndices = isFinal ? [] : scheduled ? questionDays.flatMap((day, index) => day === dayInCycle ? [index] : []) : Array.from({ length: Math.max(0, endIndex - startIndex) }, (_, index) => startIndex + index);
  return { cycleNumber, dayInCycle, questionIndices, isFinal };
}
function shuffle<T>(values: T[]): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const random = new Uint32Array(1); crypto.getRandomValues(random);
    const j = random[0] % (i + 1); [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed.", 405);
  const url = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return fail("Feature service is not configured.", 500);
  let body: Json;
  try { body = await req.json(); } catch { return fail("Invalid request."); }
  const action = text(body.action, 64);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const authHeader = req.headers.get("Authorization") ?? "";
  const caller = authHeader.startsWith("Bearer ") ? createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { autoRefreshToken: false, persistSession: false } }) : null;

  async function verifyMemberSession(memberId: number, tokenValue: unknown) {
    const token = typeof tokenValue === "string" ? tokenValue : "";
    if (!token || token.length < 32 || token.length > 128) return false;
    const sessionHash = await hashToken(token);
    const { data: session, error: sessionError } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (sessionError) return false;
    if (Number(session?.member_id) === memberId) return true;
    const { data, error } = await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
    return !error && Number(data?.member_id) === memberId;
  }

  async function ownsMemberSession(memberId: number, tokenValue: unknown) {
    if (await verifyMemberSession(memberId, tokenValue)) return true;
    const token = typeof tokenValue === "string" ? tokenValue : "";
    if (!token || token.length < 32 || token.length > 128) return false;
    const sessionHash = await hashToken(token);
    const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).maybeSingle();
    if (Number(session?.member_id) === memberId) return true;
    const { data } = await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).maybeSingle();
    return Number(data?.member_id) === memberId;
  }

  async function verifiedPhoneUser() {
    if (!caller) return null;
    const { data, error } = await caller.auth.getUser();
    const user = data?.user;
    return !error && user?.phone && user.phone_confirmed_at ? user : null;
  }

  function validGuestToken(value: unknown) { return typeof value === "string" && value.length >= 64 && value.length <= 128 && /^[a-zA-Z0-9-]+$/.test(value); }

  async function dailyParticipantHash(): Promise<string | Response> {
    const token = body.participantToken;
    if (!validGuestToken(token)) return fail("Could not verify this device. Refresh and try again.", 400);
    if (body.memberId === undefined || body.memberId === null || body.memberId === "") return hashToken(token);
    const memberId = Number(body.memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Invalid Sajra member session.", 401);
    if (!await verifyMemberSession(memberId, body.memberToken)) return fail("Your Sajra member session has expired. Sign in again.", 401);
    return hashToken(`sajra-daily-member:${memberId}`);
  }

  async function guestParticipantKey(value: unknown) {
    return validGuestToken(value) ? `guest-token:${await hashToken(value)}` : null;
  }

  async function ownsQuizEntry(entry: { member_id: number | null; participant_user_id?: string | null; participant_key?: string | null }, tokenValue: unknown, guestTokenValue: unknown) {
    if (entry.member_id != null) return await verifyMemberSession(Number(entry.member_id), tokenValue);
    const user = await verifiedPhoneUser();
    if (user && entry.participant_user_id === user.id) return true;
    const guestKey = await guestParticipantKey(guestTokenValue);
    return Boolean(guestKey && entry.participant_key === guestKey);
  }

  async function staff(required: "manageFamilyFeatures" | "reviewMemberGallery" | "editMember" | "manageDonations" | "addLiveStreaming" | null = "manageFamilyFeatures"): Promise<{ user: User; email: string } | Response> {
    if (!authHeader.startsWith("Bearer ")) return fail("Sign in to manage this feature.", 401);
    const caller = createClient(url, anonKey!, { global: { headers: { Authorization: authHeader } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user?.email) return fail("Sign in to manage this feature.", 401);
    const email = user.email.trim().toLowerCase();
    const role = text(user.app_metadata?.role, 24).toLowerCase();
    const { data: archive } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    const directoryUser = (archive?.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === email);
    const directoryRole = text(directoryUser?.role, 24).toLowerCase();
    const isEditor = role === "editor" || role === "contributor" || (!role && (directoryRole === "editor" || directoryRole === "contributor"));
    // Match the app's login role rules: only explicit editor/contributor accounts need
    // feature permissions; accounts without a role (legacy super admins) are admins.
    const isAdmin = !isEditor;
    if (isAdmin) return { user, email };
    const permission = required === null || directoryUser?.permissions?.[required] === true;
    if (isEditor && permission) return { user, email };
    return fail("Your account does not have permission for this action.", 403);
  }

  async function adminStaff(): Promise<{ user: User; email: string } | Response> {
    const actor = await staff(null);
    if (actor instanceof Response) return actor;
    const { data: archive } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    const directoryUser = (archive?.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === actor.email);
    const role = text(actor.user.app_metadata?.role, 24).toLowerCase();
    const directoryRole = text(directoryUser?.role, 24).toLowerCase();
    if (role === "editor" || role === "contributor" || (!role && (directoryRole === "editor" || directoryRole === "contributor"))) {
      return fail("Only an administrator can manage every family meeting.", 403);
    }
    return actor;
  }

  async function audit(actor: { user: User; email: string }, feature: string, recordId: string | null, event: string, details: Json = {}) {
    await admin.from("family_feature_audit").insert({ feature, record_id: recordId, action: event, actor_id: actor.user.id, actor_email: actor.email, details });
  }

  async function sendDailyChallengePush(title: string, message: string) {
    const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!raw) return false;
    try {
      const serviceAccount = JSON.parse(raw) as { client_email: string; private_key: string; project_id: string };
      const accessToken = await firebaseAccessToken(serviceAccount);
      const result = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
        method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { topic: "sajra_announcements", data: { type: "announcement", title: title.slice(0, 80), body: message.slice(0, 180), route: "sajraDaily" } } })
      });
      return result.ok;
    } catch (error) {
      console.error("Could not send Daily Challenge notification.", error);
      return false;
    }
  }

  async function sendDailyMemberPush(memberId: number, title: string, message: string) {
    const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!raw) return false;
    const { data: devices, error } = await admin.from("member_meeting_push_tokens").select("fcm_token").eq("member_id", memberId);
    if (error || !devices?.length) return false;
    try {
      const serviceAccount = JSON.parse(raw) as { client_email: string; private_key: string; project_id: string };
      const accessToken = await firebaseAccessToken(serviceAccount);
      const results = await Promise.all(devices.map(async ({ fcm_token }) => {
        const response = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: { token: fcm_token, notification: { title: title.slice(0, 80), body: message.slice(0, 180) }, android: { priority: "HIGH", notification: { channel_id: "sajra_announcements" } }, data: { type: "daily_private_notice", route: "sajraDaily" } } })
        });
        if (response.status === 404 || response.status === 400) await admin.from("member_meeting_push_tokens").delete().eq("fcm_token", fcm_token);
        return response.ok;
      }));
      return results.some(Boolean);
    } catch (error) {
      console.error("Could not send a private Daily Challenge notification.", error);
      return false;
    }
  }

  async function getMember(memberId: number) {
    const { data, error } = await admin.rpc("sajra_member_by_id", { p_member_id: memberId });
    if (error || !data || typeof data !== "object") return null;
    return data;
  }

  async function familyCallActor(): Promise<{ type: "member" | "staff"; key: string; name: string; memberId: number | null; memberUniqueId: string | null; userId: string | null } | Response> {
    if (body.memberId !== undefined && body.memberId !== null && body.memberId !== "") {
      const memberId = Number(body.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0 || !await verifyMemberSession(memberId, body.memberToken)) return fail("Sign in to your Sajra member profile to use family meetings.", 401);
      const member = await getMember(memberId);
      if (!member) return fail("This Sajra member profile could not be found.", 404);
      const name = text(member.name, 100) || `Sajra member ${memberId}`;
      return { type: "member", key: `member:${memberId}`, name, memberId, memberUniqueId: text(member.uniqueId, 40) || null, userId: null };
    }
    const actor = await staff(null);
    if (actor instanceof Response) return actor;
    const { data: archive } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    const directoryUser = (archive?.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === actor.email);
    const name = text(directoryUser?.name, 100) || actor.email;
    return { type: "staff", key: `staff:${actor.user.id}`, name, memberId: null, memberUniqueId: null, userId: actor.user.id };
  }

  async function meetingParticipants(meetingIds: string[]) {
    if (!meetingIds.length) return [];
    const { data, error } = await admin.from("sajra_family_meeting_participants").select("meeting_id,participant_type,member_id,member_unique_id,display_name,joined_at,left_at,join_count").in("meeting_id", meetingIds).order("joined_at", { ascending: true });
    return error ? null : data ?? [];
  }

  async function signed(path: string | null, seconds = 3600) {
    if (!path) return null;
    const { data } = await admin.storage.from(bucket).createSignedUrl(path, seconds);
    return data?.signedUrl ?? null;
  }

  async function requireMedia(path: string, startsWith: string) {
    if (!path.startsWith(startsWith) || path.includes("..")) return false;
    const slash = path.lastIndexOf("/");
    const { data } = await admin.storage.from(bucket).list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 2 });
    return Boolean(data?.some((file) => file.name === path.slice(slash + 1)));
  }

  async function removeStoredObject(storageBucket: string, path: string): Promise<string | null> {
    const slash = path.lastIndexOf("/");
    const folder = slash >= 0 ? path.slice(0, slash) : "";
    const name = path.slice(slash + 1);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: files, error: listError } = await admin.storage.from(storageBucket).list(folder, { search: name, limit: 2 });
      if (listError) return "Could not verify whether the media file still exists.";
      if (!files?.some((file) => file.name === name)) return null;
      const { error } = await admin.storage.from(storageBucket).remove([path]);
      if (!error) return null;
    }
    // A successful delete whose HTTP response was lost is safe to retry: confirm absence once.
    const { data: remaining, error: verifyError } = await admin.storage.from(storageBucket).list(folder, { search: name, limit: 2 });
    if (!verifyError && !remaining?.some((file) => file.name === name)) return null;
    return "Could not permanently delete this media file yet.";
  }

  if (action === "register_member_meeting_push_token" || action === "unregister_member_meeting_push_token") {
    const memberId = Number(body.memberId), fcmToken = text(body.fcmToken, 4096);
    const authorized = Number.isSafeInteger(memberId) && memberId > 0 && fcmToken && (action === "unregister_member_meeting_push_token" ? await ownsMemberSession(memberId, body.memberToken) : await verifyMemberSession(memberId, body.memberToken));
    if (!authorized) return fail("Sign in to your Sajra member profile to manage meeting notifications.", 401);
    if (action === "register_member_meeting_push_token") {
      const { error } = await admin.from("member_meeting_push_tokens").upsert({ fcm_token: fcmToken, member_id: memberId, updated_at: new Date().toISOString() }, { onConflict: "fcm_token" });
      if (error) return fail("Could not enable meeting notifications for this device.", 500);
    } else {
      const { error } = await admin.from("member_meeting_push_tokens").delete().eq("fcm_token", fcmToken).eq("member_id", memberId);
      if (error) return fail("Could not disable meeting notifications for this device.", 500);
    }
    return respond({ ok: true });
  }

  if (action === "create_family_meeting") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const title = text(body.title, 120);
    const startsAt = new Date(String(body.startsAt ?? ""));
    const durationMinutes = Number(body.durationMinutes);
    const requestedInvitees = Array.isArray(body.invitedMemberUniqueIds) ? body.invitedMemberUniqueIds : [];
    const now = Date.now();
    if (!title) return fail("Enter a meeting title.");
    if (!Number.isFinite(startsAt.getTime()) || startsAt.getTime() < now - 120000 || startsAt.getTime() > now + 366 * 86400000 || !Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 240) return fail("Choose a valid start time and a duration from 10 to 240 minutes.");
    if (requestedInvitees.length > 100) return fail("Choose no more than 100 invited family members.");
    const invitedMemberUniqueIds = [...new Set(requestedInvitees.map((id) => text(id, 40).toUpperCase()).filter(Boolean))];
    const inviteeChecks = await Promise.all(invitedMemberUniqueIds.map((uniqueId) => admin.rpc("sajra_member_by_unique_id", { p_unique_id: uniqueId })));
    if (inviteeChecks.some((check) => check.error || !check.data)) return fail("One or more selected Sajra IDs could not be found.", 400);
    const invitedMemberIds = inviteeChecks.map((check) => Number((check.data as { id?: unknown }).id)).filter((id) => Number.isSafeInteger(id) && id > 0);
    const bytes = new Uint8Array(24); crypto.getRandomValues(bytes);
    const roomCode = `sajra-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    const starts = startsAt.toISOString();
    const ends = new Date(startsAt.getTime() + durationMinutes * 60000).toISOString();
    const isLive = startsAt.getTime() <= now + 60000;
    const { data, error } = await admin.from("sajra_family_meetings").insert({
      room_code: roomCode, title, starts_at: starts, ends_at: ends, status: isLive ? "live" : "scheduled",
      host_type: actor.type, host_member_id: actor.memberId, host_user_id: actor.userId, host_name: actor.name,
      invited_member_unique_ids: invitedMemberUniqueIds,
      ...(isLive ? { started_at: new Date().toISOString() } : {}),
    }).select("id,room_code,title,starts_at,ends_at,status,host_type,host_member_id,host_user_id,host_name,invited_member_unique_ids,created_at,started_at,ended_at").single();
    if (error || !data) return fail("Could not create the family meeting.", 500);
    let notificationsSent = 0, eligibleDevices = 0;
    const deliveryConfigured = Boolean(Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON"));
    if (invitedMemberIds.length) {
      const { data: devices } = await admin.from("member_meeting_push_tokens").select("fcm_token").in("member_id", invitedMemberIds);
      eligibleDevices = devices?.length ?? 0;
      const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
      if (serviceAccountJson && devices?.length) {
        try {
          const serviceAccount = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string; project_id: string };
          const accessToken = await firebaseAccessToken(serviceAccount);
          const message = `${actor.name} invited you to ${title}. Open Family video meeting in Apna Sajra to join.`;
          const results = await Promise.all(devices.map(async ({ fcm_token }) => {
            const response = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
              method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
              body: JSON.stringify({ message: { token: fcm_token, data: { type: "meeting_invite", title: "Family video meeting invitation", body: message, roomCode, meetingTitle: title } } })
            });
            if (response.ok) return true;
            if (response.status === 404 || response.status === 400) await admin.from("member_meeting_push_tokens").delete().eq("fcm_token", fcm_token);
            return false;
          }));
          notificationsSent = results.filter(Boolean).length;
        } catch { /* Keep the meeting even if Firebase is temporarily unavailable. */ }
      }
    }
    return respond({ meeting: { id: data.id, roomCode: data.room_code, title: data.title, startsAt: data.starts_at, endsAt: data.ends_at, status: data.status, hostType: data.host_type, hostMemberId: data.host_member_id, hostUserId: data.host_user_id, hostName: data.host_name, invitedMemberUniqueIds: data.invited_member_unique_ids ?? [], createdAt: data.created_at, startedAt: data.started_at, endedAt: data.ended_at }, isHost: true, inviteNotifications: { sent: notificationsSent, eligibleDevices, deliveryConfigured } });
  }

  if (action === "list_family_meetings") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const now = new Date().toISOString();
    const { error: expireError } = await admin.from("sajra_family_meetings").update({ status: "ended", ended_at: now }).in("status", ["scheduled", "live"]).lt("ends_at", now);
    if (expireError) return fail("Could not refresh meeting statuses.", 500);
    const { data, error } = await admin.from("sajra_family_meetings").select("id,room_code,title,starts_at,ends_at,status,host_type,host_member_id,host_user_id,host_name,invited_member_unique_ids,created_at,started_at,ended_at").order("starts_at", { ascending: false }).limit(100);
    if (error) return fail("Could not load family meeting history.", 500);
    const ids = (data ?? []).map((meeting) => meeting.id);
    const participants = await meetingParticipants(ids);
    if (!participants) return fail("Could not load meeting participants.", 500);
    return respond({ meetings: (data ?? []).map((meeting) => ({
      id: meeting.id, roomCode: meeting.room_code, title: meeting.title, startsAt: meeting.starts_at, endsAt: meeting.ends_at,
      status: meeting.status, hostType: meeting.host_type, hostMemberId: meeting.host_member_id, hostUserId: meeting.host_user_id,
      hostName: meeting.host_name, invitedMemberUniqueIds: meeting.invited_member_unique_ids ?? [], createdAt: meeting.created_at, startedAt: meeting.started_at, endedAt: meeting.ended_at,
      isHost: (actor.type === "member" && actor.memberId === meeting.host_member_id) || (actor.type === "staff" && actor.userId === meeting.host_user_id),
      participants: participants.filter((participant) => participant.meeting_id === meeting.id).map((participant) => ({ name: participant.display_name, type: participant.participant_type, memberId: participant.member_id, memberUniqueId: participant.member_unique_id, joinedAt: participant.joined_at, leftAt: participant.left_at, joinCount: participant.join_count })),
    })) });
  }

  if (action === "join_family_meeting") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const roomCode = text(body.roomCode, 80);
    if (!/^sajra-[a-f0-9]{48}$/i.test(roomCode)) return fail("Invalid family meeting invite.", 404);
    const { data: meeting, error } = await admin.from("sajra_family_meetings").select("id,room_code,title,starts_at,ends_at,status,host_type,host_member_id,host_user_id,host_name,created_at,started_at,ended_at").eq("room_code", roomCode).maybeSingle();
    if (error) return fail("Could not open this family meeting.", 500);
    if (!meeting) return fail("This meeting invite was not found.", 404);
    const now = Date.now(), startsAt = Date.parse(meeting.starts_at), endsAt = Date.parse(meeting.ends_at);
    if (meeting.status === "ended" || meeting.status === "cancelled" || now >= endsAt) {
      if (meeting.status === "scheduled" || meeting.status === "live") await admin.from("sajra_family_meetings").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", meeting.id);
      return fail("This family meeting has ended.", 410);
    }
    if (now < startsAt - 15 * 60000) return fail("This meeting is not open yet. You can join 15 minutes before it starts.", 409);
    const isHost = (actor.type === "member" && actor.memberId === meeting.host_member_id) || (actor.type === "staff" && actor.userId === meeting.host_user_id);
    if (meeting.status === "scheduled" && now >= startsAt - 15 * 60000) {
      const { error: startError } = await admin.from("sajra_family_meetings").update({ status: "live", started_at: new Date().toISOString() }).eq("id", meeting.id).eq("status", "scheduled");
      if (startError) return fail("Could not open this scheduled meeting.", 500);
      meeting.status = "live";
      meeting.started_at = new Date().toISOString();
    }
    const { data: previous, error: previousError } = await admin.from("sajra_family_meeting_participants").select("id,join_count").eq("meeting_id", meeting.id).eq("participant_key", actor.key).maybeSingle();
    if (previousError) return fail("Could not save meeting attendance.", 500);
    const attendance = { participant_type: actor.type, member_id: actor.memberId, member_unique_id: actor.memberUniqueId, user_id: actor.userId, display_name: actor.name, joined_at: new Date().toISOString(), left_at: null };
    const { error: attendanceError } = previous
      ? await admin.from("sajra_family_meeting_participants").update({ ...attendance, join_count: Number(previous.join_count ?? 0) + 1 }).eq("id", previous.id)
      : await admin.from("sajra_family_meeting_participants").insert({ meeting_id: meeting.id, participant_key: actor.key, ...attendance });
    if (attendanceError) return fail("Could not save meeting attendance.", 500);
    const participants = await meetingParticipants([meeting.id]);
    if (!participants) return fail("Could not load meeting participants.", 500);
    return respond({ meeting: { id: meeting.id, roomCode: meeting.room_code, title: meeting.title, startsAt: meeting.starts_at, endsAt: meeting.ends_at, status: meeting.status, hostType: meeting.host_type, hostMemberId: meeting.host_member_id, hostUserId: meeting.host_user_id, hostName: meeting.host_name, createdAt: meeting.created_at, startedAt: meeting.started_at, endedAt: meeting.ended_at }, isHost, participants: participants.map((participant) => ({ name: participant.display_name, type: participant.participant_type, memberId: participant.member_id, memberUniqueId: participant.member_unique_id, joinedAt: participant.joined_at, leftAt: participant.left_at, joinCount: participant.join_count })) });
  }

  if (action === "leave_family_meeting") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const meetingId = text(body.meetingId, 64);
    if (!uuid(meetingId)) return fail("Invalid family meeting.");
    const { error } = await admin.from("sajra_family_meeting_participants").update({ left_at: new Date().toISOString() }).eq("meeting_id", meetingId).eq("participant_key", actor.key).is("left_at", null);
    if (error) return fail("Could not save that you left the meeting.", 500);
    return respond({ left: true });
  }

  if (action === "end_family_meeting" || action === "cancel_family_meeting") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const meetingId = text(body.meetingId, 64);
    if (!uuid(meetingId)) return fail("Invalid family meeting.");
    const { data: meeting, error: lookupError } = await admin.from("sajra_family_meetings").select("id,host_type,host_member_id,host_user_id,status").eq("id", meetingId).maybeSingle();
    if (lookupError) return fail("Could not load this family meeting.", 500);
    if (!meeting) return fail("Meeting not found.", 404);
    const isHost = (actor.type === "member" && actor.memberId === meeting.host_member_id) || (actor.type === "staff" && actor.userId === meeting.host_user_id);
    if (!isHost) return fail("Only the meeting host can close or cancel this meeting.", 403);
    if (action === "cancel_family_meeting" && meeting.status !== "scheduled") return fail("Only a scheduled meeting can be cancelled.", 409);
    const status = action === "cancel_family_meeting" ? "cancelled" : "ended";
    const { error } = await admin.from("sajra_family_meetings").update({ status, ended_at: new Date().toISOString() }).eq("id", meetingId);
    if (error) return fail("Could not close this family meeting.", 500);
    return respond({ status });
  }

  if (action === "delete_family_meeting") {
    const actor = await familyCallActor(); if (actor instanceof Response) return actor;
    const meetingId = text(body.meetingId, 64);
    if (!uuid(meetingId)) return fail("Invalid family meeting.");
    const { data: meeting, error } = await admin.from("sajra_family_meetings").select("host_type,host_member_id,host_user_id,status").eq("id", meetingId).maybeSingle();
    if (error) return fail("Could not load this family meeting.", 500);
    if (!meeting) return fail("Meeting not found.", 404);
    const isHost = (actor.type === "member" && actor.memberId === meeting.host_member_id) || (actor.type === "staff" && actor.userId === meeting.host_user_id);
    const administrator = actor.type === "staff" && !isHost ? await adminStaff() : null;
    if (!isHost && (!administrator || administrator instanceof Response)) return administrator instanceof Response ? administrator : fail("Only the meeting host or an administrator can delete a meeting.", 403);
    if (meeting.status === "live") return fail("A live meeting cannot be deleted.", 409);
    const { error: deleteError } = await admin.from("sajra_family_meetings").delete().eq("id", meetingId);
    if (deleteError) return fail("Could not delete this family meeting.", 500);
    return respond({ deleted: true });
  }

  if (action === "delete_all_family_meetings") {
    const actor = await adminStaff(); if (actor instanceof Response) return actor;
    const { data, error } = await admin.from("sajra_family_meetings").delete().neq("status", "live").select("id");
    if (error) return fail("Could not delete the non-live family meetings.", 500);
    await audit(actor, "family-meetings", null, "delete-all-non-live", { deletedCount: data?.length ?? 0 });
    return respond({ deletedCount: data?.length ?? 0 });
  }

  if (action === "delete_media") {
    const requestedBucket = text(body.bucket, 80), path = text(body.path, 500);
    const isPrivate = requestedBucket === bucket;
    const permission = isPrivate
      ? path.startsWith("member-gallery/") ? "reviewMemberGallery" : "manageFamilyFeatures"
      : path.startsWith("books/") ? "editMember"
      : path.startsWith("donations/qr/") ? "manageDonations"
      : /^profile-avatars\//.test(path) ? null
      : "addLiveStreaming";
    const actor = await staff(permission); if (actor instanceof Response) return actor;
    if (path.includes("..") || path.startsWith("/") || path.includes("\\")) return fail("Invalid media path.");
    const extension = "(?:jpg|jpeg|png|webp|pdf|mp4|mov|webm|mpeg|mp3|ogg|wav|aac|m4a|quicktime|x-m4a)";
    const allowedPublic = requestedBucket === "sajra-videos" && (
      new RegExp(`^books/(?:book|cover)/[0-9a-f-]{36}\\.${extension}$`, "i").test(path)
      || new RegExp(`^donations/qr/[0-9a-f-]{36}\\.${extension}$`, "i").test(path)
      || new RegExp(`^profile-avatars/${actor.user.id}/[0-9a-f-]{36}\\.${extension}$`, "i").test(path)
      || new RegExp(`^[0-9]{10,}-[a-z0-9]{6}\\.[a-z0-9]{1,12}$`, "i").test(path)
    );
    const allowedPrivate = isPrivate && (
      /^capsules\/[0-9a-f-]{36}\.[a-z0-9]{1,12}$/i.test(path)
      || /^member-gallery\/[1-9][0-9]*\/[0-9a-f-]{36}\.[a-z0-9]{1,12}$/i.test(path)
    );
    if (!allowedPublic && !allowedPrivate) return fail("This media path cannot be deleted from Sajra.", 403);

    // Never remove an object while the current family archive still points to it. Activity
    // snapshots are deliberately ignored: they are audit metadata and must not pin old files.
    if (requestedBucket === "sajra-videos") {
      const publicUrl = `${url}/storage/v1/object/public/sajra-videos/${path}`;
      const { data: isInUse, error: archiveError } = await admin.rpc("sajra_archive_uses_public_url", { p_public_url: publicUrl });
      if (archiveError || isInUse === null) return fail("Could not confirm the current Sajra archive; the media file was kept.", 500);
      if (isInUse) return fail("This media is still used in the current Sajra archive.", 409);
    } else {
      const [{ data: capsuleRows, error: capsuleError }, { data: galleryRows, error: galleryError }] = await Promise.all([
        admin.from("family_memory_capsules").select("id").eq("media_path", path).limit(1),
        admin.from("member_gallery_submissions").select("id").eq("media_path", path).limit(1)
      ]);
      if (capsuleError || galleryError) return fail("Could not confirm whether this media is still in use; the file was kept.", 500);
      if (capsuleRows?.length || galleryRows?.length) return fail("This media is still attached to a family record.", 409);
    }
    const removalError = await removeStoredObject(requestedBucket, path);
    if (removalError) return fail(removalError, 500);
    await audit(actor, "media", path, "permanently_deleted", { bucket: requestedBucket });
    return respond({ deleted: true });
  }

  if (action === "list_daily_activities") {
    let privileged = false;
    if (caller) {
      const { data: { user }, error: authError } = await caller.auth.getUser();
      if (!authError && user?.email) {
        const actor = await staff();
        if (actor instanceof Response) return actor;
        privileged = true;
      }
    }
    const participantHashResult = await dailyParticipantHash();
    if (participantHashResult instanceof Response) return participantHashResult;
    const participantHash = participantHashResult;
    let query = admin.from("sajra_daily_activities").select("id,kind,title,prompt,options,correct_index,questions,duration_days,explanation,reference,starts_at,ends_at,created_at,is_published,result_announced_at,start_notification_sent_at,winner_participant_hash").order("created_at", { ascending: false }).limit(30);
    if (!privileged) query = query.eq("is_published", true);
    const { data: activities, error } = await query;
    if (error) return fail("Could not load Sajra Daily activities.", 500);
    const activityRows = activities ?? [];
    const nowMs = Date.now();
    const startedQuiz = activityRows.find((item) => item.kind === "quiz" && item.is_published && Date.parse(item.starts_at) <= nowMs && Date.parse(item.ends_at) > nowMs);
    const scheduledQuiz = activityRows.filter((item) => item.kind === "quiz" && item.is_published && Date.parse(item.starts_at) > nowMs).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    const currentQuizId: string | undefined = startedQuiz?.id;
    const visibleActivities = privileged ? activityRows : activityRows.filter((item) => {
      if (item.kind === "poll") return Date.parse(item.ends_at) >= nowMs - 7 * 86400000;
      if (item.id === currentQuizId || item.id === scheduledQuiz?.id) return true;
      const count = Array.isArray(item.questions) && item.questions.length ? item.questions.length : 1;
      return dailyQuestionBatch(count, item.starts_at, item.duration_days, nowMs, Array.isArray(item.questions) ? item.questions.map((question: any) => Number(question?.batchDay ?? -1)) : undefined).isFinal;
    });
    const ids = visibleActivities.map((item) => item.id);
    const { data: privateNoticeRows, error: privateNoticeError } = ids.length
      ? await admin.from("sajra_daily_private_notices").select("activity_id,title,message,created_at").in("activity_id", ids).eq("participant_hash", participantHash).order("created_at", { ascending: false }).limit(20)
      : { data: [], error: null };
    if (privateNoticeError) return fail("Could not load your Daily Challenge updates.", 500);
    const loadDailyParticipants = async () => {
      const rows: Array<Record<string, unknown>> = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await admin.from("sajra_daily_participants").select("id,activity_id,participant_hash,participant_type,display_name,unique_id,member_id,cycle_number,batch_day,score,question_count,completed_at").in("activity_id", ids).order("completed_at", { ascending: false }).range(offset, offset + 999);
        if (error) return { data: null, error };
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) return { data: rows, error: null };
      }
    };
    const [{ data: responses, error: responseError }, { data: mine, error: mineError }, { data: questionResponses, error: questionResponseError }, { data: myQuestionResponses, error: myQuestionResponseError }, { data: dailyParticipants, error: dailyParticipantsError }, { data: attemptRows, error: attemptError }] = ids.length ? await Promise.all([
      admin.from("sajra_daily_responses").select("activity_id,answer_index,is_correct").in("activity_id", ids),
      admin.from("sajra_daily_responses").select("activity_id,answer_index,is_correct").in("activity_id", ids).eq("participant_hash", participantHash),
      admin.from("sajra_daily_question_responses").select("activity_id,participant_hash,question_index,answer_index,is_correct,cycle_number").in("activity_id", ids),
      admin.from("sajra_daily_question_responses").select("activity_id,question_index,answer_index,is_correct,cycle_number").in("activity_id", ids).eq("participant_hash", participantHash),
      loadDailyParticipants(),
      admin.from("sajra_daily_attempts").select("activity_id,participant_hash,participant_type,member_id,display_name,unique_id,cycle_number,batch_day,started_at,updated_at,completed_at,score,question_count").in("activity_id", ids).then(async (result) => {
        if (privileged || result.error) return result;
        return admin.from("sajra_daily_attempts").select("activity_id,participant_hash,participant_type,member_id,display_name,unique_id,cycle_number,batch_day,started_at,updated_at,completed_at,score,question_count").in("activity_id", ids).eq("participant_hash", participantHash);
      })
    ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    if (responseError || mineError || questionResponseError || myQuestionResponseError || dailyParticipantsError || attemptError) return fail("Could not load activity results.", 500);
    const memberDirectoryResult = privileged && ids.length ? await admin.rpc("sajra_member_directory") : { data: [], error: null };
    if (memberDirectoryResult.error) return fail("Could not load the family member participation overview.", 500);
    const output = visibleActivities.map((item) => {
      const list = (responses ?? []).filter((entry) => entry.activity_id === item.id);
      const own = (mine ?? []).find((entry) => entry.activity_id === item.id);
      const options = Array.isArray(item.options) ? item.options : [];
      const storedQuestions = Array.isArray(item.questions) ? item.questions : [];
      const resultsVisible = privileged || Boolean(item.result_announced_at);
      const questions = item.kind === "quiz" ? (storedQuestions.length ? storedQuestions : [{ prompt: item.prompt, options, correctIndex: item.correct_index }]).map((question: any) => ({
        prompt: text(question.prompt, 500), options: Array.isArray(question.options) ? question.options.map((option: unknown) => text(option, 160)) : [],
        ...(Number.isInteger(question.batchDay) ? { batchDay: Number(question.batchDay) } : {}),
        ...(resultsVisible ? { correctIndex: Number(question.correctIndex) } : {})
      })) : [];
      const dailyBatch = item.kind === "quiz" ? dailyQuestionBatch(questions.length, item.starts_at, item.duration_days, Date.now(), questions.map((question: any) => Number(question?.batchDay ?? -1))) : null;
      const questionResults = (questionResponses ?? []).filter((entry) => entry.activity_id === item.id);
      const myQuestionResults = (myQuestionResponses ?? []).filter((entry) => entry.activity_id === item.id).map((entry) => ({ questionIndex: entry.question_index, answerIndex: entry.answer_index, ...(resultsVisible ? { correct: entry.is_correct } : {}), cycleNumber: entry.cycle_number }));
      const activityParticipants = (dailyParticipants ?? []).filter((entry) => entry.activity_id === item.id && (item.kind !== "quiz" || !dailyBatch || entry.cycle_number === dailyBatch.cycleNumber));
      const myParticipant = activityParticipants.find((entry) => entry.participant_hash === participantHash && (item.kind !== "quiz" || !dailyBatch || entry.batch_day === dailyBatch.dayInCycle));
      if (item.kind === "quiz" && own && myQuestionResults.length === 0) myQuestionResults.push({ questionIndex: 0, answerIndex: own.answer_index, ...(resultsVisible ? { correct: Boolean(own.is_correct) } : {}), cycleNumber: 0 });
      const uniqueQuizParticipants = new Set(questionResults.map((entry) => entry.participant_hash)).size;
      const attempts = (attemptRows ?? []).filter((entry) => entry.activity_id === item.id && (item.kind !== "quiz" || !dailyBatch || entry.cycle_number === dailyBatch.cycleNumber));
      const attemptParticipants: Array<{ id: string; participant_hash?: string; participantType: string; displayName: string; uniqueId: string | null; score: number | null; questionCount: number; completedAt: string | null; startedAt: string | null; status: "not_started" | "in_progress" | "completed" }> = attempts.map((entry) => {
        const completedEntry = activityParticipants.find((participant) => participant.participant_hash === entry.participant_hash);
        const answeredCount = new Set(questionResults.filter((answer) => answer.participant_hash === entry.participant_hash && (!dailyBatch || answer.cycle_number === dailyBatch.cycleNumber) && (!dailyBatch || dailyBatch.questionIndices.includes(answer.question_index))).map((answer) => answer.question_index)).size;
        const completeByAnswers = Boolean(dailyBatch?.questionIndices.length && answeredCount >= dailyBatch.questionIndices.length);
        return {
          id: completedEntry?.id ?? `${item.id}:${entry.participant_hash}`,
          participant_hash: entry.participant_hash,
          participantType: entry.participant_type,
          displayName: completedEntry?.display_name ?? entry.display_name ?? "Guest",
          uniqueId: completedEntry?.unique_id ?? entry.unique_id ?? null,
          score: completedEntry?.score ?? (resultsVisible ? entry.score : null),
          questionCount: completedEntry?.question_count ?? (resultsVisible ? entry.question_count : answeredCount),
          completedAt: completedEntry?.completed_at ?? (completeByAnswers ? entry.completed_at ?? entry.updated_at : null),
          startedAt: entry.started_at,
          status: completedEntry || completeByAnswers ? "completed" : entry.started_at ? "in_progress" : answeredCount ? "in_progress" : "not_started"
        };
      });
      const knownAttemptHashes = new Set(attempts.map((entry) => entry.participant_hash));
      for (const entry of activityParticipants) if (!knownAttemptHashes.has(entry.participant_hash)) attemptParticipants.push({ id: entry.id, participant_hash: entry.participant_hash, participantType: entry.participant_type, displayName: entry.display_name, uniqueId: entry.unique_id, score: entry.score, questionCount: entry.question_count, completedAt: entry.completed_at, startedAt: null, status: "completed" });
      if (privileged && dailyBatch) {
        const memberIdsSeen = new Set([...attempts.map((entry) => Number(entry.member_id)), ...activityParticipants.map((entry) => Number(entry.member_id))].filter((value) => value > 0));
        for (const person of (memberDirectoryResult.data ?? []) as Array<{ id?: number; name?: string; unique_id?: string }>) {
          const id = Number(person.id);
          if (!Number.isSafeInteger(id) || id <= 0 || memberIdsSeen.has(id)) continue;
          attemptParticipants.push({ id: `${item.id}:member-${id}`, participantType: "sajra_member", displayName: text(person.name, 80) || "Family member", uniqueId: text(person.unique_id, 32) || null, score: null, questionCount: 0, completedAt: null, startedAt: null, status: "not_started" });
        }
      }
      const pollResultsVisible = item.kind === "poll" && (Boolean(own) || Date.now() >= Date.parse(item.ends_at));
      const counts = pollResultsVisible ? options.map((_, index) => list.filter((entry) => entry.answer_index === index).length) : options.map(() => 0);
      const safeAttemptParticipants = attemptParticipants.map(({ participant_hash: _participantHash, ...entry }) => entry);
      const winnerParticipant = resultsVisible && item.winner_participant_hash ? attemptParticipants.find((entry) => entry.participant_hash === item.winner_participant_hash) : null;
      const safeWinnerParticipant = winnerParticipant ? (({ participant_hash: _participantHash, ...entry }) => entry)(winnerParticipant) : null;
      const base = {
        id: item.id, kind: item.kind, title: item.title, prompt: item.prompt, options, questions, myAnswers: myQuestionResults,
        explanation: item.explanation, reference: item.reference, startsAt: item.starts_at, endsAt: item.ends_at,
        isPublished: item.is_published, resultAnnouncedAt: item.result_announced_at,
        status: !item.is_published ? "draft" : Date.parse(item.starts_at) > nowMs ? "scheduled" : item.kind === "quiz" && (Date.parse(item.ends_at) <= nowMs || dailyBatch?.isFinal) ? (item.result_announced_at ? "results_announced" : "closed") : item.kind === "poll" && Date.parse(item.ends_at) <= nowMs ? "closed" : "live",
        ...(dailyBatch ? { dailyCycleNumber: dailyBatch.cycleNumber, dailyBatchDay: dailyBatch.dayInCycle, dailyQuestionIndices: dailyBatch.questionIndices, durationDays: item.duration_days, isFinal: Boolean(dailyBatch.isFinal || Date.parse(item.ends_at) <= nowMs) } : {}),
        ...(item.kind === "quiz" ? { participants: (privileged || resultsVisible ? safeAttemptParticipants : []), myParticipant: myParticipant ? { id: myParticipant.id, participantType: myParticipant.participant_type, displayName: myParticipant.display_name, uniqueId: myParticipant.unique_id, score: myParticipant.score, questionCount: myParticipant.question_count, completedAt: myParticipant.completed_at } : null, myStatus: myParticipant ? "completed" : (attemptParticipants.find((entry) => entry.participant_hash === participantHash)?.status ?? "not_started"), resultAnnounced: Boolean(item.result_announced_at), ...(resultsVisible && item.winner_participant_hash ? { winnerParticipant: safeWinnerParticipant } : {}) } : {}),
        ...(item.kind === "quiz" ? { privateNotices: (privateNoticeRows ?? []).filter((notice) => notice.activity_id === item.id).map((notice) => ({ title: notice.title, message: notice.message, createdAt: notice.created_at })) } : {}),
        createdAt: item.created_at, responseCount: item.kind === "quiz" ? Math.max(list.length, uniqueQuizParticipants) : list.length, counts,
        answered: item.kind === "quiz" ? Boolean(myParticipant) : Boolean(own),
        ...(own ? { answerIndex: own.answer_index, ...(resultsVisible ? { correct: own.is_correct } : {}), ...(resultsVisible && item.kind === "quiz" ? { correctIndex: item.correct_index } : {}) } : {}),
        ...(resultsVisible ? { correctIndex: item.correct_index } : {})
      };
      return base;
    });
    return respond({ activities: output });
  }

  if (action === "create_daily_activity") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const publicationState = text(body.publicationState, 16) || "live";
    if (!["draft", "scheduled", "live"].includes(publicationState)) return fail("Choose draft, schedule, or publish now.");
    if (publicationState !== "draft") {
      const { data: currentQuiz, error: currentQuizError } = await admin.from("sajra_daily_activities").select("id,questions,prompt,duration_days,starts_at,ends_at,is_published").eq("kind", "quiz").eq("is_published", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (currentQuizError) return fail("Could not check the current Daily Challenge.", 500);
      if (currentQuiz) {
        const questionCount = Array.isArray(currentQuiz.questions) && currentQuiz.questions.length ? currentQuiz.questions.length : 1;
        if (!dailyQuestionBatch(questionCount, currentQuiz.starts_at, currentQuiz.duration_days).isFinal) return fail("Finish the current Daily Challenge and wait for its final results before publishing another activity.", 409);
      }
    }
    const kind = text(body.kind, 12), title = text(body.title, 90), prompt = text(body.prompt, 500);
    const options = Array.isArray(body.options) ? body.options.map((option) => text(option, 160)).filter(Boolean).slice(0, 6) : [];
    const correctIndex = body.correctIndex;
    const questions = Array.isArray(body.questions) ? body.questions.slice(0, 50).map((raw: any) => ({
      prompt: text(raw?.prompt, 500), options: Array.isArray(raw?.options) ? raw.options.map((option: unknown) => text(option, 160)).filter(Boolean).slice(0, 5) : [], correctIndex: raw?.correctIndex
    })) : [];
    const requestedDurationDays = body.durationDays === null || body.durationDays === undefined ? null : Number(body.durationDays);
    if (Array.isArray(body.questions) && body.questions.length > 50) return fail("Add no more than 50 questions.");
    const explanation = text(body.explanation, 500), reference = text(body.reference, 240);
    const startDate = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : Date.now();
    const startAt = publicationState === "live" ? Date.now() : startDate;
    const endDate = typeof body.endsAt === "string" ? Date.parse(body.endsAt) : NaN;
    const quizQuestions = kind === "quiz" ? (questions.length ? questions : [{ prompt, options, correctIndex }]) : [];
    if (!(kind === "quiz" || kind === "poll") || !title || !Number.isFinite(startDate) || !Number.isFinite(endDate) || endDate <= startAt || endDate > Date.now() + 90 * 86400000) return fail("Add a title, valid start time, and a deadline after the start within the next 90 days.");
    if (publicationState === "scheduled" && startDate <= Date.now()) return fail("Choose a future start time for a scheduled activity.");
    if (kind === "quiz" && (!quizQuestions.length || quizQuestions.some((question: any) => !question.prompt || question.options.length < 2 || question.options.length > 5 || !Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex >= question.options.length))) return fail("Add valid questions with 2 to 5 options and a correct answer for each.");
    if (kind === "quiz" && requestedDurationDays !== null && (!Number.isInteger(requestedDurationDays) || requestedDurationDays < 1 || requestedDurationDays > quizQuestions.length)) return fail("Choose a duration from 1 day up to the number of questions.");
    const firstQuestion = kind === "quiz" ? quizQuestions[0] : { prompt, options, correctIndex: null };
    if (!firstQuestion.prompt || firstQuestion.options.length < 2 || firstQuestion.options.length > 5) return fail("Add a question and 2 to 5 answer options.");
    if (kind === "poll" && correctIndex !== null) return fail("Polls do not have a correct answer.");
    const daysPerCycle = kind === "quiz" ? requestedDurationDays ?? Math.max(1, Math.ceil(quizQuestions.length / DAILY_QUESTION_BATCH_SIZE)) : 1;
    const savedQuestions = quizQuestions.map((question: any, index: number) => ({ ...question, correctIndex: Number(question.correctIndex), batchDay: Math.max(0, Math.ceil((index + 1) * daysPerCycle / quizQuestions.length) - 1) }));
    const { data, error } = await admin.from("sajra_daily_activities").insert({ kind, title, prompt: firstQuestion.prompt, options: firstQuestion.options, correct_index: kind === "quiz" ? firstQuestion.correctIndex : null, questions: savedQuestions, duration_days: kind === "quiz" ? requestedDurationDays : null, explanation: explanation || null, reference: reference || null, starts_at: new Date(startAt).toISOString(), ends_at: new Date(endDate).toISOString(), is_published: publicationState !== "draft", start_notification_sent_at: publicationState === "live" ? new Date().toISOString() : null, created_by: actor.user.id }).select("id").single();
    if (error || !data) return fail("Could not publish this Sajra Daily activity.", 500);
    await audit(actor, "sajra_daily", data.id, publicationState, { kind, title, startsAt: new Date(startAt).toISOString() });
    const notificationSent = publicationState === "live" ? await sendDailyChallengePush("Daily Challenge is live", `${title} is available now. Open Daily Challenge in Apna Sajra.`) : false;
    return respond({ saved: true, id: data.id, status: publicationState, notificationSent });
  }

  if (action === "set_daily_activity_state") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const activityId = body.activityId, nextState = text(body.status, 16);
    if (!uuid(activityId) || !["draft", "scheduled", "live", "closed"].includes(nextState)) return fail("Choose a valid activity status.");
    const { data: item, error: loadError } = await admin.from("sajra_daily_activities").select("id,kind,title,starts_at,ends_at,is_published,result_announced_at").eq("id", activityId).maybeSingle();
    if (loadError || !item) return fail("Could not find this Daily Challenge.", 404);
    if (item.result_announced_at) return fail("Announced results are locked. Create a new activity to publish a correction.", 409);
    const startsAtValue = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : NaN;
    const startsAt = nextState === "live" ? Date.now() : nextState === "closed" ? Date.parse(item.starts_at ?? "") : startsAtValue;
    if (nextState === "scheduled" && (!Number.isFinite(startsAt) || startsAt <= Date.now())) return fail("Choose a future start time.");
    const requestedEnd = nextState === "closed" ? Date.now() : typeof body.endsAt === "string" ? Date.parse(body.endsAt) : Date.parse(item.ends_at);
    if (nextState !== "draft" && nextState !== "closed" && (!Number.isFinite(requestedEnd) || requestedEnd <= startsAt)) return fail("The close time must be after the start time.");
    if (nextState === "closed" && (!Number.isFinite(startsAt) || startsAt > Date.now())) return fail("A scheduled challenge cannot be closed before it starts.");
    const { error: updateError } = await admin.from("sajra_daily_activities").update({ is_published: nextState !== "draft", starts_at: new Date(Number.isFinite(startsAt) ? startsAt : Date.now()).toISOString(), ...(nextState !== "draft" ? { ends_at: new Date(requestedEnd).toISOString() } : {}), start_notification_sent_at: nextState === "live" ? new Date().toISOString() : null }).eq("id", activityId);
    if (updateError) return fail("Could not update the Daily Challenge status.", 500);
    await audit(actor, "sajra_daily", activityId, `status_${nextState}`, { startsAt });
    const notificationSent = nextState === "live" ? await sendDailyChallengePush("Daily Challenge is live", `${item.title} is available now. Open Daily Challenge in Apna Sajra.`) : false;
    return respond({ saved: true, status: nextState, notificationSent });
  }

  if (action === "announce_daily_results") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const activityId = body.activityId;
    if (!uuid(activityId)) return fail("Choose a valid Daily Challenge.");
    const { data: item, error: loadError } = await admin.from("sajra_daily_activities").select("id,kind,title,questions,prompt,starts_at,ends_at,duration_days,result_announced_at").eq("id", activityId).maybeSingle();
    if (loadError || !item || item.kind !== "quiz") return fail("Could not find this Daily Challenge quiz.", 404);
    if (item.result_announced_at) return respond({ announced: true, alreadyAnnounced: true });
    const questionCount = Array.isArray(item.questions) && item.questions.length ? item.questions.length : 1;
    const questionDays = Array.isArray(item.questions) ? item.questions.map((question: any) => Number(question?.batchDay ?? -1)) : undefined;
    if (!dailyQuestionBatch(questionCount, item.starts_at, item.duration_days, Date.now(), questionDays).isFinal && Date.parse(item.ends_at) > Date.now()) return fail("Close the full challenge period before announcing final results.", 409);
    const winnerParticipantId = body.winnerParticipantId === null || body.winnerParticipantId === undefined || body.winnerParticipantId === "" ? null : body.winnerParticipantId;
    let winnerParticipantHash: string | null = null;
    if (winnerParticipantId !== null) {
      if (!uuid(winnerParticipantId)) return fail("Choose a valid completed participant as winner.");
      const { data: winner, error: winnerError } = await admin.from("sajra_daily_participants").select("id,participant_hash,score,completed_at").eq("id", winnerParticipantId).eq("activity_id", activityId).maybeSingle();
      if (winnerError || !winner || winner.score === null || !winner.completed_at) return fail("Winner must be a completed participant with a saved score.", 400);
      winnerParticipantHash = winner.participant_hash;
    }
    const announcedAt = new Date().toISOString();
    const { data: updated, error: updateError } = await admin.from("sajra_daily_activities").update({ result_announced_at: announcedAt, winner_participant_hash: winnerParticipantHash }).eq("id", activityId).is("result_announced_at", null).select("id").maybeSingle();
    if (updateError) return fail("Could not announce the Daily Challenge results.", 500);
    if (!updated) return respond({ announced: true, alreadyAnnounced: true });
    await audit(actor, "sajra_daily", activityId, "results_announced", { winnerParticipantHash });
    const notificationSent = await sendDailyChallengePush("Daily Challenge results announced", `Final results for ${item.title} are now available in Apna Sajra.`);
    return respond({ announced: true, announcedAt, notificationSent });
  }

  if (action === "send_daily_participant_notice") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const activityId = body.activityId, participantId = body.participantId;
    const title = text(body.title, 100), message = text(body.message, 500);
    if (!uuid(activityId) || !uuid(participantId) || !title || !message) return fail("Choose a participant and enter a title and message.");
    const { data: participant, error: participantError } = await admin.from("sajra_daily_participants").select("id,activity_id,participant_hash,member_id").eq("id", participantId).eq("activity_id", activityId).maybeSingle();
    if (participantError || !participant) return fail("Could not find this completed participant.", 404);
    const { error: saveError } = await admin.from("sajra_daily_private_notices").insert({ activity_id: activityId, participant_hash: participant.participant_hash, title, message });
    if (saveError) return fail("Could not save the private participant update.", 500);
    const pushSent = participant.member_id ? await sendDailyMemberPush(Number(participant.member_id), title, message) : false;
    await audit(actor, "sajra_daily", activityId, "private_participant_notice", { participantId, memberId: participant.member_id ?? null });
    return respond({ saved: true, pushSent });
  }

  if (action === "append_daily_questions") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const activityId = body.activityId;
    if (!uuid(activityId) || !Array.isArray(body.questions) || body.questions.length < 1) return fail("Add at least one valid question.");
    const { data: activity, error: activityError } = await admin.from("sajra_daily_activities").select("id,kind,questions,prompt,options,correct_index,duration_days,starts_at,is_published").eq("id", activityId).maybeSingle();
    if (activityError || !activity || activity.kind !== "quiz" || !activity.is_published) return fail("Could not find an active Daily Challenge.", 404);
    const { data: latestQuiz, error: latestError } = await admin.from("sajra_daily_activities").select("id").eq("kind", "quiz").eq("is_published", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return fail("Could not verify the current Daily Challenge.", 500);
    if (latestQuiz?.id !== activityId) return fail("Only the current Daily Challenge can receive questions.", 409);
    const existing = Array.isArray(activity.questions) && activity.questions.length ? [...activity.questions] as Array<Record<string, unknown>> : [{ prompt: activity.prompt, options: activity.options, correctIndex: activity.correct_index }];
    if (existing.length + body.questions.length > 50) return fail(`This challenge can contain up to 50 questions. You can add ${Math.max(0, 50 - existing.length)} more.`);
    const requested = body.questions.slice(0, 50).map((raw: any) => ({ prompt: text(raw?.prompt, 500), options: Array.isArray(raw?.options) ? raw.options.map((option: unknown) => text(option, 160)).filter(Boolean).slice(0, 5) : [], correctIndex: raw?.correctIndex }));
    if (requested.some((question: any) => !question.prompt || question.options.length < 2 || question.options.length > 5 || !Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex >= question.options.length)) return fail("Add valid questions with 2 to 5 options and a correct answer for each.");
    const daysPerCycle = typeof activity.duration_days === "number" && activity.duration_days > 0 ? activity.duration_days : Math.max(1, Math.ceil(existing.length / DAILY_QUESTION_BATCH_SIZE));
    const batch = dailyQuestionBatch(existing.length, activity.starts_at, activity.duration_days, Date.now(), existing.map((question: any) => Number(question?.batchDay ?? -1)));
    if (batch.isFinal) return fail("The challenge period has ended; questions can no longer be added.", 409);
    const scheduledExisting = existing.map((question: any, index: number) => {
      const existingDay = Number(question?.batchDay);
      const batchDay = Number.isInteger(existingDay) && existingDay >= 0 && existingDay < daysPerCycle ? existingDay : Math.max(0, Math.ceil((index + 1) * daysPerCycle / existing.length) - 1);
      return { ...question, batchDay };
    });
    const remainingDays = Math.max(1, daysPerCycle - batch.dayInCycle);
    const added = requested.map((question: any, index: number) => ({ ...question, batchDay: batch.dayInCycle + Math.floor(index * remainingDays / requested.length) }));
    const questions = [...scheduledExisting, ...added];
    const first = questions[0] as { prompt?: string; options?: unknown[]; correctIndex?: number };
    const { error: saveError } = await admin.from("sajra_daily_activities").update({ questions, prompt: first.prompt ?? "", options: first.options ?? [], correct_index: Number(first.correctIndex ?? 0), duration_days: daysPerCycle }).eq("id", activityId);
    if (saveError) return fail("Could not add these Daily Challenge questions.", 500);
    await audit(actor, "sajra_daily", activityId, "questions_added", { count: added.length, total: questions.length });
    return respond({ saved: true, added: added.length, total: questions.length });
  }

  if (action === "submit_daily_question_response") {
    const activityId = body.activityId, questionIndex = body.questionIndex, answerIndex = body.answerIndex, cycleNumber = body.cycleNumber;
    if (!uuid(activityId) || !Number.isInteger(questionIndex) || Number(questionIndex) < 0 || !Number.isInteger(answerIndex) || Number(answerIndex) < 0 || !Number.isInteger(cycleNumber) || Number(cycleNumber) < 0) return fail("Select an answer to continue.");
    const participantHashResult = await dailyParticipantHash();
    if (participantHashResult instanceof Response) return participantHashResult;
    const participantHash = participantHashResult;
    const { data: item, error: itemError } = await admin.from("sajra_daily_activities").select("id,kind,questions,prompt,options,correct_index,duration_days,starts_at,ends_at,is_published").eq("id", activityId).maybeSingle();
    if (itemError || !item) return fail("This activity is no longer available.", 404);
    if (item.kind !== "quiz" || !item.is_published || Date.now() < Date.parse(item.starts_at) || Date.now() > Date.parse(item.ends_at)) return fail("This quiz is not open for answers.", 409);
    const { data: latestQuiz, error: latestError } = await admin.from("sajra_daily_activities").select("id").eq("kind", "quiz").eq("is_published", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return fail("Could not verify the current Sajra Daily quiz.", 500);
    if (latestQuiz?.id !== activityId) return fail("A newer Sajra Daily quiz is now active. Refresh to continue.", 409);
    const storedQuestions = Array.isArray(item.questions) ? item.questions : [];
    const allQuestions = storedQuestions.length ? storedQuestions : [{ prompt: item.prompt, options: item.options, correctIndex: item.correct_index }];
    const batch = dailyQuestionBatch(allQuestions.length, item.starts_at, item.duration_days, Date.now(), allQuestions.map((question: any) => Number(question?.batchDay ?? -1)));
    if (Number(cycleNumber) !== batch.cycleNumber || !batch.questionIndices.includes(Number(questionIndex))) return fail("Today's questions have changed. Refresh to continue.", 409);
    const question: any = allQuestions[Number(questionIndex)];
    if (!question || !Array.isArray(question.options) || Number(answerIndex) >= question.options.length || !Number.isInteger(question.correctIndex)) return fail("Choose a valid answer.");
    const { data: previousAnswers, error: progressError } = await admin.from("sajra_daily_question_responses").select("question_index").eq("activity_id", activityId).eq("participant_hash", participantHash).eq("cycle_number", Number(cycleNumber)).order("question_index", { ascending: true });
    if (progressError) return fail("Could not load your quiz progress.", 500);
    const { data: existingAnswer, error: existingAnswerError } = await admin.from("sajra_daily_question_responses").select("answer_index").eq("activity_id", activityId).eq("participant_hash", participantHash).eq("cycle_number", Number(cycleNumber)).eq("question_index", Number(questionIndex)).maybeSingle();
    if (existingAnswerError) return fail("Could not verify the saved answer.", 500);
    if (existingAnswer) return Number(existingAnswer.answer_index) === Number(answerIndex)
      ? respond({ accepted: true, alreadySaved: true, questionIndex: Number(questionIndex), cycleNumber: Number(cycleNumber) })
      : fail("This question already has a saved answer and cannot be changed.", 409);
    const completedIndices = new Set((previousAnswers ?? []).map((entry) => entry.question_index));
    const nextQuestionIndex = batch.questionIndices.find((index) => !completedIndices.has(index));
    if (Number(questionIndex) !== nextQuestionIndex) return fail("Please answer today's questions in order.", 409);
    const correct = Number(answerIndex) === Number(question.correctIndex);
    const { error: clearPreviousCycleError } = await admin.from("sajra_daily_question_responses").delete().eq("activity_id", activityId).eq("participant_hash", participantHash).eq("question_index", Number(questionIndex)).lt("cycle_number", Number(cycleNumber));
    if (clearPreviousCycleError) return fail("Could not prepare your answer for this quiz cycle.", 500);
    const { error: saveError } = await admin.from("sajra_daily_question_responses").insert({ activity_id: activityId, participant_hash: participantHash, question_index: Number(questionIndex), cycle_number: Number(cycleNumber), answer_index: Number(answerIndex), is_correct: correct });
    if (saveError?.code === "23505") return fail("You have already answered this question.", 409);
    if (saveError) return fail("Could not save your answer.", 500);
    const memberId = body.memberId === undefined || body.memberId === null || body.memberId === "" ? null : Number(body.memberId);
    let memberName: string | null = null, memberUniqueId: string | null = null;
    if (memberId !== null) {
      const member = Number.isSafeInteger(memberId) && memberId > 0 ? await getMember(memberId) : null;
      if (!member) return fail("Could not find your Sajra member profile.", 404);
      memberName = text(member.name, 80) || null;
      memberUniqueId = text(member.uniqueId, 32) || null;
    }
    const { error: attemptError } = await admin.from("sajra_daily_attempts").upsert({ activity_id: activityId, participant_hash: participantHash, participant_type: memberId === null ? "guest" : "sajra_member", member_id: memberId, display_name: memberName, unique_id: memberUniqueId, cycle_number: batch.cycleNumber, batch_day: batch.dayInCycle, updated_at: new Date().toISOString() }, { onConflict: "activity_id,participant_hash" });
    if (attemptError) return fail("Your answer was saved, but quiz progress could not be updated. Refresh to continue.", 500);
    return respond({ accepted: true, questionIndex: Number(questionIndex), cycleNumber: Number(cycleNumber) });
  }

  if (action === "start_daily_quiz_attempt") {
    const activityId = body.activityId;
    if (!uuid(activityId)) return fail("Choose a valid Daily Challenge.");
    const participantHashResult = await dailyParticipantHash();
    if (participantHashResult instanceof Response) return participantHashResult;
    const { data: item, error: itemError } = await admin.from("sajra_daily_activities").select("id,kind,questions,prompt,duration_days,starts_at,ends_at,is_published").eq("id", activityId).maybeSingle();
    if (itemError || !item || item.kind !== "quiz" || !item.is_published || Date.now() < Date.parse(item.starts_at) || Date.now() > Date.parse(item.ends_at)) return fail("This Daily Challenge is not open for answers.", 409);
    const { data: currentQuiz, error: currentError } = await admin.from("sajra_daily_activities").select("id").eq("kind", "quiz").eq("is_published", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (currentError || currentQuiz?.id !== activityId) return fail("A newer Daily Challenge is active. Refresh to continue.", 409);
    const questionCount = Array.isArray(item.questions) && item.questions.length ? item.questions.length : 1;
    const batch = dailyQuestionBatch(questionCount, item.starts_at, item.duration_days, Date.now(), Array.isArray(item.questions) ? item.questions.map((question: any) => Number(question?.batchDay ?? -1)) : undefined);
    const memberId = body.memberId === undefined || body.memberId === null || body.memberId === "" ? null : Number(body.memberId);
    let memberName: string | null = null, memberUniqueId: string | null = null;
    if (memberId !== null) {
      const member = Number.isSafeInteger(memberId) && memberId > 0 ? await getMember(memberId) : null;
      if (!member) return fail("Could not find your Sajra member profile.", 404);
      memberName = text(member.name, 80) || null;
      memberUniqueId = text(member.uniqueId, 32) || null;
    }
    const now = new Date().toISOString();
    const { error: attemptError } = await admin.from("sajra_daily_attempts").upsert({ activity_id: activityId, participant_hash: participantHashResult, participant_type: memberId === null ? "guest" : "sajra_member", member_id: memberId, display_name: memberName, unique_id: memberUniqueId, cycle_number: batch.cycleNumber, batch_day: batch.dayInCycle, started_at: now, updated_at: now }, { onConflict: "activity_id,participant_hash", ignoreDuplicates: true });
    if (attemptError) return fail("Could not save your quiz progress.", 500);
    return respond({ started: true, status: "in_progress" });
  }

  if (action === "complete_daily_quiz") {
    const activityId = body.activityId, cycleNumber = body.cycleNumber;
    if (!uuid(activityId) || !Number.isSafeInteger(cycleNumber) || Number(cycleNumber) < 0) return fail("Could not verify this Sajra Daily quiz completion.");
    const participantHashResult = await dailyParticipantHash();
    if (participantHashResult instanceof Response) return participantHashResult;
    const participantHash = participantHashResult;
    const { data: item, error: itemError } = await admin.from("sajra_daily_activities").select("id,kind,questions,prompt,options,correct_index,duration_days,starts_at,ends_at,is_published").eq("id", activityId).maybeSingle();
    if (itemError || !item || item.kind !== "quiz" || !item.is_published || Date.now() < Date.parse(item.starts_at) || Date.now() > Date.parse(item.ends_at)) return fail("This Sajra Daily quiz is no longer available.", 404);
    const { data: latestQuiz, error: latestError } = await admin.from("sajra_daily_activities").select("id").eq("kind", "quiz").eq("is_published", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return fail("Could not verify the current Sajra Daily quiz.", 500);
    if (latestQuiz?.id !== activityId) return fail("A newer Sajra Daily quiz is active.", 409);
    const storedQuestions = Array.isArray(item.questions) ? item.questions : [];
    const questions = storedQuestions.length ? storedQuestions : [{ prompt: item.prompt, options: item.options, correctIndex: item.correct_index }];
    const batch = dailyQuestionBatch(questions.length, item.starts_at, item.duration_days, Date.now(), questions.map((question: any) => Number(question?.batchDay ?? -1)));
    if (Number(cycleNumber) !== batch.cycleNumber) return fail("Today's Sajra Daily questions have changed. Refresh and try again.", 409);
    const { data: answerRows, error: answerError } = await admin.from("sajra_daily_question_responses").select("question_index,is_correct,cycle_number").eq("activity_id", activityId).eq("participant_hash", participantHash);
    if (answerError) return fail("Could not verify your answers.", 500);
    const cycleAnswers = (answerRows ?? []).filter((entry) => entry.cycle_number === batch.cycleNumber);
    const completed = new Map(cycleAnswers.map((entry) => [entry.question_index, entry.is_correct]));
    if (!batch.questionIndices.every((index) => completed.has(index))) return fail("Answer all of today's questions before submitting your result.", 409);
    const score = cycleAnswers.reduce((count, entry) => count + (entry.is_correct === true ? 1 : 0), 0);
    const questionCount = new Set(cycleAnswers.map((entry) => entry.question_index)).size;
    const memberId = body.memberId === undefined || body.memberId === null || body.memberId === "" ? null : Number(body.memberId);
    let participantType: "guest" | "sajra_member" = "guest", displayName = text(body.participantName, 80), uniqueId: string | null = null;
    if (memberId !== null) {
      const member = Number.isSafeInteger(memberId) && memberId > 0 ? await getMember(memberId) : null;
      if (!member) return fail("Could not find your Sajra member profile.", 404);
      participantType = "sajra_member";
      displayName = text(member.name, 80);
      uniqueId = text(member.uniqueId, 32) || null;
      if (!displayName) return fail("Your Sajra profile needs a name before it can be listed.", 400);
    }
    const { data: previous, error: previousError } = await admin.from("sajra_daily_participants").select("display_name").eq("activity_id", activityId).eq("participant_hash", participantHash).maybeSingle();
    if (previousError) return fail("Could not load your Sajra Daily participant entry.", 500);
    if (participantType === "guest") displayName ||= text(previous?.display_name, 80);
    if (participantType === "guest" && displayName.length < 2) return fail("Enter your name to add your result to the public participants list.");
    const { data: participant, error: saveError } = await admin.from("sajra_daily_participants").upsert({
      activity_id: activityId, participant_hash: participantHash, participant_type: participantType,
      display_name: displayName, unique_id: uniqueId, member_id: memberId,
      cycle_number: batch.cycleNumber, batch_day: batch.dayInCycle, score, question_count: questionCount, completed_at: new Date().toISOString()
    }, { onConflict: "activity_id,participant_hash" }).select("id,participant_type,display_name,unique_id,score,question_count,completed_at").single();
    if (saveError || !participant) return fail("Could not add your result to the public participants list.", 500);
    const { error: attemptError } = await admin.from("sajra_daily_attempts").upsert({ activity_id: activityId, participant_hash: participantHash, participant_type: participantType, member_id: memberId, display_name: displayName, unique_id: uniqueId, cycle_number: batch.cycleNumber, batch_day: batch.dayInCycle, updated_at: new Date().toISOString(), completed_at: participant.completed_at, score, question_count: questionCount }, { onConflict: "activity_id,participant_hash" });
    if (attemptError) return fail("Your score was saved, but participant status could not be refreshed.", 500);
    return respond({ saved: true, participant: { id: participant.id, participantType: participant.participant_type, displayName: participant.display_name, uniqueId: participant.unique_id, score: participant.score, questionCount: participant.question_count, completedAt: participant.completed_at } });
  }

  if (action === "submit_daily_response") {
    const activityId = body.activityId, answerIndex = body.answerIndex, rawToken = body.participantToken;
    if (!uuid(activityId) || !Number.isInteger(answerIndex) || Number(answerIndex) < 0) return fail("Select one answer to continue.");
    if (typeof rawToken !== "string" || rawToken.length < 64 || rawToken.length > 128 || !/^[a-zA-Z0-9-]+$/.test(rawToken)) return fail("Could not verify this device. Refresh and try again.", 400);
    const participantHash = await hashToken(rawToken);
    const { data: item, error: itemError } = await admin.from("sajra_daily_activities").select("id,kind,options,correct_index,explanation,reference,starts_at,ends_at,is_published").eq("id", activityId).maybeSingle();
    if (itemError || !item) return fail("This activity is no longer available.", 404);
    if (!item.is_published || Date.now() < Date.parse(item.starts_at) || Date.now() > Date.parse(item.ends_at)) return fail("The response period for this activity is closed.", 409);
    if (!Array.isArray(item.options) || Number(answerIndex) >= item.options.length) return fail("Choose a valid answer.");
    const isCorrect = item.kind === "quiz" ? Number(answerIndex) === item.correct_index : null;
    const { error: saveError } = await admin.from("sajra_daily_responses").insert({ activity_id: activityId, participant_hash: participantHash, answer_index: answerIndex, is_correct: isCorrect });
    if (saveError?.code === "23505") return fail("You have already responded to this activity on this device.", 409);
    if (saveError) return fail("Could not save your response.", 500);
    const { count, error: countError } = await admin.from("sajra_daily_responses").select("id", { count: "exact", head: true }).eq("activity_id", activityId);
    if (countError) return fail("Your response was saved, but the results could not be refreshed.", 500);
    const response = { accepted: true, correct: isCorrect, correctIndex: item.kind === "quiz" ? item.correct_index : null, explanation: item.explanation, reference: item.reference, responseCount: count ?? 0 };
    return respond(response);
  }

  if (action === "delete_daily_activity") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.activityId;
    if (!uuid(id)) return fail("Invalid activity.");
    const { error } = await admin.from("sajra_daily_activities").delete().eq("id", id);
    if (error) return fail("Could not delete this daily activity.", 500);
    await audit(actor, "sajra_daily", id, "permanently_deleted");
    return respond({ deleted: true });
  }

  if (["update_daily_question", "delete_daily_question", "duplicate_daily_question", "move_daily_question"].includes(action)) {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const activityId = body.activityId, questionIndex = Number(body.questionIndex);
    if (!uuid(activityId) || !Number.isInteger(questionIndex) || questionIndex < 0) return fail("Choose a valid question.");
    const { data: activity, error: activityError } = await admin.from("sajra_daily_activities").select("id,kind,questions,prompt,options,correct_index,duration_days,starts_at,is_published,result_announced_at").eq("id", activityId).maybeSingle();
    if (activityError || !activity || activity.kind !== "quiz") return fail("Could not find this Daily Challenge question.", 404);
    const questions = Array.isArray(activity.questions) && activity.questions.length ? [...activity.questions] as Array<Record<string, unknown>> : [{ prompt: activity.prompt, options: activity.options, correctIndex: activity.correct_index }];
    if (questionIndex >= questions.length) return fail("This question is no longer available.", 404);
    const previousQuestion = questions[questionIndex];
    if (activity.result_announced_at || dailyQuestionBatch(questions.length, activity.starts_at, activity.duration_days).isFinal) return fail("Final results are published; these questions are locked.", 409);
    const responseQuery = await admin.from("sajra_daily_question_responses").select("question_index").eq("activity_id", activityId).eq("cycle_number", 0);
    if (responseQuery.error) return fail("Could not check whether this question has answers.", 500);
    const answeredIndices = new Set((responseQuery.data ?? []).map((row) => Number(row.question_index)));
    if (action === "update_daily_question") {
      if (answeredIndices.has(questionIndex)) return fail("This question already has answers and cannot be edited without changing the published scores.", 409);
      const prompt = text(body.prompt, 500);
      const options = Array.isArray(body.options) ? body.options.map((option) => text(option, 160)).filter(Boolean).slice(0, 5) : [];
      const correctIndex = Number(body.correctIndex);
      if (!prompt || options.length < 2 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) return fail("Add a question, at least two options, and a valid correct answer.");
      questions[questionIndex] = { prompt, options, correctIndex };
    } else if (action === "delete_daily_question") {
      if (questions.length <= 1) return fail("A Daily Challenge must keep at least one question.");
      if ([...answeredIndices].some((index) => index >= questionIndex)) return fail("This question and later questions already have responses; deleting them would alter participant scores.", 409);
      questions.splice(questionIndex, 1);
    } else {
      if (answeredIndices.size) return fail("Question order and duplicates are locked after anyone starts the challenge.", 409);
      if (action === "duplicate_daily_question") {
        if (questions.length >= 50) return fail("A Daily Challenge can contain up to 50 questions.");
        questions.splice(questionIndex + 1, 0, { ...questions[questionIndex] });
      } else {
        const direction = Number(body.direction);
        const targetIndex = questionIndex + direction;
        if (![-1, 1].includes(direction) || targetIndex < 0 || targetIndex >= questions.length) return fail("This question cannot move in that direction.");
        [questions[questionIndex], questions[targetIndex]] = [questions[targetIndex], questions[questionIndex]];
      }
    }
    const first = questions[0] as { prompt?: string; options?: unknown[]; correctIndex?: number };
    const { error: saveError } = await admin.from("sajra_daily_activities").update({ questions, prompt: first.prompt ?? "", options: first.options ?? [], correct_index: Number(first.correctIndex ?? 0) }).eq("id", activityId);
    if (saveError) return fail("Could not save this question change.", 500);
    await audit(actor, "sajra_daily", activityId, action, { questionIndex, previousPrompt: text(previousQuestion?.prompt, 500), nextPrompt: text((questions[Math.min(questionIndex, questions.length - 1)] as Record<string, unknown> | undefined)?.prompt, 500), questionCount: questions.length });
    return respond({ saved: true, questions });
  }

  if (action === "delete_daily_participant") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const participantId = body.participantId;
    if (!uuid(participantId)) return fail("Invalid participant entry.");
    const { error } = await admin.rpc("delete_sajra_daily_participant", { p_participant_id: participantId });
    if (error) return fail(error.code === "P0002" ? "This participant entry was already removed." : "Could not remove this participant and their answers.", error.code === "P0002" ? 404 : 500);
    await audit(actor, "sajra_daily", participantId, "participant_removed");
    return respond({ deleted: true });
  }

  if (action === "delete_member_gallery") {
    const actor = await staff("editMember"); if (actor instanceof Response) return actor;
    const memberId = Number(body.memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Invalid member.");
    const { data: archive, error: archiveError } = await admin.rpc("sajra_member_directory");
    if (archiveError) return fail("Could not verify the member profile.", 500);
    if ((archive ?? []).some((member: { id?: number }) => member.id === memberId)) {
      return fail("The member is still in the family archive.", 409);
    }
    const { error: listError } = await admin.from("member_gallery_submissions").select("id").eq("member_id", memberId);
    if (listError) return fail("Could not load the member's gallery files.", 500);
    const folder = `member-gallery/${memberId}`;
    let offset = 0, fileCount = 0;
    const allPaths: string[] = [];
    while (true) {
      const { data: files, error: storageListError } = await admin.storage.from(bucket).list(folder, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (storageListError) return fail("Could not inspect the member's gallery files.", 500);
      allPaths.push(...(files ?? []).filter((file) => file.id).map((file) => `${folder}/${file.name}`));
      if ((files ?? []).length < 100) break;
      offset += 100;
    }
    for (let index = 0; index < allPaths.length; index += 100) {
      const paths = allPaths.slice(index, index + 100);
      if (paths.length) {
        const { error: storageError } = await admin.storage.from(bucket).remove(paths);
        if (storageError) return fail("Could not permanently delete the member's gallery files.", 500);
        fileCount += paths.length;
      }
    }
    const { error: deleteError } = await admin.from("member_gallery_submissions").delete().eq("member_id", memberId);
    if (deleteError) return fail("Gallery files were removed, but the gallery records could not be deleted.", 500);
    await audit(actor, "member_gallery", String(memberId), "member_gallery_permanently_deleted", { fileCount });
    return respond({ deleted: true, fileCount });
  }

  if (action === "create_upload") {
    const purpose = text(body.purpose, 32), mediaType = text(body.mediaType, 64);
    const memberId = Number(body.memberId);
    const imageTypes = ["image/jpeg", "image/png", "image/webp"];
    const videoTypes = ["video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/3gpp2", "video/x-m4v"];
    const allowed = purpose === "member_photo" || purpose === "business_ad" ? [...imageTypes, ...videoTypes] : [...imageTypes, "audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/wav"];
    if (!allowed.includes(mediaType)) return fail("Unsupported media type.");
    const fileSize = Number(body.fileSize);
    const isVideo = videoTypes.includes(mediaType);
    const maximumSize = purpose === "member_photo" ? (isVideo ? 5 * 1024 * 1024 : 200 * 1024) : (isVideo ? 50 * 1024 * 1024 : 8 * 1024 * 1024);
    if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > maximumSize) return fail(purpose === "member_photo" ? `${isVideo ? "Video" : "Image"} exceeds the ${isVideo ? "5 MB" : "200 KB"} upload limit.` : `File exceeds the ${Math.round(maximumSize / 1024 / 1024)} MB upload limit.`);
    let folder = "";
    if (purpose === "member_photo" && Number.isSafeInteger(memberId) && memberId > 0) {
      if (!await verifyMemberSession(memberId, body.memberToken)) return fail("Sign in to your Sajra member profile before uploading.", 401);
      folder = `member-gallery/${memberId}`;
    }
    else if (purpose === "capsule") {
      const permission = await staff(); if (permission instanceof Response) return permission;
      folder = "capsules";
    } else if (purpose === "business_ad") {
      const permission = await staff(); if (permission instanceof Response) return permission;
      folder = "business-ads";
    } else return fail("Invalid upload purpose.");
    if (purpose === "member_photo" && !(await getMember(memberId))) return fail("Member profile not found.", 404);
    const extension = mediaType.split("/")[1].replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
    const path = `${folder}/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) return fail("Could not prepare the secure upload.", 500);
    return respond({ path, token: data.token });
  }

  if (action === "list_capsules") {
    const authorization = authHeader.startsWith("Bearer ") ? await staff().catch(() => null) : null;
    const isStaff = authorization && !(authorization instanceof Response);
    let query = admin.from("family_memory_capsules").select("id,title,message,media_path,media_type,reveal_at,status,created_at").eq("status", "scheduled").order("reveal_at", { ascending: true });
    if (!isStaff) query = query.lte("reveal_at", new Date().toISOString());
    const { data, error } = await query;
    if (error) return fail("Could not load memory capsules.", 500);
    const capsules = await Promise.all((data ?? []).map(async (row) => ({ id: row.id, title: row.title, message: row.message, mediaPath: isStaff || new Date(row.reveal_at).getTime() <= Date.now() ? row.media_path : null, mediaType: row.media_type, revealAt: row.reveal_at, mediaUrl: isStaff || new Date(row.reveal_at).getTime() <= Date.now() ? await signed(row.media_path) : null })));
    return respond({ capsules });
  }

  if (action === "create_capsule") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const title = text(body.title, 120), message = text(body.message, 5000), revealAt = text(body.revealAt, 80), mediaPath = text(body.mediaPath, 300) || null, mediaType = text(body.mediaType, 64) || null;
    const timestamp = Date.parse(revealAt);
    if (!title || (!message && !mediaPath) || !Number.isFinite(timestamp) || timestamp <= Date.now()) return fail("Add a title and message/photo/audio, and choose a future reveal date.");
    if (mediaPath && !(await requireMedia(mediaPath, "capsules/"))) return fail("Uploaded media could not be verified.");
    const { data, error } = await admin.from("family_memory_capsules").insert({ title, message: message || null, media_path: mediaPath, media_type: mediaType, reveal_at: new Date(timestamp).toISOString(), created_by: actor.user.id }).select().single();
    if (error) return fail("Could not save the memory capsule.", 500);
    await audit(actor, "capsule", data.id, "scheduled", { title, revealAt: data.reveal_at });
    return respond({ capsule: { id: data.id, title, message: data.message, mediaPath, mediaType, revealAt: data.reveal_at } });
  }

  if (action === "cancel_capsule") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    if (!uuid(body.id)) return fail("Invalid capsule.");
    const { data: capsule } = await admin.from("family_memory_capsules").select("media_path").eq("id", body.id).gt("reveal_at", new Date().toISOString()).maybeSingle();
    const { error } = await admin.from("family_memory_capsules").update({ status: "cancelled" }).eq("id", body.id).gt("reveal_at", new Date().toISOString());
    if (error) return fail("Could not cancel the capsule.", 500);
    if (capsule?.media_path) {
      const { error: storageError } = await admin.storage.from(bucket).remove([capsule.media_path]);
      if (storageError) return fail("The capsule was cancelled, but its media file could not be permanently deleted.", 500);
      const { error: unlinkError } = await admin.from("family_memory_capsules").update({ media_path: null }).eq("id", body.id);
      if (unlinkError) return fail("The capsule media was deleted, but its record could not be fully cleared.", 500);
    }
    await audit(actor, "capsule", String(body.id), "cancelled");
    return respond({ ok: true });
  }

  if (action === "list_public_member_gallery") {
    const page = Number(body.page ?? 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) return fail("Invalid gallery page.");
    const viewerToken = body.viewerToken;
    if (!validGuestToken(viewerToken)) return fail("Could not verify this device. Refresh and try again.", 400);
    const viewerHash = await hashToken(`member-gallery:${viewerToken}`);
    const pageSize = 48, start = page * pageSize;
    const [{ data, error }, { data: stateData, error: stateError }] = await Promise.all([
      admin.from("member_gallery_submissions").select("id,member_id,caption,media_path,media_type,submitted_at").eq("status", "approved").not("media_path", "is", null).order("submitted_at", { ascending: false }).range(start, start + pageSize - 1),
      admin.rpc("sajra_member_directory")
    ]);
    if (error || stateError) return fail("Could not load family gallery photos.", 500);
    const members = new Map<number, { name: string; uniqueId: string | null }>((stateData ?? []).map((member: { id: number; name?: string; uniqueId?: string | null }) => [member.id, { name: text(member.name, 180) || `Member #${member.id}`, uniqueId: text(member.uniqueId, 40) || null }]));
    const rows = data ?? [];
    const rowIds = rows.map(row => row.id);
    const { data: interactionCounts, error: interactionError } = rowIds.length
      ? await admin.rpc("member_gallery_interaction_counts", { photo_ids: rowIds, actor_hash_input: viewerHash })
      : { data: [], error: null };
    if (interactionError) return fail("Could not load family gallery counts.", 500);
    const countsByPhoto = new Map<string, { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }>((interactionCounts ?? []).map((item: { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }): [string, { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }] => [item.photo_id, item]));
    const photos = await Promise.all(rows.map(async row => {
      const member = members.get(row.member_id);
      const counts = countsByPhoto.get(row.id);
      const mediaUrl = await signed(row.media_path);
      return mediaUrl ? { id: row.id, memberId: row.member_id, memberName: member?.name ?? `Member #${row.member_id}`, memberUniqueId: member?.uniqueId ?? null, caption: row.caption, mediaType: row.media_type ?? "image", submittedAt: row.submitted_at, mediaUrl, likes: Number(counts?.likes ?? 0), liked: Boolean(counts?.liked), commentCount: Number(counts?.comments ?? 0), shares: Number(counts?.shares ?? 0), views: Number(counts?.views ?? 0) } : null;
    }));
    return respond({ photos: photos.filter(Boolean), hasMore: rows.length === pageSize });
  }

  if (action === "record_member_gallery_view") {
    const photoId = body.photoId, viewerToken = body.viewerToken;
    if (!uuid(photoId) || !validGuestToken(viewerToken)) return fail("Invalid photo or device session.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id").eq("id", photoId).eq("status", "approved").maybeSingle();
    if (photoError || !photo) return fail("This family photo is not available.", 404);
    const actorHash = await hashToken(`member-gallery:${viewerToken}`);
    const { error } = await admin.from("member_gallery_views").upsert({ photo_id: photoId, actor_hash: actorHash }, { onConflict: "photo_id,actor_hash", ignoreDuplicates: true });
    if (error) return fail("Could not record this view.", 500);
    const { data: counts, error: countError } = await admin.rpc("member_gallery_interaction_counts", { photo_ids: [photoId], actor_hash_input: actorHash });
    if (countError) return fail("View recorded, but its count could not be loaded.", 500);
    return respond({ views: Number(counts?.[0]?.views ?? 0) });
  }

  if (action === "record_member_gallery_share") {
    const photoId = body.photoId, viewerToken = body.viewerToken;
    if (!uuid(photoId) || !validGuestToken(viewerToken)) return fail("Invalid photo or device session.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id").eq("id", photoId).eq("status", "approved").maybeSingle();
    if (photoError || !photo) return fail("This family photo is not available.", 404);
    const actorHash = await hashToken(`member-gallery:${viewerToken}`);
    const { error } = await admin.from("member_gallery_shares").insert({ photo_id: photoId, actor_hash: actorHash });
    if (error) return fail("Could not record this share.", 500);
    const { data: counts, error: countError } = await admin.rpc("member_gallery_interaction_counts", { photo_ids: [photoId], actor_hash_input: actorHash });
    if (countError) return fail("Shared, but its count could not be loaded.", 500);
    return respond({ shares: Number(counts?.[0]?.shares ?? 0) });
  }

  if (action === "toggle_member_gallery_like") {
    const photoId = body.photoId, viewerToken = body.viewerToken;
    if (!uuid(photoId) || !validGuestToken(viewerToken)) return fail("Invalid photo or device session.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id").eq("id", photoId).eq("status", "approved").maybeSingle();
    if (photoError || !photo) return fail("This family photo is not available.", 404);
    const actorHash = await hashToken(`member-gallery:${viewerToken}`);
    const { data: existing, error: existingError } = await admin.from("member_gallery_likes").select("photo_id").eq("photo_id", photoId).eq("actor_hash", actorHash).maybeSingle();
    if (existingError) return fail("Could not update this like.", 500);
    let liked = false;
    if (existing) {
      const { error } = await admin.from("member_gallery_likes").delete().eq("photo_id", photoId).eq("actor_hash", actorHash);
      if (error) return fail("Could not remove this like.", 500);
    } else {
      const { error } = await admin.from("member_gallery_likes").insert({ photo_id: photoId, actor_hash: actorHash });
      if (error) return fail("Could not save this like.", 500);
      liked = true;
    }
    const { count, error } = await admin.from("member_gallery_likes").select("photo_id", { count: "exact", head: true }).eq("photo_id", photoId);
    if (error) return fail("Like saved, but its count could not be loaded.", 500);
    return respond({ liked, likes: count ?? 0 });
  }

  if (action === "list_member_gallery_comments") {
    const photoId = body.photoId;
    if (!uuid(photoId)) return fail("Invalid photo.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id").eq("id", photoId).eq("status", "approved").maybeSingle();
    if (photoError || !photo) return fail("This family photo is not available.", 404);
    const { data, error } = await admin.from("member_gallery_comments").select("id,author_name,body,created_at").eq("photo_id", photoId).order("created_at", { ascending: true }).limit(100);
    if (error) return fail("Could not load comments.", 500);
    return respond({ comments: (data ?? []).map(comment => ({ id: comment.id, author: comment.author_name, body: comment.body, createdAt: comment.created_at })) });
  }

  if (action === "add_member_gallery_comment") {
    const photoId = body.photoId, viewerToken = body.viewerToken, commentBody = text(body.body, 500);
    if (!uuid(photoId) || !validGuestToken(viewerToken) || !commentBody) return fail("Write a comment before posting.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id").eq("id", photoId).eq("status", "approved").maybeSingle();
    if (photoError || !photo) return fail("This family photo is not available.", 404);
    const actorHash = await hashToken(`member-gallery:${viewerToken}`);
    const { data, error } = await admin.from("member_gallery_comments").insert({ photo_id: photoId, actor_hash: actorHash, author_name: "Visitor", body: commentBody }).select("id,author_name,body,created_at").single();
    if (error) return fail("Could not post your comment.", 500);
    return respond({ comment: { id: data.id, author: data.author_name, body: data.body, createdAt: data.created_at } });
  }

  if (action === "list_member_photos") {
    const memberId = Number(body.memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Invalid member.");
    const { data, error } = await admin.from("member_gallery_submissions").select("id,member_id,caption,media_path,media_type,status,submitted_at").eq("member_id", memberId).eq("status", "approved").order("submitted_at", { ascending: false });
    if (error) return fail("Could not load this member's gallery.", 500);
    const rows = data ?? [];
    const photoIds = rows.map(row => row.id);
    const { data: interactionCounts, error: interactionError } = photoIds.length
      ? await admin.rpc("member_gallery_interaction_counts", { photo_ids: photoIds, actor_hash_input: "" })
      : { data: [], error: null };
    if (interactionError) return fail("Could not load gallery activity counts.", 500);
    const countsByPhoto = new Map<string, { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }>((interactionCounts ?? []).map((item: { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }): [string, { photo_id: string; likes: number; comments: number; shares: number; views: number; liked: boolean }] => [item.photo_id, item]));
    return respond({ photos: await Promise.all(rows.map(async row => {
      const counts = countsByPhoto.get(row.id);
      return { id: row.id, memberId: row.member_id, caption: row.caption, mediaPath: row.media_path, mediaType: row.media_type ?? "image", status: row.status, submittedAt: row.submitted_at, mediaUrl: await signed(row.media_path), likes: Number(counts?.likes ?? 0), commentCount: Number(counts?.comments ?? 0), shares: Number(counts?.shares ?? 0), views: Number(counts?.views ?? 0) };
    })) });
  }

  if (action === "submit_member_photo") {
    const memberId = Number(body.memberId), mediaPath = text(body.mediaPath, 300), caption = text(body.caption, 300), mediaType = text(body.mediaType, 64);
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || !mediaPath.startsWith(`member-gallery/${memberId}/`) || !(await getMember(memberId))) return fail("Invalid member photo submission.");
    if (!await verifyMemberSession(memberId, body.memberToken)) return fail("Sign in to your Sajra member profile before submitting media.", 401);
    const isVideo = ["video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/3gpp2", "video/x-m4v"].includes(mediaType);
    if (!["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/3gpp2", "video/x-m4v"].includes(mediaType)) return fail("Unsupported gallery media type.");
    if (caption && caption.split(/\s+/).filter(Boolean).length > 15) return fail("Photo captions can be up to 15 words.");
    if (!(await requireMedia(mediaPath, `member-gallery/${memberId}/`))) return fail("Uploaded photo could not be verified.");
    const { data, error } = await admin.from("member_gallery_submissions").insert({ member_id: memberId, caption: caption || null, media_path: mediaPath, media_type: isVideo ? "video" : "image" }).select().single();
    if (error) return fail("Could not send the photo for review.", 500);
    return respond({ submission: { id: data.id, memberId, caption: data.caption, mediaPath, mediaType: data.media_type, status: "pending", submittedAt: data.submitted_at } });
  }

  if (action === "list_pending_member_photos") {
    const actor = await staff("reviewMemberGallery"); if (actor instanceof Response) return actor;
    const { data, error } = await admin.from("member_gallery_submissions").select("id,member_id,caption,media_path,media_type,status,submitted_at").eq("status", "pending").order("submitted_at", { ascending: true });
    if (error) return fail("Could not load pending photos.", 500);
    return respond({ photos: await Promise.all((data ?? []).map(async (row) => ({ id: row.id, memberId: row.member_id, caption: row.caption, mediaPath: row.media_path, mediaType: row.media_type ?? "image", status: row.status, submittedAt: row.submitted_at, mediaUrl: await signed(row.media_path) }))) });
  }

  if (action === "count_pending_member_photos") {
    const actor = await staff("reviewMemberGallery"); if (actor instanceof Response) return actor;
    const { count, error } = await admin.from("member_gallery_submissions").select("id", { count: "exact", head: true }).eq("status", "pending");
    if (error) return fail("Could not count pending member photos.", 500);
    return respond({ count: count ?? 0 });
  }

  if (action === "review_member_photo") {
    const actor = await staff("reviewMemberGallery"); if (actor instanceof Response) return actor;
    const id = body.id, decision = body.decision;
    if (!uuid(id) || !["approved", "rejected"].includes(String(decision))) return fail("Invalid review decision.");
    const { data: submission, error: submissionError } = await admin.from("member_gallery_submissions").select("id,media_path,status").eq("id", id).maybeSingle();
    if (submissionError) return fail("Could not load the photo review.", 500);
    if (!submission || (decision === "approved" ? submission.status !== "pending" : !["pending", "rejected"].includes(submission.status))) return fail("This photo is no longer waiting for review.", 404);
    if (decision === "rejected") {
      if (submission.status === "pending") {
        const { data: hidden, error } = await admin.from("member_gallery_submissions").update({ status: "rejected", reviewed_by: actor.user.id, reviewed_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("id").maybeSingle();
        if (error || !hidden) return fail("Could not hide the rejected photo before cleanup.", 500);
      }
      if (submission.media_path) {
        const removalError = await removeStoredObject(bucket, submission.media_path);
        if (removalError) return fail("The photo is hidden from the gallery; permanent file cleanup is queued for retry.", 500);
      }
      const { error } = await admin.from("member_gallery_submissions").update({ media_path: null, reviewed_by: actor.user.id, reviewed_at: new Date().toISOString() }).eq("id", id).eq("status", "rejected");
      if (error) return fail("The photo file is deleted or hidden, but its review record still needs cleanup.", 500);
      await audit(actor, "member_gallery", String(id), "rejected");
      return respond({ ok: true });
    }
    const { error } = await admin.from("member_gallery_submissions").update({ status: "approved", reviewed_by: actor.user.id, reviewed_at: new Date().toISOString() }).eq("id", id).eq("status", "pending");
    if (error) return fail("Could not save the photo review.", 500);
    await audit(actor, "member_gallery", String(id), String(decision));
    return respond({ ok: true });
  }

  if (action === "delete_member_photo") {
    const staffActor = await staff("reviewMemberGallery");
    const ownerMemberId = Number(body.memberId);
    const ownerAuthorized = Number.isSafeInteger(ownerMemberId) && ownerMemberId > 0 && await verifyMemberSession(ownerMemberId, body.memberToken);
    if (staffActor instanceof Response && !ownerAuthorized) return staffActor;
    const id = body.id;
    if (!uuid(id)) return fail("Invalid member photo.");
    const { data: photo, error: photoError } = await admin.from("member_gallery_submissions").select("id,member_id,media_path,status").eq("id", id).maybeSingle();
    if (photoError) return fail("Could not load the member photo.", 500);
    // Idempotent success lets a persisted client retry queue clear after a lost response.
    if (!photo) return respond({ ok: true, deleted: true });
    if (!["approved", "rejected"].includes(photo.status)) return fail("This approved photo was not found.", 404);
    if (staffActor instanceof Response && photo.member_id !== ownerMemberId) return fail("You can only delete media from your own family gallery.", 403);
    const mediaPath = text(photo.media_path, 300);
    if (mediaPath && !mediaPath.startsWith(`member-gallery/${photo.member_id}/`)) return fail("The photo storage path is invalid.", 400);
    if (photo.status === "approved") {
      const { data: hidden, error } = await admin.from("member_gallery_submissions").update({ status: "rejected", ...(staffActor instanceof Response ? {} : { reviewed_by: staffActor.user.id }), reviewed_at: new Date().toISOString() }).eq("id", id).eq("status", "approved").select("id").maybeSingle();
      if (error || !hidden) return fail("Could not hide the photo before deleting it.", 500);
    }
    if (mediaPath) {
      const removalError = await removeStoredObject(bucket, mediaPath);
      if (removalError) return fail("The photo is hidden from the gallery; permanent file cleanup is queued for retry.", 500);
    }
    const { error: deleteError } = await admin.from("member_gallery_submissions").delete().eq("id", id).eq("status", "rejected");
    if (deleteError) return fail("The photo file was deleted, but its gallery record could not be removed.", 500);
    if (!(staffActor instanceof Response)) await audit(staffActor, "member_gallery", String(id), "permanently_deleted", { memberId: photo.member_id });
    return respond({ ok: true, deleted: true });
  }

  if (action === "create_competition") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const title = text(body.title, 120), description = text(body.description, 1000), prize = text(body.prize, 240);
    const startsAt = Date.parse(String(body.startsAt ?? "")), endsAt = Date.parse(String(body.endsAt ?? ""));
    const durationSeconds = Number(body.durationSeconds), questionTimeSeconds = Number(body.questionTimeSeconds ?? 30), questions = Array.isArray(body.questions) ? body.questions : [];
    if (!title || !prize || !Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt || !Number.isInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 2147483647 || !Number.isInteger(questionTimeSeconds) || questionTimeSeconds < 5 || questionTimeSeconds > 300 || questions.length < 3 || questions.length > 50) return fail("Check the competition details, timer settings, and add between 3 and 50 questions.");
    const cleanQuestions = questions.map((raw, index) => {
      const q = raw as Json, choices = Array.isArray(q.choices) ? q.choices.map((v) => text(v, 180)).filter(Boolean).slice(0, 6) : [];
      const correctIndex = Number(q.correctIndex);
      if (!text(q.prompt, 500) || choices.length < 2 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= choices.length) throw new Error(`Question ${index + 1} is incomplete.`);
      return { prompt: text(q.prompt, 500), choices, correct_index: correctIndex, position: index };
    });
    const status = body.status === "draft" ? "draft" : "open";
    const startNotificationSentAt = startsAt <= Date.now() + 5000 ? new Date().toISOString() : null;
    const { data, error } = await admin.from("quiz_competitions").insert({ title, description: description || null, prize, starts_at: new Date(startsAt).toISOString(), ends_at: new Date(endsAt).toISOString(), duration_seconds: durationSeconds, question_time_seconds: questionTimeSeconds, status, start_notification_sent_at: startNotificationSentAt, created_by: actor.user.id }).select().single();
    if (error) return fail("Could not create the quiz competition.", 500);
    const { error: questionError } = await admin.from("quiz_questions").insert(cleanQuestions.map((q) => ({ ...q, competition_id: data.id })));
    if (questionError) { await admin.from("quiz_competitions").delete().eq("id", data.id); return fail("Could not save the competition questions.", 500); }
    await audit(actor, "quiz", data.id, "published", { title, prize, questionCount: cleanQuestions.length });
    return respond({ competition: { id: data.id, title, description, prize, startsAt: data.starts_at, endsAt: data.ends_at, durationSeconds, questionTimeSeconds, status: data.status } });
  }

  if (action === "delete_competition") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.competitionId;
    if (!uuid(id)) return fail("Invalid competition.");
    const { error } = await admin.from("quiz_competitions").delete().eq("id", id);
    if (error) return fail("Could not delete the quiz competition.", 500);
    await audit(actor, "quiz", String(id), "deleted");
    return respond({ ok: true });
  }

  if (action === "list_competitions") {
    const actor = await staff().catch(() => null); const isStaff = actor && !(actor instanceof Response);
    const requestedMemberId = body.memberId == null || body.memberId === "" ? null : Number(body.memberId);
    const memberIdentity = requestedMemberId !== null && Number.isSafeInteger(requestedMemberId) && requestedMemberId > 0 && await verifyMemberSession(requestedMemberId, body.memberToken) ? requestedMemberId : null;
    const guestIdentity = memberIdentity === null ? await verifiedPhoneUser() : null;
    const participantKey = memberIdentity !== null ? `member:${memberIdentity}` : guestIdentity ? `guest:${guestIdentity.id}` : await guestParticipantKey(body.guestToken);
    let query = admin.from("quiz_competitions").select("id,title,description,prize,starts_at,ends_at,duration_seconds,question_time_seconds,status,winner_entry_id,winner_entries,prize_handover_status,prize_handover_note").order("created_at", { ascending: false });
    if (!isStaff) query = query.in("status", ["open", "closed", "completed"]);
    const { data, error } = await query;
    if (error) return fail("Could not load quiz competitions.", 500);
    const ownEntriesByCompetition = new Map<string, { id: string; member_id: number | null; member_name: string; participant_father_name: string | null; score: number | null; started_at: string | null; submitted_at: string | null }>();
    if (participantKey && data?.length) {
      const { data: ownEntries } = await admin.from("quiz_entries").select("id,competition_id,member_id,member_name,participant_father_name,score,started_at,submitted_at").eq("participant_key", participantKey).in("competition_id", data.map((row) => row.id));
      for (const entry of ownEntries ?? []) ownEntriesByCompetition.set(entry.competition_id, entry);
    }
    const competitions = await Promise.all((data ?? []).map(async (row) => {
      const { count } = await admin.from("quiz_entries").select("id", { count: "exact", head: true }).eq("competition_id", row.id);
      // The winner's public name and score power the visitor-facing winners list. Keep the
      // father's name and contact number staff-only because they are private contact details.
      const winner = row.winner_entry_id ? (await admin.from("quiz_entries").select("member_id,member_name,score").eq("id", row.winner_entry_id).maybeSingle()).data : null;
      const winnerPrivate = isStaff && row.winner_entry_id
        ? (await admin.from("quiz_entries").select("participant_father_name,participant_contact").eq("id", row.winner_entry_id).maybeSingle()).data
        : null;
      const ownEntry = ownEntriesByCompetition.get(row.id) ?? null;
      // Older member entries may have an empty member_name. Use the current public
      // Sajra profile name as a fallback so the public winners list still identifies them.
      const winnerMemberName = typeof winner?.member_name === "string" ? winner.member_name.trim() : "";
      const winnerProfile = !winnerMemberName && winner?.member_id ? await getMember(Number(winner.member_id)) : null;
      const publicWinnerName = winnerMemberName || (typeof winnerProfile?.name === "string" ? winnerProfile.name.trim() : "") || null;
      let isWinner = false;
      const winners = Array.isArray(row.winner_entries) ? (row.winner_entries as Array<Record<string, unknown>>).flatMap((placement) => {
        const entryId = typeof placement.entryId === "string" ? placement.entryId : "";
        const place = Number(placement.place);
        if (!entryId || ![1, 2, 3].includes(place)) return [];
        return [{ entryId, place, memberId: typeof placement.memberId === "number" ? placement.memberId : null, memberName: text(placement.memberName, 120) || "Participant", memberUniqueId: typeof placement.memberUniqueId === "string" ? placement.memberUniqueId : null, participantFatherName: typeof placement.participantFatherName === "string" ? placement.participantFatherName : null, participantType: placement.participantType === "guest" ? "guest" : "member", score: typeof placement.score === "number" ? placement.score : null, prizeLabel: text(placement.prizeLabel, 32) }];
      }) : [];
      if (row.winner_entry_id || winners.length) isWinner = Boolean(ownEntry && (ownEntry.id === row.winner_entry_id || winners.some((winner) => winner.entryId === ownEntry.id)));
      return { id: row.id, title: row.title, description: row.description, prize: row.prize, startsAt: row.starts_at, endsAt: row.ends_at, durationSeconds: row.duration_seconds, questionTimeSeconds: row.question_time_seconds ?? 30, status: row.status, winnerEntryId: row.winner_entry_id, winnerName: publicWinnerName, winnerFatherName: isStaff ? winnerPrivate?.participant_father_name ?? null : null, winnerScore: winner?.score ?? null, winners, winnerContact: isStaff ? winnerPrivate?.participant_contact ?? null : null, isWinner, myEntry: ownEntry ? { id: ownEntry.id, memberId: ownEntry.member_id, memberName: ownEntry.member_name, participantFatherName: ownEntry.participant_father_name, score: ownEntry.score, startedAt: ownEntry.started_at, submittedAt: ownEntry.submitted_at } : null, prizeHandoverStatus: row.prize_handover_status ?? "pending", prizeHandoverNote: isStaff ? row.prize_handover_note ?? null : null, entries: count ?? 0 };
    }));
    return respond({ competitions });
  }

  if (action === "enter_quiz") {
    const competitionId = body.competitionId;
    const requestedMemberId = body.memberId == null || body.memberId === "" ? null : Number(body.memberId);
    if (!uuid(competitionId) || (requestedMemberId !== null && (!Number.isSafeInteger(requestedMemberId) || requestedMemberId <= 0))) return fail("Choose a Sajra member or enter another participant's name.");
    const participantNameInput = text(body.participantName, 120);
    const participantFatherNameInput = text(body.participantFatherName, 120);
    const participantPhoneInput = text(body.participantPhone, 24);
    const [competition, member] = await Promise.all([
      admin.from("quiz_competitions").select("id,status,starts_at,ends_at").eq("id", competitionId).maybeSingle(),
      requestedMemberId === null ? Promise.resolve(null) : getMember(requestedMemberId)
    ]);
    if (!competition.data || competition.data.status !== "open" || Date.now() < Date.parse(competition.data.starts_at) || Date.now() > Date.parse(competition.data.ends_at)) return fail("This quiz is not open for entries.");
    if (requestedMemberId !== null && !member) return fail("Sajra member profile not found.");
    if (requestedMemberId === null && !participantFatherNameInput) return fail("Enter the guest participant's father name.");
    if (requestedMemberId === null && (!participantPhoneInput || !/^[+0-9().\-\s]{7,24}$/.test(participantPhoneInput))) return fail("Enter a valid guest contact number.");
    const memberVerified = requestedMemberId !== null && await verifyMemberSession(requestedMemberId, body.memberToken);
    const guestUser = requestedMemberId === null ? await verifiedPhoneUser() : null;
    const guestKey = requestedMemberId === null ? guestUser ? `guest:${guestUser.id}` : await guestParticipantKey(body.guestToken) : null;
    if (requestedMemberId !== null && !memberVerified) return fail("Sign in to your Sajra member profile before joining the quiz.", 401);
    if (requestedMemberId === null && !guestKey) return fail("Enable browser storage to join as a guest.", 401);
    const participantName = member?.name ?? participantNameInput;
    if (!participantName) return fail("Enter the participant's name.");
    const participantKey = member ? `member:${requestedMemberId}` : guestKey!;
    const participantContact = member?.contact ? text(member.contact, 120) : participantPhoneInput;
    const participantFatherName = member ? null : participantFatherNameInput;
    const { data, error } = await admin.from("quiz_entries").insert({ competition_id: competitionId, member_id: requestedMemberId, participant_user_id: guestUser?.id ?? null, participant_contact: participantContact, participant_father_name: participantFatherName, participant_key: participantKey, member_name: participantName }).select("id,member_id,member_name,participant_father_name,score,submitted_at,participant_contact").single();
    if (error?.code === "23505") {
      const { data: existing } = await admin.from("quiz_entries").select("id,member_id,participant_user_id,member_name,participant_father_name,score,submitted_at,participant_contact").eq("competition_id", competitionId).eq("participant_key", participantKey).maybeSingle();
      if (existing && !existing.submitted_at) {
        const { data: refreshed, error: refreshError } = await admin.from("quiz_entries").update({ member_name: participantName, participant_user_id: guestUser?.id ?? existing.participant_user_id ?? null, participant_father_name: participantFatherName, participant_contact: participantContact }).eq("id", existing.id).select("id,member_id,member_name,participant_father_name,score,submitted_at,participant_contact").single();
        if (refreshError || !refreshed) return fail("Could not update the guest contact number.", 500);
        return respond({ entry: { id: refreshed.id, memberId: refreshed.member_id, memberName: refreshed.member_name, participantFatherName: refreshed.participant_father_name, score: refreshed.score, submittedAt: refreshed.submitted_at, participantContact: refreshed.participant_contact } });
      }
      return fail("This participant has already submitted an attempt.", 409);
    }
    if (error) return fail("Could not register your entry.", 500);
    return respond({ entry: { id: data.id, memberId: data.member_id, memberName: data.member_name, participantFatherName: data.participant_father_name, score: data.score, submittedAt: data.submitted_at, participantContact: data.participant_contact } });
  }

  if (action === "start_quiz") {
    const competitionId = body.competitionId, entryId = body.entryId;
    if (!uuid(competitionId) || !uuid(entryId)) return fail("Invalid quiz entry.");
    const { data: competition } = await admin.from("quiz_competitions").select("status,starts_at,ends_at,duration_seconds,question_time_seconds").eq("id", competitionId).maybeSingle();
    if (!competition || competition.status !== "open") return fail("This competition is not open right now.");
    const { data: entry } = await admin.from("quiz_entries").select("id,member_id,participant_user_id,participant_key,started_at,submitted_at,presented_questions").eq("competition_id", competitionId).eq("id", entryId).maybeSingle();
    if (!entry || entry.submitted_at) return fail("No unused entry is available for this member.", 409);
    if (!(await ownsQuizEntry(entry, body.memberToken, body.guestToken))) return fail("Use the same phone account or browser/device that joined this quiz to continue.", 403);
    if (entry.started_at && Array.isArray(entry.presented_questions)) {
      if (Date.now() > Date.parse(entry.started_at) + competition.duration_seconds * 1000) return fail("The timer for this attempt has expired.", 409);
      const saved = entry.presented_questions as Array<{ id: string; prompt: string; choices: string[]; optionOrder: number[] }>;
      return respond({ entryId: entry.id, startedAt: entry.started_at, durationSeconds: competition.duration_seconds, questionTimeSeconds: competition.question_time_seconds ?? 30, questions: saved.map(({ optionOrder: _order, ...question }) => question) });
    }
    if (Date.now() < Date.parse(competition.starts_at) || Date.now() > Date.parse(competition.ends_at)) return fail("This competition is not open for new attempts right now.");
    const { data: questionRows, error } = await admin.from("quiz_questions").select("id,prompt,choices,position").eq("competition_id", competitionId).order("position");
    if (error || !questionRows?.length) return fail("Could not load the quiz questions.", 500);
    const questions = shuffle(questionRows.map((row) => {
      const optionOrder = shuffle((row.choices as string[]).map((_, index) => index));
      return { id: row.id, prompt: row.prompt, choices: optionOrder.map((index) => (row.choices as string[])[index]), optionOrder };
    }));
    const startedAt = new Date().toISOString();
    const { data: startedEntry, error: updateError } = await admin.from("quiz_entries").update({ started_at: startedAt, presented_questions: questions }).eq("id", entry.id).is("started_at", null).select("id").maybeSingle();
    if (updateError || !startedEntry) return fail("This member has already started their quiz attempt.", 409);
    return respond({ entryId: entry.id, startedAt, durationSeconds: competition.duration_seconds, questionTimeSeconds: competition.question_time_seconds ?? 30, questions: questions.map(({ optionOrder: _optionOrder, ...question }) => question) });
  }

  if (action === "submit_quiz") {
    const competitionId = body.competitionId, entryId = body.entryId;
    if (!uuid(competitionId) || !uuid(entryId) || !Array.isArray(body.answers)) return fail("Invalid quiz response.");
    const { data: entry } = await admin.from("quiz_entries").select("id,member_id,participant_user_id,participant_key,started_at,submitted_at,presented_questions").eq("id", entryId).eq("competition_id", competitionId).maybeSingle();
    const { data: competition } = await admin.from("quiz_competitions").select("status,duration_seconds").eq("id", competitionId).maybeSingle();
    if (!entry || !entry.started_at || entry.submitted_at || !competition || competition.status !== "open" || Date.now() > Date.parse(entry.started_at) + competition.duration_seconds * 1000) return fail("This quiz attempt is no longer available.", 409);
    if (!(await ownsQuizEntry(entry, body.memberToken, body.guestToken))) return fail("Use the same phone account or browser/device that joined this quiz to submit your answers.", 403);
    const presented = entry.presented_questions as Array<{ id: string; prompt: string; choices: string[]; optionOrder: number[] }>;
    const answers = body.answers as Array<{ questionId: string; choiceIndex: number }>;
    if (answers.length !== presented.length) return fail("Submit an answer for every question.");
    const validAnswers = new Map<string, number>();
    for (const answer of answers) {
      const question = presented.find((entry) => entry.id === answer.questionId);
      if (!question || !Number.isInteger(answer.choiceIndex) || answer.choiceIndex < 0 || answer.choiceIndex >= question.choices.length || validAnswers.has(answer.questionId)) return fail("Choose an answer for every question before submitting.");
      validAnswers.set(answer.questionId, answer.choiceIndex);
    }
    if (validAnswers.size !== presented.length || presented.some((question) => !validAnswers.has(question.id))) return fail("Answer every quiz question before submitting.");
    const { data: keys, error } = await admin.from("quiz_questions").select("id,prompt,choices,correct_index,position").eq("competition_id", competitionId).order("position");
    if (error) return fail("Could not verify the quiz answers.", 500);
    const correct = new Map((keys ?? []).map((q) => [q.id, q.correct_index]));
    let score = 0;
    const review = presented.map((question) => {
      const picked = validAnswers.get(question.id);
      const correctOriginalIndex = correct.get(question.id);
      const correctPresentedIndex = question.optionOrder.indexOf(Number(correctOriginalIndex));
      const selectedAnswer = picked === undefined ? "" : question.choices[picked] ?? "";
      const isCorrect = picked !== undefined && picked === correctPresentedIndex;
      if (isCorrect) score += 1;
      return { question: question.prompt, choices: question.choices, selectedAnswer, isCorrect };
    });
    const { data: updated, error: updateError } = await admin.from("quiz_entries").update({ answers: body.answers, score, submitted_at: new Date().toISOString() }).eq("id", entryId).is("submitted_at", null).select("id,member_id,member_name,score,submitted_at").maybeSingle();
    if (updateError || !updated) return fail("Could not save the quiz result.", 500);
    return respond({ entry: { id: updated.id, memberId: updated.member_id, memberName: updated.member_name, score: updated.score, submittedAt: updated.submitted_at }, review });
  }

  if (action === "set_competition_status") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.id, status = body.status;
    if (!uuid(id) || !["open", "paused", "closed", "completed", "cancelled"].includes(String(status))) return fail("Invalid competition status.");
    const { error } = await admin.from("quiz_competitions").update({ status }).eq("id", id);
    if (error) return fail("Could not update the competition.", 500);
    await audit(actor, "quiz", String(id), String(status));
    return respond({ ok: true });
  }

  if (action === "manage_competition") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.id, operation = text(body.action, 24);
    if (!uuid(id) || !["publish", "start_now", "pause", "resume", "end", "extend"].includes(operation)) return fail("Choose a valid competition action.");
    const { data: current, error: lookupError } = await admin.from("quiz_competitions").select("status,starts_at,ends_at,duration_seconds").eq("id", id).maybeSingle();
    if (lookupError || !current) return fail("Competition not found.", 404);
    const patch: Record<string, unknown> = {};
    if (operation === "publish") {
      if (current.status !== "draft") return fail("Only a saved draft can be published.", 409);
      patch.status = "open";
    } else if (operation === "start_now") {
      if (!["draft", "open", "paused"].includes(current.status)) return fail("This competition cannot be started now.", 409);
      patch.status = "open"; patch.starts_at = new Date().toISOString(); patch.start_notification_sent_at = new Date().toISOString();
    } else if (operation === "pause") {
      if (current.status !== "open") return fail("Only an open competition can be paused.", 409);
      patch.status = "paused";
    } else if (operation === "resume") {
      if (current.status !== "paused") return fail("Only a paused competition can be resumed.", 409);
      patch.status = "open";
    } else if (operation === "end") {
      if (!["open", "paused"].includes(current.status)) return fail("This competition is already stopped.", 409);
      patch.status = "closed"; patch.ends_at = new Date().toISOString();
    } else {
      const minutes = Number(body.minutes);
      if (current.status !== "open" || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return fail("Choose an open competition and an extension from 1 to 1440 minutes.");
      const extensionBase = Math.max(Date.now(), Date.parse(current.ends_at));
      const extendedEnd = extensionBase + minutes * 60_000;
      if (!Number.isFinite(extendedEnd) || extendedEnd > 8_640_000_000_000_000) return fail("The extended end time is out of range.");
      patch.ends_at = new Date(extendedEnd).toISOString();
    }
    const { error } = await admin.from("quiz_competitions").update(patch).eq("id", id);
    if (error) return fail("Could not update the competition.", 500);
    await audit(actor, "quiz", String(id), operation, operation === "extend" ? { minutes: Number(body.minutes) } : {});
    return respond({ ok: true });
  }

  if (action === "list_quiz_entries") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.competitionId; if (!uuid(id)) return fail("Invalid competition.");
    const { data, error } = await admin.from("quiz_entries").select("id,member_id,member_name,participant_father_name,score,started_at,submitted_at,participant_contact").eq("competition_id", id).order("score", { ascending: false, nullsFirst: false }).order("submitted_at", { ascending: true });
    if (error) return fail("Could not load quiz entries.", 500);
    const { data: competition } = await admin.from("quiz_competitions").select("winner_entry_id").eq("id", id).maybeSingle();
    return respond({ entries: (data ?? []).map((row) => ({ id: row.id, memberId: row.member_id, memberName: row.member_name, participantFatherName: row.participant_father_name, score: row.score, startedAt: row.started_at, submittedAt: row.submitted_at, participantContact: row.member_id === null ? row.participant_contact : row.id === competition?.winner_entry_id ? row.participant_contact : null })) });
  }

  if (action === "list_quiz_winner_records") {
    const { data, error } = await admin.from("quiz_winner_records").select("id,source_competition_id,quiz_title,prize,winner_name,winner_score,winners,answer_key,prize_handover_status,participants,created_at").order("created_at", { ascending: false });
    if (error) return fail("Could not load quiz winner history.", 500);
    const records = await Promise.all((data ?? []).map(async (row) => {
      const snapshots = Array.isArray(row.participants) ? row.participants as Array<Record<string, unknown>> : [];
      const storedWinners = Array.isArray(row.winners) ? row.winners as Array<Record<string, unknown>> : [];
      let answerKey = Array.isArray(row.answer_key) ? row.answer_key as Array<Record<string, unknown>> : [];
      if (!answerKey.length) {
        const { data: questions } = await admin.from("quiz_questions").select("prompt,choices,correct_index").eq("competition_id", row.source_competition_id).order("position");
        answerKey = (questions ?? []).map((question) => ({ question: question.prompt, choices: question.choices, correctAnswer: (question.choices as string[])[Number(question.correct_index)] ?? "" }));
      }
      let winnerSnapshot = snapshots.find((participant) => participant.isWinner === true);
      if (!winnerSnapshot) {
        const { data: competition } = await admin.from("quiz_competitions").select("winner_entry_id").eq("id", row.source_competition_id).maybeSingle();
        if (competition?.winner_entry_id) {
          const { data: entry } = await admin.from("quiz_entries").select("id,member_id,member_name,participant_father_name").eq("id", competition.winner_entry_id).maybeSingle();
          if (entry) {
            const profile = entry.member_id ? await getMember(Number(entry.member_id)) : null;
            winnerSnapshot = { id: entry.id, participantType: entry.member_id ? "member" : "guest", memberUniqueId: profile?.uniqueId ?? null, participantFatherName: entry.participant_father_name ?? null };
          }
        }
      }
      const winnerParticipantType = winnerSnapshot?.participantType === "member" || winnerSnapshot?.participantType === "guest" ? winnerSnapshot.participantType : undefined;
      const winners = storedWinners.flatMap((placement) => {
        const entryId = typeof placement.entryId === "string" ? placement.entryId : "";
        const place = Number(placement.place);
        if (!entryId || ![1, 2, 3].includes(place)) return [];
        return [{ entryId, place, memberId: typeof placement.memberId === "number" ? placement.memberId : null, memberName: text(placement.memberName, 120) || "Participant", memberUniqueId: typeof placement.memberUniqueId === "string" ? placement.memberUniqueId : null, participantFatherName: typeof placement.participantFatherName === "string" ? placement.participantFatherName : null, participantType: placement.participantType === "guest" ? "guest" : "member", score: typeof placement.score === "number" ? placement.score : null, prizeLabel: text(placement.prizeLabel, 32) }];
      });
      return {
        id: row.id, sourceCompetitionId: row.source_competition_id, title: row.quiz_title, prize: row.prize,
        winnerName: row.winner_name, winnerScore: row.winner_score, winners, prizeHandoverStatus: row.prize_handover_status,
        answerKey: answerKey.map((question) => ({ question: String(question.question ?? ""), choices: Array.isArray(question.choices) ? question.choices.map(String) : [], correctAnswer: String(question.correctAnswer ?? "") })),
        winnerParticipantType, winnerUniqueId: typeof winnerSnapshot?.memberUniqueId === "string" ? winnerSnapshot.memberUniqueId : null,
        winnerFatherName: typeof winnerSnapshot?.participantFatherName === "string" ? winnerSnapshot.participantFatherName : null,
        participants: snapshots.map((participant) => ({ id: String(participant.id ?? ""), memberName: String(participant.memberName ?? "Participant"), score: typeof participant.score === "number" ? participant.score : null, participantType: participant.participantType === "member" || participant.participantType === "guest" ? participant.participantType : undefined, memberUniqueId: typeof participant.memberUniqueId === "string" ? participant.memberUniqueId : null, participantFatherName: typeof participant.participantFatherName === "string" ? participant.participantFatherName : null })),
        createdAt: row.created_at,
      };
    }));
    return respond({ records });
  }

  if (action === "delete_quiz_winner_record") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const recordId = body.recordId; if (!uuid(recordId)) return fail("Invalid winner record.");
    const { error } = await admin.from("quiz_winner_records").delete().eq("id", recordId);
    if (error) return fail("Could not delete the winner record.", 500);
    await audit(actor, "quiz_winner_record", String(recordId), "permanently_deleted");
    return respond({ ok: true });
  }

  if (action === "choose_quiz_winner") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.competitionId; if (!uuid(id)) return fail("Invalid competition.");
    const { data: competition } = await admin.from("quiz_competitions").select("status,ends_at,winner_entry_id,title,prize").eq("id", id).maybeSingle();
    if (!competition || Date.now() < Date.parse(competition.ends_at)) return fail("Wait until the competition has ended before choosing a winner.");
    if (competition.winner_entry_id) return fail("A winner has already been selected for this competition.", 409);
    const { data: entries, error } = await admin.from("quiz_entries").select("id,member_id,member_name,participant_father_name,score,submitted_at,participant_contact").eq("competition_id", id).not("submitted_at", "is", null).order("score", { ascending: false, nullsFirst: false }).order("submitted_at", { ascending: true, nullsFirst: false });
    if (error || !entries?.length) return fail("There are no completed entries to select from.");
    if (entries.length < 3) return fail("At least three completed participants are required to award 1st, 2nd, and 3rd prizes.");
    const { data: participantRows, error: participantError } = await admin.from("quiz_entries").select("id,member_id,member_name,participant_father_name,score,submitted_at").eq("competition_id", id).order("score", { ascending: false, nullsFirst: false }).order("submitted_at", { ascending: true, nullsFirst: false });
    if (participantError) return fail("Could not save the participant scoreboard.", 500);
    const placeNames = ["1st Prize", "2nd Prize", "3rd Prize"];
    const podium = await Promise.all(entries.slice(0, 3).map(async (entry, index) => {
      const profile = entry.member_id ? await getMember(Number(entry.member_id)) : null;
      const savedName = typeof entry.member_name === "string" ? entry.member_name.trim() : "";
      return { entryId: entry.id, place: (index + 1) as 1 | 2 | 3, memberId: entry.member_id, memberName: savedName || (typeof profile?.name === "string" ? profile.name.trim() : "Participant"), memberUniqueId: profile?.uniqueId ?? null, participantFatherName: entry.participant_father_name ?? null, participantType: entry.member_id ? "member" : "guest", score: entry.score, prizeLabel: placeNames[index], submittedAt: entry.submitted_at, participantContact: entry.participant_contact };
    }));
    const winner = entries[0];
    const winnerName = podium[0].memberName;
    const participantSnapshots = await Promise.all((participantRows ?? []).map(async (entry) => {
      const profile = entry.member_id ? await getMember(Number(entry.member_id)) : null;
      const placement = podium.find((winnerPlacement) => winnerPlacement.entryId === entry.id);
      const savedName = typeof entry.member_name === "string" ? entry.member_name.trim() : "";
      return { id: entry.id, memberId: entry.member_id, memberName: savedName || (typeof profile?.name === "string" ? profile.name.trim() : "Participant"), score: entry.score, participantType: entry.member_id ? "member" : "guest", memberUniqueId: profile?.uniqueId ?? null, participantFatherName: entry.participant_father_name ?? null, ...(placement ? { isWinner: true, place: placement.place } : {}) };
    }));
    const { data: answerRows, error: answerError } = await admin.from("quiz_questions").select("prompt,choices,correct_index,position").eq("competition_id", id).order("position");
    if (answerError || !answerRows?.length) return fail("Could not load the quiz answer key.", 500);
    const answerKey = answerRows.map((question) => ({ question: question.prompt, choices: question.choices, correctAnswer: (question.choices as string[])[Number(question.correct_index)] ?? "" }));
    const { error: updateError } = await admin.from("quiz_competitions").update({ winner_entry_id: winner.id, winner_entries: podium, status: "completed", prize_handover_status: "pending", prize_handover_note: null, prize_handed_over_at: null }).eq("id", id);
    if (updateError) return fail("Could not save the top three winners.", 500);
    const { error: historyError } = await admin.from("quiz_winner_records").upsert({ source_competition_id: id, quiz_title: competition.title, prize: competition.prize, winner_name: winnerName, winner_score: winner.score, winners: podium, answer_key: answerKey, prize_handover_status: "pending", participants: participantSnapshots }, { onConflict: "source_competition_id" });
    if (historyError) {
      await admin.from("quiz_competitions").update({ winner_entry_id: null, winner_entries: [], status: competition.status }).eq("id", id).eq("winner_entry_id", winner.id);
      return fail("The winner was not finalized because the public winner history could not be saved.", 500);
    }
    await audit(actor, "quiz", String(id), "top_three_winners_selected", { winners: podium.map(({ entryId, place, score }) => ({ entryId, place, score })) });
    return respond({ winner: { id: winner.id, memberId: winner.member_id, memberName: podium[0].memberName, memberUniqueId: podium[0].memberUniqueId, participantFatherName: winner.participant_father_name, score: winner.score, submittedAt: winner.submitted_at, participantContact: winner.participant_contact }, winners: podium });
  }

  if (action === "set_quiz_prize_handover") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const competitionId = body.competitionId, status = text(body.status, 24), note = text(body.note, 1000);
    if (!uuid(competitionId) || !["pending", "contacted", "handed_over"].includes(status)) return fail("Choose a valid prize handover status.");
    const { data: competition, error: lookupError } = await admin.from("quiz_competitions").select("winner_entry_id").eq("id", competitionId).maybeSingle();
    if (lookupError || !competition) return fail("Competition not found.", 404);
    if (!competition.winner_entry_id) return fail("Select a winner before updating prize handover.", 409);
    const { error } = await admin.from("quiz_competitions").update({ prize_handover_status: status, prize_handover_note: note || null, prize_handed_over_at: status === "handed_over" ? new Date().toISOString() : null }).eq("id", competitionId);
    if (error) return fail("Could not save the prize handover status.", 500);
    const { error: historyError } = await admin.from("quiz_winner_records").update({ prize_handover_status: status }).eq("source_competition_id", competitionId);
    if (historyError) return fail("The quiz was updated, but its public winner history could not be updated.", 500);
    await audit(actor, "quiz", String(competitionId), "prize_handover_updated", { status, note: note || null });
    return respond({ ok: true });
  }

  if (action === "create_committee") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const title = text(body.title, 120), description = text(body.description, 1000), amount = Number(body.installmentAmount), startsOn = text(body.startsOn, 10);
    if (!title || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000 || !/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || startsOn < new Date().toISOString().slice(0, 10)) return fail("Check the committee name, installment, and future start date.");
    const { data, error } = await admin.from("savings_committees").insert({ title, description: description || null, installment_amount: amount, starts_on: startsOn, created_by: actor.user.id }).select().single();
    if (error) return fail("Could not create the committee.", 500);
    await audit(actor, "committee", data.id, "created", { title, installmentAmount: amount, startsOn });
    return respond({ committee: { id: data.id, title, description, installmentAmount: amount, startsOn, status: data.status, participants: [], cycle: [] } });
  }

  if (action === "join_committee") {
    const id = body.committeeId, participantType = body.participantType === "guest" ? "guest" : "member";
    if (!uuid(id)) return fail("Choose a valid committee.");
    const { data: committee } = await admin.from("savings_committees").select("status,title").eq("id", id).maybeSingle();
    if (!committee || committee.status !== "enrolling") return fail("This committee is not accepting participants.");

    if (participantType === "member") {
      const memberId = Number(body.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Choose your Sajra member profile.");
      if (!await verifyMemberSession(memberId, body.memberToken)) return fail("Log in to your Sajra member profile before requesting to join.", 401);
      const member = await getMember(memberId);
      if (!member) return fail("Could not find that Sajra member.", 404);
      const { error } = await admin.from("savings_committee_members").insert({ committee_id: id, member_id: memberId, member_name: member.name, participant_type: "member" });
      if (error) return fail(error.code === "23505" ? "This member has already joined." : "Could not join the committee.", error.code === "23505" ? 409 : 500);
      return respond({ ok: true });
    }

    const guestName = text(body.guestName, 120);
    const guestFatherName = text(body.guestFatherName, 120);
    const guestPhone = text(body.guestPhone, 24).replace(/[\s()-]/g, "");
    if (guestName.length < 2 || guestFatherName.length < 2) return fail("Enter the guest's name and father's name.");
    if (guestPhone && !/^\+[1-9][0-9]{7,14}$/.test(guestPhone)) return fail("Enter a valid phone number with country code, or leave it blank.");
    const { error } = await admin.from("savings_committee_members").insert({
      committee_id: id,
      participant_type: "guest",
      member_id: null,
      member_name: guestName,
      guest_name: guestName,
      guest_father_name: guestFatherName,
      guest_phone: guestPhone || null
    });
    if (error) return fail(error.code === "23505" ? "This phone number already has a request for this committee." : "Could not send the guest request.", error.code === "23505" ? 409 : 500);
    return respond({ ok: true });
  }

  if (action === "review_committee_member") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId, participantId = body.participantId, decision = body.decision;
    if (!uuid(id) || !uuid(participantId) || !["approved", "rejected"].includes(String(decision))) return fail("Invalid participant review.");
    const { error } = await admin.from("savings_committee_members").update({ status: decision }).eq("committee_id", id).eq("id", participantId).eq("status", "pending").is("draw_number", null);
    if (error) return fail("Could not update the participant.", 500);
    await audit(actor, "committee", String(id), `participant_${decision}`, { participantId });
    return respond({ ok: true });
  }

  if (action === "lock_committee") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId; if (!uuid(id)) return fail("Invalid committee.");
    const { data: draw, error } = await admin.rpc("lock_savings_committee", { p_committee_id: id });
    if (error || !Array.isArray(draw)) return fail(error?.message || "Could not lock the committee draw.", 409);
    await audit(actor, "committee", String(id), "random_order_locked", { participants: draw });
    return respond({ ok: true });
  }

  if (action === "set_committee_status") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId, status = body.status;
    if (!uuid(id) || !["active", "paused", "completed", "cancelled"].includes(String(status))) return fail("Invalid committee status.");
    if (status === "completed") {
      const { data: committee, error: lookupError } = await admin.from("savings_committees").select("status").eq("id", id).maybeSingle();
      if (lookupError || !committee) return fail("Could not find the committee.", 404);
      if (committee.status !== "active") return fail("Only an active committee can be completed.", 409);
      const [{ count: payoutCount }, { count: paidCount }] = await Promise.all([
        admin.from("savings_committee_payouts").select("id", { count: "exact", head: true }).eq("committee_id", id),
        admin.from("savings_committee_payouts").select("id", { count: "exact", head: true }).eq("committee_id", id).eq("status", "paid")
      ]);
      if (!payoutCount || payoutCount !== paidCount) return fail("Record every monthly payout as paid before completing this committee.", 409);
    }
    const { error } = await admin.from("savings_committees").update({ status }).eq("id", id);
    if (error) return fail("Could not update the committee.", 500);
    await audit(actor, "committee", String(id), String(status));
    return respond({ ok: true });
  }

  if (action === "delete_committee") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId;
    if (!uuid(id)) return fail("Invalid committee.");
    const { data: committee, error: lookupError } = await admin.from("savings_committees").select("id,title").eq("id", id).maybeSingle();
    if (lookupError) return fail("Could not find the committee.", 500);
    if (!committee) return fail("Committee not found.", 404);
    const { error } = await admin.from("savings_committees").delete().eq("id", id);
    if (error) return fail("Could not permanently delete the committee.", 500);
    await audit(actor, "committee", String(id), "deleted", { title: committee.title, cascadedRecords: ["participants", "contributions", "payouts"] });
    return respond({ ok: true });
  }

  if (action === "set_committee_payout_upi") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId, cycle = Number(body.cycleNumber), upiId = text(body.upiId, 120);
    if (!uuid(id) || !Number.isInteger(cycle) || cycle < 1 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}@[A-Za-z][A-Za-z0-9]{1,30}$/.test(upiId)) return fail("Enter a valid recipient UPI ID.");
    const { data: committee } = await admin.from("savings_committees").select("status").eq("id", id).maybeSingle();
    if (!committee || committee.status !== "active") return fail("UPI details can only be changed for an active committee.", 409);
    const { data: payout } = await admin.from("savings_committee_payouts").select("status").eq("committee_id", id).eq("cycle_number", cycle).maybeSingle();
    const { count: reports } = await admin.from("savings_committee_contributions").select("id", { count: "exact", head: true }).eq("committee_id", id).eq("cycle_number", cycle).neq("status", "pending");
    if (!payout || payout.status !== "pending" || (reports ?? 0) > 0) return fail("Recipient UPI details are locked after payments are reported or the payout is complete.", 409);
    const { error } = await admin.from("savings_committee_payouts").update({ recipient_upi_id: upiId }).eq("committee_id", id).eq("cycle_number", cycle).eq("status", "pending");
    if (error) return fail("Could not save the payout recipient's UPI ID.", 500);
    await audit(actor, "committee", String(id), "payout_upi_updated", { cycle });
    return respond({ ok: true });
  }

  if (action === "submit_committee_payment") {
    const id = body.committeeId, participantId = body.participantId, cycle = Number(body.cycleNumber), paymentReference = text(body.paymentReference, 50);
    if (!uuid(id) || !uuid(participantId) || !Number.isInteger(cycle) || cycle < 1 || !/^[A-Za-z0-9/-]{6,50}$/.test(paymentReference)) return fail("Enter the UTR or payment reference shown by your UPI app.");
    const { data: committee } = await admin.from("savings_committees").select("status").eq("id", id).maybeSingle();
    if (!committee || committee.status !== "active") return fail("This committee is not accepting payment reports.", 409);
    const [{ data: payout }, { data: contribution }] = await Promise.all([
      admin.from("savings_committee_payouts").select("recipient_upi_id,status").eq("committee_id", id).eq("cycle_number", cycle).maybeSingle(),
      admin.from("savings_committee_contributions").select("status").eq("committee_id", id).eq("participant_id", participantId).eq("cycle_number", cycle).maybeSingle()
    ]);
    if (!payout?.recipient_upi_id) return fail("The admin/editor has not added the payout recipient's UPI ID yet.", 409);
    if (!contribution || contribution.status === "received") return fail("This contribution is already recorded as received or is unavailable.", 409);
    const { error } = await admin.from("savings_committee_contributions").update({ status: "submitted", payment_reference: paymentReference, payment_submitted_at: new Date().toISOString() }).eq("committee_id", id).eq("participant_id", participantId).eq("cycle_number", cycle).neq("status", "received");
    if (error) return fail(error.code === "23505" ? "This payment reference has already been submitted for this committee." : "Could not submit the payment reference.", error.code === "23505" ? 409 : 500);
    return respond({ ok: true });
  }

  if (action === "mark_committee_contribution") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId, participantId = body.participantId, cycle = Number(body.cycleNumber), received = body.received === true;
    if (!uuid(id) || !uuid(participantId) || !Number.isInteger(cycle) || cycle < 1) return fail("Invalid contribution record.");
    const { error } = await admin.from("savings_committee_contributions").update({ status: received ? "received" : "pending", received_at: received ? new Date().toISOString() : null, confirmed_by: received ? actor.user.id : null }).eq("committee_id", id).eq("participant_id", participantId).eq("cycle_number", cycle);
    if (error) return fail("Could not update the contribution.", 500);
    await audit(actor, "committee", String(id), received ? "contribution_received" : "contribution_reopened", { participantId, cycle });
    return respond({ ok: true });
  }

  if (action === "mark_committee_payout") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = body.committeeId, cycle = Number(body.cycleNumber), paid = body.paid === true;
    if (!uuid(id) || !Number.isInteger(cycle) || cycle < 1) return fail("Invalid payout record.");
    if (paid) {
      const [{ count: expected }, { count: received }] = await Promise.all([
        admin.from("savings_committee_members").select("id", { count: "exact", head: true }).eq("committee_id", id).eq("status", "approved"),
        admin.from("savings_committee_contributions").select("id", { count: "exact", head: true }).eq("committee_id", id).eq("cycle_number", cycle).eq("status", "received")
      ]);
      if (!expected || received !== expected) return fail("Mark every participant's installment as received before confirming this payout.", 409);
    }
    const { error } = await admin.from("savings_committee_payouts").update({ status: paid ? "paid" : "pending", paid_at: paid ? new Date().toISOString() : null, confirmed_by: paid ? actor.user.id : null }).eq("committee_id", id).eq("cycle_number", cycle);
    if (error) return fail("Could not update the payout.", 500);
    await audit(actor, "committee", String(id), paid ? "payout_paid" : "payout_reopened", { cycle });
    return respond({ ok: true });
  }

  if (action === "list_committees") {
    const actor = await staff().catch(() => null); const isStaff = actor && !(actor instanceof Response);
    let query = admin.from("savings_committees").select("id,title,description,installment_amount,starts_on,status").order("created_at", { ascending: false });
    if (!isStaff) query = query.in("status", ["enrolling", "active", "paused", "completed"]);
    const { data, error } = await query;
    if (error) return fail("Could not load committees.", 500);
    const committees = await Promise.all((data ?? []).map(async (row) => {
      const { data: participants } = await admin.from("savings_committee_members").select("id,member_id,member_name,participant_type,guest_name,guest_father_name,guest_phone,status,draw_number").eq("committee_id", row.id).order("draw_number", { ascending: true, nullsFirst: true });
      const approvedParticipants = (participants ?? []).filter((p) => p.status === "approved");
      // Public visitors can see only approved participants and the published draw order.
      // Keep guest contact details and pending requests private.
      const safeParticipants = (participants ?? [])
        .filter((p) => isStaff || (row.status !== "enrolling" && p.status === "approved"))
        .map((p) => ({ participantId: p.id, memberId: p.member_id, memberName: p.member_name, participantType: p.participant_type, ...(isStaff ? { fatherName: p.guest_father_name, phone: p.guest_phone } : {}), status: p.status, drawNumber: p.draw_number }));
      let cycle: SavingsCommittee["cycle"] = [];
      if (row.status !== "enrolling") {
        const [{ data: contributions }, { data: payouts }] = await Promise.all([
          admin.from("savings_committee_contributions").select("participant_id,member_id,cycle_number,amount,status,payment_reference").eq("committee_id", row.id),
          admin.from("savings_committee_payouts").select("participant_id,member_id,member_name,cycle_number,amount,status,recipient_upi_id").eq("committee_id", row.id)
        ]);
        cycle = (payouts ?? []).map((p) => {
          const recipient = participants?.find((participant) => participant.id === p.participant_id);
          const cycleContributions = (contributions ?? []).filter((c) => c.cycle_number === p.cycle_number);
          return {
            cycleNumber: p.cycle_number,
            participantId: p.participant_id,
            participantType: recipient?.participant_type ?? "member",
            memberId: p.member_id,
            memberName: p.member_name,
            ...(isStaff ? { fatherName: recipient?.guest_father_name ?? null, phone: recipient?.guest_phone ?? null } : {}),
            upiId: p.recipient_upi_id,
            amount: Number(p.amount),
            paid: cycleContributions.length === approvedParticipants.length && cycleContributions.every((c) => c.status === "received"),
            payoutPaid: p.status === "paid",
            contributions: cycleContributions.map((c) => {
              const participant = participants?.find((item) => item.id === c.participant_id);
              return {
                participantId: c.participant_id,
                participantType: participant?.participant_type ?? "member",
                memberId: c.member_id,
                memberName: participant?.member_name ?? "Participant",
                amount: Number(c.amount),
                received: c.status === "received",
                paymentSubmitted: c.status === "submitted",
                ...(isStaff ? { paymentReference: c.payment_reference } : {})
              };
            })
          };
        });
      }
      return { id: row.id, title: row.title, description: row.description, installmentAmount: Number(row.installment_amount), startsOn: row.starts_on, status: row.status, participants: safeParticipants, cycle };
    }));
    return respond({ committees });
  }

  if (action === "list_business_ads") {
    let privileged = false;
    if (body.includeInactive === true && caller) {
      const { data: { user }, error: authError } = await caller.auth.getUser();
      if (!authError && user?.email) {
        const actor = await staff();
        if (actor instanceof Response) return actor;
        privileged = true;
      }
    }
    let query = admin.from("sajra_business_ads").select("id,business_name,video_url,media_path,media_type,cta_label,cta_url,placements,duration_seconds,starts_at,ends_at,is_active,created_at").order("created_at", { ascending: false }).limit(100);
    if (!privileged) query = query.eq("is_active", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString());
    const { data, error } = await query;
    if (error) return fail("Could not load business ads.", 500);
    const ads = await Promise.all((data ?? []).map(async (ad) => ({ id: ad.id, businessName: ad.business_name, videoUrl: ad.media_path ? await signed(ad.media_path, 3600) : ad.video_url, mediaPath: ad.media_path, mediaType: ad.media_type ?? "video", ctaLabel: ad.cta_label, ctaUrl: ad.cta_url, placements: ad.placements, durationSeconds: ad.duration_seconds, startsAt: ad.starts_at, endsAt: ad.ends_at, active: ad.is_active, createdAt: ad.created_at })));
    return respond({ ads });
  }

  if (action === "create_business_ad") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const businessName = text(body.businessName, 100), videoUrl = text(body.videoUrl, 2000), mediaPath = text(body.mediaPath, 300), mediaType = text(body.mediaType, 16), ctaLabel = text(body.ctaLabel, 40), ctaUrl = text(body.ctaUrl, 2000);
    let parsedVideo: URL | null = null, parsedCta: URL | null = null;
    try { if (videoUrl) parsedVideo = new URL(videoUrl); if (ctaUrl) parsedCta = new URL(ctaUrl); } catch { return fail("Enter valid HTTPS URLs."); }
    if (!businessName || (!parsedVideo && !mediaPath) || (parsedVideo && parsedVideo.protocol !== "https:") || (parsedCta && parsedCta.protocol !== "https:")) return fail("Add an image/video or a valid HTTPS video URL.");
    if (mediaPath && (!(mediaType === "image" || mediaType === "video") || !(await requireMedia(mediaPath, "business-ads/")))) return fail("Uploaded business media could not be verified.");
    const placements = Array.isArray(body.placements) ? [...new Set(body.placements.map((item) => text(item, 32)).filter((item) => item === "reels" || item === "app_fullscreen"))] : [];
    if (!placements.length) return fail("Choose at least one ad placement.");
    const durationSeconds = Number(body.durationSeconds), startsAt = new Date(String(body.startsAt ?? "")), endsAt = new Date(String(body.endsAt ?? ""));
    if (!Number.isInteger(durationSeconds) || durationSeconds < 6 || durationSeconds > 120 || !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) return fail("Choose a valid duration and ad schedule.");
    const { data, error } = await admin.from("sajra_business_ads").insert({ business_name: businessName, video_url: parsedVideo?.toString() ?? null, media_path: mediaPath || null, media_type: mediaPath ? mediaType : "video", cta_label: ctaLabel || null, cta_url: parsedCta?.toString() ?? null, placements, duration_seconds: durationSeconds, skip_after_seconds: 5, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), is_active: true, created_by: actor.user.id }).select("id").single();
    if (error) return fail("Could not publish this business ad.", 500);
    await audit(actor, "business_ad", data.id, "published", { placements, businessName });
    return respond({ id: data.id });
  }

  if (action === "update_business_ad") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = text(body.id, 64);
    if (!uuid(id)) return fail("Invalid business ad.");
    const businessName = text(body.businessName, 100), videoUrl = text(body.videoUrl, 2000), mediaPath = text(body.mediaPath, 300), mediaType = text(body.mediaType, 16), ctaLabel = text(body.ctaLabel, 40), ctaUrl = text(body.ctaUrl, 2000);
    let parsedVideo: URL | null = null, parsedCta: URL | null = null;
    try { if (videoUrl) parsedVideo = new URL(videoUrl); if (ctaUrl) parsedCta = new URL(ctaUrl); } catch { return fail("Enter valid HTTPS URLs."); }
    if (!businessName || (!parsedVideo && !mediaPath) || (parsedVideo && parsedVideo.protocol !== "https:") || (parsedCta && parsedCta.protocol !== "https:")) return fail("Add an image/video or a valid HTTPS video URL.");
    if (mediaPath && (!(mediaType === "image" || mediaType === "video") || !(await requireMedia(mediaPath, "business-ads/")))) return fail("Uploaded business media could not be verified.");
    const placements = Array.isArray(body.placements) ? [...new Set(body.placements.map((item) => text(item, 32)).filter((item) => item === "reels" || item === "app_fullscreen"))] : [];
    if (!placements.length) return fail("Choose at least one ad placement.");
    const durationSeconds = Number(body.durationSeconds), startsAt = new Date(String(body.startsAt ?? "")), endsAt = new Date(String(body.endsAt ?? ""));
    if (!Number.isInteger(durationSeconds) || durationSeconds < 6 || durationSeconds > 120 || !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) return fail("Choose a valid duration and ad schedule.");
    const { data: previous, error: previousError } = await admin.from("sajra_business_ads").select("media_path").eq("id", id).maybeSingle();
    if (previousError) return fail("Could not load this business ad.", 500);
    if (!previous) return fail("Business ad not found.", 404);
    const { data, error } = await admin.from("sajra_business_ads").update({ business_name: businessName, video_url: parsedVideo?.toString() ?? null, media_path: mediaPath || null, media_type: mediaPath ? mediaType : "video", cta_label: ctaLabel || null, cta_url: parsedCta?.toString() ?? null, placements, duration_seconds: durationSeconds, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() }).eq("id", id).select("id").maybeSingle();
    if (error) return fail("Could not update this business ad.", 500);
    if (!data) return fail("Business ad not found.", 404);
    if (previous.media_path && previous.media_path !== mediaPath) await removeStoredObject(bucket, previous.media_path);
    await audit(actor, "business_ad", id, "updated", { placements, businessName });
    return respond({ updated: true });
  }

  if (action === "set_business_ad_status") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = text(body.id, 64), active = body.active === true;
    if (!uuid(id)) return fail("Invalid business ad.");
    const { data, error } = await admin.from("sajra_business_ads").update({ is_active: active }).eq("id", id).select("id,is_active").maybeSingle();
    if (error) return fail("Could not update this business ad.", 500);
    if (!data) return fail("Business ad not found.", 404);
    await audit(actor, "business_ad", id, active ? "activated" : "paused");
    return respond({ updated: true });
  }

  if (action === "delete_business_ad") {
    const actor = await staff(); if (actor instanceof Response) return actor;
    const id = text(body.id, 64);
    if (!uuid(id)) return fail("Invalid business ad.");
    const { data: ad, error: lookupError } = await admin.from("sajra_business_ads").select("media_path").eq("id", id).maybeSingle();
    if (lookupError) return fail("Could not load this business ad.", 500);
    if (!ad) return fail("Business ad not found.", 404);
    if (ad.media_path) {
      const removalError = await removeStoredObject(bucket, ad.media_path);
      if (removalError) return fail("Could not remove the ad media file.", 500);
    }
    const { error } = await admin.from("sajra_business_ads").delete().eq("id", id);
    if (error) return fail("Could not delete this business ad.", 500);
    await audit(actor, "business_ad", id, "permanently_deleted");
    return respond({ deleted: true });
  }

  return fail("Unsupported family feature action.");
});
