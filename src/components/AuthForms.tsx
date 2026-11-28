"use client";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { passwordStrength } from "@/lib/password-strength";

const go = (next: string) => window.location.assign(next);

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-today px-3.5 py-2.5 text-sm text-today-fg">
      {message}
    </p>
  );
}

function Field({
  label,
  name,
  type = "text",
  autoComplete,
  extra,
  value,
  onChange,
  required = true,
  minLength,
}: {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  extra?: React.ReactNode;
  value?: string;
  onChange?: (v: string) => void;
  required?: boolean;
  minLength?: number;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {extra}
      </div>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        className="field"
        {...(onChange ? { value: value ?? "", onChange: (e) => onChange(e.target.value) } : {})}
      />
    </div>
  );
}

export function PasswordMeter({ value }: { value: string }) {
  const s = passwordStrength(value);
  const color = s.score >= 3 ? "bg-good" : s.score === 2 ? "bg-soon-bar" : "bg-accent";
  return (
    <div className="flex flex-col gap-1">
      <div className="mt-1 flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-sm", i <= s.score ? color : "bg-line")} />
        ))}
      </div>
      <span className="text-xs text-muted" aria-live="polite">
        {s.label}
      </span>
    </div>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3 text-xs text-muted">
      <span className="h-px flex-1 bg-line" />
      or with email
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

function GoogleButton({ next }: { next: string }) {
  return (
    <button
      type="button"
      className="btn btn-outline min-h-12 text-[15px]"
      onClick={() => authClient.signIn.social({ provider: "google", callbackURL: next })}
    >
      Continue with Google
    </button>
  );
}

export function SignInForm({ next, googleEnabled, initialError }: { next: string; googleEnabled: boolean; initialError: string | null }) {
  const [error, setError] = useState<string | null>(initialError);
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      setError(null);
      // No callbackURL: the client would navigate on its own, and we navigate below (one request to /app, not two).
      const { data, error } = await authClient.signIn.email({
        email: String(fd.get("email")),
        password: String(fd.get("password")),
      });
      if (error) {
        setError(error.status === 403 ? "Please confirm your email first. We’ve just sent you a fresh link." : (error.message ?? "Sign-in failed."));
        return;
      }
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return; // the client redirects to /verify
      go(next);
    });
  }

  function passkey() {
    start(async () => {
      setError(null);
      const res = await authClient.signIn.passkey();
      if (res?.error) setError(res.error.message ?? "Passkey sign-in was cancelled.");
      else go(next);
    });
  }

  return (
    <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate={false}>
      <div>
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Welcome back</h1>
        <p className="mt-2 text-[15px] text-muted">
          New here?{" "}
          <Link href="/sign-up" className="font-medium text-accent hover:text-accent-hover">
            Create a free vault
          </Link>
        </p>
      </div>
      <button type="button" className="btn btn-ink min-h-12 text-[15px]" onClick={passkey} disabled={pending}>
        <KeyRound size={18} aria-hidden="true" />
        Continue with a passkey
      </button>
      {googleEnabled && <GoogleButton next={next} />}
      <Divider />
      <Field label="Email" name="email" type="email" autoComplete="email webauthn" />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        extra={
          <Link href="/reset" className="text-[13px] text-accent hover:text-accent-hover">
            Forgot?
          </Link>
        }
      />
      <FormError message={error} />
      <button type="submit" className="btn btn-accent min-h-12 text-[15px]" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-xs leading-normal text-muted">After 5 failed attempts, sign-in pauses for 15 minutes and we email you.</p>
    </form>
  );
}

export function SignUpForm({ googleEnabled }: { googleEnabled: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email")).trim();
    start(async () => {
      setError(null);
      const { error } = await authClient.signUp.email({ name: String(fd.get("name")).trim(), email, password, callbackURL: "/app" });
      if (error) setError(error.message ?? "We couldn’t create your vault. Please try again.");
      else setSentTo(email);
    });
  }

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Check your inbox</h1>
        <p className="text-[15px] leading-relaxed text-muted">
          We sent a confirmation link to <span className="font-medium text-ink">{sentTo}</span>. It expires in one hour. Open it on
          this device to step into your vault.
        </p>
        <button type="button" className="btn btn-outline self-start" onClick={() => setSentTo(null)}>
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-4.5" onSubmit={onSubmit}>
      <div>
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Create your vault</h1>
        <p className="mt-2 text-[15px] text-muted">
          Already have one?{" "}
          <Link href="/sign-in" className="font-medium text-accent hover:text-accent-hover">
            Sign in
          </Link>
        </p>
      </div>
      {googleEnabled && (
        <>
          <GoogleButton next="/app" />
          <Divider />
        </>
      )}
      <Field label="Your name" name="name" autoComplete="name" />
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <div className="flex flex-col gap-1.5">
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={setPassword} />
        <PasswordMeter value={password} />
      </div>
      <FormError message={error} />
      <button type="submit" className="btn btn-accent min-h-12 text-[15px]" disabled={pending}>
        {pending ? "Creating…" : "Create my vault"}
      </button>
      <p className="text-xs leading-normal text-muted">
        By creating a vault you accept the{" "}
        <Link href="/terms" className="underline hover:text-accent">Terms</Link> and{" "}
        <Link href="/privacy" className="underline hover:text-accent">Privacy policy</Link>. We never sell, share or train on your notes.
      </p>
    </form>
  );
}

