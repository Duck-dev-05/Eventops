import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function response(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
}

function result(status: string, emailSent: boolean, email: string) {
  return new Response(JSON.stringify({ ok: true, status, emailSent, email }), { status: 200, headers: corsHeaders });
}

function emailText(value: string): string {
  // These values are used in HTML email template text nodes, not authorization.
  return value.replace(/[&<>\u0000-\u001f\u007f]/g, " ").slice(0, 160).trim();
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response(405, "Use POST to send an invitation.");

  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return response(401, "Sign in before sending an invitation.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const downloadUrl = Deno.env.get("EVENTOPS_DOWNLOAD_URL");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Supabase server environment is incomplete.");
    return response(503, "Team invitations are not configured on the server.");
  }
  let installerUrl: URL;
  try {
    installerUrl = new URL(downloadUrl ?? "");
  } catch {
    return response(503, "Team invitations need a public HTTPS download URL for the signed EventOps installer.");
  }
  if (installerUrl.protocol !== "https:" || installerUrl.username || installerUrl.password) {
    return response(503, "The configured installer download must be a public HTTPS URL without embedded credentials.");
  }
  const safeDownloadUrl = installerUrl.toString().replace(/[\"'<>]/g, (character) => encodeURIComponent(character));

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user) return response(401, "Your sign-in has expired. Sign in again and retry.");

  let payload: { eventId?: unknown; email?: unknown; name?: unknown };
  try {
    payload = await request.json();
  } catch {
    return response(400, "The invitation request is invalid.");
  }
  const eventId = typeof payload.eventId === "string" ? payload.eventId.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!eventId || eventId.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return response(400, "Enter a valid email address and select an event.");
  }
  if (user.email?.toLowerCase() === email) return response(400, "You cannot invite your own account.");

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const [{ data: membership, error: membershipError }, { data: event, error: eventError }] = await Promise.all([
    admin.from("event_members").select("role").eq("event_id", eventId).eq("user_id", user.id).maybeSingle(),
    admin.from("events").select("name").eq("id", eventId).maybeSingle(),
  ]);
  if (membershipError || eventError) {
    console.error("Could not check invitation permissions.", membershipError ?? eventError);
    return response(500, "Could not verify your permission to invite someone.");
  }
  if (!event || !membership || !["owner", "admin"].includes(membership.role)) {
    return response(403, "Only an event owner or admin can invite people to this event.");
  }

  const { data: pendingInvitation, error: pendingError } = await admin
    .from("team_invitations")
    .select("id,auth_invite_id")
    .eq("event_id", eventId)
    .eq("email", email)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (pendingError) {
    console.error("Could not check for an existing invitation.", pendingError);
    return response(500, "Could not check the invitation status. Try again.");
  }

  if (pendingInvitation) {
    const { data: existingAccount, error: existingAccountError } = await admin.rpc("accept_team_invitation_for_existing_user", {
      target_invitation: pendingInvitation.id,
    });
    if (existingAccountError) {
      console.error("Could not check for an existing account.", existingAccountError);
      return response(503, "Could not check or add the existing account. Retry shortly.");
    }
    if (existingAccount === "accepted") return result("existing-account-added", false, email);
    if (existingAccount === "unconfirmed" && !pendingInvitation.auth_invite_id) {
      return response(409, "This email already has an unconfirmed EventOps account. Ask them to confirm that account's email before adding them to this event.");
    }
    if (pendingInvitation.auth_invite_id) {
      const { error } = await admin.rpc("bind_team_invitation_user", {
        target_invitation: pendingInvitation.id,
        target_user: pendingInvitation.auth_invite_id,
      });
      if (error) {
        console.error("Could not finish binding an existing invite.", error);
        return response(503, "The invitation was previously sent, but event access is still being finalized. Retry shortly.");
      }
      return result("invitation-pending-email-not-resent", false, email);
    }
    const { data: boundUserId, error } = await admin.rpc("bind_pending_team_invitation", {
      target_invitation: pendingInvitation.id,
    });
    if (error) {
      console.error("Could not recover the pending Auth invite identity.", error);
      return response(503, "The invitation is still being processed. Try again shortly.");
    }
    if (boundUserId) {
      const { error: bindError } = await admin.rpc("bind_team_invitation_user", {
        target_invitation: pendingInvitation.id,
        target_user: boundUserId,
      });
      if (bindError) {
        console.error("Could not finish binding a recovered invite.", bindError);
        return response(503, "The invitation was previously sent, but event access is still being finalized. Retry shortly.");
      }
      return result("invitation-pending-email-not-resent", false, email);
    }
    return response(503, "An invitation is still being processed. Please wait a few minutes and try again; contact your administrator if this continues.");
  }

  const { data: invitationId, error: insertError } = await admin.rpc("prepare_team_invitation", {
    target_event: eventId,
    target_email: email,
    target_inviter: user.id,
  });
  if (insertError || !invitationId) {
    if (insertError?.code === "23505") {
      return response(409, "An invitation is already pending for this email. Refresh the team list and retry.");
    }
    console.error("Could not prepare team invitation.", insertError);
    return response(insertError?.code === "P0001" ? 403 : 500, insertError?.message ?? "Could not prepare the invitation. Try again.");
  }

  const { data: existingAccount, error: existingAccountError } = await admin.rpc("accept_team_invitation_for_existing_user", {
    target_invitation: invitationId,
  });
  if (existingAccountError) {
    console.error("Could not check for an existing account.", existingAccountError);
    const { error: cleanupError } = await admin.rpc("remove_unbound_team_invitation", { target_invitation: invitationId });
    if (cleanupError) console.error("Could not clean up the invitation record.", cleanupError);
    return response(503, "Could not check or add the existing account. Retry shortly.");
  }
  if (existingAccount === "accepted") return result("existing-account-added", false, email);
  if (existingAccount === "unconfirmed") {
    const { error: cleanupError } = await admin.rpc("remove_unbound_team_invitation", { target_invitation: invitationId });
    if (cleanupError) console.error("Could not clean up the unconfirmed account invitation.", cleanupError);
    return response(409, "This email already has an unconfirmed EventOps account. Ask them to confirm that account's email before adding them to this event.");
  }

  const inviterName = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? "Your event organizer");
  const { data: invitedUser, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: "eventops://login-callback",
    data: {
      eventops_invited: true,
      eventops_invitation_id: invitationId,
      event_name: emailText(String(event.name ?? "your event")),
      inviter_name: emailText(inviterName),
      download_url: safeDownloadUrl,
      invitee_name: emailText(name),
    },
  });
  if (inviteError || !invitedUser.user) {
    const { error: cleanupError } = await admin.rpc("remove_unbound_team_invitation", { target_invitation: invitationId });
    if (cleanupError) console.error("Could not clean up a failed invitation record.", cleanupError);
    console.error("Supabase Auth could not send the invitation.", inviteError);
    const authMessage = inviteError?.message ?? "Supabase Auth could not send the invitation email.";
    if (/already (?:been )?registered|already exists/i.test(authMessage)) {
      return response(409, "This email already has an EventOps account. Refresh the team list and retry; a confirmed account will be added directly without another email.");
    }
    return response(400, `Supabase Auth could not send the invitation email. Check the project's Auth SMTP/email configuration. ${authMessage}`);
  }

  const { error: accessError } = await admin.rpc("bind_team_invitation_user", {
    target_invitation: invitationId,
    target_user: invitedUser.user.id,
  });
  if (accessError) {
    console.error("The invite email was sent, but event access binding failed.", accessError);
    return response(503, "The invitation email was sent, but event access is still being finalized. Retry shortly.");
  }

  return result("invitation-sent", true, email);
});
