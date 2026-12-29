import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { InvoiceHeader } from "@/components/invoice-header";
import { InvoicePrintButton } from "@/components/properties/invoice-print-button";
import { VoucherAutoPrint } from "@/components/properties/voucher-auto-print";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatDate, formatTaka } from "@/lib/format";
import { paymentMethodLabel } from "@/lib/payment-method";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/lib/auth/session";
import { lineCents, voucherNumber } from "@/lib/expense-voucher";
import { transactionLabel } from "@/lib/transaction-type-labels";
import { takaInWords } from "@/lib/amount-in-words";
import { ExpenseVoucherSheet, VoucherPaperPicker } from "@/components/properties/expense-voucher-sheet";
import { dhakaISO } from "@/lib/dhaka-time";

// An expense's bill (debit voucher): who was paid, line by line what for, the sum in figures and
// in words, and the signatures. Printed as two copies on A4 or the office copy alone on A5.
export default async function ExpenseVoucherPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  await requireCurrentUser();
  const { id } = await params;
  const { back } = await searchParams;
  const voucher = await prisma.expenseVoucher.findUnique({
    where: { id },
    include: {
      items: { orderBy: { position: "asc" } },
      transaction: {
        select: {
          amount: true, date: true, notes: true, method: true, type: true, expenseCategory: true,
          property: { select: { name: true } },
          unit: { select: { label: true } },
          recordedBy: { select: { name: true } },
        },
      },
    },
  });
  if (!voucher) notFound();
  const [t, nav, locale] = await Promise.all([getTranslations("Properties"), getTranslations("Nav"), getLocale()]);
  const tx = voucher.transaction;
  const number = voucherNumber(t("expenseVoucherPrefix"), voucher.year, voucher.serial);
  // Only a path inside the app, never another site.
  const backHref = back?.startsWith("/") && !back.startsWith("//") ? back : `/transactions?month=${dhakaISO(tx.date).slice(0, 7)}`;
  const place = [tx.property?.name ?? t("companyOfficeLabel"), tx.unit ? `${t("unit")} ${tx.unit.label}` : null].filter(Boolean).join(" · ");
  const isImage = voucher.receiptFileType?.startsWith("image/") ?? /\.(jpe?g|png|webp|gif)$/i.test(voucher.receiptUrl ?? "");

  const totalCents = Math.round(Number(tx.amount) * 100);
  const field = (label: string, value: React.ReactNode, className = "") => (
    <div className={`flex min-w-0 flex-wrap items-baseline gap-x-2 border-b border-dashed pb-1 ${className}`}>
      <dt className="font-semibold">{label}:</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );

  const body = (
    <article data-testid="expense-voucher" className="expense-voucher space-y-3 rounded-lg border border-sky-900/40 bg-card p-4 text-sm sm:p-6">
      <InvoiceHeader brand={nav("brand")} title={t("expenseVoucherTitle")}
        details={<p className="text-sm">{t("expenseVoucherNumber")}: <span className="font-mono text-base font-semibold tabular-nums">{number}</span></p>}>
        <address className="text-xs not-italic text-muted-foreground">
          <p>{t("cashMemoCompanyAddress")}</p>
          <p className="tabular-nums">{t("cashMemoCompanyPhone")}</p>
        </address>
      </InvoiceHeader>
      <dl className="expense-voucher-fields grid gap-x-5 gap-y-2 sm:grid-cols-3">
        {field(t("cashMemoDate"), formatDate(tx.date, locale))}
        {field(t("expenseVoucherHead"), transactionLabel(t, tx))}
        {field(t("expenseVoucherPlace"), place)}
        {field(t("expensePayeeName"), <>
          <span className="font-semibold">{voucher.payeeName ?? "—"}</span>
          {voucher.payeeContact ? <span className="ms-2 font-mono text-xs">{voucher.payeeContact}</span> : null}
        </>, "sm:col-span-3")}
        {field(t("expenseWhatFor"), tx.notes ?? "—", "sm:col-span-3")}
      </dl>
      <table className="expense-voucher-items w-full border-collapse text-start">
        <thead className="bg-muted/60">
          <tr>
            <th scope="col" className="w-10 border px-2 py-1.5 text-center">{t("expenseItemSerial")}</th>
            <th scope="col" className="border px-2 py-1.5 text-start">{t("expenseItemName")}</th>
            <th scope="col" className="w-16 border px-2 py-1.5 text-end">{t("expenseItemQuantity")}</th>
            <th scope="col" className="w-24 border px-2 py-1.5 text-end">{t("expenseItemPrice")}</th>
            <th scope="col" className="w-28 border px-2 py-1.5 text-end">{t("expenseItemTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {voucher.items.map((item, index) => {
            const quantity = Number(item.quantity);
            const price = Number(item.unitPrice);
            return (
              <tr key={item.id} className="break-inside-avoid">
                <td className="border px-2 py-1.5 text-center tabular-nums">{index + 1}</td>
                <td className="border px-2 py-1.5">{item.description}</td>
                <td className="whitespace-nowrap border px-2 py-1.5 text-end tabular-nums">{quantity.toLocaleString("en-US", { maximumFractionDigits: 3 })}</td>
                <td className="whitespace-nowrap border px-2 py-1.5 text-end tabular-nums">{formatTaka(price, 2)}</td>
                <td className="whitespace-nowrap border px-2 py-1.5 text-end tabular-nums">{formatTaka(lineCents(quantity, price) / 100, 2)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="bg-muted/30">
            <th scope="row" colSpan={4} className="border px-2 py-1.5 text-end">{t("expenseVoucherTotal")}</th>
            <td className="whitespace-nowrap border px-2 py-1.5 text-end text-base font-bold tabular-nums" data-testid="voucher-total">{formatTaka(totalCents / 100, 2)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="expense-voucher-words rounded-md border px-3 py-1.5">
        <span className="font-semibold">{t("expenseVoucherInWords")}: </span>
        <span data-testid="voucher-in-words">{takaInWords(totalCents, locale)}</span>
      </p>
      <dl className="expense-voucher-fields grid gap-x-5 gap-y-2 sm:grid-cols-2">
        {field(t("expenseVoucherMethod"), tx.method ? paymentMethodLabel(t, tx.method) : "—")}
        {field(t("expenseVoucherAttachment"), voucher.receiptUrl ? <>
          {t("expenseVoucherAttachmentBill")}
          <a href={voucher.receiptUrl} target="_blank" rel="noopener noreferrer" className="ms-2 text-primary underline print:hidden">{t("expenseReceiptView")}</a>
        </> : t("expenseVoucherAttachmentNone"))}
      </dl>
      <div className="expense-voucher-signatures grid break-inside-avoid grid-cols-3 items-end gap-4 border-b-4 border-sky-900/80 pb-2 text-center text-xs">
        <div className="flex items-end gap-2">
          <span className="expense-voucher-stamp flex size-14 shrink-0 items-center justify-center border border-dashed p-1 text-[9px] leading-tight text-muted-foreground">
            {t("expenseVoucherRevenueStamp")}
          </span>
          <div className="min-w-0 flex-1">
            <p className="mb-6 text-[10px] text-muted-foreground">{t("expenseVoucherReceivedLine")}</p>
            <p className="border-t border-dashed pt-1">{t("expenseVoucherSignReceiver")}</p>
          </div>
        </div>
        <div>
          <p className="mb-1 truncate font-medium">{tx.recordedBy?.name ?? ""}</p>
          <p className="border-t border-dashed pt-1">{t("expenseVoucherSignPreparer")}</p>
        </div>
        <p className="border-t border-dashed pt-1">{t("expenseVoucherSignApprover")}</p>
      </div>
    </article>
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
      <VoucherAutoPrint />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button variant="outline" render={<Link href={backHref} />} nativeButton={false}>{t("receiptBack")}</Button>
        <div className="flex flex-wrap items-center gap-3">
          <VoucherPaperPicker />
          <InvoicePrintButton />
        </div>
      </div>
      <ExpenseVoucherSheet lineCount={voucher.items.length}>{body}</ExpenseVoucherSheet>
      {voucher.receiptUrl && isImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded photo from any host
        <img src={voucher.receiptUrl} alt={t("expenseReceiptPhoto")} className="mt-4 w-full rounded-lg border print:hidden" />
      ) : null}
    </div>
  );
}
