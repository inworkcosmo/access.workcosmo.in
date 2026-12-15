import crypto from "crypto";
import admin from "firebase-admin";

function initAdmin() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is not configured in Vercel Environment Variables.");
  }
  const serviceAccount = JSON.parse(raw);
  if (serviceAccount.private_key) {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
  }
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendOnboardingEmail({ to, name, companyName, companyId, tempPassword, isNewAuth }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) {
    return { sent: false, reason: "RESEND_API_KEY not configured" };
  }

  const from = process.env.EMAIL_FROM || "Workcosmo Access <access@workcosmo.in>";
  const passwordLine = isNewAuth
    ? `<p style="margin:4px 0;"><strong>Temporary Password:</strong> <code style="background:#f1f5f9;padding:3px 8px;border-radius:6px;font-weight:700;">${escapeHtml(tempPassword)}</code></p>`
    : `<p style="margin:4px 0;"><strong>Password:</strong> Use your existing Workcosmo password (or reset it on Space).</p>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Your Workcosmo Space Access — ${companyName || companyId}`,
      html: `
        <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0f172a;">
          <h2 style="margin:0 0 12px;color:#db2777;">Welcome to Workcosmo Space</h2>
          <p>Hi ${escapeHtml(name || "there")},</p>
          <p>Your workspace <strong>${escapeHtml(companyName || companyId)}</strong> is active with full-fledged Workcosmo Hire &amp; AI access.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:16px 0;">
            <p style="margin:4px 0;"><strong>Space Login URL:</strong> <a href="https://space.workcosmo.in">https://space.workcosmo.in</a></p>
            <p style="margin:4px 0;"><strong>Client ID:</strong> ${escapeHtml(companyId)}</p>
            <p style="margin:4px 0;"><strong>Email:</strong> ${escapeHtml(to)}</p>
            ${passwordLine}
          </div>
          <p><a href="https://space.workcosmo.in/?clientId=${encodeURIComponent(companyId)}" style="display:inline-block;background:#db2777;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:700;">Enter Workcosmo Space</a></p>
        </div>
      `,
    }),
  });

  const payload = await res.json().catch(() => ({}));
  return res.ok ? { sent: true, id: payload.id } : { sent: false, reason: payload.message || "Resend failed" };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    initAdmin();

    const db = admin.firestore();
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Missing Firebase ID token." });

    const decoded = await admin.auth().verifyIdToken(token);
    const adminSnap = await db.collection("platformAdmins").doc(decoded.uid).get();
    if (!adminSnap.exists || adminSnap.data().status !== "active" || adminSnap.data().role !== "owner") {
      return res.status(403).json({ error: "Platform Admin access required." });
    }

    const { email, name, companyId, companyName, sendEmail = true } = req.body || {};
    const normEmail = String(email || "").trim().toLowerCase();
    if (!normEmail || !companyId) {
      return res.status(400).json({ error: "email and companyId are required." });
    }

    const tempPassword = crypto.randomBytes(10).toString("base64url") + "A1!";
    let uid = "";
    let isNewAuth = false;

    try {
      const created = await admin.auth().createUser({
        email: normEmail,
        password: tempPassword,
        displayName: name || normEmail,
      });
      uid = created.uid;
      isNewAuth = true;
    } catch (err) {
      if (err.code === "auth/email-already-exists") {
        const existing = await admin.auth().getUserByEmail(normEmail);
        uid = existing.uid;
      } else {
        throw err;
      }
    }

    let emailResult = { sent: false, reason: "Email skipped" };
    if (sendEmail) {
      emailResult = await sendOnboardingEmail({
        to: normEmail,
        name,
        companyName,
        companyId,
        tempPassword,
        isNewAuth,
      });
    }

    return res.status(200).json({
      uid,
      email: normEmail,
      isNewAuth,
      tempPassword: isNewAuth ? tempPassword : null,
      emailResult,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Account provisioning failed." });
  }
}
