import clientPromise from "@/lib/mongodb";
import HomeEventsCalendar, { CalendarEvent } from "./HomeEventsCalendar";
import { slugify } from "@/lib/utils";

export default async function HomeEventsWrapper() {
  const client = await clientPromise;
  const db = client.db();

  const now = new Date();
  // Ambil event dari 1 bulan lalu hingga 2 bulan ke depan untuk efisiensi
  const startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  // Jalankan query secara paralel agar cepat
  const [convoys, contracts, boosts, coupons, goals, giveaways] = await Promise.all([
    db.collection("convoylobby").find({}).toArray(),
    db.collection("contracts").find({}).toArray(),
    db.collection("ncevents").find({}).toArray(), // NC Boosts events
    db.collection("coupons").find({}).toArray(),
    db.collection("communitygoals").find({}).toArray(),
    db
      .collection("giveaways")
      .find({ status: { $in: ["scheduled", "ongoing", "drawing", "completed"] } })
      .toArray(),
  ]);

  const events: CalendarEvent[] = [];

  // 1. CONVOYS
  convoys.forEach(c => {
    if (c.meetupDate) {
      events.push({
        id: c._id.toString(),
        title: c.convoyName || "Convoy Mabar",
        type: "convoy",
        date: new Date(c.meetupDate),
        href: `/convoy/${c.convoyUri}`,
        imageUrl: c.imageUrl,
      });
    }
  });

  // 2. SPECIAL CONTRACTS
  contracts.forEach(c => {
    const title = c.contractName || c.title || "Special Contract";
    const slug = c.slug || slugify(title);
    const startDate = c.startDate || c.startAt || c.setAt || c.createdAt || c.endAt;
    const endDate = c.endAt || c.startDate || c.setAt || c.createdAt;

    if (startDate || endDate) {
      events.push({
        id: c._id.toString(),
        title,
        type: "contract",
        date: new Date(startDate || endDate),
        endDate: endDate ? new Date(endDate) : undefined,
        href: `/special-contracts/${slug}`,
        imageUrl: c.imageUrl,
      });
    }
  });

  // 3. NC BOOSTS (ncevents)
  boosts.forEach(b => {
    const boostPercent = Math.round(Number(b.multiplier || 0) * 100);
    const title = b.nameEvent
      ? `${b.nameEvent} (+${boostPercent}% NC)`
      : `+${boostPercent}% NC Boost Event`;
    const startDate = b.startDate || b.setAt || b.createdAt || b.endAt;
    const endDate = b.endAt || startDate;

    if (startDate || endDate) {
      events.push({
        id: b._id.toString(),
        title,
        type: "boost",
        date: new Date(startDate || endDate),
        endDate: endDate ? new Date(endDate) : undefined,
        href: `/currency-boost/${b.slug || slugify(b.nameEvent || "boost")}`,
        imageUrl: b.imageUrl,
      });
    }
  });

  // 4. COUPONS
  coupons.forEach(c => {
    const endDt = c.endDate || c.expiredAt;
    const startDt = c.startDate || c.createdAt || endDt;
    if (startDt || endDt) {
      const couponSlug =
        c.slug || slugify(c.nameCoupon || c.codeCoupon || c.code || "coupon");
      events.push({
        id: c._id.toString(),
        title: c.nameCoupon
          ? `Kupon: ${c.nameCoupon}`
          : `Kupon Spesial: ${c.codeCoupon || c.code || "Event"}`,
        type: "coupon",
        date: new Date(startDt || endDt),
        endDate: endDt ? new Date(endDt) : undefined,
        href: `/coupons/${couponSlug}`,
        imageUrl: c.imageUrl || undefined,
      });
    }
  });

  // 5. COMMUNITY GOALS
  goals.forEach(g => {
    if (g.endAt) {
      events.push({
        id: g._id.toString(),
        title: g.title || "Community Goal",
        type: "goal",
        date: new Date(g.startAt || g.endAt),
        endDate: new Date(g.endAt),
        href: `/community-goals/${g.slug}`,
        imageUrl: g.imageUrl,
      });
    }
  });

  // 6. GIVEAWAYS
  giveaways.forEach(g => {
    const startDt = g.startDate ? new Date(g.startDate) : null;
    const endDt = g.endDate ? new Date(g.endDate) : null;
    const drawDt = g.drawDate ? new Date(g.drawDate) : null;
    const href = `/giveaways/${g.slug || slugify(g.title || "giveaway")}`;

    if (startDt || endDt) {
      events.push({
        id: g._id.toString(),
        title: g.title || "Giveaway Nismara",
        type: "giveaway",
        date: startDt || endDt!,
        endDate: endDt || undefined,
        href,
        imageUrl: g.bannerUrl || undefined,
      });
    }

    if (drawDt && endDt) {
      const endDayWib = endDt.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
      const drawDayWib = drawDt.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
      if (drawDayWib > endDayWib) {
        events.push({
          id: `${g._id.toString()}-draw`,
          title: `Pengundian: ${g.title || "Giveaway"}`,
          type: "giveaway",
          date: drawDt,
          href,
          imageUrl: g.bannerUrl || undefined,
        });
      }
    }
  });

  return <HomeEventsCalendar events={events} />;
}
