import { Resend } from "resend";

export interface SendEmailResult {
  status: "sent" | "skipped" | "error";
  id?: string;
  message?: string;
}

export async function sendEmailViaResend(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<SendEmailResult> {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  const from = (process.env.RESEND_FROM || "Daily Briefing <onboarding@resend.dev>").trim();

  if (!apiKey) {
    return {
      status: "skipped",
      message: "RESEND_API_KEY is not configured in .env yet (profile saved cleanly).",
    };
  }

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
    });
    if (error) {
      return {
        status: "error",
        message: error.message || "Resend API rejected the email.",
      };
    }
    return {
      status: "sent",
      id: data?.id,
    };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Unexpected Resend error",
    };
  }
}
