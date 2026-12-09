import React from "react";
import { PART_LABELS, unitKind, unitStateText } from "../frameworks";
import type { FrameworkUnit } from "../frameworks";
import type { DocumentMeta } from "../types";
import StatusIcon from "./StatusIcon";
import styles from "./UnitParts.module.css";

interface UnitPartsProps {
  /** The document shown: one of the unit's parts. */
  doc: DocumentMeta;
  unit: FrameworkUnit;
  documents: readonly DocumentMeta[];
  onOpenDocument?: ((id: string, anchor: string | null) => void) | undefined;
}

/**
 * Above a spec-kit feature's or OpenSpec change's document: its part and
 * the unit ("Plan · 001-albums"), then the unit's other parts, each a link
 * (framework-presets.md §2).
 */
export default function UnitParts({ doc, unit, documents, onOpenDocument }: UnitPartsProps): React.ReactElement {
  const byId = new Map(documents.map((d) => [d.id, d]));
  const part = doc.framework?.part ?? "other";
  const state = unitStateText(unit);
  // Several files of one part (checklists, reference) are told apart by name
  const counts = new Map<string, number>();
  for (const p of unit.parts) counts.set(p.part, (counts.get(p.part) ?? 0) + 1);
  const labelOf = (id: string, partName: keyof typeof PART_LABELS) => {
    const name = byId.get(id)?.filename.replace(/\.(md|markdown)$/i, "");
    return (counts.get(partName) ?? 0) > 1 && name !== undefined ? name : PART_LABELS[partName];
  };
  return (
    <nav className={styles.unit} aria-label={`${unitKind(unit)} ${unit.name}`}>
      <span className={styles.here} title={state ?? undefined}>
        {unit.status !== null && <StatusIcon status={unit.status} className={styles.icon} />}
        {labelOf(doc.id, part)} · {unit.name}
      </span>
      {unit.parts
        .filter((p) => p.id !== doc.id && byId.has(p.id))
        .map((p) => (
          <button
            key={p.id}
            type="button"
            className={styles.part}
            onClick={() => onOpenDocument?.(p.id, null)}
            disabled={onOpenDocument === undefined}
            title={byId.get(p.id)?.location}
          >
            {labelOf(p.id, p.part)}
          </button>
        ))}
    </nav>
  );
}
