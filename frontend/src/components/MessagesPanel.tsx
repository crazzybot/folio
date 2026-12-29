/**
 * MessagesPanel.tsx — Messages (docs/design/request-answers.md): what the
 * user asked agents through Folio and what came back, read as a chat. Each
 * request is the user's bubble (from Send, This Round… or the box below),
 * with its state and the agent's answers under it. The box at the foot
 * answers the thread the user is reading, or sends a new message, about the
 * open document, a folder holding it or the whole workspace.
 * Conversations are kept until the user deletes them
 * (docs/design/messages-history.md): the old ones are a line each, under
 * their day, with a search and a filter on one document.
 * It's a tab of the agent panel, beside the agent's terminal, drawn here in
 * the room the panel keeps (desktop/src/agentPanel.ts): its header has both
 * tabs, and its edge resizes the panel as the terminal's does.
 * Logic in requests.ts and conversations.ts; the requests come from the desktop app.
 */

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sessionLabels } from "../agents";
import { wentTo } from "../../../packages/core/src/requestTypes";
import { dayOf, entryKey, findIn, firstShown, hiddenText, isAboutDocument, itemHasNews, lineOf, nextFolds, PAGE, requestsOf, searchable } from "../conversations";
import type { AboutDocument, Folds, Found } from "../conversations";
import { aboutText, chatItems, defaultRecipient, defaultReply, hasNews, recipientsText, requestProgress, stateText, threadWith, workingText } from "../requests";
import type { ChatItem, ThreadEntry } from "../requests";
import { panelAboutChoices } from "../sending";
import type { AboutChoice } from "../sending";
import { replyTime, timeOfDay } from "../threads";
import type { MessageAbout } from "../reviewNotes";
import { imagesOf, textWith } from "../screenshots";
import type { AgentSession, DocumentMeta, MessageRequest, NoteImage, OutgoingMessage } from "../types";
import listStyles from "./DocumentList.module.css";
import AgentProgressLine from "./AgentProgressLine";
import FilterMenu from "./FilterMenu";
import MessageText from "./MessageText";
import { ScreenshotFields, Screenshots, useScreenshotBox } from "./Screenshots";
import styles from "./MessagesPanel.module.css";

const IS_MAC = navigator.platform.toUpperCase().includes("MAC");
/** How often "1 min ago" is written again while an agent works. */
const TICK_MS = 30_000;
const SEND_SHORTCUT = IS_MAC ? "⌘↩" : "Ctrl+Enter";

interface MessagesPanelProps {
  requests: readonly MessageRequest[];
  /** The sessions in a review loop on the workspace: the box sends to one. */
  sessions: readonly AgentSession[];
  /** Resolves to the request's id; null when it wasn't sent. */
  onSend: (message: OutgoingMessage) => Promise<string | null>;
  onSeen: (ids: string[]) => void;
  /** Delete a conversation: all its requests. */
  onRemove: (ids: string[]) => void;
  /** The document the list is filtered on: it stays when another is opened, and while the panel is hidden. */
  filter?: DocumentMeta | null;
  onFilter: (doc: DocumentMeta | null) => void;
  /** Hide the agent panel. */
  onClose: () => void;
  /** The agent's name, for its tab. */
  agent: string;
  /** The agent's tab: its terminal in the panel. None in a browser tab, where Messages is a pane of its own. */
  onShowAgent?: (() => void) | undefined;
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
  filter = null,
  onFilter,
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
  const [images, setImages] = useState<readonly NoteImage[]>([]);
  // What the user chose to write, with **Reply…**, **Answer…** or **New message**
  const [chosen, setChosen] = useState<Writing | null>(null);
  // What the box was for when they began typing: an answer that comes, or
  // another document opened, doesn't change it under their hands
  const [held, setHeld] = useState<Writing | null>(null);
  // Nothing typed or added: the box can go to what the agent says next
  const empty = text === "" && images.length === 0;
  // The thread a card opened the panel on, until the user writes elsewhere
  const [left, setLeft] = useState<{ id: string } | null>(null);
  const shown = focus === null || focus === left ? null : (threadWith(items, focus.id)?.request.id ?? null);
  const [recipient, setRecipient] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [aboutKey, setAboutKey] = useState<string | null>(null);
  // Open and collapsed conversations, until the panel closes
  const [storedFolds, setStoredFolds] = useState<Folds>(() => new Map());
  // Sent since the filter was turned on: shown whatever they're about
  const [sentHere, setSentHere] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState("");
  // The matches the user opened: the others are a line and the passage
  const [openedMatches, setOpenedMatches] = useState<readonly string[]>([]);
  const [pages, setPages] = useState(1);
  // Where to scroll, once: a match opened, or the one left open as the search ends
  const [goTo, setGoTo] = useState<{ id: string; entry: string | null } | null>(null);
  const searchId = useId();
  const listRef = useRef<HTMLOListElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  const named = (d: DocumentMeta): AboutDocument => ({
    path: messageAbout?.({ kind: "document", label: d.filename, location: d.location })?.path ?? "",
    location: d.location,
  });
  // The conversation the user chose to reply to, or is typing in: never hidden under their hands
  const repliedTo = chosen !== null ? chosen.replyTo : empty ? null : (held?.replyTo ?? null);
  const kept = repliedTo === null ? null : (threadWith(items, repliedTo)?.request.id ?? null);
  const filterDoc = filter === null ? null : named(filter);
  const filtered =
    filterDoc === null
      ? items
      : items.filter((i) => i.request.id === kept || isAboutDocument(i, filterDoc) || requestsOf(i).some((r) => sentHere.has(r.id)));

