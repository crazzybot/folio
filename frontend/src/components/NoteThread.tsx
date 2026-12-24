/**
 * NoteThread.tsx — The replies under a note, each with its author and time,
 * and a box for the user's own (docs/design/agent-integration.md). Shown in
 * a highlight's popover and the note on the document. Once a note has
 * replies, it's the thread's first message and scrolls with them: what was
 * answered can't be edited. Only the user's latest reply can, until someone
 * answers it, and deleted, until it's sent. Reply is offered only on an
 * answer: the user's own last word is edited instead (note-lifecycle.md).
 *
 * Messages are light Markdown (MessageText.tsx): never HTML or images that
 * load, and links open only the workspace's own files.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { severalRecipients } from "../agents";
import type { Recipients } from "../agents";
import { progressSentence, type AgentProgress } from "../sending";
import { authorName, canReply, newReplies, replyTime } from "../threads";
import { imagesOf, sameImages, textWith } from "../screenshots";
import type { Author, NoteImage, NoteState, Reply, Thread } from "../types";
import MessageText from "./MessageText";
import { ScreenshotFields, Screenshots, useScreenshotBox } from "./Screenshots";
import SessionMenu from "./SessionMenu";
import styles from "./NoteThread.module.css";

const IS_MAC = navigator.platform.toUpperCase().includes("MAC");
const SAVE_SHORTCUT = IS_MAC ? "⌘↩" : "Ctrl+Enter";
const SEND_NOW_SHORTCUT = IS_MAC ? "⇧⌘↩" : "Ctrl+Shift+Enter";

const NO_IMAGES: readonly NoteImage[] = [];

/** A new reply being written (replyId null), or the user's latest one being edited. */
interface Draft {
  text: string;
  replyId: string | null;
  images: readonly NoteImage[];
}

interface NoteThreadProps {
  thread: Thread & { state?: NoteState | undefined };
  /** The note itself, shown as the first message (when it has replies). */
  note?: { text: string; author?: Author | undefined; at: string; images?: readonly NoteImage[] | undefined } | undefined;
  /** Send the user's reply. */
  onReply: (text: string, images: readonly NoteImage[]) => void;
  /** Change the user's latest reply. */
  onEditReply: (replyId: string, text: string, images: readonly NoteImage[]) => void;
  /** Delete the user's latest reply: the note goes back to its state before it. */
  onDeleteReply: (replyId: string) => void;
  /** Whether the reply box is open: the popover keeps Escape for it while it is. */
  onWritingChange?: (writing: boolean) => void;
  /** The agents in a review loop on the document ("Claude Code"): the reply box offers Send. */
  sendTo?: string | null | undefined;
  /** The session Send goes to, of those that take the document's notes: a menu picks it when there are several. */
  recipients?: Recipients | null;
  /** Save a new reply (replyId null) or the edit of the latest, and send the note to `sendTo` on its own. */
  onSaveAndSend?: ((reply: Draft) => void) | undefined;
  /** Send the note to `sendTo` as it is: an edit of the latest reply that changed nothing, while the note isn't sent. */
  onSend?: (() => void) | undefined;
  /** Open with the user's latest reply in its editor: the note isn't sent yet. */
  startEditing?: boolean;
  /** The agent the note was sent to, while the user waits on its answer: shown after the last message. */
  progress?: AgentProgress | null | undefined;
  /** A reply saved (not sent): the panel around the thread closes, as Save on a note does. */
  onSaved?: () => void;
  /** Offer Reply when the user can reply; false when the popover has its own (an agent's decision). */
  offerReply?: boolean;
  /** For each reply, the options it could pick from (optionsBefore): a reply that picks one shows it. */
  optionsBefore?: readonly (readonly string[] | undefined)[];
  /** The message whose options are open now, shown as buttons under the thread (a reply's id, or "note"): not listed in it again. */
  openFrom?: string | null;
  /** The decision note's own options, listed in its message once they're no longer open. */
  noteOptions?: readonly string[] | undefined;
}

