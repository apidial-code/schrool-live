import { fetch, ProxyAgent } from "undici";
import { z } from "zod";

let recruitmentProxy: ProxyAgent | undefined;
function getBrevoProxy() {
  if (recruitmentProxy) return recruitmentProxy;
  const value = process.env.FIXIE_URL?.trim();
  if (!value) throw new Error("Missing mail proxy configuration.");
  const proxy = new URL(value);
  if (!["http:", "https:"].includes(proxy.protocol) || !proxy.username || !proxy.password) {
    throw new Error("Invalid mail proxy configuration.");
  }
  const credentials = decodeURIComponent(proxy.username) + ":" + decodeURIComponent(proxy.password);
  recruitmentProxy = new ProxyAgent({
    uri: proxy.origin,
    token: "Basic " + Buffer.from(credentials).toString("base64"),
  });
  return recruitmentProxy;
}

export async function sendRecruitmentReply(email: string, role: string, message: string) {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = z.string().email().safeParse(process.env.BREVO_FROM_EMAIL?.trim());
  if (!apiKey || apiKey === "test-brevo-key" || !senderEmail.success) return false;
  let dispatcher: ProxyAgent;
  try {
    dispatcher = getBrevoProxy();
  } catch {
    return false;
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    dispatcher, method: "POST", redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      sender: { email: senderEmail.data, name: "Schrool Recruitment" },
      to: [{ email }],
      subject: role === "consultant"
        ? "Your Schrool Education Consultant application"
        : "Your Schrool Online Math Tutor application",
      textContent: message,
      tags: ["schrool-recruitment"],
    }),
  });
  await response.body?.cancel().catch(() => undefined);
  if (response.status >= 500) throw new Error("Recruitment reply delivery is uncertain.");
  return response.ok;
}
