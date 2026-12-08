import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { withPageDbContext } from "@/lib/request-context";
import { AppShell } from "@/components/app/Shell";

export const dynamic = "force-dynamic";

async function ChildLayout({ children }: { children: ReactNode }) {
  const v = await getViewer();
  if (!v) redirect("/login");
  if (v.member.role !== "child") redirect("/app");
  const nav = [
    { href: "/me", label: "Home", icon: "LayoutGrid" },
    { href: "/me/goals", label: "My goals", icon: "Target" },
    { href: "/me/money", label: "My money", icon: "Wallet" },
    { href: "/me/learn", label: "Learn", icon: "BookOpen" },
    { href: "/me/achievements", label: "Achievements", icon: "Award" },
    { href: "/me/journal", label: "Journal", icon: "PenLine" },
  ];
  return <AppShell nav={nav} user={v.user.displayName} family={v.family.name} roleLabel="Member" userPhotoUrl={v.user.photoPath ? `/api/photos/member/${v.member.id}` : null} familyPhotoUrl={v.family.photoPath ? `/api/photos/family/${v.family.id}` : null}>{children}</AppShell>;
}

export default withPageDbContext(ChildLayout);
