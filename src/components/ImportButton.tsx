"use client";
import { useRef, useTransition } from "react";
import { importAction } from "@/actions/account";
import { useToast } from "@/components/Toast";
import { cn } from "@/lib/cn";

export function ImportButton({ className, label = "Import" }: { className?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const toast = useToast();

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const fd = new FormData();
          fd.set("file", file);
          start(async () => {
            const res = await importAction(fd);
            if (res.ok) toast(`Imported ${res.data} note${res.data === 1 ? "" : "s"}.`);
            else toast(res.error, "error");
          });
        }}
      />
      <button type="button" disabled={pending} className={cn("btn btn-outline", className)} onClick={() => input.current?.click()}>
        {pending ? "Importing…" : label}
      </button>
    </>
  );
}
