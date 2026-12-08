import { withPageDbContext } from "@/lib/request-context";
import { requireParent } from "@/lib/auth";
import { getRules } from "@/lib/family";
import { PageHeader } from "@/components/app/Shell";
import { RulesForm, PasswordForm, SessionsPanel, DataSection } from "@/components/app/Actions";
import { db } from "@/db";
import { auditLog } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { relDate } from "@/lib/format";
import { PhotoEditor } from "@/components/app/FamilyPhotos";

export const metadata = { title: "Settings" };

async function Settings() {
  const v = await requireParent();
  const [rules, audit] = await Promise.all([getRules(v.family.id), db.select().from(auditLog).where(eq(auditLog.familyId, v.family.id)).orderBy(desc(auditLog.createdAt)).limit(15)]);
  const Section = ({ id, title, sub, children }: { id: string; title: string; sub?: string; children: React.ReactNode }) => (
    <section id={id} className="py-10 border-t border-line first:border-t-0 first:pt-0 grid gap-6 lg:grid-cols-[240px_1fr]">
      <div><h2 className="text-[18px] font-semibold">{title}</h2>{sub && <p className="text-[14px] text-ink-3 mt-1">{sub}</p>}</div>
      <div>{children}</div>
    </section>
  );
  return (
    <div className="rise">
      <PageHeader title="Settings" sub={`${v.family.name} · ${v.family.currency}`} />
      <Section id="photos" title="Family photos" sub="Add a family picture and your own profile photo. You can change or remove either one at any time.">
        <div className="grid gap-6 sm:grid-cols-2 max-w-2xl">
          <PhotoEditor scope="family" id={v.family.id} label={`${v.family.name} photo`} photoUrl={v.family.photoPath ? `/api/photos/family/${v.family.id}` : null} initials={v.family.name.slice(0, 2).toUpperCase()} />
          <PhotoEditor scope="member" id={v.member.id} label="Your profile photo" photoUrl={v.user.photoPath ? `/api/photos/member/${v.member.id}` : null} initials={v.user.displayName.slice(0, 2).toUpperCase()} />
        </div>
      </Section>
      <Section id="rules" title="Family rules" sub="Enforced by the server on every request a child makes.">
        <RulesForm currency={v.family.currency} rules={rules} />
      </Section>
      <Section id="security" title="Security" sub="Your password and where you're signed in.">
        <div className="space-y-8"><PasswordForm /><div><p className="text-[14px] font-medium mb-2">Active sessions</p><SessionsPanel /></div></div>
      </Section>
      <Section id="data" title="Your data" sub="Export or delete everything. Your call, always.">
        <DataSection familyName={v.family.name} />
      </Section>
      <Section id="audit" title="Recent account activity" sub="Who did what, and when. Kept for your protection.">
        <ul className="divide-y divide-line text-[14px] max-w-lg">
          {audit.map((a) => <li key={a.id} className="py-2 flex justify-between gap-3"><span className="font-mono text-[13px] text-ink-2">{a.action}</span><span className="text-ink-3 shrink-0">{a.ip ?? ""} · {relDate(a.createdAt)}</span></li>)}
          {!audit.length && <li className="py-2 text-ink-3">Nothing yet.</li>}
        </ul>
      </Section>
    </div>
  );
}

export default withPageDbContext(Settings);
