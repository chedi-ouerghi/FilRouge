import { createOrganizationAction } from "@/actions/org";
import { ActionForm } from "@/components/ActionForm";

/** Shown on team pages while the user is in their personal space. */
export function NoOrganization({ title }: { title: string }) {
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-5 px-5 py-7">
      <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{title}</h1>
      <section className="card flex flex-col gap-4 p-5">
        <p className="text-[15px] text-muted">
          The equipment registry is shared by a team, so it lives in an organization. Your personal space (health, people, your own notes) stays private and separate.
        </p>
        <ActionForm action={createOrganizationAction} label="Create an organization">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="org-name" className="label">Organization name</label>
              <input id="org-name" name="name" className="field" required minLength={2} maxLength={120} placeholder="Clinique El Amen" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="org-tz" className="label">Time zone</label>
              <input id="org-tz" name="timeZone" className="field" defaultValue="Africa/Tunis" />
            </div>
          </div>
          <button type="submit" className="btn btn-ink self-start">Create organization</button>
        </ActionForm>
      </section>
    </main>
  );
}
