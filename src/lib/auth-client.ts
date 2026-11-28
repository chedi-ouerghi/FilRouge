"use client";
import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    twoFactorClient({
      onTwoFactorRedirect() {
        // Always lands on our own /verify page, which passes `next` through safeNext before using it.
        const next = new URLSearchParams(window.location.search).get("next");
        window.location.href = next ? `/verify?next=${encodeURIComponent(next)}` : "/verify";
      },
    }),
    passkeyClient(),
  ],
});
