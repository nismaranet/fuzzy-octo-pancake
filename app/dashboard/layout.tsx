import DashboardSidebar from "@/components/DashboardSidebar";
import DriverAccessBlocker from "@/components/DriverAccessBlocker";
import { getSeasonPassFeatureStatus } from "@/lib/seasonPass";
import { getWebConfig, isWebOwner } from "@/lib/webConfig";
import { getStoringAccessForUser } from "@/lib/storingAuth";
import clientPromise from "@/lib/mongodb";

import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: {
    template: "%s - Dashboard Nismara",
    default: "Dashboard Driver - Nismara Transport",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect("/login");
  }

  // Jika bukan driver dan bukan manager/admin, blokir akses total dari layout
  if (!session.user?.isDriver && session.user?.role !== "manager" && session.user?.role !== "admin") {
    return (
      <>
        <DriverAccessBlocker session={session as any} />

      </>
    );
  }

  const [featureStatus, isOwner, webConfig, storingAccess] = await Promise.all([
    getSeasonPassFeatureStatus(),
    isWebOwner(session.user?.discordId),
    getWebConfig(),
    getStoringAccessForUser(
      session.user?.discordId ? String(session.user.discordId) : null,
      session.user?.role,
      {
        checkDiscordLive: false,
      }
    ),
  ]);

  let hasRemainingStoringOrders = false;
  if (storingAccess.canAccessPortal && !webConfig.storingUnit.enabled) {
    try {
      const client = await clientPromise;
      const cnt = await client
        .db()
        .collection("fleetmaintenanceorders")
        .countDocuments({
          serviceMode: { $in: ["storing_parts", "storing_towing"] },
          status: {
            $in: [
              "open_for_storing",
              "storing_claimed",
              "storing_in_transit",
              "ready_to_service",
            ],
          },
        });
      hasRemainingStoringOrders = cnt > 0;
    } catch {
      hasRemainingStoringOrders = false;
    }
  }

  const showStoringMenu =
    storingAccess.canManageCrew ||
    (storingAccess.canAccessPortal &&
      (webConfig.storingUnit.enabled || hasRemainingStoringOrders));

  return (
    <>
      <div className="flex flex-col xl:flex-row w-full min-h-[calc(100vh-5rem)]">
        {/* Sidebar Navigation */}
        <DashboardSidebar
          userRole={session.user?.role}
          isOwner={isOwner}
          isSeasonPassEnabled={featureStatus.isEnabled}
          isTrackerEnabled={Boolean(session.user?.test_participation)}
          showStoringMenu={showStoringMenu}
          storingRole={storingAccess.tier}
        />

        {/* Main Content Area */}
        <div className="flex-1 w-full overflow-x-hidden bg-background p-4 md:p-6 lg:p-8 pb-24 xl:pb-8">
          {children}
        </div>
      </div>
    </>
  );
}