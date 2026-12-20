import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DesktopSettings } from "../desktop";
import { DOC_STYLES, FONT_SIZES, READING_WIDTHS } from "../readerPrefs";
import type { DocStyle, FontSize, ReadingWidth } from "../readerPrefs";
import { defaultIntro } from "../reviewNotes";
import { PRESETS } from "../../../packages/core/src/presets";
import type { FrameworkPreset } from "../../../packages/core/src/presets";
import { copyText } from "./SendNotesDialog";
import StoredDataPage from "./StoredDataPage";
import { storedSummary, unusedLine } from "../storedData";
import type { StoredData } from "../types";
import { THEME_OPTIONS } from "../theme";
import type { ThemePreference } from "../theme";
import styles from "./SettingsPanel.module.css";

const desktop = window.markdownApi;
const IS_MAC = desktop?.platform === "darwin";
// A browser tab served by the Folio server: the shared settings, without the
// desktop's own (the folder, the editor, Stored data, the agent panel)
const BROWSER = desktop?.browser === true;

interface SettingsPanelProps {
  onClose: () => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  docStyle: DocStyle["id"];
  onDocStyleChange: (id: DocStyle["id"]) => void;
  readingWidth: ReadingWidth["id"];
  onReadingWidthChange: (id: ReadingWidth["id"]) => void;
  fontSize: FontSize["id"];
  onFontSizeChange: (id: FontSize["id"]) => void;
  smartValues: boolean;
  onSmartValuesChange: (on: boolean) => void;
  groupByFolder: boolean;
  onGroupByFolderChange: (on: boolean) => void;
  outlinePinned: boolean;
  onOutlinePinnedChange: (on: boolean) => void;
  searchDocumentText: boolean;
  onSearchDocumentTextChange: (on: boolean) => void;
  reviewIntroOn: boolean;
  onReviewIntroOnChange: (on: boolean) => void;
  /** Custom wording; "" for the default. */
  reviewIntro: string;
  onReviewIntroChange: (text: string) => void;
  /** The framework layouts found in the workspace (frameworks.ts detectedPresets). */
  frameworks: readonly FrameworkPreset[];
}

/**
 * Settings (⌘, / the gear in the status bar): the view preferences, shared
 * with the header and sidebar controls, and in the desktop app the
 * workspace, scanning and editor settings kept in settings.json.
 */