export default function NoteThread({
  thread,
  note,
  onReply,
  onEditReply,
  onDeleteReply,
  onWritingChange,
  sendTo = null,
  recipients = null,
  onSaveAndSend,
  onSend,
  startEditing = false,
  progress = null,
  onSaved,
  offerReply = true,
  optionsBefore = [],
  openFrom = null,
  noteOptions,
}: NoteThreadProps): React.ReactElement | null {
  const replies = thread.replies ?? [];
  // The store refuses an edit once someone has answered, so only the last reply offers it
  const last = replies[replies.length - 1];
  const editable = last?.author.kind === "user" ? last.id : null;
  const [draft, setDraft] = useState<Draft | null>(() =>
    startEditing && last !== undefined && editable !== null ? { text: last.text, replyId: last.id, images: imagesOf(last) } : null,
  );
  // The draft as of now, for keeping it as the thread closes: state would
  // still hold one just saved when the save also closes the thread
  const draftRef = useRef(draft);
  const edit = (next: Draft | null) => {
    draftRef.current = next;
    setDraft(next);
  };
  const box = useScreenshotBox(
    draft?.images ?? NO_IMAGES,
    (images) => {
      if (draftRef.current !== null) edit({ ...draftRef.current, images });
    },
    draft === null ? null : (draft.replyId ?? "new"),
  );
  // Opened editing, the field is focused by the popover once it's placed:
  // autoFocus would scroll the view to it first. Editors opened later focus themselves
  const [autoFocus, setAutoFocus] = useState(draft === null);
  // Opened editing: the popover keeps Escape for the editor
  useEffect(() => {
    if (draft !== null) onWritingChange?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Captured when shown, so the replies stay marked new while the thread is open
  const [fresh] = useState(() => new Set(newReplies(thread).map((r) => r.id)));
  // As in a messaging app: the latest message in view on opening, and when a reply comes
  const listRef = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list !== null) list.scrollTop = list.scrollHeight;
  }, [replies.length]);
  // Open: not sent yet, so the agent hasn't seen it
  const deletable = (thread.state ?? "open") === "open";

  /** What a draft would save; null when there's nothing to: an empty reply, or an edit that changed nothing. */
  const toSave = (writing: Draft | null): Draft | null => {
    const text = writing === null ? null : (textWith(writing.text, writing.images)?.trim() ?? null);
    if (writing === null || text === null) return null;
    const was = writing.replyId === null ? undefined : replies.find((r) => r.id === writing.replyId);
    if (was !== undefined && text === was.text && sameImages(writing.images, imagesOf(was))) return null;
    return { ...writing, text };
  };
  const unchanged = toSave(draft) === null;

  const write = (next: Draft | null) => {
    edit(next);
    setAutoFocus(true);
    onWritingChange?.(next !== null);
  };
  /** Save the reply being written, or the edit of the latest: false when there's nothing to save. */
  const keep = (): boolean => {
    const writing = toSave(draftRef.current);
    if (writing === null) return false;
    if (writing.replyId === null) onReply(writing.text, writing.images);
    else onEditReply(writing.replyId, writing.text, writing.images);
    return true;
  };
  // Closed while a reply is written (the popover or the note closes, another
  // thread opens): what was written is kept, never thrown away
  const keepRef = useRef(keep);
  useEffect(() => {
    keepRef.current = keep;
  });
  useEffect(() => () => void keepRef.current(), []);
  const send = () => {
    if (box.adding) return;
    const saved = keep();
    write(null);
    // Saved for the next round: nothing to wait for here. Send keeps the panel open for the answer
    if (saved) onSaved?.();
  };
  // Send: with an agent in a loop on the document, the reply goes to it at
  // once instead of with the next round
  const canSend = sendTo !== null && onSaveAndSend !== undefined;
  // A saved reply not sent yet can be sent as it is, without a change to save
  const sendAsIs = unchanged && deletable && onSend !== undefined && draft !== null && draft.replyId !== null;
  const sendable = !box.adding && (!unchanged || sendAsIs);
  const saveAndSend = () => {
    if (!canSend || !sendable) return;
    const writing = toSave(draft);
    if (writing === null) onSend?.();
    else onSaveAndSend(writing);
    write(null);
  };

  const onFieldKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    // Its own keys: not the note editor's around it (⌘↩ saves and closes that)
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.shiftKey && canSend) {
      e.preventDefault();
      e.stopPropagation();
      saveAndSend();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      send();
    } else if (e.key === "Escape") {
      // Close the reply box, keep the popover and what was written
      e.stopPropagation();
      keep();
      write(null);
    }
  };

  const editor = (editing: boolean) =>
    draft === null ? null : (
      <div className={styles.editor} {...box.props}>
        <textarea
          className={styles.field}
          value={draft.text}
          onChange={(e) => edit({ ...draft, text: e.target.value })}
          onKeyDown={onFieldKeyDown}
          onFocus={(e) => {
            // Editing: the cursor at the end of the reply
            const end = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(end, end);
          }}
          aria-label={editing ? "Edit reply" : "Reply"}
          placeholder="Reply… it goes with the next round"
          rows={3}
          maxLength={10_000}
          autoFocus={autoFocus}
        />
        <ScreenshotFields box={box} onKeyDown={onFieldKeyDown} />
        <div className={styles.actions}>
          {canSend && severalRecipients(recipients) ? (
            <SessionMenu recipients={recipients} />
          ) : (
            <span className={styles.hint}>
              {canSend ? `${SEND_NOW_SHORTCUT} to send` : `${SAVE_SHORTCUT} to save`}
            </span>
          )}
          {/* With an agent in the loop, sending is what the box is for: Save keeps it for the next round */}
          <button
            type="button"
            className={canSend ? styles.secondaryBtn : styles.primaryBtn}
            onClick={send}
            disabled={unchanged || box.adding}
            title={canSend ? `Save, to send with the next round (${SAVE_SHORTCUT})` : undefined}
          >
            Save
          </button>
          {canSend && (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={saveAndSend}
              disabled={!sendable}
              title={`Save, and send it to ${sendTo} now (${SEND_NOW_SHORTCUT})`}
            >
              Send
            </button>
          )}
        </div>
      </div>
    );

  // Only an answer is replied to: the user's own last word is edited instead
  const replyable = offerReply && canReply(thread);
  if (note === undefined && replies.length === 0 && !replyable && progress === null) return null;

  return (
    <div className={styles.thread}>
      {(note !== undefined || replies.length > 0) && (
        <ol ref={listRef} className={styles.replies} aria-label="Replies">
          {note !== undefined && (
            <li className={`${styles.reply} ${(note.author?.kind ?? "user") === "user" ? styles.mine : ""}`}>
              <div className={styles.byline}>
                <span className={styles.author}>{authorName(note.author ?? { kind: "user" })}</span>
                <time dateTime={note.at} title={new Date(note.at).toLocaleString()}>
                  {replyTime(note.at)}
                </time>
              </div>
              <MessageText text={note.text} />
              <Screenshots images={note.images ?? NO_IMAGES} />
              {noteOptions !== undefined && openFrom !== "note" && <OptionList options={noteOptions} />}
            </li>
          )}
          {replies.map((reply, i) => (
            <li key={reply.id} className={`${styles.reply} ${reply.author.kind === "user" ? styles.mine : ""}`}>
              <div className={styles.byline}>
                <span className={styles.author}>{authorName(reply.author)}</span>
                <time dateTime={reply.at} title={new Date(reply.at).toLocaleString()}>
                  {replyTime(reply.at)}
                </time>
                {fresh.has(reply.id) && (
                  <span className={styles.new} aria-label="New">
                    New
                  </span>
                )}
                {reply.id === editable && draft === null && (
                  <button
                    type="button"
                    className={styles.editBtn}
                    onClick={() => write({ text: reply.text, replyId: reply.id, images: imagesOf(reply) })}
                    aria-label="Edit reply"
                    title="Edit your reply: it goes with the next round"
                  >
                    Edit
                  </button>
                )}
                {reply.id === editable && deletable && draft === null && (
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    onClick={() => onDeleteReply(reply.id)}
                    aria-label="Delete reply"
                    title="Delete your reply: it hasn't been sent"
                  >
                    Delete
                  </button>
                )}
              </div>
              {draft !== null && draft.replyId === reply.id ? (
                editor(true)
              ) : (
                <>
                  <ReplyText reply={reply} options={optionsBefore[i] ?? []} />
                  <Screenshots images={imagesOf(reply)} />
                </>
              )}
              {reply.options !== undefined && openFrom !== reply.id && <OptionList options={reply.options} />}
            </li>
          ))}
        </ol>
      )}

      {progress !== null && <Progress progress={progress} />}

      {draft === null
        ? replyable && (
            <button type="button" className={styles.replyBtn} onClick={() => write({ text: "", replyId: null, images: [] })}>
              Reply
            </button>
          )
        : draft.replyId === null && editor(false)}
    </div>
  );
}

