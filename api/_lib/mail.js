// @ts-check
// Sends the sign-in code with Brevo's email API.

/** "Locraft <hello@example.com>" or "hello@example.com" → { name, email }. */
export function parseFrom(/** @type {string} */ from) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, '') || 'Locraft', email: m[2].trim() } : { name: 'Locraft', email: from.trim() };
}

export async function sendCode(/** @type {string} */ to, /** @type {string} */ code, /** @type {number} */ minutes) {
  const base = (process.env.BREVO_API_URL || 'https://api.brevo.com').replace(/\/+$/, '');
  const text = `Your Locraft admin sign-in code is ${code}.\n\nIt works once, for ${minutes} minutes. If you did not ask for it, you can ignore this email.`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#28282e">
<p>Your Locraft admin sign-in code:</p>
<p style="font-size:28px;font-weight:600;letter-spacing:4px;margin:16px 0">${code}</p>
<p style="color:#5d5866">It works once, for ${minutes} minutes. If you did not ask for it, you can ignore this email.</p></div>`;
  const res = await fetch(`${base}/v3/smtp/email`, {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY || '', 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: parseFrom(process.env.MAIL_FROM || ''), to: [{ email: to }], subject: 'Your Locraft sign-in code', textContent: text, htmlContent: html }),
  });
  if (!res.ok) throw new Error(`Brevo answered ${res.status}`);
}
