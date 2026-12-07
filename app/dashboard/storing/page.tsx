import React from "react";
import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import StoringPortalClient from "./StoringPortalClient";

export const metadata = {
  title: "Divisi Storing Unit",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function StoringPortalPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.discordId) {
    redirect("/login");
  }

  const access = await getStoringAccessForUser(
    String(session.user.discordId),
    session.user.role
  );

  if (!access.canAccessPortal) {
    redirect("/dashboard");
  }

  return (
    <StoringPortalClient
      currentDiscordId={String(session.user.discordId)}
      initialAccess={access}
    />
  );
}
