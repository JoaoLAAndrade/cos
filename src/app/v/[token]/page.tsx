import type { Metadata } from "next";
import Link from "next/link";
import { documentMetadata, InvalidLink, Notice } from "@/components/public-document";
import { formatDate, formatQty, formatUSD } from "@/lib/format";
import { type AppLocale, LOCALES, parseLocale } from "@/lib/locale";
import { documentTexts, fill } from "@/lib/pdf/layout";
import { fillGaWaiver } from "@/lib/lien-waivers/fill";
import { officeBlanks } from "@/lib/lien-waivers/incoming";
import { waiverFieldsOf } from "@/lib/lien-waivers/outgoing";
import type { Waiver } from "@/lib/lien-waivers/server";
import { billOptions } from "@/lib/portal/rules";
import { portalOrder, portalView, resolvePortal } from "@/lib/portal/server";
import { portalWaiver } from "@/lib/portal/waivers";
import { addressLines, todayIn } from "@/lib/proposals/rules";
import { type PurchaseOrder, snapshotOf } from "@/lib/purchasing/server";
import { loadLogo } from "@/lib/signing/server";
import en from "../../../../messages/en.json";
import ptBR from "../../../../messages/pt-BR.json";
import { BillForm } from "./bill-form";
import { PortalCoiForm, PortalW9Form } from "./compliance-form";
import { PoAcceptForm } from "./po-accept-form";
import { WaiverSignForm } from "./waiver-sign-form";

export async function generateMetadata({ searchParams }: PageProps<"/v/[token]">): Promise<Metadata> {
  // noindex and no-referrer; the title says nothing about whose portal it is.
  return documentMetadata(documentTexts[parseLocale((await searchParams).lang)].portal.title);
}

const card = "flex flex-col gap-1 rounded-lg border p-3";
// The field names of a W-9 and a COI are those of the office screen.
const complianceLabels = { en: en.contacts.compliance, "pt-BR": ptBR.contacts.compliance };

