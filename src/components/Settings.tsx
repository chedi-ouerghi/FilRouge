"use client";
import { KeyRound, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useCallback, useEffect, useState, useTransition } from "react";
import { clearDemoAction, deleteAccountAction, saveNotificationsAction, saveProfileAction } from "@/actions/account";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ImportButton } from "@/components/ImportButton";
import { setThemePreference, type ThemePref } from "@/components/Theme";
import { useToast } from "@/components/Toast";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { LEAD_DAYS } from "@/lib/schemas";

function deviceLabel(ua?: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

const errorText = (e: { message?: string } | null | undefined, fallback: string) => e?.message || fallback;

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [value, setValue] = useState(name);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveProfileAction({ name: value });
          toast(res.ok ? "Profile saved." : res.error, res.ok ? "ok" : "error");
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="profile-name" className="label">
            Name
          </label>
          <input id="profile-name" value={value} onChange={(e) => setValue(e.target.value)} className="field" autoComplete="name" required maxLength={80} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="label">Email</span>
          <span className="flex min-h-11 items-center rounded-xl bg-subtle px-3.5 text-[15px] text-muted">{email}</span>
        </div>
      </div>
      <button type="submit" className="btn btn-ink self-start" disabled={pending || value.trim() === name}>
        {pending ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

export function AppearanceForm({ theme }: { theme: ThemePref }) {
  const [value, setValue] = useState(theme);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="label mb-2">Theme</legend>
      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
        {(["SYSTEM", "LIGHT", "DARK"] as const).map((t) => (
          <label key={t} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-sm", value === t ? "border-ink font-semibold" : "border-line text-muted")}>
            <input
              type="radio"
              name="theme"
              className="sr-only"
              checked={value === t}
              onChange={() => {
                setValue(t);
                setThemePreference(t);
              }}
            />
            {t === "SYSTEM" ? "System" : t === "LIGHT" ? "Light" : "Dark"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function NotificationsForm({ emailReminders, reminderLeadDays }: { emailReminders: boolean; reminderLeadDays: number }) {
  const [on, setOn] = useState(emailReminders);
  const [lead, setLead] = useState(reminderLeadDays);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveNotificationsAction({ emailReminders: on, reminderLeadDays: lead });
          toast(res.ok ? "Notification settings saved." : res.error, res.ok ? "ok" : "error");
        });
      }}
    >
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-5 accent-[var(--accent)]" />
        Email me when something is due
      </label>
      <div className="flex flex-col gap-1.5 sm:max-w-xs">
        <label htmlFor="lead" className="label">
          Default reminder
        </label>
        <select id="lead" value={lead} onChange={(e) => setLead(Number(e.target.value))} className="field">
          {LEAD_DAYS.map((d) => (
            <option key={d} value={d}>
              {d} days before
            </option>
          ))}
        </select>
        <span className="text-xs text-muted">Applies to notes you save from now on. Decisions are always reminded on their review day.</span>
      </div>
      <button type="submit" className="btn btn-ink self-start" disabled={pending}>
        {pending ? "Saving…" : "Save notifications"}
      </button>
    </form>
  );
}

type PasskeyRow = { id: string; name?: string | null; createdAt?: Date | string | null; deviceType?: string };

export function PasskeysPanel() {
  const [keys, setKeys] = useState<PasskeyRow[] | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const load = useCallback(async () => {
    const { data } = await authClient.passkey.listUserPasskeys();
    setKeys((data as PasskeyRow[] | null) ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-3">
      {keys === null ? (
        <p className="text-sm text-muted">Loading passkeys…</p>
      ) : keys.length === 0 ? (
        <p className="text-sm text-muted">No passkey yet. A passkey lets you sign in with your fingerprint, face or device PIN — nothing to type, nothing to leak.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-3.5 py-2.5">
              <KeyRound size={16} className="text-muted" aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{k.name || "Passkey"}</span>
                {k.createdAt && <span className="font-mono text-xs text-muted">added {formatDate(new Date(k.createdAt))}</span>}
              </span>
              <button
                type="button"
                aria-label={`Remove passkey ${k.name || ""}`}
                className="btn btn-ghost btn-icon"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const { error } = await authClient.passkey.deletePasskey({ id: k.id });
                    if (error) toast(errorText(error, "Couldn’t remove that passkey."), "error");
                    else {
                      toast("Passkey removed.");
                      await load();
                    }
                  })
                }
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="btn btn-outline self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await authClient.passkey.addPasskey({ name: deviceLabel(navigator.userAgent) });
            if (res?.error) toast(errorText(res.error, "Passkey setup was cancelled."), "error");
            else {
              toast("Passkey added.");
              await load();
            }
          })
        }
      >
        <KeyRound size={16} aria-hidden="true" /> Add a passkey
      </button>
    </div>
  );
}

