import type { Metadata } from "next";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Privacy", description: "What FilRouge stores, why, and how to take it with you or erase it." };

const UPDATED = "28 November 2026";

export default function PrivacyPage() {
  const contact = env.SUPPORT_EMAIL;
  return (
    <>
      <span className="eyebrow">Last updated {UPDATED}</span>
      <h1>Privacy</h1>
      <p>
        FilRouge is a personal vault. Its job is to keep what you write and bring it back when it matters — not to learn about you. This page says exactly what we store,
        why, and how you stay in control.
      </p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Your account:</strong> name, email address, and either a password hash (scrypt — we never see the password) or your Google account ID if you sign in with Google.</li>
        <li><strong>Sign-in security:</strong> passkey public keys, your authenticator-app secret (encrypted) and one-time recovery codes.</li>
        <li><strong>Sessions and security events:</strong> for each signed-in device and each security event (sign-in, lockout, 2FA change, export…), the time, IP address and browser name. You can see them in Settings → Security activity.</li>
        <li>
          <strong>Your notes:</strong> the body and every pillar field (dates, references, people, allergies…) are encrypted with AES-256-GCM using a key unique to your
          vault. <strong>Titles and tags are stored unencrypted</strong> so lists can be sorted and filtered quickly — keep secrets out of titles.
        </li>
        <li><strong>Preferences:</strong> theme, reminder lead time and whether you want reminder emails.</li>
      </ul>

      <h2>What we don’t do</h2>
      <ul>
        <li>No ads, no analytics, no third-party trackers or scripts in the app.</li>
        <li>We never sell or share your notes, and we never use them to train AI models.</li>
        <li>We don’t read your notes. Access to production data is limited to fixing a problem you report.</li>
      </ul>

      <h2>Who processes data for us</h2>
      <ul>
        <li><strong>Hosting and database providers</strong> run FilRouge’s servers and store its database, with note contents encrypted.</li>
        <li><strong>Resend</strong> sends our emails: verification, password reset, lockout alerts and the reminders you turn on. It receives your email address and the email text.</li>
        <li>
          <strong>Have I Been Pwned</strong> checks new passwords against known breaches. Only the first 5 characters of the password’s SHA-1 hash leave our servers; the
          password itself never does.
        </li>
        <li><strong>Google</strong>, only if you choose “Continue with Google”.</li>
      </ul>

      <h2>Cookies</h2>
      <p>
        Only strictly necessary cookies: your session, a “trusted device” cookie if you tick it during two-step verification, and your theme choice. No advertising or
        analytics cookies, so there is nothing to consent to.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Sessions expire after 30 days without use. Abuse-prevention counters are cleared within a day.</li>
        <li>Everything else stays until you delete it or your account.</li>
        <li>
          Deleting your account (Settings → Your data) erases your account, notes, keys, sessions and security events immediately and permanently. Database backups roll
          over within 30 days.
        </li>
      </ul>

      <h2>Your rights</h2>
      <p>
        You can see and correct everything in the app, export it all as JSON (Settings → Your data → Export), and erase it. Under the GDPR and similar laws you can also ask
        us for a copy of your data, object to processing or complain to your data-protection authority. Write to <a href={`mailto:${contact}`}>{contact}</a> and we answer
        within 30 days.
      </p>

      <h2>Security</h2>
      <p>
        Data travels over TLS, notes are encrypted at rest, sign-in supports passkeys and two-step verification, and repeated failed sign-ins lock the account and alert you
        by email. Found a vulnerability? Please report it to <a href={`mailto:${contact}`}>{contact}</a> (see <a href="/.well-known/security.txt">security.txt</a>).
      </p>

      <h2>Changes</h2>
      <p>If this policy changes in a way that matters, we’ll email you before it takes effect.</p>
    </>
  );
}
