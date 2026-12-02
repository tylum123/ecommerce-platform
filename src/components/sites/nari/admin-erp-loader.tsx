"use client";

import dynamic from "next/dynamic";
import type { AuthSessionUser } from "@/lib/auth";
import { AdminErpSkeleton } from "@/components/sites/nari/ui-skeletons";

const AdminErpView = dynamic(
  () =>
    import("@/components/sites/nari/admin-erp-view").then(
      (mod) => mod.AdminErpView,
    ),
  {
    loading: () => <AdminErpSkeleton />,
  },
);

export function AdminErpLoader({
  initialSession,
  permissions,
  initialTab,
}: {
  initialSession?: AuthSessionUser;
  permissions?: string[];
  initialTab?: string;
}) {
  return (
    <AdminErpView
      initialSession={initialSession}
      permissions={permissions}
      initialTab={initialTab}
    />
  );
}
