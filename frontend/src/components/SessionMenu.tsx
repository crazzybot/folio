import React from "react";
import { sessionLabels, severalRecipients } from "../agents";
import type { Recipients } from "../agents";
import styles from "./SessionMenu.module.css";

/**
 * Which session a note goes to, beside Send, when several are in a review
 * loop on the document (docs/design/review-loop.md, Several sessions).
 * Nothing with one: there's no choice to make.
 */
export default function SessionMenu({ recipients }: { recipients: Recipients | null }): React.ReactElement | null {
  if (recipients === null || !severalRecipients(recipients)) return null;
  const labels = sessionLabels(recipients.sessions);
  return (
    <select
      className={styles.menu}
      value={recipients.to.pid}
      onChange={(e) => recipients.onChoose(Number(e.target.value))}
      aria-label="Send to"
      title={`Send to ${labels.get(recipients.to.pid) ?? recipients.to.client}`}
    >
      {recipients.sessions.map((s) => (
        <option key={s.pid} value={s.pid}>
          {labels.get(s.pid)}
        </option>
      ))}
    </select>
  );
}