  const suggested = defaultReply(filtered, sessions, shown);
  // **New message** is for the answer it was clicked on: the agent's next one,
  // with nothing typed, is answered by default again
  const lastAnswer = suggested?.answers[suggested.answers.length - 1]?.id;
  const passed = chosen !== null && chosen.replyTo === null && empty && chosen.over !== lastAnswer;
  const writing = (passed ? null : chosen) ?? (empty ? null : held) ?? { replyTo: suggested?.id ?? null };
  const box = useScreenshotBox(images, (next) => {
    if (empty) setHeld(writing);
    setImages(next);
  });
  // Null too when the request was removed meanwhile: there's nothing to answer
  const answering = requests.find((r) => r.id === writing.replyTo) ?? null;
  const answeringThread = answering === null ? null : (threadWith(items, answering.id)?.request.id ?? null);

  // A card opened the panel on a conversation: it's open, and no search hides it
  const [lastFocus, setLastFocus] = useState<{ id: string } | null>(null);
  let folds = nextFolds(storedFolds, items, sessions);
  if (answeringThread !== null && !folds.has(answeringThread)) folds = new Map([...folds, [answeringThread, true]]);
  if (focus !== lastFocus) {
    setLastFocus(focus);
    if (shown !== null) {
      folds = new Map([...folds, [shown, true]]);
      setQuery("");
      setOpenedMatches([]);
    }
  }
  if (folds !== storedFolds) setStoredFolds(folds);

  // What the search finds, by conversation; null while there's none
  const texts = useMemo(() => items.map(searchable), [items]);
  const found = useMemo(() => {
    if (query.trim() === "") return null;
    return new Map(texts.flatMap((t) => {
      const match = findIn(t, query);
      return match === null ? [] : [[t.item.request.id, match] as const];
    }));
  }, [texts, query]);
  const visible = found === null ? filtered : filtered.filter((i) => found.has(i.request.id) || i.request.id === kept);
  const isOpen = (id: string) => (found === null || id === kept ? folds.get(id) === true : openedMatches.includes(id));
  const start = firstShown(visible, pages * PAGE, (i) => itemHasNews(i) || i.request.id === kept || i.request.id === shown || i.request.id === goTo?.id);
  const listed = visible.slice(start);
  const elsewhere = visible.length === items.length ? null : hiddenText(items.filter((i) => !visible.includes(i)), sessions);

