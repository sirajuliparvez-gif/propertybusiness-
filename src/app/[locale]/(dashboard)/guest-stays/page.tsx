import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getAllGuestStaysData } from "@/lib/guest-stays-data";
import { GuestStaysTable } from "@/components/properties/guest-stays-table";
import { MobileGuestStaysList } from "@/components/mobile/mobile-guest-stays-list";
import { AddGuestStayDialogGlobal } from "@/components/properties/add-guest-stay-dialog-global";
import { RoomCalendar } from "@/components/properties/room-calendar";
import { PageHeader } from "@/components/page-header";
import { SummaryCard } from "@/components/summary-card";
import { formatTaka } from "@/lib/format";

export default async function GuestStaysPage() {
  const t = await getTranslations("Properties");
  const { bookings, propertiesWithUnits, currentlyCheckedIn, todayCheckIns, todayCheckOuts, monthlyRevenue, stays } =
    await getAllGuestStaysData();

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <PageHeader
        title={t("guestStaysPageTitle")}
        subtitle={t("guestStaysPageSubtitle")}
        actions={propertiesWithUnits.length > 0 ? <AddGuestStayDialogGlobal properties={propertiesWithUnits} stays={stays} /> : null}
      />

      {propertiesWithUnits.length === 0 ? (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm">{t("guestStaysNeedHotel")}</p>
          <Button variant="outline" render={<Link href="/properties/new" />} nativeButton={false}>{t("newProperty")}</Button>
        </Card>
      ) : null}

      {/* With no hotel and no old bookings there is nothing to count or list yet. */}
      {propertiesWithUnits.length > 0 || bookings.length > 0 ? (
        <>
      <SummaryCard
        label={t("currentlyCheckedIn")}
        value={String(currentlyCheckedIn)}
        items={[
          { label: t("todayCheckIns"), value: String(todayCheckIns) },
          { label: t("todayCheckOuts"), value: String(todayCheckOuts) },
          { label: t("collectedThisMonth"), value: formatTaka(monthlyRevenue), tone: "success" },
        ]}
      />

      {propertiesWithUnits.length > 0 ? <RoomCalendar properties={propertiesWithUnits} stays={stays} /> : null}

      <MobileGuestStaysList bookings={bookings} />
      <div className="hidden md:block">
        <GuestStaysTable bookings={bookings} showPropertyColumn />
      </div>
        </>
      ) : null}
    </div>
  );
}
