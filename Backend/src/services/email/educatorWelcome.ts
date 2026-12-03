import { dispatchEmail, ORBIX_HOSTED_EMAIL_LOGO } from "./resendService.js";

export function sendEducatorWelcome(to: string, firstName: string) {
    const base = process.env.FRONTEND_URL || process.env.SITE_URL || "https://theorbix.world";
    const workspace = new URL("/educator", base);
    const name = firstName.replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!);
    const url = workspace.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    return dispatchEmail({
        to,
        subject: "Welcome to Orbix for educators",
        fromName: "Orbix Team",
        logContext: "Educator welcome",
        text: `Hi ${firstName}, welcome to Orbix for educators. Your email and primary platform are verified. Open your educator workspace at ${workspace.href} to manage your profile and link more platforms.`,
        html: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#FAF6EE;color:#171717;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;border:2px solid #000;border-radius:16px;background:#fff;overflow:hidden">
<tr><td style="background:#000;color:#a2ff86;padding:18px 24px;font-size:18px;font-weight:bold">
<img src="${ORBIX_HOSTED_EMAIL_LOGO}" width="30" height="30" alt="" style="vertical-align:middle;margin-right:8px"> ORBIX
<span style="float:right;background:#ffe566;color:#000;border-radius:20px;padding:5px 10px;font-size:12px">EDUCATORS</span></td></tr>
<tr><td style="padding:28px 24px;line-height:1.55">
<h1 style="font-size:25px;margin:0 0 12px">Welcome to Orbix for educators</h1>
<p>Hi ${name}, your educator workspace is ready.</p>
<p style="border:2px solid #000;border-radius:12px;background:#FAF6EE;padding:14px">Your email and primary platform are verified. In Profile &amp; Verification, you can manage your profile and connect more platforms.</p>
<a href="${url}" style="display:inline-block;padding:12px 18px;background:#a2ff86;color:#000;border:2px solid #000;border-radius:10px;font-weight:bold;text-decoration:none">Open educator workspace</a>
</td></tr><tr><td align="center" style="border-top:2px solid #000;background:#FAF6EE;padding:14px;font-size:12px">Orbix Team</td></tr>
</table></td></tr></table></body></html>`,
    });
}
