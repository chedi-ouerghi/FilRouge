import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Terms", description: "The rules for using FilRouge, in plain English." };

const UPDATED = "28 November 2026";

export default function TermsPage() {
  const contact = env.SUPPORT_EMAIL;
  return (
    <>
      <span className="eyebrow">Last updated {UPDATED}</span>
      <h1>Terms of use</h1>
      <p>By creating an account you agree to these terms. They are short on purpose.</p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 16 years old, give a real email address and keep your sign-in methods to yourself.</li>
        <li>You’re responsible for what happens under your account. Add a passkey or two-step verification — it takes a minute.</li>
      </ul>

      <h2>Your content stays yours</h2>
      <p>
        You own everything you write in FilRouge. You give us only the permission we need to store it, encrypt it, show it to you and send the reminders you ask for. You can
        export it or delete it at any time.
      </p>

      <h2>Fair use</h2>
      <ul>
        <li>Don’t use FilRouge to store content that is illegal or that you have no right to keep.</li>
        <li>Don’t try to access other people’s data, overload the service, or get around its limits and security controls.</li>
        <li>We may suspend an account that breaks these rules, and we’ll tell you why unless the law prevents it.</li>
      </ul>

      <h2>What FilRouge is not</h2>
      <ul>
        <li><strong>Not medical advice.</strong> The Health pillar remembers what you write — remedies, allergies, doctors. It doesn’t check it. Ask a professional.</li>
        <li>
          <strong>Not a guaranteed deadline service.</strong> Reminders are sent on a best-effort basis and email can be delayed or filtered. Don’t rely on FilRouge alone for
          legal, contractual or medical deadlines.
        </li>
      </ul>

      <h2>The service</h2>
      <p>
        FilRouge is provided “as is”. We work hard to keep it available and your data safe, but we can’t promise it will never be interrupted. To the extent the law allows,
        we aren’t liable for indirect losses, and our total liability is limited to what you paid us in the last 12 months. Nothing here limits consumer rights that can’t be
        limited by contract.
      </p>
      <p>If we ever shut FilRouge down, we’ll give you at least 60 days’ notice so you can export everything.</p>

      <h2>Ending it</h2>
      <p>
        You can delete your account at any time from Settings; deletion is immediate and permanent. The <Link href="/privacy">Privacy page</Link> explains what happens to your
        data.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If these terms change in a way that matters, we’ll email you first. Questions: <a href={`mailto:${contact}`}>{contact}</a>.
      </p>
    </>
  );
}