  const fallback = defaultRecipient(requests, sessions);
  const to = sessions.find((s) => s.pid === recipient) ?? fallback;
  // An answer goes to the sessions the question came from, when they're still live
  const answerTo = answering === null ? [] : sessions.filter((s) => wentTo(answering, s));
  const targets = answering !== null && answerTo.length > 0 ? answerTo : to === null ? [] : [to];
  const labels = useMemo(() => sessionLabels(sessions), [sessions]);
  // What a new message is about: the user's choice while it's offered, else the open document
  // or the filter's, with the open one after it
  const [first, ...others] = panelAboutChoices(filter ?? doc, to?.location ?? "");
  const openToo: AboutChoice[] = filter !== null && doc !== null && doc.location !== filter.location ? [{ kind: "document", label: doc.filename, location: doc.location }] : [];
  const aboutChoices = first === undefined ? [] : [first, ...openToo, ...others];
  const about = aboutChoices.find((c) => choiceKey(c) === aboutKey) ?? aboutChoices[0];

  // What's shown is seen, answers that arrive meanwhile too; what's in a
  // collapsed or hidden conversation isn't
  const fresh = listed.filter((i) => isOpen(i.request.id)).flatMap((i) => requestsOf(i).filter(hasNews).map((r) => r.id));
  const freshKey = fresh.join(" ");
  useEffect(() => {
    if (freshKey !== "") onSeen(freshKey.split(" "));
  }, [freshKey, requests, onSeen]);