function CodesList({ codes }: { codes: string[] }) {
  const toast = useToast();
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-bg p-3 font-mono text-sm sm:grid-cols-5">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <button
        type="button"
        className="btn btn-outline self-start"
        onClick={() =>
          navigator.clipboard.writeText(codes.join("\n")).then(
            () => toast("Recovery codes copied."),
            () => toast("Couldn’t copy. Write them down instead.", "error"),
          )
        }
      >
        Copy codes
      </button>
    </div>
  );
}

type TwoFactorStep =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" | "codes" }
  | { kind: "scan"; qr: string; secret: string; codes: string[] }
  | { kind: "codes"; codes: string[]; fresh: boolean };

export function TwoFactorPanel({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const [step, setStep] = useState<TwoFactorStep>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const pw = hasPassword ? { password } : {};

  function run(action: "enable" | "disable" | "codes") {
    start(async () => {
      setError(null);
      if (action === "enable") {
        const { data, error } = await authClient.twoFactor.enable(pw as { password: string });
        if (error || !data || !("totpURI" in data)) return setError(errorText(error, "Couldn’t start setup."));
        const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
        const qr = await QRCode.toDataURL(data.totpURI, { margin: 1, width: 192 });
        setStep({ kind: "scan", qr, secret, codes: data.backupCodes });
      } else if (action === "disable") {
        const { error } = await authClient.twoFactor.disable(pw as { password: string });
        if (error) return setError(errorText(error, "Couldn’t turn off two-step verification."));
        toast("Two-step verification is off.");
        setStep({ kind: "idle" });
        router.refresh();
      } else {
        const { data, error } = await authClient.twoFactor.generateBackupCodes(pw as { password: string });
        if (error || !data) return setError(errorText(error, "Couldn’t create new codes."));
        setStep({ kind: "codes", codes: data.backupCodes, fresh: false });
      }
      setPassword("");
    });
  }

  function verify(codes: string[]) {
    start(async () => {
      setError(null);
      const { error } = await authClient.twoFactor.verifyTotp({ code });
      if (error) return setError("That code didn’t match. Check the time on your phone and try again.");
      setCode("");
      setStep({ kind: "codes", codes, fresh: true });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-sm">
        Status:{" "}
        {enabled ? <span className="font-semibold text-good">● On — an authenticator code is asked at sign-in</span> : <span className="font-semibold text-muted">Off</span>}
      </p>

      {step.kind === "idle" && (
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <>
              <button type="button" className="btn btn-outline" onClick={() => setStep({ kind: "password", action: "codes" })}>
                Regenerate recovery codes
              </button>
              <button type="button" className="btn btn-danger" onClick={() => setStep({ kind: "password", action: "disable" })}>
                Turn off
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-ink" onClick={() => (hasPassword ? setStep({ kind: "password", action: "enable" }) : run("enable"))}>
              Turn on two-step verification
            </button>
          )}
        </div>
      )}

      {step.kind === "password" && (
        <form
          className="flex flex-col gap-2.5 sm:max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run(step.action);
          }}
        >
          {hasPassword ? (
            <>
              <label htmlFor="tf-password" className="label">
                Confirm your password
              </label>
              <input id="tf-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="field" required autoFocus />
            </>
          ) : (
            <p className="text-sm text-muted">Confirm to continue.</p>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-ink" disabled={pending}>
              {pending ? "Checking…" : "Continue"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setStep({ kind: "idle" })}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {step.kind === "scan" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            verify(step.codes);
          }}
        >
          <p className="text-sm text-muted">Scan this code with your authenticator app (1Password, Google Authenticator, Aegis…), then enter the 6-digit code it shows.</p>
          <div className="flex flex-wrap items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimise */}
            <img src={step.qr} width={192} height={192} alt="QR code to add FilRouge to your authenticator app" className="rounded-xl border border-line bg-white p-1" />
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Or enter this key manually</span>
              <code className="font-mono text-sm break-all">{step.secret}</code>
            </div>
          </div>
          <label htmlFor="tf-code" className="label">
            6-digit code
          </label>
          <input
            id="tf-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="field max-w-40 font-mono tracking-[0.3em]"
            required
          />
          <button type="submit" className="btn btn-ink self-start" disabled={pending || code.length !== 6}>
            {pending ? "Checking…" : "Turn on"}
          </button>
        </form>
      )}

      {step.kind === "codes" && (
        <div className="flex flex-col gap-2.5">
          <p className="text-sm">
            {step.fresh ? "Two-step verification is on. " : ""}Save these recovery codes somewhere safe. Each one works once if you lose your phone. They won’t be shown again.
          </p>
          <CodesList codes={step.codes} />
          <button type="button" className="btn btn-ink self-start" onClick={() => setStep({ kind: "idle" })}>
            I’ve saved them
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-today px-3 py-2 text-sm text-today-fg">
          {error}
        </p>
      )}
    </div>
  );
}