export default async function PortalPage({ params, searchParams }: PageProps<"/v/[token]">) {
  const { token } = await params;
  const session = await resolvePortal(token);
  if (!session) return <InvalidLink />;
  const query = await searchParams;
  const language = parseLocale(query.lang);
  const t = documentTexts[language];
  const view = await portalView(session.orgId, session.contactId);
  // An id that is not of this contact is simply not there.
  const order = typeof query.po === "string" ? await portalOrder(session, query.po) : null;
  const waiver = typeof query.waiver === "string" ? await portalWaiver(session, query.waiver) : null;
  const logo = await loadLogo({ org: { name: view.org.name, address: null, phone: null, license: null, logoPath: view.org.logo_path } });
  const href = (po: string | null, lang: AppLocale) => `/v/${token}?lang=${lang}${po ? `&po=${po}` : ""}`;
  const waiverHref = (id: string, lang: AppLocale) => `/v/${token}?lang=${lang}&waiver=${id}`;
  const usd = (cents: number) => formatUSD(cents, language);
  const date = (value: string) => formatDate(value, language);
  const when = (task: { start_on: string | null; due_on: string | null }) => {
    if (task.start_on && task.due_on) return fill(t.portal.dates, { start: date(task.start_on), due: date(task.due_on) });
    if (task.due_on) return fill(t.portal.due, { date: date(task.due_on) });
    return task.start_on && fill(t.portal.starts, { date: date(task.start_on) });
  };

  const today = todayIn("America/New_York", new Date());
  const labels = complianceLabels[language];
  const uploadTexts = { ...t.portal.upload, errors: { ...labels.errors, ...t.portal.upload.errors } };
  const options = billOptions(
    view.orders.map((o) => ({ id: o.id, jobId: o.job_id, number: o.number, jobName: snapshotOf(o).job.name })),
    t.portal.upload,
  );

  return (
    <main lang={language} className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 pb-12 break-words">
      <header className="flex flex-col gap-1 border-b-2 border-foreground pb-4">
        <nav className="flex gap-3 self-end text-sm">
          {LOCALES.map((l) => (
            <Link key={l} href={waiver ? waiverHref(waiver.id, l) : href(order?.id ?? null, l)} lang={l} aria-current={l === language ? "true" : undefined} className={l === language ? "font-semibold" : "underline"}>
              {l === "en" ? "EN" : "PT"}
            </Link>
          ))}
        </nav>
        {logo && (
          // Inline data, so no storage address (with its ids) reaches the visitor.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/${logo[0] === 0x89 ? "png" : "jpeg"};base64,${Buffer.from(logo).toString("base64")}`} alt="" className="max-h-16 max-w-48 self-start object-contain" />
        )}
        <p className="text-lg font-semibold">{view.org.name}</p>
        <h1 className="text-2xl font-bold">{t.portal.title}</h1>
        <p className="text-sm">{fill(t.portal.hello, { name: view.contact.name })}</p>
      </header>

      {waiver ? (
        <>
          <Link href={href(null, language)} className="w-fit text-sm underline">
            {t.portal.back}
          </Link>
          <WaiverDetail waiver={waiver} token={token} language={language} />
        </>
      ) : order ? (
        <>
          <Link href={href(null, language)} className="w-fit text-sm underline">
            {t.portal.back}
          </Link>
          <Order order={order} token={token} language={language} />
        </>
      ) : (
        <>
          {view.waivers.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">{t.portal.waiver.title}</h2>
              <ul data-testid="portal-waivers" className="flex flex-col gap-2">
                {view.waivers.map((w) => (
                  <li key={w.id} className={card}>
                    <div className="flex justify-between gap-3">
                      <span className="font-medium">{t.portal.waiver.forms[w.form]}</span>
                      <span className="font-medium tabular-nums">{usd(w.amount_cents)}</span>
                    </div>
                    <p className="text-sm">{w.jobs?.name}</p>
                    {w.through_date && <p className="text-sm text-muted-foreground">{fill(t.portal.waiver.through, { date: date(w.through_date) })}</p>}
                    <Link href={waiverHref(w.id, language)} className="w-fit font-medium underline">
                      {t.portal.waiver.open}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t.portal.orders}</h2>
            {view.orders.length === 0 && <p className="text-muted-foreground">{t.portal.noOrders}</p>}
            <ul data-testid="portal-orders" className="flex flex-col gap-2">
              {view.orders.map((o) => {
                const s = snapshotOf(o);
                return (
                  <li key={o.id} aria-label={o.number} className={card}>
                    <div className="flex justify-between gap-3">
                      <span className="font-medium">
                        {o.kind === "work_order" ? t.workOrderTitle : t.purchaseOrderTitle} {o.number}
                      </span>
                      <span className="font-medium tabular-nums">{usd(s.totalCents)}</span>
                    </div>
                    <p className="text-sm">{s.job.name}</p>
                    <p className="text-sm text-muted-foreground">{t.portal.status[o.status as "sent" | "accepted"]}</p>
                    <Link href={href(o.id, language)} className="w-fit font-medium underline">
                      {t.portal.open}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t.portal.bills}</h2>
            {view.bills.length === 0 && <p className="text-muted-foreground">{t.portal.noBills}</p>}
            <ul data-testid="portal-bills" className="flex flex-col gap-2">
              {view.bills.map((bill) => (
                <li key={bill.id} className={card}>
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{bill.vendor_ref ? fill(t.portal.billNumber, { number: bill.vendor_ref }) : date(bill.bill_date)}</span>
                    <span className="font-medium tabular-nums">{usd(bill.amount_cents)}</span>
                  </div>
                  <p className="text-sm">{bill.jobs?.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {date(bill.bill_date)} · {t.portal.billStatus[bill.status]}
                    {bill.paid_cents > 0 && ` · ${fill(t.portal.billPaid, { amount: usd(bill.paid_cents) })}`}
                  </p>
                </li>
              ))}
            </ul>
            {options.length > 0 ? (
              <BillForm token={token} today={today} options={options} texts={uploadTexts} />
            ) : (
              <p className="text-sm text-muted-foreground">{t.portal.upload.noOrderToBill}</p>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t.portal.upload.documentsTitle}</h2>
            <PortalW9Form token={token} today={today} labels={labels} texts={uploadTexts} />
            <PortalCoiForm token={token} today={today} labels={labels} texts={uploadTexts} />
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t.portal.tasks}</h2>
            {view.tasks.length === 0 && <p className="text-muted-foreground">{t.portal.noTasks}</p>}
            <ul data-testid="portal-tasks" className="flex flex-col gap-2">
              {view.tasks.map((task) => (
                <li key={task.id} className={card}>
                  <p className="font-medium">{task.title}</p>
                  <p className="text-sm">{[task.jobs?.name, task.jobs && addressLines(task.jobs)].filter(Boolean).join(" · ")}</p>
                  <p className="text-sm text-muted-foreground">{[when(task), t.portal.taskStatus[task.status]].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}

/** Only what was frozen when the order was sent: cost, never price. */
function Order({ order, token, language }: { order: PurchaseOrder; token: string; language: AppLocale }) {
  const s = snapshotOf(order);
  const t = documentTexts[language];
  const usd = (cents: number) => formatUSD(cents, language);
  const pdfHref = `/v/${token}/po/${order.id}/pdf`;
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold">
          {s.kind === "work_order" ? t.workOrderTitle : t.purchaseOrderTitle} {s.number}
        </h2>
        <p className="text-sm">
          {t.date}: {formatDate(s.issuedOn, language)}
        </p>
        <p className="font-medium">{s.job.name}</p>
        {s.job.address && <p className="text-sm">{s.job.address}</p>}
      </div>
      {s.scope && (
        <div>
          <h3 className="text-xs font-semibold text-muted-foreground uppercase">{t.scope}</h3>
          <p className="whitespace-pre-line">{s.scope}</p>
        </div>
      )}
      <ul data-testid="portal-po-lines" className="divide-y">
        {s.lines.map((line, i) => (
          <li key={i} className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p>{line.description}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {formatQty(line.qty, line.unit, language)} × {usd(line.unitCostCents)}
              </p>
            </div>
            <p className="font-medium tabular-nums">{usd(line.amountCents)}</p>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-t-2 border-foreground pt-3 text-xl font-bold tabular-nums">
        <span>{t.total}</span>
        <span data-testid="portal-po-total">{usd(s.totalCents)}</span>
      </p>
      {order.status === "accepted" && (
        <Notice title={t.portal.order.acceptedTitle}>
          <p className="text-sm">{t.portal.order.acceptedHelp}</p>
        </Notice>
      )}
      <a href={pdfHref} className="w-fit font-medium underline">
        {order.status === "accepted" ? t.public.downloadSigned : t.public.downloadPdf}
      </a>
      {order.status === "sent" && <PoAcceptForm key={order.id} token={token} poId={order.id} language={language} pdfHref={pdfHref} />}
    </section>
  );
}

/** The statutory text is always in English; what surrounds it follows the visitor. */
function WaiverDetail({ waiver, token, language }: { waiver: Waiver; token: string; language: AppLocale }) {
  const t = documentTexts[language];
  const texts = t.portal.waiver;
  if (waiver.status === "signed") {
    return (
      <Notice title={texts.thanksTitle}>
        <p className="text-sm">{texts.thanksHelp}</p>
      </Notice>
    );
  }
  const text = fillGaWaiver(waiver.form, waiverFieldsOf(waiver, "", ""));
  return (
    <section className="flex flex-col gap-4">
      <div data-testid="portal-waiver-text" lang="en" className="flex flex-col gap-2 text-sm">
        <h2 className="text-base font-bold">{text.title}</h2>
        {text.paragraphs.map((paragraph, i) => (
          <p key={i} className="whitespace-pre-line">{paragraph}</p>
        ))}
        <p className="font-semibold whitespace-pre-line">{text.notice}</p>
      </div>
      {officeBlanks(waiver).length > 0 ? (
        <p className="font-medium">{texts.errors.incomplete}</p>
      ) : (
        <WaiverSignForm
          key={waiver.id}
          token={token}
          waiverId={waiver.id}
          version={waiver.updated_at}
          signerAddress={waiver.signer_address ?? ""}
          texts={texts}
          padTexts={{ signature: t.public.signature, clear: t.public.clear, sending: t.public.sending }}
        />
      )}
    </section>
  );
}