export default function SettingsPanel(props: SettingsPanelProps): React.ReactElement {
  const { onClose } = props;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Stored data is a page of its own in the dialog: its list can be long
  const [page, setPage] = useState<"settings" | "stored">("settings");
  const [stored, reloadStored] = useStoredData();
  const manageRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  function showPage(next: "settings" | "stored") {
    // At once, so the button to focus is there
    flushSync(() => setPage(next));
    if (next === "stored") {
      bodyRef.current?.scrollTo(0, 0);
      backRef.current?.focus();
    } else {
      manageRef.current?.focus();
    }
  }

  // Focus the dialog; give focus back to what opened it on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // The first setting (the theme's selected option), not the close button
    // (querySelector with a list returns the first in document order, so ask in turn)
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>("[role=radio][tabindex='0']") ?? dialog?.querySelector<HTMLElement>("button"))?.focus();
    return () => opener?.focus();
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    // Keep Tab inside the dialog
    if (e.key !== "Tab") return;
    const focusable = [
      ...(dialogRef.current?.querySelectorAll<HTMLElement>("button, input, [tabindex='0']") ?? []),
    ].filter((el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0); // Not the hidden page's
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }

  return (
    <div className={styles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          {page === "stored" && (
            <button
              ref={backRef}
              type="button"
              className={styles.closeBtn}
              onClick={() => showPage("settings")}
              aria-label="Back to settings"
              title="Back to settings"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                <path d="M10 3L5 8l5 5" strokeWidth="1.3" />
              </svg>
            </button>
          )}
          <h2 id={titleId} className={styles.title}>
            {page === "stored" ? "Stored data" : "Settings"}
          </h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close settings" title="Close (Escape)">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.3" />
            </svg>
          </button>
        </header>

        <div ref={bodyRef} className={styles.body}>
          {page === "stored" && <StoredDataPage data={stored} reload={reloadStored} />}
          {/* Hidden, not unmounted: what's typed in a setting stays */}
          <div hidden={page === "stored"}>
            <Section title="Appearance">
              <Choice label="Theme" options={THEME_OPTIONS} value={props.theme} onChange={props.onThemeChange} />
              <Choice label="Document style" options={DOC_STYLES} value={props.docStyle} onChange={props.onDocStyleChange} />
              <Choice label="Reading width" options={READING_WIDTHS} value={props.readingWidth} onChange={props.onReadingWidthChange} />
              <Choice label="Font size" options={FONT_SIZES} value={props.fontSize} onChange={props.onFontSizeChange} />
              <Toggle
                label="Smart values: a chip and a card for colours in code"
                checked={props.smartValues}
                onChange={props.onSmartValuesChange}
              />
            </Section>

            <Section title="Sidebar and outline">
              <Toggle label="Group documents by folder" checked={props.groupByFolder} onChange={props.onGroupByFolderChange} />
              <Toggle label="Pin the outline beside the document" checked={props.outlinePinned} onChange={props.onOutlinePinnedChange} />
              <Toggle
                label="Search document text, not just titles and headings"
                hint={IS_MAC ? "Also ⇧⌘F" : "Also Ctrl+Shift+F"}
                checked={props.searchDocumentText}
                onChange={props.onSearchDocumentTextChange}
              />
            </Section>

            <Section title="Review notes">
              <Toggle
                label="Start copied review notes with instructions for the agent"
                checked={props.reviewIntroOn}
                onChange={props.onReviewIntroOnChange}
              />
              {props.reviewIntroOn && (
                <TextSetting
                  label="Instructions"
                  hint="Empty for the default; {documents} is the file name or “3 documents”"
                  placeholder={defaultIntro([{ name: "{documents}" }])}
                  value={props.reviewIntro}
                  onCommit={props.onReviewIntroChange}
                />
              )}
            </Section>

            {/* The demo keeps its marks in the page, where an agent can't reach them */}
            {desktop && !BROWSER && <AgentsSection />}
            {desktop && (
              <DesktopSettingsSections
                frameworks={props.frameworks}
                storedData={BROWSER ? (
                  <Section title="Stored data">
                    <div className={styles.row}>
                      <span className={styles.label}>
                        What Folio keeps for each folder
                        <span className={styles.hint}>See and remove it in the Folio desktop app, under Settings</span>
                      </span>
                    </div>
                  </Section>
                ) : 
                  <Section title="Stored data">
                    <div className={styles.row}>
                      <span className={styles.label}>
                        {stored.data === null ? (stored.error ?? "Reading…") : storedSummary(stored.data)}
                        {stored.data !== null && stored.data.longUnused > 0 && (
                          <span className={styles.hint}>{unusedLine(stored.data.longUnused)}</span>
                        )}
                      </span>
                      <button ref={manageRef} type="button" className={styles.button} onClick={() => showPage("stored")}>
                        Manage…
                      </button>
                    </div>
                  </Section>
                }
              />
            )}
            {/* The desktop app has them under Help → Third-Party Licenses */}
            {(!desktop || BROWSER) && (
              <footer className={styles.footer}>
                <a
                  className={styles.linkBtn}
                  href={`${import.meta.env.BASE_URL}third-party-licenses.txt`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Third-party licenses
                </a>
              </footer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Desktop: stored data ────────────────────────────────────────────────────

export interface StoredDataState {
  data: StoredData | null;
  error: string | null;
}

/** What Folio keeps in ~/.folio, read when the panel opens, and how to read it again. */
function useStoredData(): [StoredDataState, () => Promise<void>] {
  const [state, setState] = useState<StoredDataState>({ data: null, error: null });
  // Reads can finish out of order: only the latest counts
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!desktop) return;
    const read = ++latest.current;
    const next = await desktop.stored.list().then(
      (data) => ({ data, error: null }),
      () => ({ data: null, error: "Folio couldn't read its data folder" }),
    );
    if (read === latest.current) setState(next);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return [state, reload];
}

// ─── Desktop: coding agents ──────────────────────────────────────────────────

// Two copies, not one: Claude Code runs only the first line of a paste
const CLAUDE_CODE_SETUP = ["/plugin marketplace add crazzybot/folio", "/plugin install folio@folio"];

/** Lets the review loop's background wait run without a prompt each round. */
const WAIT_PERMISSION_RULE = "Bash(~/.folio/bin/folio-wait *)";

// Written out rather than JSON.stringify'd: one line per server reads better
const MCP_SERVERS_SETUP = `{
  "mcpServers": {
    "folio": { "command": "npx", "args": ["-y", "@crazzybot/folio-mcp"] }
  }
}`;

/** How to connect an agent to Folio's MCP server, to copy into the agent. */
function AgentsSection(): React.ReactElement {
  const [settings, setSettings] = useDesktopSettings();
  const api = desktop?.settings;
  return (
    <Section title="Coding agents">
      <ClaudeCodeSteps />
      {api && settings !== null && (
        <Toggle
          label="Start the agent panel's Claude Code in the review loop"
          hint="Each new session waits for the notes you send, once Folio's plugin is installed. Stop review loop ends it for that session"
          checked={settings.agentPanelReviewLoop}
          onChange={(on) => void api.set({ agentPanelReviewLoop: on }).then(setSettings)}
        />
      )}
      <Snippet
        label="Other agents"
        hint="Cursor, Codex and other MCP clients: add to their MCP settings. Needs Node 20.19 or later"
        text={MCP_SERVERS_SETUP}
      />
    </Section>
  );
}

type ClaudeSetup = Awaited<ReturnType<NonNullable<typeof desktop>["agentPanel"]["setup"]>>;

/**
 * Claude Code's setup, as the agent panel's strip shows it: each step ticked
 * when Folio finds it done in Claude Code's files (desktop/src/agentSetup.ts),
 * read again when Settings opens.
 */
function ClaudeCodeSteps(): React.ReactElement {
  const [setup, setSetup] = useState<ClaudeSetup | null>(null);
  useEffect(() => {
    let cancelled = false;
    void desktop?.agentPanel.setup().then((value) => {
      if (!cancelled) setSetup(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const shortcut = IS_MAC ? "⌘J" : "Ctrl+J";
  return (
    <div className={styles.block}>
      <div className={styles.blockHeader}>
        <span className={styles.label}>
          Claude Code
          <span className={styles.hint}>Then /folio:review-loop has it address the notes you send and answer each one</span>
        </span>
      </div>
      <ol className={styles.steps} aria-label="Claude Code setup">
        <SetupStep done={setup?.claude ?? false} label="Claude Code" hint={`Open the agent panel (${shortcut}): it runs Claude Code`} />
        <SetupStep
          done={setup?.plugin ?? false}
          label="Folio plugin"
          hint="Paste each command in the panel and press Enter, one at a time"
          copies={CLAUDE_CODE_SETUP}
        />
        <SetupStep
          done={setup?.waitAllowed ?? false}
          label="No prompt each round (optional)"
          hint="Paste the rule in /permissions → Allow"
          copies={[WAIT_PERMISSION_RULE]}
        />
      </ol>
    </div>
  );
}

/** One step of Claude Code's setup: ticked when done, else how to do it and what to copy for it. */
function SetupStep({ done, label, hint, copies = [] }: { done: boolean; label: string; hint: string; copies?: string[] }): React.ReactElement {
  return (
    <li className={styles.step} data-done={done}>
      <span className={styles.tick} aria-label={done ? "Done" : "Not done"} role="img">
        <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M2.5 7.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className={styles.label}>
        {label}
        {!done && <span className={styles.hint}>{hint}</span>}
      </span>
      {!done &&
        copies.map((text, index) => (
          <StepCopy key={text} text={text} label={copies.length > 1 ? `${label} command ${index + 1}` : label} />
        ))}
    </li>
  );
}

/** A line to paste for a setup step, with its Copy button. */
function StepCopy({ text, label }: { text: string; label: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className={styles.stepCopy}>
      <pre className={`${styles.snippet} ${styles.stepSnippet}`}>{text}</pre>
      <button type="button" className={styles.button} onClick={() => void copyText(text).then(setCopied)} aria-label={`Copy ${label}`}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** Setup text to paste elsewhere, with a Copy button. */
function Snippet({ label, hint, text }: { label: string; hint: string; text: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className={styles.block}>
      <div className={styles.blockHeader}>
        <span className={styles.label}>
          {label}
          <span className={styles.hint}>{hint}</span>
        </span>
        <button
          type="button"
          className={styles.button}
          onClick={() => void copyText(text).then(setCopied)}
          aria-label={`Copy ${label} setup`}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className={styles.snippet}>{text}</pre>
    </div>
  );
}

// ─── Desktop: settings.json ──────────────────────────────────────────────────

/** "Found: spec-kit (checked with 1.4.8)", or that there's none. */
function frameworksHint(found: readonly FrameworkPreset[]): string {
  if (found.length === 0) return "None found in this folder";
  return `Found: ${found.map((preset) => `${PRESETS[preset].name} (checked with ${PRESETS[preset].checkedVersion})`).join(", ")}`;
}

interface DesktopSectionsProps {
  frameworks: readonly FrameworkPreset[];
  /** Its section, last before the link to settings.json. */
  storedData: React.ReactNode;
}

/** The desktop settings, following changes made elsewhere: settings.json, Open Folder…, another section. */
function useDesktopSettings(): [DesktopSettings | null, (settings: DesktopSettings) => void] {
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const api = desktop?.settings;
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    void api.get().then((s) => {
      if (!cancelled) setSettings(s);
    });
    // Also follows changes made elsewhere: settings.json, Open Folder…
    const unsubscribe = api.onChange(setSettings);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [api]);
  return [settings, setSettings];
}

function DesktopSettingsSections({ frameworks, storedData }: DesktopSectionsProps): React.ReactElement | null {
  const [settings, setSettings] = useDesktopSettings();
  const api = desktop?.settings;

  if (!api || settings === null) return null;
  const update = (patch: Parameters<typeof api.set>[0]) => void api.set(patch).then(setSettings);

  return (
    <>
      <Section title="Workspace">
        <div className={styles.row}>
          <span className={styles.label}>Folder</span>
          <div className={styles.folderRow}>
            <span className={styles.path} title={settings.workspace ?? undefined}>
              {/* Isolated left-to-right, so the right-to-left cut doesn't move the leading "/" */}
              <bdi>{settings.workspace ?? "None chosen"}</bdi>
            </span>
            {/* A tab stays on the folder its agent opened */}
            {!BROWSER && (
              <button type="button" className={styles.button} onClick={() => void api.chooseWorkspace()}>
                Change…
              </button>
            )}
          </div>
        </div>
        <SkipDirs
          value={settings.skipDirs}
          defaults={settings.defaultSkipDirs}
          onChange={(skipDirs) => update({ skipDirs })}
        />
        <ScanDepth value={settings.maxDepth} onChange={(maxDepth) => update({ maxDepth })} />
        <Toggle
          label="Read spec-kit and OpenSpec folders as features and changes"
          {...(settings.frameworks ? { hint: frameworksHint(frameworks) } : {})}
          checked={settings.frameworks}
          onChange={(on) => update({ frameworks: on })}
        />
      </Section>

      {!BROWSER && (
        <Section title="Editor">
          <TextSetting
            label="Open in Editor uses"
            hint={IS_MAC ? 'An app name, e.g. "Cursor"' : 'A command, e.g. "code"'}
            placeholder={settings.detectedEditor ?? (IS_MAC ? "Default text editor" : "Default app")}
            value={settings.editor ?? ""}
            onCommit={(value) => update({ editor: value.trim() === "" ? null : value.trim() })}
          />
          <div className={styles.row}>
            <span className={styles.label}>Custom CSS</span>
            <button type="button" className={styles.button} onClick={() => void api.editCustomCss()}>
              Edit custom.css…
            </button>
          </div>
        </Section>
      )}

      {storedData}

      {!BROWSER && (
        <footer className={styles.footer}>
          <button type="button" className={styles.linkBtn} onClick={() => void api.openFile()}>
            Open settings.json
          </button>
        </footer>
      )}
    </>
  );
}

// ─── Building blocks ─────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      {children}
    </section>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}

/** A segmented radio group: one button per option, arrow keys move between them. */
function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>): React.ReactElement {
  const labelId = useId();
  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    if (next === undefined) return;
    onChange(next.id);
    (e.currentTarget.parentElement?.children[(index + step + options.length) % options.length] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className={styles.row}>
      <span id={labelId} className={styles.label}>
        {label}
      </span>
      <div className={styles.segmented} role="radiogroup" aria-labelledby={labelId}>
        {options.map((option, i) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={option.id === value}
            tabIndex={option.id === value ? 0 : -1}
            className={styles.segment}
            onClick={() => onChange(option.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface ToggleProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}

function Toggle({ label, hint, checked, onChange }: ToggleProps): React.ReactElement {
  const id = useId();
  return (
    <div className={styles.row}>
      <label htmlFor={id} className={styles.toggleLabel}>
        {label}
        {hint && <span className={styles.hint}>{hint}</span>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className={styles.switch}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

interface TextSettingProps {
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  onCommit: (value: string) => void;
}

/** A text field saved when it loses focus or on Enter. */
function TextSetting({ label, hint, placeholder, value, onCommit }: TextSettingProps): React.ReactElement {
  const id = useId();
  const [draft, setDraft] = useState(value);
  // A new value from outside (e.g. settings.json edited) replaces the draft
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <div className={styles.row}>
      <label htmlFor={id} className={styles.toggleLabel}>
        {label}
        <span className={styles.hint}>{hint}</span>
      </label>
      <input
        id={id}
        type="text"
        className={styles.input}
        placeholder={placeholder}
        value={draft}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
    </div>
  );
}

interface SkipDirsProps {
  value: string[];
  defaults: string[];
  onChange: (names: string[]) => void;
}

/** Folder names skipped while scanning: removable chips and a field to add one. */
function SkipDirs({ value, defaults, onChange }: SkipDirsProps): React.ReactElement {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const isDefault = value.length === defaults.length && defaults.every((name) => value.includes(name));
  const add = () => {
    // Folder names, not paths: "docs/build" can't match a folder name
    const name = draft.trim().replace(/^\/+|\/+$/g, "");
    if (name === "" || name.includes("/") || value.includes(name)) return;
    onChange([...value, name]);
    setDraft("");
  };
  return (
    <div className={styles.block}>
      <div className={styles.blockHeader}>
        <label htmlFor={inputId} className={styles.label}>
          Skipped folders
          <span className={styles.hint}>Folder names skipped wherever they appear</span>
        </label>
        {!isDefault && (
          <button type="button" className={styles.linkBtn} onClick={() => onChange([...defaults])}>
            Reset to default
          </button>
        )}
      </div>
      <ul className={styles.chips} aria-label="Skipped folders">
        {value.map((name) => (
          <li key={name} className={styles.chip}>
            {name}
            <button
              type="button"
              className={styles.chipRemove}
              onClick={() => onChange(value.filter((n) => n !== name))}
              aria-label={`Stop skipping ${name}`}
              title={`Stop skipping ${name}`}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.addRow}>
        <input
          id={inputId}
          type="text"
          className={styles.input}
          placeholder="Folder name, e.g. dist"
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className={styles.button} onClick={add} disabled={draft.trim() === ""}>
          Add
        </button>
      </div>
    </div>
  );
}

/** How many folder levels to scan; empty = unlimited. */
function ScanDepth({ value, onChange }: { value: number | null; onChange: (depth: number | null) => void }): React.ReactElement {
  const id = useId();
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  // A new value from outside (e.g. settings.json edited) replaces the draft
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setDraft(value === null ? "" : String(value));
  }
  const commit = () => {
    const depth = draft.trim() === "" ? null : Math.floor(Number(draft));
    const next = depth !== null && Number.isFinite(depth) && depth > 0 ? depth : null;
    if (next !== value) onChange(next);
    else setDraft(value === null ? "" : String(value));
  };
  return (
    <div className={styles.row}>
      <label htmlFor={id} className={styles.toggleLabel}>
        Scan depth
        <span className={styles.hint}>Folder levels below the workspace (docs/guide.md is 1); empty for unlimited</span>
      </label>
      <input
        id={id}
        type="number"
        min={1}
        className={`${styles.input} ${styles.numberInput}`}
        placeholder="Unlimited"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
    </div>
  );
}