type SessionRow = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: Date | string; updatedAt?: Date | string };

export function SessionsPanel({ currentSessionId }: { currentSessionId: string }) {
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const load = useCallback(async () => {
    const { data } = await authClient.listSessions();
    setSessions((data as SessionRow[] | null) ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-3">
      {sessions === null ? (
        <p className="text-sm text-muted">Loading sessions…</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {sessions.map((s) => {
            const current = s.id === currentSessionId;
            return (
              <li key={s.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">
                    {deviceLabel(s.userAgent)} {current && <span className="ml-1 rounded-full bg-ok px-2 py-0.5 text-[11px] text-ok-fg">This device</span>}
                  </span>
                  <span className="font-mono text-xs text-muted">
                    {s.ipAddress ?? "IP unknown"} · since {formatDate(new Date(s.createdAt))}
                  </span>
                </span>
                {!current && (
                  <button
                    type="button"
                    className="btn btn-outline min-h-9 rounded-[10px] px-3 text-[13px]"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const { error } = await authClient.revokeSession({ token: s.token });
                        if (error) toast(errorText(error, "Couldn’t sign out that session."), "error");
                        else await load();
                      })
                    }
                  >
                    Sign out
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="btn btn-danger self-start" onClick={() => setConfirm(true)}>
        Sign out everywhere
      </button>
      <ConfirmDialog
        open={confirm}
        title="Sign out everywhere?"
        confirmLabel="Sign out everywhere"
        danger
        pending={pending}
        onClose={() => setConfirm(false)}
        onConfirm={() =>
          start(async () => {
            const { error } = await authClient.revokeSessions();
            if (error) toast(errorText(error, "Couldn’t sign out every session."), "error");
            else window.location.assign("/sign-in");
          })
        }
      >
        <p>Every device, including this one, will need to sign in again.</p>
      </ConfirmDialog>
    </div>
  );
}

export function DataPanel({ demoCount, hasPassword }: { demoCount: number; hasPassword: boolean }) {
  const [dialog, setDialog] = useState<"demo" | "delete" | null>(null);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <a href="/api/export" download className="btn btn-outline">
          Export JSON
        </a>
        <ImportButton label="Import JSON" />
        {demoCount > 0 && (
          <button type="button" className="btn btn-outline" onClick={() => setDialog("demo")}>
            Clear demo data · {demoCount}
          </button>
        )}
      </div>
      <p className="text-xs text-muted">Exports contain every note, decrypted, as JSON (version 1). Imports add notes to your vault; nothing is overwritten. Max 5 MB.</p>

      <div className="flex flex-col gap-2 rounded-xl border border-danger-line p-4">
        <h3 className="text-sm font-semibold">Delete my account</h3>
        <p className="text-sm text-muted">Permanently deletes your account, every note, reminder, passkey and session. This can’t be undone. Export first if you want a copy.</p>
        <button type="button" className="btn btn-danger self-start" onClick={() => setDialog("delete")}>
          Delete account…
        </button>
      </div>

      <ConfirmDialog
        open={dialog === "demo"}
        title="Clear the demo notes?"
        confirmLabel="Clear demo notes"
        pending={pending}
        onClose={() => setDialog(null)}
        onConfirm={() =>
          start(async () => {
            const res = await clearDemoAction();
            toast(res.ok ? `Removed ${res.data} demo note${res.data === 1 ? "" : "s"}.` : res.error, res.ok ? "ok" : "error");
            setDialog(null);
          })
        }
      >
        <p>The {demoCount} example notes created when you joined will be removed. Your own notes stay as they are.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === "delete"}
        title="Delete your account for good?"
        confirmLabel="Delete everything"
        danger
        pending={pending}
        error={error}
        onClose={() => {
          setDialog(null);
          setError(null);
        }}
        onConfirm={() =>
          start(async () => {
            setError(null);
            const res = await deleteAccountAction({ password: hasPassword ? password : undefined, confirm: confirmText });
            if (res && !res.ok) setError(res.error);
          })
        }
      >
        <p>Everything in your vault will be erased immediately and can’t be recovered.</p>
        {hasPassword ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="del-password" className="label">
              Your password
            </label>
            <input id="del-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="field" required />
          </div>
        ) : (
          <p>For your safety, this only works within 15 minutes of signing in.</p>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="del-confirm" className="label">
            Type DELETE to confirm
          </label>
          <input id="del-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="field font-mono" autoComplete="off" required />
        </div>
      </ConfirmDialog>
    </div>
  );
}
