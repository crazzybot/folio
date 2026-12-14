/**
 * MessagesPanel.tsx — Messages (docs/design/request-answers.md): what the
 * user asked agents through Folio and what came back, read as a chat. Each
 * request is the user's bubble (from Send, This Round… or the box below),
 * with its state and the agent's answers under it. The box at the foot
 * answers the thread the user is reading, or sends a new message, about the
 * open document, a folder holding it or the whole workspace.
 * It's a tab of the agent panel, beside the agent's terminal, drawn here in
 * the room the panel keeps (desktop/src/agentPanel.ts): its header has both
 * tabs, and its edge resizes the panel as the terminal's does.
 * Logic in requests.ts; the requests come from the desktop app.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { sessionLabels } from "../agents";
import { aboutText, chatItems, defaultRecipient, defaultReply, hasNews, newestThread, recipientsText, stateText, threadWith } from "../requests";
import type { ChatItem, ThreadEntry } from "../requests";
import { panelAboutChoices } from "../sending";
import type { AboutChoice } from "../sending";
import { replyTime } from "../threads";
import type { MessageAbout } from "../reviewNotes";
import type { AgentSession, DocumentMeta, MessageRequest, OutgoingMessage } from "../types";
import MessageText from "./MessageText";
import styles from "./MessagesPanel.module.css";

const IS_MAC = navigator.platform.toUpperCase().includes("MAC");
const SEND_SHORTCUT = IS_MAC ? "⌘↩" : "Ctrl+Enter";

interface MessagesPanelProps {
  requests: readonly MessageRequest[];
  /** The sessions in a review loop on the workspace: the box sends to one. */
  sessions: readonly AgentSession[];
  onSend: (message: OutgoingMessage) => Promise<boolean>;
  onSeen: (ids: string[]) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  /** Hide the agent panel. */
  onClose: () => void;
  /** The agent's name, for its tab. */
  agent: string;
  /** The agent's tab: its terminal in the panel. */
  onShowAgent: () => void;
  /** Where the panel is docked: its edge to drag, and the hide button's arrow. */
  position: "bottom" | "right";
  /** The edge dragged: the panel's new width on the right or height at the bottom, in CSS pixels. */
  onResize: (side: "width" | "height", size: number) => void;
  /** Open a document the request is about, by the path the agent was given. */
  onOpenPath?: ((path: string) => void) | undefined;
  /** The request a card or This Round… opened the panel on: a new object each time, so the same one can be asked for again. */
  focus?: { id: string } | null;
  /** The document open beside the panel: a new message can be about it or a folder holding it. */
  doc?: DocumentMeta | null;
  /** A choice of **About** as the agent is given it; undefined for the whole workspace. */
  messageAbout?: ((choice: AboutChoice) => MessageAbout | undefined) | undefined;
}

/**
 * What the box writes: an answer to a request (its id), or a new message.
 * `over`: the agent's answer **New message** was clicked on.
 */
type Writing = { replyTo: string | null; over?: string | undefined };

const choiceKey = (choice: AboutChoice) => `${choice.kind}:${choice.location}`;

