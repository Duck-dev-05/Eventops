import { requireSupabase } from "./supabase";

export type TeamInvitationResult =
  | { status: "invitation-sent"; emailSent: true; email: string }
  | { status: "existing-account-added"; emailSent: false; email: string }
  | { status: "invitation-pending-email-not-resent"; emailSent: false; email: string };

export async function sendTeamInvitation(input: { eventId: string; email: string; name: string }): Promise<TeamInvitationResult> {
  const client = requireSupabase();
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.access_token) throw new Error("Sign in to your EventOps cloud account before inviting someone.");

  const { data, error } = await client.functions.invoke("invite-team-member", {
    body: input,
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (error) {
    if (error.name === "FunctionsFetchError") {
      console.error("Could not reach the Supabase invitation Edge Function.", error);
      throw new Error("Could not reach Supabase's invite-team-member function. Check the internet connection and confirm that the function is deployed to this app's Supabase project. This happens before email delivery, so changing the Gmail App Password will not fix this request error.");
    }
    let message = error.message;
    const context = error.context;
    if (context instanceof Response) {
      try {
        const payload = await context.clone().json() as { error?: string };
        if (payload.error) message = payload.error;
      } catch {
        // Keep the SDK's error message if the Edge Function did not return JSON.
      }
    }
    throw new Error(message);
  }
  if (data?.status === "invitation-sent" && data.emailSent === true) return data as TeamInvitationResult;
  if (data?.status === "existing-account-added" && data.emailSent === false) return data as TeamInvitationResult;
  if (data?.status === "invitation-pending-email-not-resent" && data.emailSent === false) return data as TeamInvitationResult;
  throw new Error("The invitation service returned an unexpected result. No email delivery could be confirmed.");
}
