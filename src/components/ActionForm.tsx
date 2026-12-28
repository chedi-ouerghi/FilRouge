"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type FormState = { ok: boolean; message?: string; error?: string } | null;

/** A server-action form that shows the action's refusal or confirmation next to it. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  label,
}: {
  action: (prev: FormState, data: FormData) => Promise<FormState>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  label?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} aria-label={label} aria-busy={pending} className={cn("flex flex-col gap-3", className)}>
      {children}
      {state?.error && (
        <p role="alert" className="rounded-xl border border-[var(--danger-line)] px-3 py-2 text-sm text-[var(--danger)]">
          {state.error}
        </p>
      )}
      {state?.ok && state.message && (
        <p role="status" className="text-sm text-good">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function Submit({ children, className, name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  return (
    <button type="submit" name={name} value={value} className={cn("btn btn-ink self-start", className)}>
      {children}
    </button>
  );
}
