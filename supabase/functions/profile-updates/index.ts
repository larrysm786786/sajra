import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function respond(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function fail(message: string, status = 400): Response { return respond({ error: message }, status); }

function hashToken(token: string): Promise<string> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)).then((hash) =>
    Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, max) || null;
}

function randomToken(bytes = 32): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...values)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function deriveSecret(secret: string, salt: string): Promise<string> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 210000 }, material, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function firebaseAccessToken(serviceAccount: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000), encoder = new TextEncoder();
  const header = base64url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64url(encoder.encode(JSON.stringify({ iss: serviceAccount.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const input = `${header}.${claims}`;
  const pem = serviceAccount.private_key.replace("-----BEGIN PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "").replace(/\s/g, "");
  const keyBytes = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(input));
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${input}.${base64url(new Uint8Array(signature))}` }) });
  if (!response.ok) throw new Error("Firebase authentication failed.");
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new Error("Firebase did not return an access token.");
  return result.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Method not allowed.", 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return fail("Function is not configured.", 500);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail("Invalid request."); }
  const action = String(body.action ?? "");
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  if (action === "member_resolution_alerts") {
    const memberId = Number(body.memberId);
    const token = typeof body.memberToken === "string" ? body.memberToken : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || token.length < 32 || token.length > 128) return fail("Your Sajra member session has expired. Sign in again.", 401);
    const sessionHash = await hashToken(token);
    const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
    const { data: legacySession } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
    if (Number((session ?? legacySession)?.member_id) !== memberId) return fail("Your Sajra member session has expired. Sign in again.", 401);
    const { data, error } = await admin.from("member_resolution_alerts").select("id,suggestion_id,title,message,created_at,read_at").eq("member_id", memberId).order("created_at", { ascending: false }).limit(100);
    if (error) return fail("Could not load your Alerts.", 500);
    if (body.markRead === true) {
      const ids = (data ?? []).filter((entry: { read_at: string | null }) => !entry.read_at).map((entry: { id: number }) => entry.id);
      if (ids.length) {
        const { error: readError } = await admin.from("member_resolution_alerts").update({ read_at: new Date().toISOString() }).eq("member_id", memberId).in("id", ids);
        if (readError) return fail("Could not update your Alerts.", 500);
      }
    }
    return respond({ alerts: (data ?? []).map((entry: { id: number; suggestion_id: number; title: string; message: string; created_at: string; read_at: string | null }) => ({ id: String(entry.id), suggestionId: Number(entry.suggestion_id), title: entry.title, message: entry.message, createdAt: entry.created_at, readAt: entry.read_at })) });
  }

  async function verifiedNotificationReader(): Promise<string | Response> {
    const memberId = Number(body.memberId);
    const memberToken = typeof body.memberToken === "string" ? body.memberToken : "";
    if (Number.isSafeInteger(memberId) && memberId > 0 && memberToken.length >= 32 && memberToken.length <= 128) {
      const sessionHash = await hashToken(memberToken);
      const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
      const { data: legacy } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
      if (Number((session ?? legacy)?.member_id) !== memberId) return fail("Your Sajra member session has expired. Sign in again.", 401);
      return `member:${memberId}`;
    }
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return fail("Sign in to sync your Alerts read status.", 401);
    return `user:${user.id}`;
  }

  if (action === "list_notification_reads" || action === "mark_notification_reads") {
    const readerKey = await verifiedNotificationReader();
    if (readerKey instanceof Response) return readerKey;
    if (action === "list_notification_reads") {
      const { data, error } = await admin.from("sajra_notification_reads").select("notification_key").eq("reader_key", readerKey).limit(1000);
      if (error) return fail("Could not load your saved Alerts status.", 500);
      return respond({ keys: (data ?? []).map((entry: { notification_key: string }) => entry.notification_key) });
    }
    const keys = Array.isArray(body.keys) ? [...new Set(body.keys.filter((key): key is string => typeof key === "string" && key.length > 0 && key.length <= 120))].slice(0, 500) : [];
    if (keys.length) {
      const rows = keys.map((notificationKey) => ({ reader_key: readerKey, notification_key: notificationKey, read_at: new Date().toISOString() }));
      const { error } = await admin.from("sajra_notification_reads").upsert(rows, { onConflict: "reader_key,notification_key" });
      if (error) return fail("Could not save your Alerts read status.", 500);
    }
    return respond({ saved: keys.length });
  }

  if (action === "notify_member_update_decision") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user?.email) return fail("Sign in to notify this family member.", 401);
    const { data: archive, error: archiveError } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    if (archiveError || !archive) return fail("Could not verify your profile review permission.", 500);
    const directoryUser = (archive.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === user.email?.trim().toLowerCase());
    const role = String(user.app_metadata?.role ?? directoryUser?.role ?? "admin").toLowerCase();
    const canReview = role !== "editor" && role !== "contributor" || directoryUser?.permissions?.reviewProfileUpdates === true || (role === "contributor" && directoryUser?.permissions?.reviewProfileUpdates === undefined);
    if (!canReview) return fail("Your account cannot review profile updates.", 403);
    const memberId = Number(body.memberId), requestId = Number(body.requestId), status = body.status;
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || !Number.isSafeInteger(requestId) || requestId <= 0 || (status !== "approved" && status !== "rejected")) return fail("Invalid profile update decision.");
    const { data: member, error: memberError } = await admin.rpc("sajra_member_by_id", { p_member_id: memberId });
    if (memberError || !member) return fail("Could not find the family member for this request.", 404);
    const approved = status === "approved";
    const title = approved ? "Profile update approved" : "Profile update reviewed";
    const message = approved ? "Your profile update was approved and the changes are now visible." : "The admin reviewed your profile update request but did not approve the changes.";
    const { error: alertError } = await admin.from("member_resolution_alerts").upsert({ member_id: memberId, suggestion_id: -requestId, title, message }, { onConflict: "suggestion_id" });
    if (alertError) return fail("Could not save the member's profile update alert.", 500);
    const { data: devices } = await admin.from("member_meeting_push_tokens").select("fcm_token").eq("member_id", memberId);
    let notificationSent = false;
    const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (devices?.length && serviceAccountJson) {
      try {
        const serviceAccount = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string; project_id: string };
        const accessToken = await firebaseAccessToken(serviceAccount);
        const results = await Promise.all(devices.map(async (device: { fcm_token: string }) => {
          const response = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ message: { token: device.fcm_token, notification: { title, body: message }, android: { priority: "HIGH", notification: { channel_id: "sajra_member_updates" } }, data: { kind: "profile_update_decision", requestId: String(requestId), status } } }) });
          if (response.status === 404 || response.status === 400) await admin.from("member_meeting_push_tokens").delete().eq("fcm_token", device.fcm_token);
          return response.ok;
        }));
        notificationSent = results.some(Boolean);
      } catch (error) { console.error("Could not send profile update decision push notification.", error); }
    }
    return respond({ saved: true, notificationSent });
  }

  if (action === "issue_member_access_batch") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return fail("Sign in to issue member access.", 401);
    const role = String(user.app_metadata?.role ?? "").toLowerCase(), email = user.email?.trim().toLowerCase();
    const { data: archive, error: archiveError } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    if (archiveError || !archive) return fail("Could not load the Sajra archive.", 500);
    const { data: members, error: membersError } = await admin.rpc("sajra_member_directory");
    if (membersError) return fail("Could not load the Sajra archive.", 500);
    const directoryUser = (archive.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === email);
    const directoryRole = String(directoryUser?.role ?? "").toLowerCase();
    const isEditor = role === "editor" || role === "contributor" || (!role && (directoryRole === "editor" || directoryRole === "contributor"));
    const canEdit = !isEditor || directoryUser?.permissions?.editMember === true || (directoryRole === "contributor" && directoryUser?.permissions?.editMember === undefined);
    if (!canEdit) return fail("Your account does not have permission to issue member access.", 403);
    const { data: existing, error: existingError } = await admin.from("member_profile_access").select("member_id");
    if (existingError) return fail("Could not check existing member access.", 500);
    const existingIds = new Set((existing ?? []).map((row) => Number(row.member_id)));
    const missing = (members ?? []).filter((member: { id?: number; uniqueId?: string }) => Number.isSafeInteger(member.id) && member.uniqueId && !existingIds.has(member.id));
    const codes = missing.map((member: { id: number; uniqueId: string; name: string }) => ({ memberId: member.id, uniqueId: member.uniqueId, name: member.name, setupCode: randomToken(18) }));
    if (codes.length) {
      const now = new Date().toISOString();
      const rows = await Promise.all(codes.map(async (entry) => ({ member_id: entry.memberId, password_salt: null, password_hash: null, setup_salt: null, setup_hash: await hashToken(entry.setupCode), setup_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), session_hash: null, session_expires_at: null, failed_attempts: 0, locked_until: null, updated_at: now })));
      const { error: insertError } = await admin.from("member_profile_access").upsert(rows);
      if (insertError) return fail("Could not create member setup codes.", 500);
      const { error: revokeError } = await admin.from("member_profile_sessions").delete().in("member_id", codes.map((entry: { memberId: number }) => entry.memberId));
      if (revokeError) return fail("Could not refresh member setup access.", 500);
    }
    return respond({ codes, alreadyIssued: existingIds.size });
  }

  if (action === "issue_member_access") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return fail("Sign in to issue member access.", 401);
    const role = String(user.app_metadata?.role ?? "").toLowerCase();
    const email = user.email?.trim().toLowerCase();
    const { data: archive, error: archiveError } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    if (archiveError || !archive) return fail("Could not load the Sajra archive.", 500);
    const directoryUser = (archive.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === email);
    const directoryRole = String(directoryUser?.role ?? "").toLowerCase();
    const isEditor = role === "editor" || role === "contributor" || (!role && (directoryRole === "editor" || directoryRole === "contributor"));
    const canEdit = !isEditor || directoryUser?.permissions?.editMember === true || (directoryRole === "contributor" && directoryUser?.permissions?.editMember === undefined);
    if (!canEdit) return fail("Your account does not have permission to issue member access.", 403);
    const memberId = Number(body.memberId);
    const { data: member, error: memberError } = await admin.rpc("sajra_member_by_id", { p_member_id: memberId });
    if (memberError) return fail("Could not load the Sajra member profile.", 500);
    if (!Number.isSafeInteger(memberId) || !member?.uniqueId) return fail("This member does not have a unique ID.", 404);
    const setupCode = randomToken(18);
    const setupHash = await hashToken(setupCode);
    const { error: saveError } = await admin.from("member_profile_access").upsert({
      member_id: memberId, password_salt: null, password_hash: null,
      setup_salt: null, setup_hash: setupHash, setup_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), session_hash: null,
      session_expires_at: null, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString()
    });
    if (saveError) return fail("Could not create a one-time member setup code.", 500);
    const { error: revokeError } = await admin.from("member_profile_sessions").delete().eq("member_id", memberId);
    if (revokeError) return fail("Could not refresh member setup access.", 500);
    return respond({ memberId, uniqueId: member.uniqueId, setupCode });
  }

  if (action === "member_login") {
    const uniqueId = typeof body.uniqueId === "string" ? body.uniqueId.trim().toUpperCase() : "";
    const credential = typeof body.credential === "string" ? body.credential : "";
    if (!/^S[0-9]{4,12}$/.test(uniqueId) || credential.length < 8 || credential.length > 128) return fail("Unique ID or password is incorrect.", 401);
    const { data: member, error: memberError } = await admin.rpc("sajra_member_by_unique_id", { p_unique_id: uniqueId });
    if (memberError) return fail("Could not verify member access.", 500);
    if (!member) return fail("Unique ID or password is incorrect.", 401);
    const { data: access, error: accessError } = await admin.from("member_profile_access").select("*").eq("member_id", member.id).maybeSingle();
    if (accessError || !access) return fail("Member access has not been issued yet. Please contact the admin/editor.", 403);
    if (access.locked_until && new Date(access.locked_until).getTime() > Date.now()) return fail("Too many attempts. Please try again later or contact the admin/editor.", 429);
    const isPassword = Boolean(access.password_hash && access.password_salt && safeEqual(await deriveSecret(credential, access.password_salt), access.password_hash));
    const setupIsCurrent = access.setup_expires_at && new Date(access.setup_expires_at).getTime() > Date.now();
    const isSetupCode = Boolean(access.setup_hash && setupIsCurrent && safeEqual(await hashToken(credential), access.setup_hash));
    if (!isPassword && !isSetupCode) {
      const failedAttempts = Number(access.failed_attempts ?? 0) + 1;
      await admin.from("member_profile_access").update({ failed_attempts: failedAttempts, locked_until: failedAttempts >= 6 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null, updated_at: new Date().toISOString() }).eq("member_id", member.id);
      return fail("Unique ID or password is incorrect.", 401);
    }
    const sessionToken = randomToken();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const { error: sessionError } = await admin.from("member_profile_access").update({
      failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString()
    }).eq("member_id", member.id);
    if (!sessionError) {
      const { error: saveSessionError } = await admin.from("member_profile_sessions").insert({ session_hash: await hashToken(sessionToken), member_id: member.id, expires_at: expiresAt });
      if (saveSessionError) return fail("Could not start your member session.", 500);
    }
    if (sessionError) return fail("Could not start your member session.", 500);
    // Login history is best-effort so an audit-table outage never blocks a valid member login.
    await admin.from("member_login_history").insert({ member_id: member.id, unique_id: member.uniqueId, member_name: member.name, logged_in_at: new Date().toISOString() });
    return respond({ sessionToken, setupRequired: isSetupCode, member: { id: member.id, uniqueId: member.uniqueId, name: member.name, nameUr: member.nameUr ?? "", fatherId: member.fatherId ?? null, photo: member.photo ?? "", bio: member.bio ?? "", contact: member.contact ?? "", email: member.email ?? "", profession: member.profession ?? "", publications: Array.isArray(member.publications) ? member.publications : [] } });
  }

  if (action === "list_member_login_history") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return fail("Sign in to view member login history.", 401);
    const role = String(user.app_metadata?.role ?? "").toLowerCase();
    if (role === "editor" || role === "contributor") return fail("Only an admin can view member login history.", 403);
    const { data, error: historyError } = await admin.from("member_login_history").select("id,member_id,unique_id,member_name,logged_in_at").order("logged_in_at", { ascending: false }).limit(1000);
    if (historyError) return fail("Could not load member login history.", 500);
    return respond({ entries: (data ?? []).map((entry) => ({ id: String(entry.id), memberId: Number(entry.member_id), uniqueId: entry.unique_id, memberName: entry.member_name, loggedInAt: entry.logged_in_at })) });
  }

  if (action === "clear_member_login_history") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user?.email) return fail("Sign in as an administrator to clear login history.", 401);
    const { data: archive, error: archiveError } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    if (archiveError || !archive) return fail("Could not verify administrator access.", 500);
    const email = user.email.trim().toLowerCase();
    const directoryUser = (archive.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === email);
    const role = String(user.app_metadata?.role ?? "").toLowerCase();
    const directoryRole = String(directoryUser?.role ?? "").toLowerCase();
    if (role === "editor" || role === "contributor" || (!role && (directoryRole === "editor" || directoryRole === "contributor"))) {
      return fail("Only an administrator can clear login history.", 403);
    }
    const { data, error: deleteError } = await admin.from("member_login_history").delete().gt("id", 0).select("id");
    if (deleteError) return fail("Could not clear member login history.", 500);
    return respond({ deletedCount: data?.length ?? 0 });
  }

  if (action === "member_set_password") {
    const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 10 || password.length > 128) return fail("Choose a password with at least 10 characters.");
    const sessionHash = await hashToken(sessionToken);
    const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
    const { data: legacyAccess } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
    const access = session ?? legacyAccess;
    if (!access) return fail("Your setup session expired. Sign in again with your setup code.", 401);
    const salt = randomToken(16);
    const { error } = await admin.from("member_profile_access").update({ password_salt: salt, password_hash: await deriveSecret(password, salt), setup_salt: null, setup_hash: null, setup_expires_at: null, updated_at: new Date().toISOString() }).eq("member_id", access.member_id);
    if (error) return fail("Could not save your password.", 500);
    return respond({ ok: true });
  }

  if (action === "member_submit_update") {
    const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken : "";
    const sessionHash = await hashToken(sessionToken);
    const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
    const { data: legacyAccess, error: accessError } = session ? { data: null, error: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
    const memberId = Number(session?.member_id ?? legacyAccess?.member_id);
    const { data: access, error: profileAccessError } = Number.isSafeInteger(memberId) ? await admin.from("member_profile_access").select("member_id,password_hash").eq("member_id", memberId).maybeSingle() : { data: null, error: null };
    if (accessError || profileAccessError || !access) return fail("Your member session expired. Sign in again.", 401);
    if (!access.password_hash) return fail("Create your personal password before submitting profile changes.", 403);
    const photo = cleanText(body.photo, 1_500_000);
    if (photo && !(photo.startsWith("data:image/") || /^https:\/\//i.test(photo))) return fail("The profile photo must be an image.");
    const fatherId = body.fatherId == null || body.fatherId === "" ? null : Number(body.fatherId);
    if (fatherId !== null && (!Number.isSafeInteger(fatherId) || fatherId <= 0 || fatherId === access.member_id)) return fail("Choose a valid father from the family tree.");
    if (fatherId !== null) {
      const { data: directory } = await admin.rpc("sajra_member_directory");
      const father = (directory ?? []).find((member: { id?: number; gender?: string }) => member.id === fatherId);
      if (!father || father.gender !== "male") return fail("Choose a valid father from the family tree.");
    }
    const email = cleanText(body.email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email address.");
    const publications = Array.isArray(body.publications) ? body.publications.slice(0, 12).map((entry) => {
      const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      return {
        title: cleanText(item.title, 180) ?? "",
        publisher: cleanText(item.publisher, 120),
        year: cleanText(item.year, 12),
        url: cleanText(item.url, 500),
        coverUrl: cleanText(item.coverUrl, 1_500_000),
        fileUrl: cleanText(item.fileUrl, 1_500_000),
        fileName: cleanText(item.fileName, 255)
      };
    }).filter((item) => item.title) : [];
    const payload = {
      name: cleanText(body.name, 160), nameUr: cleanText(body.nameUr, 160), fatherId: fatherId == null ? "" : String(fatherId),
      email, photo, bio: cleanText(body.bio, 5000), contact: cleanText(body.contact, 200),
      profession: cleanText(body.profession, 100), publications
    };
    if (!payload.name) return fail("Enter your name.");
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const tokenHash = await hashToken(token);
    const { error: linkError } = await admin.from("profile_update_links").insert({ token_hash: tokenHash, member_id: access.member_id, created_by: null, expires_at: new Date(Date.now() + 60 * 1000).toISOString() });
    if (linkError) return fail("Could not submit the profile for review.", 500);
    const { data, error } = await admin.rpc("append_public_sajra_action", { p_action: "profile_update", p_payload: { memberId: access.member_id, ...payload }, p_token_hash: tokenHash });
    if (error) {
      await admin.from("profile_update_links").delete().eq("token_hash", tokenHash);
      return fail("Could not submit the profile for review.", 500);
    }
    return respond({ request: data });
  }

  if (action === "create_link") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) return fail("Sign in with an account allowed to edit member profiles.", 401);
    const role = user.app_metadata?.role;
    if (role === "editor" || role === "contributor") {
      const directory = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
      const { data: archive, error: archiveError } = await directory.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
      const granted = !archiveError && archive?.users?.some((entry: { email?: string; permissions?: { editMember?: boolean } }) =>
        entry.email?.trim().toLowerCase() === user.email?.trim().toLowerCase() &&
        (entry.permissions?.editMember === true || (role === "contributor" && entry.permissions?.editMember === undefined))
      );
      if (!granted) return fail("This account is not allowed to edit existing member profiles.", 403);
    }
    const memberId = Number(body.memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Invalid member.");

    const { data: member, error: readError } = await admin.rpc("sajra_member_by_id", { p_member_id: memberId });
    if (readError) return fail("Could not load the Sajra archive.", 500);
    const exists = Boolean(member);
    if (!exists) return fail("Member not found.", 404);

    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const tokenHash = await hashToken(token);
    const now = new Date().toISOString();
    const { error: revokeError } = await admin.from("profile_update_links").update({ revoked_at: now }).eq("member_id", memberId).is("revoked_at", null).is("used_at", null);
    if (revokeError) return fail("Could not replace the previous profile link.", 500);
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const { error: insertError } = await admin.from("profile_update_links").insert({ token_hash: tokenHash, member_id: memberId, created_by: user.id, expires_at: expiresAt });
    if (insertError) return fail("Could not create a secure profile link.", 500);
    return respond({ token, expiresAt });
  }

  if (action === "validate_link") {
    const memberId = Number(body.memberId);
    const token = typeof body.token === "string" ? body.token : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || token.length < 32 || token.length > 128) return respond({ valid: false });
    const tokenHash = await hashToken(token);
    const { data, error } = await admin.from("profile_update_links").select("member_id,expires_at,used_at,revoked_at").eq("token_hash", tokenHash).maybeSingle();
    const valid = !error && data?.member_id === memberId && !data.used_at && !data.revoked_at && new Date(data.expires_at).getTime() > Date.now();
    return respond({ valid });
  }

  if (action === "resolve_suggestion") {
    const authorization = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false } });
    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user?.email) return fail("Sign in as an admin to resolve suggestions.", 401);
    const { data: archive, error: archiveError } = await admin.from("sajra_state").select("users:state->users").eq("id", "main").maybeSingle();
    if (archiveError || !archive) return fail("Could not load the Sajra archive.", 500);
    const directoryUser = (archive.users ?? []).find((entry: { email?: string }) => entry.email?.trim().toLowerCase() === user.email?.trim().toLowerCase());
    const role = String(user.app_metadata?.role ?? directoryUser?.role ?? "admin").toLowerCase();
    if (role === "editor" || role === "contributor") return fail("Only an admin can resolve suggestions.", 403);
    const suggestionId = Number(body.suggestionId);
    if (!Number.isSafeInteger(suggestionId) || suggestionId <= 0) return fail("Invalid suggestion.");
    const { data: suggestion, error: resolveError } = await admin.rpc("resolve_sajra_suggestion", { p_suggestion_id: suggestionId });
    if (resolveError || !suggestion) return fail("Could not mark this suggestion resolved.", 500);

    const { data: author } = await admin.from("member_suggestion_submitters").select("member_id").eq("suggestion_id", suggestionId).maybeSingle();
    if (!author?.member_id) return respond({ suggestion, notificationSent: false });
    const { error: alertError } = await admin.from("member_resolution_alerts").upsert({
      member_id: author.member_id,
      suggestion_id: suggestionId,
      title: "Suggestion resolved",
      message: "Your suggestion has been marked resolved by the family admin."
    }, { onConflict: "suggestion_id", ignoreDuplicates: true });
    if (alertError) console.error("Could not save the member's in-app suggestion resolution alert.", alertError);
    const { data: devices, error: deviceError } = await admin.from("member_meeting_push_tokens").select("fcm_token").eq("member_id", author.member_id);
    if (deviceError || !devices?.length) return respond({ suggestion, notificationSent: false });
    const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!serviceAccountJson) return respond({ suggestion, notificationSent: false });
    try {
      const serviceAccount = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string; project_id: string };
      const accessToken = await firebaseAccessToken(serviceAccount);
      const title = "Suggestion resolved";
      const messageBody = "Your suggestion has been marked resolved by the family admin.";
      const results = await Promise.all(devices.map(async (device: { fcm_token: string }) => {
        const response = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: { token: device.fcm_token, notification: { title, body: messageBody }, android: { priority: "HIGH", notification: { channel_id: "sajra_member_updates" } }, data: { kind: "suggestion_resolved", suggestionId: String(suggestionId) } } })
        });
        if (response.status === 404 || response.status === 400) await admin.from("member_meeting_push_tokens").delete().eq("fcm_token", device.fcm_token);
        return response.ok;
      }));
      return respond({ suggestion, notificationSent: results.some(Boolean) });
    } catch (error) {
      console.error("Could not send suggestion resolution push notification.", error);
      return respond({ suggestion, notificationSent: false });
    }
  }

  if (action === "submit_update") {
    const memberId = Number(body.memberId);
    const token = typeof body.token === "string" ? body.token : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || token.length < 32 || token.length > 128) return fail("This profile link is invalid or expired.", 403);
    const photo = cleanText(body.photo, 1_500_000);
    if (photo && !(photo.startsWith("data:image/") || /^https:\/\//i.test(photo))) return fail("The profile photo must be an image.");
    const publications = Array.isArray(body.publications) ? body.publications.slice(0, 12).map((entry) => {
      const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      return {
        title: cleanText(item.title, 180) ?? "",
        publisher: cleanText(item.publisher, 120),
        year: cleanText(item.year, 12),
        url: cleanText(item.url, 500),
        coverUrl: cleanText(item.coverUrl, 1_500_000),
        fileUrl: cleanText(item.fileUrl, 1_500_000)
      };
    }).filter((item) => item.title) : [];
    const payload = {
      photo,
      bio: cleanText(body.bio, 5000),
      contact: cleanText(body.contact, 200),
      profession: cleanText(body.profession, 100),
      publications
    };
    const tokenHash = await hashToken(token);
    const { data, error } = await admin.rpc("append_public_sajra_action", {
      p_action: "profile_update", p_payload: { memberId, ...payload }, p_token_hash: tokenHash
    });
    if (error) return fail(error.message.includes("invalid") || error.message.includes("used") ? "This profile link is invalid, expired, or already used." : "Could not send the profile for review.", 403);
    return respond({ request: data });
  }

  if (["suggestion", "feedback", "dua", "guestbook"].includes(action)) {
    const message = cleanText(body.message, action === "feedback" ? 1200 : 2000);
    if (!message) return fail("Please enter a message.");
    const payload: Record<string, unknown> = { message };
    if (action === "suggestion") {
      const memberId = body.memberId == null ? null : Number(body.memberId);
      if (memberId !== null && (!Number.isSafeInteger(memberId) || memberId <= 0)) return fail("Invalid member.");
      payload.memberId = memberId;
      payload.submitterName = cleanText(body.submitterName, 100);
      const submitterMemberId = body.submitterMemberId == null ? null : Number(body.submitterMemberId);
      const submitterMemberToken = typeof body.submitterMemberToken === "string" ? body.submitterMemberToken : "";
      if (submitterMemberId !== null) {
        if (!Number.isSafeInteger(submitterMemberId) || submitterMemberId <= 0 || submitterMemberToken.length < 32 || submitterMemberToken.length > 128) return fail("Your Sajra member session has expired. Sign in again to submit this suggestion.", 401);
        const sessionHash = await hashToken(submitterMemberToken);
        const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
        const { data: legacySession } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
        if (Number((session ?? legacySession)?.member_id) !== submitterMemberId) return fail("Your Sajra member session has expired. Sign in again to submit this suggestion.", 401);
        payload.submitterMemberId = submitterMemberId;
      }
    }
    if (action === "dua") payload.requesterName = cleanText(body.requesterName, 100);
    if (action === "guestbook") {
      const memberId = Number(body.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Invalid member.");
      payload.memberId = memberId;
      payload.authorName = cleanText(body.authorName, 100);
    }
    if (action === "feedback") payload.submitterName = "Anis Ai visitor feedback";
    const { data, error } = await admin.rpc("append_public_sajra_action", { p_action: action, p_payload: payload, p_token_hash: null });
    if (error) return fail("Could not save your message.", 500);
    if (action === "suggestion" && payload.submitterMemberId && data?.id) {
      const { error: authorError } = await admin.from("member_suggestion_submitters").upsert({ suggestion_id: data.id, member_id: payload.submitterMemberId }, { onConflict: "suggestion_id" });
      if (authorError) console.error("Could not store the verified member who submitted this suggestion.", authorError);
    }
    return respond({ item: data });
  }

  if (action === "donation") {
    const donorMemberId = body.donorMemberId == null ? null : Number(body.donorMemberId);
    const donorName = typeof body.donorName === "string" ? body.donorName.trim().slice(0, 100) : "";
    const donorContact = typeof body.donorContact === "string" ? body.donorContact.trim().slice(0, 100) : "";
    const memberToken = typeof body.memberToken === "string" ? body.memberToken : "";
    if (donorMemberId !== null) {
      if (!Number.isSafeInteger(donorMemberId) || donorMemberId <= 0 || memberToken.length < 32 || memberToken.length > 128) return fail("Your Sajra member session has expired. Sign in again.", 401);
      const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", await hashToken(memberToken)).gt("expires_at", new Date().toISOString()).maybeSingle();
      const { data: legacySession } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", await hashToken(memberToken)).gt("session_expires_at", new Date().toISOString()).maybeSingle();
      if (Number((session ?? legacySession)?.member_id) !== donorMemberId) return fail("Your Sajra member session has expired. Sign in again.", 401);
    }
    const cause = typeof body.cause === "string" ? body.cause : "";
    if (!["sickMember", "masjid", "madarsa", "iftari", "sehri"].includes(cause)) return fail("Please pick a cause.");
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return fail("Please enter a valid amount.");
    const { data, error } = await admin.rpc("submit_sajra_donation", {
      p_payload: { donorMemberId, donorName: donorName || "Visitor", donorContact, anonymous: body.anonymous === true || !donorName, cause, amount }
    });
    if (error) {
      const message = error.message.includes("not currently open") ? "This cause isn't open for donations right now."
        : error.message.includes("reached its target") ? "This cause has reached its fundraising target and is closed."
        : error.message.includes("remaining target") ? "Please lower the amount to fit the remaining target."
        : "Could not save your donation.";
      return fail(message, 400);
    }
    return respond({ item: data });
  }

  if (action === "my_donations") {
    const memberId = Number(body.memberId);
    const memberToken = typeof body.memberToken === "string" ? body.memberToken : "";
    if (!Number.isSafeInteger(memberId) || memberId <= 0 || memberToken.length < 32 || memberToken.length > 128) return fail("Your Sajra member session has expired. Sign in again.", 401);
    const sessionHash = await hashToken(memberToken);
    const { data: session } = await admin.from("member_profile_sessions").select("member_id").eq("session_hash", sessionHash).gt("expires_at", new Date().toISOString()).maybeSingle();
    const { data: legacySession } = session ? { data: null } : await admin.from("member_profile_access").select("member_id").eq("session_hash", sessionHash).gt("session_expires_at", new Date().toISOString()).maybeSingle();
    if (Number((session ?? legacySession)?.member_id) !== memberId) return fail("Your Sajra member session has expired. Sign in again.", 401);
    const [{ data: archive, error: archiveError }, { data: privateRows, error: privateError }] = await Promise.all([
      admin.from("sajra_state").select("state").eq("id", "main").maybeSingle(),
      admin.from("sajra_donation_private_details").select("donation_id").eq("member_id", memberId)
    ]);
    if (archiveError || privateError) return fail("Could not load your donation history.", 500);
    const privateIds = new Set((privateRows ?? []).map((row: { donation_id: number }) => Number(row.donation_id)));
    const items = (Array.isArray(archive?.state?.donationEntries) ? archive.state.donationEntries : []).filter((entry: { donorMemberId?: number; id?: number }) => Number(entry.donorMemberId) === memberId || privateIds.has(Number(entry.id)));
    return respond({ items });
  }

  return fail("Unsupported action.");
});
