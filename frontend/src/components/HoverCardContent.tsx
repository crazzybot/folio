import React from "react";
import { documentsInFolder } from "../documentTree";
import { unitKind, unitStateText } from "../frameworks";
import type { FrameworkUnit } from "../frameworks";
import { branchSentence, commitSentence, folderName, isOnBase } from "../git";
import { requestDone, statusText } from "../status";
import { agentNoteLabel, noteText, answeredBy, isPrivate, lastSent, loopKind, loopSentence, needsYou, pickedUpBy, sendableNote } from "../sending";
import type { NoteIconKind } from "../noteIcons";
import type { DocumentMeta, DocumentNote, GitChange, GitLastCommit, GitRepository, Highlight, Round } from "../types";
import { BranchIcon, WorktreeIcon } from "./GitIcons";
import NoteRequest from "./NoteRequest";
import NoteStateIcon from "./NoteStateIcon";
import StatusIcon from "./StatusIcon";
import { newsText } from "../threads";
import { tasksText } from "./TaskProgress";
import styles from "./HoverCard.module.css";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A document: full title, location, metadata and marks. */
export function DocumentCard({
  doc,
  bookmarked,
  highlightCount,
  resolvedCount = 0,
  questionCount = 0,
  newsCount = 0,
  note,
  read = null,
  change = null,
  changeText = null,
  commit = null,
}: {
  doc: DocumentMeta;
  bookmarked: boolean;
  /** Highlights, resolved notes left out. */
  highlightCount: number;
  /** Resolved notes: done with, so only mentioned after the rest. */
  resolvedCount?: number;
  /** The agent's questions waiting on the user's answer (agent-questions.md). */
  questionCount?: number;
  /** Notes with a reply or note from an agent the user hasn't seen. */
  newsCount?: number;
  /** The user's note on the document: its request and the comment's first line. */
  note?: DocumentNote | undefined;
  /** "Changed since you read it on 3 Nov", "New since you last looked"; null when read. */
  read?: string | null;
  /** How it changed on the git branch (desktop); null when it didn't. */
  change?: GitChange | null;
  /** That change in words, with its branch and base ("Modified on feature/x since main"). */
  changeText?: string | null;
  /** The last commit that touched it (desktop); null when unknown. */
  commit?: GitLastCommit | null;
}): React.ReactElement {
  const marks = [
    bookmarked && "Bookmarked",
    highlightCount > 0 && plural(highlightCount, "highlight", "highlights"),
    resolvedCount > 0 && `${resolvedCount} resolved`,
  ].filter(Boolean);
  const { status = null, statusDetail = null, date = null, people = [], tags = [], tasks } = doc.meta ?? {};
  return (
    <>
      <div className={styles.title}>{doc.title}</div>
      <div className={styles.path}>{doc.location}</div>
      {read !== null && <div className={styles.unread}>{read}</div>}
      {(status !== null || date !== null) && (
        <div className={styles.status}>
          {status !== null && <StatusIcon status={status} className={styles.statusIcon} />}
          {[status === null ? null : statusText({ status, statusDetail }), date].filter(Boolean).join(" · ")}
        </div>
      )}
      {tasks !== undefined && <div className={styles.detail}>{tasksText(tasks)} done</div>}
      {people.length > 0 && <div className={styles.detail}>{people.join(", ")}</div>}
      {tags.length > 0 && <div className={styles.detail}>{tags.map((tag) => `#${tag}`).join("  ")}</div>}
      {marks.length > 0 && <div className={styles.detail}>{marks.join(" · ")}</div>}
      {newsCount > 0 && (
        <div className={styles.questions}>
          <NoteStateIcon kind="answered" size={14} /> {newsText(newsCount)}
        </div>
      )}
      {questionCount > 0 && (
        <div className={styles.questions}>
          <NoteStateIcon kind="question" size={14} /> {plural(questionCount, "question", "questions")} for you
        </div>
      )}
      {note !== undefined && <NoteSummary note={note} status={status} />}
      {(change !== null || commit !== null) && (
        <div className={styles.git}>
          {change !== null && (
            <div className={styles.change}>
              <span
                className={`${styles.changeLetter} ${change.status === "A" ? styles.changeAdded : ""} ${change.uncommitted ? styles.changeUncommitted : ""}`}
                aria-hidden="true"
              >
                {change.status}
              </span>
              {changeText}
            </div>
          )}
          {commit !== null && <div className={styles.commit}>{commitSentence(commit)}</div>}
        </div>
      )}
    </>
  );
}

/** "Your note: → Accepted · first line of the comment". */
function NoteSummary({ note, status }: { note: DocumentNote; status: string | null }): React.ReactElement {
  return (
    <div className={styles.noteSummary}>
      Your note:{" "}
      {note.requestedStatus !== null && (
        <NoteRequest
          requested={note.requestedStatus}
          done={requestDone(status, note.requestedStatus)}
          className={styles.request}
          iconClassName={styles.requestIcon}
        />
      )}
      {note.requestedStatus !== null && note.text !== null && " · "}
      {note.text?.split("\n")[0]}
    </div>
  );
}

/** Where a note is in the review loop: its icon and a sentence. */
function LoopLine({ kind, sent, pickedBy = null }: { kind: NoteIconKind; sent: string | null; pickedBy?: string | null }): React.ReactElement {
  return (
    <div className={`${styles.loop} ${needsYou(kind) ? styles.loopNeedsYou : ""}`}>
      <NoteStateIcon kind={kind} size={14} />
      {loopSentence(kind, sent, pickedBy)}
    </div>
  );
}