  // The times by the agents' lines go on while nothing else changes
  const [, setTick] = useState(0);
  const ticking = listed.some(({ latest }) => latest.progress !== undefined && requestProgress(latest, sessions)?.stage === "working");
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);

  // Every bubble of the list: an answer or a follow-up joins an item's thread
  // without adding an item, and must scroll into view too
  const entries = visible.reduce((n, item) => n + 1 + item.thread.length, 0);
  const newest = visible[visible.length - 1]?.request.id ?? null;
  // The focus already scrolled to: once there, the list follows what's new
  const reached = useRef<{ id: string } | null>(null);

  const gone = useRef<{ id: string; entry: string | null } | null>(null);

  // The place asked for, once; then the newest, at the foot
  useEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    const thread = (id: string) => list.querySelector<HTMLElement>(`[data-request="${CSS.escape(id)}"]`);
    if (goTo !== null && gone.current !== goTo) {
      gone.current = goTo;
      const item = thread(goTo.id);
      const bubble = goTo.entry === null ? null : item?.querySelector(`[data-entry="${CSS.escape(goTo.entry)}"]`);
      (bubble ?? item)?.scrollIntoView({ block: "start" });
    } else if (shown !== null && reached.current !== focus) {
      reached.current = focus;
      thread(shown)?.scrollIntoView({ block: "nearest" });
    } else list.scrollTop = list.scrollHeight;
  }, [entries, shown, focus, newest, goTo]);

  // Earlier conversations come in above: what the user was reading stays put
  const heightBefore = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || heightBefore.current === null) return;
    list.scrollTop += list.scrollHeight - heightBefore.current;
    heightBefore.current = null;
  }, [pages]);

  // Opening and collapsing replaces the button pressed: the focus goes to the one in its place
  const toggled = useRef<string | null>(null);
  useEffect(() => {
    if (toggled.current === null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-request="${CSS.escape(toggled.current)}"] [data-fold]`)?.focus({ preventScroll: true });
    toggled.current = null;
  });

  function toggle(id: string): void {
    const open = !isOpen(id);
    toggled.current = id;
    if (found !== null && id !== kept) {
      setOpenedMatches(open ? [...openedMatches, id] : openedMatches.filter((o) => o !== id));
      if (open) setGoTo({ id, entry: found.get(id)?.entry ?? null });
      // Still open once the search ends
      else return;
    }
    setStoredFolds(new Map([...folds, [id, open]]));
  }

  function search(next: string): void {
    const last = openedMatches[openedMatches.length - 1];
    // The search ends: the list comes back around the match read last
    if (next.trim() === "" && last !== undefined) setGoTo({ id: last, entry: null });
    setQuery(next);
    setOpenedMatches([]);
  }

  function filterOn(next: DocumentMeta | null): void {
    setSentHere(new Set());
    setAboutKey(null);
    setPages(1);
    onFilter(next);
  }

  async function send(message: OutgoingMessage): Promise<void> {
    setSending(true);
    const id = await onSend(message);
    setSending(false);
    if (id === null) return;
    setSentHere((prev) => new Set([...prev, id]));
    setText("");
    setImages([]);
    setChosen(null);
    if (message.inReplyTo === undefined) setLeft(focus);
  }

  function submit(): void {
    const trimmed = textWith(text, images)?.trim() ?? "";
    if (trimmed === "" || targets.length === 0 || sending || box.adding) return;
    const said = answering === null && about !== undefined ? messageAbout?.(about) : undefined;
    void send({
      text: trimmed,
      to: targets.map((s) => s.pid),
      ...(answering === null ? {} : { inReplyTo: answering.id }),
      ...(said === undefined ? {} : { about: said }),
      ...(images.length === 0 ? {} : { images }),
    });
  }

  function pick(request: MessageRequest, option: string, index: number): void {
    const live = sessions.filter((s) => wentTo(request, s));
    const pids = (live.length > 0 ? live : targets).map((s) => s.pid);
    if (pids.length === 0 || sending) return;
    void send({ text: option, to: pids, inReplyTo: request.id, choice: index });
  }

  const noAgent = sessions.length === 0;
  const onBoxKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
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
  };
  // The filter offers the open document, and the one it's on
  const offered = [filter, doc].filter((d, i, all): d is DocumentMeta => d !== null && all.findIndex((o) => o?.location === d.location) === i);

  // Over the list, or in the header at the bottom, where the list is short
  const tools = items.length > 0 && (
    <div className={styles.tools}>
      <label htmlFor={searchId} className={listStyles.srOnly}>
        Search messages
      </label>
      <div className={`${listStyles.searchInputWrapper} ${styles.search}`}>
        <svg className={listStyles.searchIcon} width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5" fill="none" />
          <line x1="10.5" y1="10.5" x2="14.5" y2="14.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          id={searchId}
          type="search"
          className={listStyles.searchInput}
          placeholder="Search messages…"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || query === "") return;
            e.preventDefault();
            e.stopPropagation();
            search("");
          }}
        />
        {query !== "" && (
          <button type="button" className={`${listStyles.clearBtn} ${styles.clearSearch}`} onClick={() => search("")} aria-label="Clear search">
            <CrossIcon size={10} />
          </button>
        )}
      </div>
      {offered.length > 0 && (
        <FilterMenu
          sections={[
            {
              id: "scope",
              heading: "Scope",
              options: offered.map((d) => ({
                value: d.location,
                label: `Only about ${d.filename}`,
                count: items.filter((i) => isAboutDocument(i, named(d))).length,
                checked: d.location === filter?.location,
              })),
            },
          ]}
          active={filter === null ? 0 : 1}
          onToggle={(_, location) => filterOn(location === filter?.location ? null : (offered.find((d) => d.location === location) ?? null))}
          onClear={() => filterOn(null)}
          label="Filter messages"
          overPanel
          buttonClassName={listStyles.toolBtn}
          activeClassName={listStyles.toolBtnOn}
          badgeClassName={listStyles.filterBadge}
        />
      )}
    </div>
  );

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
        {onShowAgent === undefined ? (
          <div className={styles.tabs}>
            <h2 className={styles.title}>
              <span className={`${styles.tab} ${styles.tabOn}`}>Messages</span>
            </h2>
          </div>
        ) : (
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
        )}
        {position === "bottom" && tools}
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label={onShowAgent === undefined ? "Hide Messages" : "Hide Agent Panel"}
          title={onShowAgent === undefined ? "Hide Messages" : "Hide Agent Panel (Escape)"}
        >
          {/* Toward the window's edge it's docked at, as in the agent's header */}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <path d={position === "right" ? "M5.5 3.5 9 7l-3.5 3.5" : "M3.5 5.5 7 9l3.5-3.5"} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      {position === "right" && tools}
      {(filter !== null || elsewhere !== null) && items.length > 0 && (
        <div className={styles.filterBar}>
          {filter !== null && <span className={styles.filterName}>Only about {filter.filename}</span>}
          {elsewhere !== null && (
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => {
                search("");
                if (filter !== null) filterOn(null);
              }}
              title="Show every conversation"
            >
              {elsewhere}
            </button>
          )}
          {filter !== null && (
            <button type="button" className={styles.barClose} onClick={() => filterOn(null)} aria-label="Show every conversation" title="Show every conversation">
              <CrossIcon size={10} />
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <p className={styles.empty}>
          Messages you send an agent from <strong>Send</strong> or <strong>This Round…</strong> show here, with its answers.
        </p>
      ) : visible.length === 0 ? (
        <p className={styles.empty}>{found !== null ? "No messages match." : `No messages about ${filter?.filename ?? "it"} yet.`}</p>
      ) : (
        <ol className={styles.list} ref={listRef}>
          {start > 0 && (
            <li className={styles.earlier}>
              <button
                type="button"
                className={styles.linkBtn}
                onClick={() => {
                  heightBefore.current = listRef.current?.scrollHeight ?? null;
                  setPages(Math.ceil(listed.length / PAGE) + 1);
                }}
              >
                Show earlier
              </button>
            </li>
          )}
          {listed.map((item, i) => {
            const { id } = item.request;
            const day = dayOf(item.at);
            const before = listed[i - 1];
            return (
              <Fragment key={id}>
                {(before === undefined || dayOf(before.at) !== day) && (
                  <li className={styles.day}>
                    <h3>{day}</h3>
                  </li>
                )}
                {isOpen(id) ? (
                  <Item
                    item={item}
                    sessions={sessions}
                    replying={id === answeringThread}
                    onAnswer={(request) => {
                      setChosen({ replyTo: request.id });
                      boxRef.current?.focus();
                    }}
                    onPick={pick}
                    onCollapse={() => toggle(id)}
                    onRemove={onRemove}
                    onOpenPath={onOpenPath}
                    disabled={sending || noAgent}
                  />
                ) : (
                  <Collapsed item={item} sessions={sessions} replying={id === answeringThread} found={found?.get(id) ?? null} onOpen={() => toggle(id)} onRemove={onRemove} />
                )}
              </Fragment>
            );
          })}
        </ol>
      )}

      <form
        className={styles.composer}
        {...(noAgent ? {} : box.props)}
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
            if (empty) setHeld(writing);
            setText(e.target.value);
          }}
          onKeyDown={onBoxKeyDown}
        />
        {!noAgent && <ScreenshotFields box={box} />}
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
            disabled={noAgent || sending || box.adding || (text.trim() === "" && images.length === 0) || targets.length === 0}
            title={`Send (${SEND_SHORTCUT})`}
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}

function CrossIcon({ size }: { size: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true" focusable="false">
      <path d="M3 3l10 10M13 3L3 13" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function Chevron({ open }: { open: boolean }): React.ReactElement {
  return (
    <svg className={styles.chevron} width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true" focusable="false">
      <path d={open ? "M2 3.5 5 6.5l3-3" : "M3.5 2l3 3-3 3"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DeleteButton({ item, onRemove }: { item: ChatItem; onRemove: (ids: string[]) => void }): React.ReactElement {
  return (
    <button
      type="button"
      className={styles.removeBtn}
      onClick={() => onRemove(requestsOf(item).map((r) => r.id))}
      aria-label="Delete conversation"
      title="Delete conversation"
    >
      <CrossIcon size={10} />
    </button>
  );
}

interface CollapsedProps {
  item: ChatItem;
  sessions: readonly AgentSession[];
  replying: boolean;
  /** The passage the search found in it. */
  found: Found | null;
  onOpen: () => void;
  onRemove: (ids: string[]) => void;
}

/** A conversation in one line: a click opens it in place. */
function Collapsed({ item, sessions, replying, found, onOpen, onRemove }: CollapsedProps): React.ReactElement {
  const { title, committed, count, state } = lineOf(item, sessions);
  return (
    <li className={`${styles.collapsed} ${replying ? styles.replying : ""}`} data-request={item.request.id}>
      <button type="button" data-fold="" className={styles.line} aria-expanded={false} onClick={onOpen} title={aboutText(item.request) ?? undefined}>
        <span className={styles.lineRow}>
          <Chevron open={false} />
          <span className={`${styles.lineTitle} ${committed ? styles.lineCommit : ""}`}>
            {committed && <span aria-hidden="true">✓ </span>}
            {title}
          </span>
          {count !== null && (
            <span className={styles.lineCount} aria-label={`${count} messages`}>
              {count}
            </span>
          )}
          {state !== null && <span className={styles.lineState}>{state}</span>}
          <span>{timeOfDay(item.at)}</span>
        </span>
        {found !== null && (
          <span className={styles.found}>
            {found.parts.map(({ text, hit }, i) =>
              hit ? (
                <mark key={i} className={listStyles.matchText}>
                  {text}
                </mark>
              ) : (
                text
              ),
            )}
          </span>
        )}
      </button>
      <DeleteButton item={item} onRemove={onRemove} />
    </li>
  );
}

interface ItemProps {
  item: ChatItem;
  sessions: readonly AgentSession[];
  /** The box answers this thread: it's marked, and has no Reply… or Answer…, which would do nothing. */
  replying: boolean;
  onAnswer: (request: MessageRequest) => void;
  onPick: (request: MessageRequest, option: string, index: number) => void;
  onCollapse: () => void;
  onRemove: (ids: string[]) => void;
  onOpenPath?: ((path: string) => void) | undefined;
  disabled: boolean;
}

function Item({ item, sessions, replying, onAnswer, onPick, onCollapse, onRemove, onOpenPath, disabled }: ItemProps): React.ReactElement {
  const { request, thread, latest } = item;
  const about = aboutText(request);
  const progress = requestProgress(latest, sessions);
  const asking = latest.state === "question";
  const options = asking ? (latest.answers[latest.answers.length - 1]?.options ?? []) : [];
  const docPath = request.about?.kind === "document" ? request.about.path : null;
  return (
    <li className={`${styles.item} ${replying ? styles.replying : ""}`} data-request={request.id}>
      <button type="button" data-fold="" className={styles.collapse} aria-expanded={true} onClick={onCollapse} aria-label="Collapse conversation" title="Collapse">
        <Chevron open />
      </button>
      <div className={`${styles.bubble} ${styles.mine}`}>
        <div className={styles.byline}>
          <span className={styles.author}>You</span>
          <span>to {recipientsText(request)}</span>
          <span>· {replyTime(request.at)}</span>
          <DeleteButton item={item} onRemove={onRemove} />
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
        <Screenshots images={imagesOf(request)} />
      </div>
      {thread.map((entry) => (
        <Entry key={entryKey(entry)} entry={entry} />
      ))}
      <div className={styles.state}>
        {progress === null ? (
          stateText(latest, sessions)
        ) : (
          <AgentProgressLine stage={progress.stage} text={progress.stage === "working" ? workingText(latest) : stateText(latest, sessions)}>
            {progress.stage === "working" && latest.progress !== undefined && ` · ${replyTime(latest.progress.at)}`}
          </AgentProgressLine>
        )}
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

function Entry({ entry }: { entry: ThreadEntry }): React.ReactElement {
  if (entry.kind === "commit") {
    return (
      <div className={styles.commit} data-entry={entryKey(entry)}>
        <span aria-hidden="true">✓</span> Committed <code>{entry.sha.slice(0, 7)}</code>: {entry.subject}
        <span className={styles.from}> · from git, {replyTime(entry.at)}</span>
      </div>
    );
  }
  if (entry.kind === "user") {
    return (
      <div className={`${styles.bubble} ${styles.mine}`} data-entry={entryKey(entry)}>
        <div className={styles.byline}>
          <span className={styles.author}>You</span>
          <span>· {replyTime(entry.at)}</span>
        </div>
        <MessageText text={entry.request.text} />
        <Screenshots images={imagesOf(entry.request)} />
      </div>
    );
  }
  const name = entry.reply.author.kind === "agent" ? entry.reply.author.name : "Agent";
  return (
    <div className={styles.bubble} data-entry={entryKey(entry)}>
      <div className={styles.byline}>
        <span className={styles.author}>{name}</span>
        <span>· {replyTime(entry.at)}</span>
      </div>
      <MessageText text={entry.reply.text} />
    </div>
  );
}
