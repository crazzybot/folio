import React from "react";
import { approvalStep } from "../../../packages/core/src/presets";
import { PART_LABELS, unitKind, unitStateText } from "../frameworks";
import type { FrameworkUnit, UnitApproval } from "../frameworks";
import type { DocumentMeta } from "../types";
import StatusIcon from "./StatusIcon";
import styles from "./UnitParts.module.css";

interface UnitPartsProps {
  /** The document shown: one of the unit's parts. */
  doc: DocumentMeta;
  unit: FrameworkUnit;
  documents: readonly DocumentMeta[];
  onOpenDocument?: ((id: string, anchor: string | null) => void) | undefined;
  /** Approve the unit: its next step goes to the agent (framework-presets.md §5). */
  approval?: UnitApproval | undefined;
  className?: string | undefined;
}

/**
 * Above a spec-kit feature's or OpenSpec change's document: its part and
 * the unit ("Plan · 001-albums"), then the unit's other parts, each a link
 * (framework-presets.md §2).
 */
export default function UnitParts({ doc, unit, documents, onOpenDocument, approval, className }: UnitPartsProps): React.ReactElement {
  const next = approvalStep(unit);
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
    <nav className={className === undefined ? styles.unit : `${styles.unit} ${className}`} aria-label={`${unitKind(unit)} ${unit.name}`}>
      {/* The links wrap within their own column, so Approve stays at the top right */}
      <div className={styles.parts}>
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
      </div>
      {approval !== undefined && next !== null && unit.main !== null && (
        <span className={styles.approveSlot}>
          {approval.asked(unit) ? (
            <span className={styles.asked} title={`Asked of the agent: ${next.step}`}>
              {next.label === "Approve" ? "Approved" : `${next.label}: asked`}
            </span>
          ) : (
            <button
              type="button"
              className={styles.approve}
              onClick={() => approval.approve(unit)}
              title={`Ask the agent to ${next.step}`}
            >
              {next.label}
            </button>
          )}
        </span>
      )}
    </nav>
  );
}