/** The options an agent offered, once no longer open: numbered, as the agent was told them. */
function OptionList({ options }: { options: readonly string[] }): React.ReactElement {
  return (
    <ol className={styles.optionList} aria-label="Options">
      {options.map((option, i) => (
        <li key={i}>{option}</li>
      ))}
    </ol>
  );
}

/** A reply's text; one that picks an option of a decision shows the option first, then the comment, if any. */
function ReplyText({ reply, options }: { reply: Reply; options: readonly string[] }): React.ReactElement {
  const option = reply.choice === undefined ? undefined : options[reply.choice];
  if (option === undefined) return <MessageText text={reply.text} />;
  return (
    <>
      <div className={styles.choice}>{option}</div>
      {reply.text.trim() !== option && <MessageText text={reply.text} />}
    </>
  );
}

/**
 * The agent the note went to, after the last message: a pulsing dot while
 * the note waits to be taken, dots as in a chat while the agent works on it,
 * and why no answer is coming once its loop ended. The thread shows the
 * answer in its place when it arrives.
 */
function Progress({ progress }: { progress: AgentProgress }): React.ReactElement {
  return (
    <div className={`${styles.progress} ${progress.stage === "stopped" ? styles.progressStopped : ""}`} role="status">
      {progress.stage === "queued" && <span className={styles.pulse} aria-hidden="true" />}
      {progress.stage === "working" && (
        <span className={styles.typing} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      )}
      <span>{progressSentence(progress)}</span>
    </div>
  );
}
