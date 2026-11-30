/** Password reset mail. Cloudflare Email Sending binding (EMAIL) first, then Resend (RESEND_API_KEY), else not configured. */
export interface MailEnv { EMAIL?: SendEmail; RESEND_API_KEY?: string; MAIL_FROM?: string }
export const mailReady = (env: MailEnv) => !!env.MAIL_FROM && (!!env.EMAIL || !!env.RESEND_API_KEY)

export async function sendMail(env: MailEnv, to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!mailReady(env)) return false
  const from = env.MAIL_FROM!
  if (env.EMAIL) { await env.EMAIL.send({ from: { email: from, name: 'Off the Bench' }, to, subject, text, html }); return true }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `Off the Bench <${from}>`, to: [to], subject, text, html }),
  })
  return r.ok
}
export function resetMail(link: string) {
  const text = `Someone asked to reset the password for your Off the Bench account.\n\nSet a new password here (the link works for 30 minutes, once):\n${link}\n\nIf this was not you, ignore this email. Your password stays the same.`
  const html = `<div style="font-family:system-ui,sans-serif;background:#0b0b0b;color:#eee;padding:28px;border-radius:14px;max-width:480px">
<div style="font-size:20px;font-weight:800;color:#0090e8;margin-bottom:12px">Off the Bench</div>
<p>Someone asked to reset the password for your account.</p>
<p><a href="${link}" style="display:inline-block;background:#0090e8;color:#111;font-weight:700;padding:12px 18px;border-radius:999px;text-decoration:none">Set a new password</a></p>
<p style="color:#999;font-size:13px">The link works for 30 minutes, once. If this was not you, ignore this email.</p></div>`
  return { subject: 'Reset your Off the Bench password', text, html }
}