/** The note on a document (Marks view): its request and the comment in full, and where it is in the review loop. */
export function DocumentNoteCard({
  doc,
  note,
  rounds,
}: {
  doc: DocumentMeta;
  note: DocumentNote;
  rounds?: readonly Round[] | undefined;
}): React.ReactElement {
  const kind: NoteIconKind = sendableNote(note, doc.meta?.status) === null ? "private" : loopKind(note);
  return (
    <>
      <div className={styles.title}>Note on {doc.title}</div>
      {note.requestedStatus !== null && (
        <div className={styles.status}>
          <NoteRequest
            requested={note.requestedStatus}
            done={requestDone(doc.meta?.status, note.requestedStatus)}
            className={styles.request}
            iconClassName={styles.requestIcon}
          />
        </div>
      )}
      {note.text !== null && <div className={styles.note}>{note.text}</div>}
      <LoopLine
        kind={kind}
        sent={kind === "sent" ? lastSent(rounds, null) : null}
        pickedBy={kind === "sent" ? pickedUpBy(rounds, null) : answeredBy(note)}
      />
      <div className={styles.path}>{doc.location}</div>
    </>
  );
}

/**
 * A folder: its path, how many documents it holds and how many have
 * highlights, and the branch of the git repository it's in (desktop).
 */
export function FolderCard({
  folder,
  label,
  documents,
  highlightCounts,
  repository = null,
  unread = 0,
  questions = 0,
  news = 0,
  unit,
}: {
  folder: string;
  label: string;
  /** Set when the folder is a spec-kit feature or an OpenSpec change. */
  unit?: FrameworkUnit | undefined;
  documents: DocumentMeta[];
  highlightCounts: ReadonlyMap<string, number>;
  repository?: GitRepository | null;
  /** Documents under it that are new or changed. */
  unread?: number;
  /** The agent's questions waiting on the user in documents under it. */
  questions?: number;
  /** Documents under it with something new from an agent. */
  news?: number;
}): React.ReactElement {
  const inside = documentsInFolder(documents, folder);
  const highlighted = inside.filter((doc) => (highlightCounts.get(doc.id) ?? 0) > 0).length;
  return (
    <>
      <div className={styles.title}>{label}</div>
      <div className={styles.path}>{folder}</div>
      {unit !== undefined && <UnitLine unit={unit} />}
      <div className={styles.detail}>
        {plural(inside.length, "document", "documents")}
        {unread > 0 && ` · ${unread} unread`}
        {news > 0 && ` · ${news} with news from the agent`}
        {questions > 0 && ` · ${plural(questions, "question", "questions")} from the agent`}
        {highlighted > 0 && ` · ${highlighted} with highlights`}
      </div>
      {repository !== null && (
        <div className={styles.branchLine}>
          {/* A pill like VS Code's git graph; the sentence is for screen readers */}
          <span className={styles.branch} aria-label={branchSentence(repository)}>
            {repository.mainCheckout !== null ? <WorktreeIcon size={12} /> : <BranchIcon size={12} />}
            <span aria-hidden="true">{repository.branch ?? repository.head ?? "HEAD"}</span>
          </span>
          {repository.branch === null && <span className={styles.branchNote}>detached</span>}
          {repository.mainCheckout !== null && (
            <span className={styles.branchNote}>worktree of {folderName(repository.mainCheckout)}</span>
          )}
          {/* What A and M mean in this repository */}
          {!isOnBase(repository) && <span className={styles.branchNote}>compared with {repository.base}</span>}
        </div>
      )}
    </>
  );
}

/** A unit's kind and state, said as derived when it is: "spec-kit feature · Waiting for review, from the layout · 3 of 8 tasks". */
function UnitLine({ unit }: { unit: FrameworkUnit }): React.ReactElement {
  const state = unitStateText(unit);
  return (
    <div className={styles.detail}>
      {unit.status !== null && <StatusIcon status={unit.status} className={styles.unitIcon} />}
      {unitKind(unit)}
      {state !== null && ` · ${state}`}
      {unit.tasks !== null && ` · ${tasksText(unit.tasks)}`}
    </div>
  );
}

/** A bookmarked heading: the heading in full, and where it is. */
export function BookmarkCard({ doc, heading, missing }: { doc: DocumentMeta; heading: string; missing: boolean }): React.ReactElement {
  return (
    <>
      <div className={styles.title}>{heading}</div>
      <div className={styles.detail}>{doc.title}</div>
      <div className={styles.path}>{doc.location}</div>
      {missing && <div className={styles.detail}>Heading not found in the current text</div>}
    </>
  );
}

/** A highlight: the passage and its note in full (the row cuts them short). */
export function HighlightCard({
  doc,
  highlight,
  unplaced,
  atSection = null,
  rounds,
}: {
  doc: DocumentMeta;
  highlight: Highlight;
  unplaced: boolean;
  /** Its passage not found, the note kept on this heading. */
  atSection?: string | null;
  rounds?: readonly Round[] | undefined;
}): React.ReactElement {
  const kind: NoteIconKind = isPrivate(highlight) ? "private" : loopKind(highlight);
  const by = agentNoteLabel(highlight);
  return (
    <>
      <blockquote className={`${styles.quote} ${styles[highlight.color] ?? ""}`}>{highlight.quote.exact}</blockquote>
      {highlight.note !== null && (
        <div className={styles.note}>
          {by !== null && <strong>{by}: </strong>}
          {noteText(highlight)}
        </div>
      )}
      <LoopLine
        kind={kind}
        sent={kind === "sent" ? lastSent(rounds, highlight.id) : null}
        pickedBy={kind === "sent" ? pickedUpBy(rounds, highlight.id) : answeredBy(highlight)}
      />
      <div className={styles.path}>{doc.location}</div>
      {unplaced && <div className={styles.detail}>Not found in the current text</div>}
      {atSection !== null && <div className={styles.detail}>Passage not found · on “{atSection}”</div>}
    </>
  );
}
