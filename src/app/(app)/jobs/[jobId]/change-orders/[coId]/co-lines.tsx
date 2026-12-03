"use client";

import { useTranslations } from "next-intl";
import { AddLineDialog, type CatalogChoice } from "../../estimate/add-line-dialog";
import { type Line, LineRow } from "../../estimate/line-row";
import { addCoLineFromCatalog, deleteCoLine, saveCoLine } from "../actions";

type Props = { coId: string; number: string; lines: Line[]; catalog: CatalogChoice[]; readOnly: boolean };

/** The same lines as an estimate, without rooms: every quantity is typed. */
export function CoLines({ coId, number, lines, catalog, readOnly }: Props) {
  const t = useTranslations("estimates");
  return (
    <section className="flex flex-col gap-3 rounded-lg border p-3">
      {lines.length === 0 && <p className="text-sm text-muted-foreground">{t("noItems")}</p>}
      <ul className="divide-y">
        {lines.map((line) => (
          <LineRow
            key={line.id}
            line={line}
            room={null}
            coverage={null}
            readOnly={readOnly}
            save={saveCoLine.bind(null, coId, line.id)}
            remove={() => deleteCoLine(coId, line.id)}
          />
        ))}
      </ul>
      {!readOnly && (
        <AddLineDialog
          save={saveCoLine.bind(null, coId, null)}
          addFromCatalog={(itemId) => addCoLineFromCatalog(coId, itemId)}
          roomName={number}
          room={null}
          catalog={catalog}
        />
      )}
    </section>
  );
}
