import { brand } from "./brand";
import { localTranslationEndpoint } from "./local-config";

function configuration() {
  const address = process.env.NOBIO_PUBLIC_URL;
  const origin = localTranslationEndpoint(address) ?? (address?.startsWith("https://") ? new URL(address) : null);
  if (!origin || origin.pathname !== "/" || origin.search || origin.hash || (process.env.APP_SECRET ?? "").length<32) return null;
  const fixture = process.env.NODE_ENV === "development" &&
    localTranslationEndpoint(process.env.NOBIO_RECOVERY_TEST_MAIL_URL);
  if (fixture) return { origin: origin.origin, endpoint: fixture, fixture:true };
  const key = process.env.NOBIO_RECOVERY_MAIL_KEY;
  const from = process.env.NOBIO_RECOVERY_MAIL_FROM;
  if (!key || !from) return null;
  return { origin:origin.origin, endpoint:new URL("https://api.resend.com/emails"), key, from, fixture:false };
}

export function recoveryEmailAvailable() {
  return configuration() !== null;
}

export async function sendRecoveryEmail(to: string, token: string, purpose: "verify" | "restore") {
  const config = configuration();
  if (!config) throw new Error("Recovery mail is unavailable");
  const link = new URL("/recover",config.origin);
  link.hash = new URLSearchParams({ token,purpose }).toString();
  const subject = purpose === "verify" ? "Verify your "+brand.name+" recovery email" : "Restore your "+brand.name+" guest";
  const response = await fetch(config.endpoint,{
    method:"POST", redirect:"manual", signal:AbortSignal.timeout(8000),
    headers:{
      "Content-Type":"application/json",
      ...(!config.fixture ? { Authorization:"Bearer "+config.key } : {}),
    },
    body:JSON.stringify({
      from:config.fixture ? "Fixture <fixture@example.test>" : config.from,
      to:[to], subject,
      text:[subject, link.href, "This single-use link expires in 15 minutes. If you did not request it, ignore this email."].join("\n\n"),
    }),
  });
  if (!response.ok) throw new Error("Recovery mail could not be delivered");
}