export function VerifyForm({ next }: { next: string }) {
  const [mode, setMode] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(true);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function verify(value: string) {
    start(async () => {
      setError(null);
      const res =
        mode === "totp"
          ? await authClient.twoFactor.verifyTotp({ code: value, trustDevice: trust })
          : await authClient.twoFactor.verifyBackupCode({ code: value.trim(), trustDevice: trust });
      if (res.error) {
        setError(res.error.status === 401 ? "Your sign-in step expired or the code is wrong. Try again, or sign in again." : (res.error.message ?? "That code didn’t work."));
        setCode("");
      } else go(next);
    });
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        verify(code);
      }}
    >
      <span className="eyebrow">Step 2 of 2</span>
      <h1 className="text-[28px] font-semibold tracking-[-0.03em]">Two-step verification</h1>
      {mode === "totp" ? (
        <>
          <p className="text-sm leading-normal text-muted">Enter the 6-digit code from your authenticator app.</p>
          <label htmlFor="otp" className="sr-only">
            6-digit code
          </label>
          <div className="relative">
            <input
              id="otp"
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(v);
                if (v.length === 6) verify(v);
              }}
              className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
            />
            <div aria-hidden="true" className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: 6 }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "flex h-12 items-center justify-center rounded-[10px] bg-card font-mono text-lg",
                    focused && i === Math.min(code.length, 5) ? "border-2 border-accent" : "border border-line",
                  )}
                >
                  {code[i] ?? ""}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm leading-normal text-muted">Enter one of the recovery codes you saved when you turned on two-step verification.</p>
          <label htmlFor="backup" className="label">
            Recovery code
          </label>
          <input id="backup" value={code} onChange={(e) => setCode(e.target.value)} className="field font-mono" autoComplete="off" required autoFocus />
        </>
      )}
      <button
        type="button"
        className="self-start text-[13px] text-accent hover:text-accent-hover"
        onClick={() => {
          setMode(mode === "totp" ? "backup" : "totp");
          setCode("");
          setError(null);
        }}
      >
        {mode === "totp" ? "Use a recovery code instead" : "Use my authenticator app"}
      </button>
      <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-bg px-3 text-[13px]">
        <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Trust this device for 30 days
      </label>
      <FormError message={error} />
      <button type="submit" className="btn btn-accent min-h-12" disabled={pending || code.length === 0}>
        {pending ? "Checking…" : "Verify"}
      </button>
      <Link href="/sign-in" className="text-center text-[13px] text-muted hover:text-ink">
        Back to sign in
      </Link>
    </form>
  );
}

export function ResetForm({ token, linkError }: { token: string | null; linkError: boolean }) {
  const [error, setError] = useState<string | null>(linkError ? "That reset link has expired or was already used. Ask for a new one below." : null);
  const [done, setDone] = useState<"sent" | "reset" | null>(null);
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();

  if (done === "sent")
    return (
      <div role="status" className="flex flex-col gap-4">
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Check your inbox</h1>
        <p className="text-[15px] leading-relaxed text-muted">If an account exists for that email, a reset link is on its way. It expires in one hour.</p>
        <Link href="/sign-in" className="btn btn-outline self-start">Back to sign in</Link>
      </div>
    );
  if (done === "reset")
    return (
      <div role="status" className="flex flex-col gap-4">
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Password updated</h1>
        <p className="text-[15px] leading-relaxed text-muted">For your safety we signed you out everywhere. Sign in with your new password.</p>
        <Link href="/sign-in" className="btn btn-accent self-start">Sign in</Link>
      </div>
    );

  if (token && !linkError) {
    return (
      <form
        className="flex flex-col gap-4.5"
        onSubmit={(e) => {
          e.preventDefault();
          const confirm = String(new FormData(e.currentTarget).get("confirm"));
          if (confirm !== password) return setError("The two passwords don’t match.");
          start(async () => {
            setError(null);
            const { error } = await authClient.resetPassword({ newPassword: password, token });
            if (error) setError(error.message ?? "We couldn’t reset your password.");
            else setDone("reset");
          });
        }}
      >
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Choose a new password</h1>
        <div className="flex flex-col gap-1.5">
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={setPassword} />
          <PasswordMeter value={password} />
        </div>
        <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" />
        <FormError message={error} />
        <button type="submit" className="btn btn-accent min-h-12" disabled={pending}>
          {pending ? "Saving…" : "Save new password"}
        </button>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-4.5"
      onSubmit={(e) => {
        e.preventDefault();
        const email = String(new FormData(e.currentTarget).get("email")).trim();
        start(async () => {
          setError(null);
          const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset" });
          if (error && error.status === 429) setError(error.message ?? "Too many attempts. Please try again later.");
          else setDone("sent");
        });
      }}
    >
      <div>
        <h1 className="text-[32px] font-semibold tracking-[-0.03em]">Reset your password</h1>
        <p className="mt-2 text-[15px] text-muted">We’ll email you a link to choose a new one.</p>
      </div>
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <FormError message={error} />
      <button type="submit" className="btn btn-accent min-h-12" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </button>
      <Link href="/sign-in" className="text-center text-[13px] text-muted hover:text-ink">
        Back to sign in
      </Link>
    </form>
  );
}
