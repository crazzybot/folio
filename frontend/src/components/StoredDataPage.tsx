import React, { useId, useState } from "react";
import { blockedLine, deletedLine, formatBytes, lastUsedLine, moveLine, removalLine, rowLine, stateLabel, unreadableLine } from "../storedData";
import type { StoredPart, StoredRow } from "../types";
import type { StoredDataState } from "./SettingsPanel";
import panelStyles from "./SettingsPanel.module.css";
import styles from "./StoredDataPage.module.css";

const desktop = window.markdownApi;
const SHOW_LABEL = desktop?.platform === "darwin" ? "Show in Finder" : "Show in Folder";
const DATA_FOLDER = desktop?.platform === "win32" ? "%USERPROFILE%\\.folio" : "~/.folio";

type StoredApi = NonNullable<typeof desktop>["stored"];

interface StoredDataPageProps {
  data: StoredDataState;
  reload: () => Promise<void>;
}

/**
 * Settings → Stored data: what Folio keeps in ~/.folio, by folder, and
 * removing it (docs/design/stored-data.md). The main process asks before
 * anything goes, and works out the files itself: the page only names a row.
 */
export default function StoredDataPage({ data: { data, error }, reload }: StoredDataPageProps): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  /** Run `change`, which asks first, and say what became of it. */
  async function run(change: () => Promise<{ cancelled: boolean; line: string | null }>, failed: string) {
    setBusy(true);
    setMessage(null);
    try {
      const { cancelled, line } = await change();
      setMessage(line);
      if (!cancelled) await reload();
    } catch {
      setMessage(failed);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function remove(api: StoredApi, row: StoredRow, part: StoredPart) {
    await run(async () => {
      const result = await api.remove(row.id, part);
      return { cancelled: result.status === "cancelled", line: removalLine(result) };
    }, "Folio couldn’t remove the data");
  }

  async function locate(api: StoredApi, row: StoredRow) {
    await run(async () => {
      const result = await api.locate(row.id);
      return { cancelled: result.status === "cancelled", line: moveLine(result) };
    }, "Folio couldn’t move the data");
  }

  return (
    <>
      <div className={styles.intro}>
        <p>
          Folio keeps your notes, read history and messages in its own folder, <code>{DATA_FOLDER}</code>. Removing them never touches your
          documents.
        </p>
        <div className={panelStyles.row}>
          <span>{data === null ? (error ?? "Reading…") : formatBytes(data.bytes)}</span>
          <button type="button" className={panelStyles.button} onClick={() => void desktop?.stored.reveal()}>
            {SHOW_LABEL}
          </button>
        </div>
      </div>
      <p className={styles.message} role="status">
        {message}
      </p>
      {data !== null && data.rows.length === 0 && <p className={panelStyles.hint}>Nothing yet.</p>}
      <ul className={styles.rows}>
        {data?.rows.map((row) => (
          <Row
            key={row.id}
            row={row}
            disabled={busy}
            onRemove={(part) => desktop && void remove(desktop.stored, row, part)}
            onLocate={() => desktop && void locate(desktop.stored, row)}
          />
        ))}
      </ul>
      {data !== null && data.unreadable > 0 && (
        <p className={panelStyles.hint}>
          {unreadableLine(data.unreadable)}
        </p>
      )}
    </>
  );
}

interface RowProps {
  row: StoredRow;
  disabled: boolean;
  onRemove: (part: StoredPart) => void;
  onLocate: () => void;
}

function Row({ row, disabled, onRemove, onLocate }: RowProps): React.ReactElement {
  const nameId = useId();
  const state = stateLabel(row);
  const deleted = deletedLine(row);
  const blocked = blockedLine(row);
  const lastUsed = row.state === "found" ? null : lastUsedLine(row.lastUsed);
  return (
    <li className={styles.item} aria-labelledby={nameId}>
      <div className={styles.heading}>
        <span id={nameId} className={styles.name}>
          {row.name ?? "Other documents"}
        </span>
        {state !== null && <span className={styles.state}>{state}</span>}
      </div>
      {row.folder === null ? (
        <span className={panelStyles.hint}>Not in a folder you opened in Folio</span>
      ) : (
        <span className={panelStyles.path} title={row.folder}>
          <bdi>{row.folder}</bdi>
        </span>
      )}
      <div className={styles.line}>
        <span>
          {rowLine(row)}
          {lastUsed !== null && <span className={styles.detail}>{lastUsed}</span>}
          {blocked !== null && <span className={styles.detail}>{blocked}</span>}
        </span>
        {blocked === null && (
          <span className={styles.actions}>
            {row.state !== "found" && (
              <button
                type="button"
                className={panelStyles.button}
                disabled={disabled}
                onClick={onLocate}
                aria-label={`Locate ${row.name ?? "the folder"}…`}
                title="The folder was moved or renamed: choose where it is now, to keep its notes"
              >
                Locate…
              </button>
            )}
            <button
              type="button"
              className={panelStyles.button}
              disabled={disabled}
              onClick={() => onRemove("all")}
              aria-label={`Remove the data of ${row.name ?? "other documents"}…`}
            >
              Remove…
            </button>
          </span>
        )}
      </div>
      {deleted !== null && (
        <div className={styles.line}>
          <span>{deleted}</span>
          <button
            type="button"
            className={panelStyles.button}
            disabled={disabled}
            onClick={() => onRemove("deleted")}
            aria-label={`Remove the data of deleted documents in ${row.name ?? "other documents"}…`}
          >
            Remove deleted…
          </button>
        </div>
      )}
    </li>
  );
}