export default function MessagesPanel({
  requests,
  sessions,
  onSend,
  onSeen,
  onRemove,
  onClear,
  onClose,
  agent,
  onShowAgent,
  position,
  onResize,
  onOpenPath,
  focus = null,
  doc = null,
  messageAbout,
}: MessagesPanelProps): React.ReactElement {
  const items = useMemo(() => chatItems(requests), [requests]);
  const [text, setText] = useState("");
  // What the user chose to write, with **Reply…**, **Answer…** or **New message**
  const [chosen, setChosen] = useState<Writing | null>(null);
  // What the box was for when they began typing: an answer that comes, or
  // another document opened, doesn't change it under their hands
  const [held, setHeld] = useState<Writing | null>(null);
  // The thread a card opened the panel on, until the user writes elsewhere
  const [left, setLeft] = useState<{ id: string } | null>(null);
  const shown = focus === null || focus === left ? null : (threadWith(items, focus.id)?.request.id ?? null);
  const [recipient, setRecipient] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [aboutKey, setAboutKey] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  const openPath = doc === null ? undefined : messageAbout?.({ kind: "document", label: doc.filename, location: doc.location })?.path;
  const suggested = defaultReply(items, sessions, doc === null ? null : { path: openPath, location: doc.location }, shown);
  // **New message** is for the answer it was clicked on: the agent's next one,
  // with nothing typed, is answered by default again
  const lastAnswer = suggested?.answers[suggested.answers.length - 1]?.id;
  const passed = chosen !== null && chosen.replyTo === null && text === "" && chosen.over !== lastAnswer;
  const writing = (passed ? null : chosen) ?? (text === "" ? null : held) ?? { replyTo: suggested?.id ?? null };
  // Null too when the request was removed meanwhile: there's nothing to answer
  const answering = requests.find((r) => r.id === writing.replyTo) ?? null;

  const fallback = defaultRecipient(requests, sessions);
  const to = sessions.find((s) => s.pid === recipient) ?? fallback;
  // An answer goes to the sessions the question came from, when they're still live
  const answerTo = answering === null ? [] : sessions.filter((s) => answering.to.some((t) => t.pid === s.pid));
  const targets = answering !== null && answerTo.length > 0 ? answerTo : to === null ? [] : [to];
  const labels = useMemo(() => sessionLabels(sessions), [sessions]);
  // What a new message is about: the user's choice while it's offered, else the open document
  const aboutChoices = panelAboutChoices(doc, to?.location ?? "");
  const about = aboutChoices.find((c) => choiceKey(c) === aboutKey) ?? aboutChoices[0];

  // What's shown is seen: answers that arrive while the panel is open too
  useEffect(() => {
    const fresh = requests.filter(hasNews).map((r) => r.id);
    if (fresh.length > 0) onSeen(fresh);
  }, [requests, onSeen]);

  // Every bubble shown: an answer or a follow-up joins an item's thread
  // without adding an item, and must scroll into view too
  const entries = items.reduce((n, item) => n + 1 + item.thread.length, 0);

  const newest = newestThread(items)?.request.id ?? null;
  const atFoot = newest === items[items.length - 1]?.request.id;
  // The focus already scrolled to: once there, the list follows what's new
  const reached = useRef<{ id: string } | null>(null);

  // The request asked for, once; then the newest bubble, which is at the
  // foot unless it came in an earlier thread
  useEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    const thread = (id: string | null) => (id === null ? null : list.querySelector<HTMLElement>(`[data-request="${CSS.escape(id)}"]`));
    if (shown !== null && reached.current !== focus) {
      reached.current = focus;
      thread(shown)?.scrollIntoView({ block: "nearest" });
    } else if (atFoot) list.scrollTop = list.scrollHeight;
    else thread(newest)?.scrollIntoView({ block: "end" });
  }, [entries, shown, focus, newest, atFoot]);

  async function send(message: OutgoingMessage): Promise<void> {
    setSending(true);
    const ok = await onSend(message);
    setSending(false);
    if (!ok) return;
    setText("");
    setChosen(null);
    if (message.inReplyTo === undefined) setLeft(focus);
  }

  function submit(): void {
    const trimmed = text.trim();
    if (trimmed === "" || targets.length === 0 || sending) return;
    const said = answering === null && about !== undefined ? messageAbout?.(about) : undefined;
    void send({
      text: trimmed,
      to: targets.map((s) => s.pid),
      ...(answering === null ? {} : { inReplyTo: answering.id }),
      ...(said === undefined ? {} : { about: said }),
    });
  }

  function pick(request: MessageRequest, option: string, index: number): void {
    const live = sessions.filter((s) => request.to.some((t) => t.pid === s.pid));
    const pids = (live.length > 0 ? live : targets).map((s) => s.pid);
    if (pids.length === 0 || sending) return;
    void send({ text: option, to: pids, inReplyTo: request.id, choice: index });
  }

  const noAgent = sessions.length === 0;

  // The panel's edge: from the window's right or the status bar's top, which
  // stay put while the panel resizes under the pointer
  function startResize(event: React.PointerEvent<HTMLDivElement>): void {
    const panel = panelRef.current;
    if (panel === null) return;
    const edge = panel.getBoundingClientRect();
    const sash = event.currentTarget;
    sash.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) => {
      if (position === "right") onResize("width", Math.round(edge.right - moved.clientX));
      else onResize("height", Math.round(edge.bottom - moved.clientY));
    };
    const up = () => {
      sash.removeEventListener("pointermove", move);
      sash.removeEventListener("pointerup", up);
    };
    sash.addEventListener("pointermove", move);
    sash.addEventListener("pointerup", up);
  }

  return (
    <aside
      ref={panelRef}
      className={`${styles.panel} ${position === "right" ? styles.panelRight : styles.panelBottom}`}
      aria-label="Messages"
    >
      <div className={styles.sash} onPointerDown={startResize} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.tabs} role="tablist" aria-label="Agent Panel">
          <button type="button" role="tab" aria-selected={false} className={styles.tab} onClick={onShowAgent} title={`${agent} in its terminal`}>
            {agent}
          </button>
          <h2 className={styles.title}>
            <span role="tab" aria-selected={true} className={`${styles.tab} ${styles.tabOn}`}>
              Messages
            </span>
          </h2>
        </div>
        <button
          type="button"
          className={styles.headerBtn}
          onClick={onClear}
          disabled={requests.length === 0}
          title="Remove every message in this folder"
        >
          Clear Messages
        </button>
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Hide Agent Panel" title="Hide Agent Panel (Escape)">
          {/* Toward the window's edge it's docked at, as in the agent's header */}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <path d={position === "right" ? "M5.5 3.5 9 7l-3.5 3.5" : "M3.5 5.5 7 9l3.5-3.5"} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      {items.length === 0 ? (
        <p className={styles.empty}>
          Messages you send an agent from <strong>Send</strong> or <strong>This Round…</strong> show here, with its answers.
        </p>
      ) : (
        <ol className={styles.list} ref={listRef}>
          {items.map((item) => (
            <Item
              key={item.request.id}
              item={item}
              replying={answering !== null && threadWith([item], answering.id) !== undefined}
              onAnswer={(request) => {
                setChosen({ replyTo: request.id });
                boxRef.current?.focus();
              }}
              onPick={pick}
              onRemove={onRemove}
              onOpenPath={onOpenPath}
              disabled={sending || noAgent}
            />
          ))}
        </ol>
      )}

      <form
        className={styles.composer}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {answering !== null && (
          <div className={styles.answering}>
            <span>
              {answering.state === "question" ? "Answering" : "Replying to"}: {answering.answers[answering.answers.length - 1]?.text.split("\n")[0] ?? answering.text}
            </span>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => {
                setChosen({ replyTo: null, over: lastAnswer });
                boxRef.current?.focus();
              }}
              title="Write about something else, not in this thread"
            >
              New message
            </button>
          </div>
        )}
        {answering === null && messageAbout !== undefined && aboutChoices.length > 1 && (
          <label className={styles.about}>
            About:
            <select
              className={styles.aboutSelect}
              value={about === undefined ? "" : choiceKey(about)}
              onChange={(e) => setAboutKey(e.target.value)}
              aria-label="What the message is about"
              title="The agent is told what the message is about"
            >
              {aboutChoices.map((choice) => (
                <option key={choiceKey(choice)} value={choiceKey(choice)}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <textarea
          ref={boxRef}
          className={styles.box}
          value={text}
          rows={3}
          disabled={noAgent}
          placeholder={noAgent ? "No agent is waiting: start a review loop to send a message" : `${answering === null ? "Message" : answering.state === "question" ? "Answer" : "Reply to"} ${targets[0]?.client ?? "the agent"}`}
          aria-label="Message to the agent"
          onChange={(e) => {
            if (text === "") setHeld(writing);
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              // Back to what the box is for by default, then out of the panel
              if (chosen !== null && !passed) {
                setChosen(null);
                setHeld({ replyTo: suggested?.id ?? null });
              } else onClose();
            }
          }}
        />
        <div className={styles.composerRow}>
          {answering === null && sessions.length > 1 ? (
            <select
              className={styles.recipient}
              value={to?.pid ?? ""}
              onChange={(e) => setRecipient(Number(e.target.value))}
              aria-label="Send to"
            >
              {sessions.map((s) => (
                <option key={s.pid} value={s.pid}>
                  {labels.get(s.pid)}
                </option>
              ))}
            </select>
          ) : (
            <span className={styles.hint}>{noAgent ? "" : `To ${targets.map((s) => labels.get(s.pid) ?? s.client).join(", ")}`}</span>
          )}
          <button
            type="submit"
            className={styles.sendBtn}
            disabled={noAgent || sending || text.trim() === "" || targets.length === 0}
            title={`Send (${SEND_SHORTCUT})`}
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}

interface ItemProps {
  item: ChatItem;
  /** The box answers this thread: it's marked, and has no Reply… or Answer…, which would do nothing. */
  replying: boolean;
  onAnswer: (request: MessageRequest) => void;
  onPick: (request: MessageRequest, option: string, index: number) => void;
  onRemove: (id: string) => void;
  onOpenPath?: ((path: string) => void) | undefined;
  disabled: boolean;
}

function Item({ item, replying, onAnswer, onPick, onRemove, onOpenPath, disabled }: ItemProps): React.ReactElement {
  const { request, thread, latest } = item;
  const about = aboutText(request);
  const asking = latest.state === "question";
  const options = asking ? (latest.answers[latest.answers.length - 1]?.options ?? []) : [];
  const docPath = request.about?.kind === "document" ? request.about.path : null;
  return (
    <li className={`${styles.item} ${replying ? styles.replying : ""}`} data-request={request.id}>
      <div className={`${styles.bubble} ${styles.mine}`}>
        <div className={styles.byline}>
          <span className={styles.author}>You</span>
          <span>to {recipientsText(request)}</span>
          <span>· {replyTime(request.at)}</span>
          <button
            type="button"
            className={styles.removeBtn}
            onClick={() => onRemove(request.id)}
            aria-label="Remove this message"
            title="Remove"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.5" />
            </svg>
          </button>
        </div>
        {about !== null &&
          (docPath !== null && onOpenPath !== undefined && request.notes === undefined ? (
            <button type="button" className={styles.aboutLink} onClick={() => onOpenPath(docPath)}>
              {about}
            </button>
          ) : (
            <span className={styles.about}>{about}</span>
          ))}
        {/* A commit request's text is the agent's instructions, written by
            the app: its label above says all the user asked */}
        {request.kind !== "commit" && <MessageText text={request.text} />}
      </div>
      {thread.map((entry) => (
        <Entry key={entryKey(entry)} entry={entry} />
      ))}
      <div className={styles.state}>
        {stateText(latest)}
        {asking && (
          <>
            {options.map((option, index) => (
              <button key={option} type="button" className={styles.option} disabled={disabled} onClick={() => onPick(latest, option, index)}>
                {option}
              </button>
            ))}
            {!replying && (
              <button type="button" className={styles.linkBtn} disabled={disabled} onClick={() => onAnswer(latest)}>
                Answer…
              </button>
            )}
          </>
        )}
        {/* Any other answer can be followed up in its thread, as a question is answered */}
        {!asking && !replying && latest.answers.length > 0 && (
          <button type="button" className={styles.linkBtn} disabled={disabled} onClick={() => onAnswer(latest)}>
            Reply…
          </button>
        )}
      </div>
    </li>
  );
}

function entryKey(entry: ThreadEntry): string {
  return entry.kind === "answer" ? `a:${entry.reply.id}` : entry.kind === "commit" ? `c:${entry.sha}` : `u:${entry.request.id}`;
}

function Entry({ entry }: { entry: ThreadEntry }): React.ReactElement {
  if (entry.kind === "commit") {
    return (
      <div className={styles.commit}>
        <span aria-hidden="true">✓</span> Committed <code>{entry.sha.slice(0, 7)}</code>: {entry.subject}
        <span className={styles.from}> · from git, {replyTime(entry.at)}</span>
      </div>
    );
  }
  if (entry.kind === "user") {
    return (
      <div className={`${styles.bubble} ${styles.mine}`}>
        <div className={styles.byline}>
          <span className={styles.author}>You</span>
          <span>· {replyTime(entry.at)}</span>
        </div>
        <MessageText text={entry.request.text} />
      </div>
    );
  }
  const name = entry.reply.author.kind === "agent" ? entry.reply.author.name : "Agent";
  return (
    <div className={styles.bubble}>
      <div className={styles.byline}>
        <span className={styles.author}>{name}</span>
        <span>· {replyTime(entry.at)}</span>
      </div>
      <MessageText text={entry.reply.text} />
    </div>
  );
}
