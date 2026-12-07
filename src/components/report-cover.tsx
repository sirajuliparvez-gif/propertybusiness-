import Image from "next/image";

// The first sheet of a printed report: company, report name, month and what the report holds.
// Paper only; on screen the report starts with its usual header. The page header and footer
// are left off this sheet (see ReportPrintMetadata's `cover`).
export function ReportCover({ brand, title, period, details, contentsTitle, contents, note }: {
  brand: string;
  title: string;
  period: string;
  details: { label: string; value: string }[];
  contentsTitle: string;
  contents: string[];
  note?: string;
}) {
  return (
    <section aria-hidden="true" className="report-cover hidden print:flex print:min-h-[262mm] print:flex-col print:break-after-page">
      <div className="flex items-center gap-4 border-b-4 border-double border-foreground pb-4">
        <Image src="/logo.jpg" alt="" width={72} height={72} loading="eager" className="size-[72px] object-contain" />
        <p className="text-2xl font-bold tracking-tight">{brand}</p>
      </div>

      <div className="mt-[45mm]">
        <h1 className="text-4xl font-bold leading-snug">{title}</h1>
        <p className="mt-2 text-2xl">{period}</p>
        <div className="mt-6 h-1 w-24 bg-foreground" />
      </div>

      <dl className="mt-12 grid max-w-[120mm] grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {details.map((item) => (
          <div key={item.label} className="contents">
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="font-semibold">{item.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-12">
        <p className="mb-2 border-b border-foreground pb-1 text-sm font-bold">{contentsTitle}</p>
        <ol className="space-y-1 text-sm">
          {contents.map((item, index) => (
            <li key={item} className="flex gap-3">
              <span className="w-6 text-end tabular-nums">{index + 1}.</span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </div>

      {note ? <p className="mt-auto border-t pt-2 text-xs text-muted-foreground">{note}</p> : null}
    </section>
  );
}
