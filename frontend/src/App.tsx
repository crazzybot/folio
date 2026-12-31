import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Routes, Route, useNavigate, useNavigationType, useParams, useLocation } from "react-router-dom";
import type { NavigateOptions } from "react-router-dom";
import { canListFiles, fetchAttachments, fetchDocumentContent, fetchLastRead, fetchWorkspace, onWorkspaceChange } from "./api";
import type { WorkspaceInfo } from "./dataSource";
import { readingPositionForEntry } from "./readingPosition";
import type { ReadingPosition } from "./readingPosition";
import { MAX_RECENT, loadRecent, saveRecent, withLeft, withRemoved, withViewed } from "./recentDocuments";
import type { RecentDocument } from "./recentDocuments";
import RecentMenu from "./components/RecentMenu";
import BookmarksMenu from "./components/BookmarksMenu";
import type { RecentItem } from "./components/RecentMenu";
import DocumentList from "./components/DocumentList";
import DocumentNoteEditor from "./components/DocumentNoteEditor";
import type { NoteEditorAnchor } from "./components/DocumentNoteEditor";
import DocumentNoteIcon from "./components/DocumentNoteIcon";
import MarkdownViewer from "./components/MarkdownViewer";
import EmptyWorkspace from "./components/EmptyWorkspace";
import Welcome from "./components/Welcome";
import type { MarkHandlers, SearchFocus } from "./components/MarkdownViewer";
import type { MarkFocus } from "./components/MarksLayer";
import MarksPanel from "./components/MarksPanel";
import type { MarkTarget, ReviewSelection } from "./components/MarksPanel";
import FileIcon from "./components/FileIcon";
import FileList from "./components/FileList";
import FilePage from "./components/FilePage";
import SidebarTabs from "./components/SidebarTabs";
import type { SidebarView } from "./components/SidebarTabs";
import { bookmarkedDocuments, findBookmark } from "./bookmarks";
import Breadcrumb from "./components/Breadcrumb";
import useDesktopHistory from "./useDesktopHistory";
import useFileDrop from "./useFileDrop";
import useCustomCss from "./customCss";
import {
  useDocStyle,
  useFontSize,
  useGroupByFolder,
  useDocumentSort,
  nextNotePlace,
  useNotePlace,
  useShowResolved,
  useOutlinePinned,
  useReadingWidth,
  useGuideOpen, useMarkSent,
  useReviewIntro,
  useSearchDocumentText,
  useSmartValues,
} from "./readerPrefs";
import useTheme from "./theme";
import { documentsInFolder, inFolder, startDocument } from "./documentTree";
import { useFolderFocus } from "./folderFocus";
import { useOpenFolders } from "./useOpenFolders";
import { recallForWorkspace, rememberForWorkspace } from "./workspaceMemory";
import { filterByMeta, filterOptions, hasFilters, NO_FILTERS } from "./metaFilter";
import { detectedPresets, unitsByFolder, waitingCount, waitingIds, withUnit } from "./frameworks";
import type { FrameworkUnit, UnitApproval } from "./frameworks";
import { approvalFor, approvalPending } from "../../packages/core/src/presets";
import { requestDone } from "./status";
import { useMetaFilters } from "./useMetaFilters";
import useMarks from "./useMarks";
import { useDocuments } from "./useDocuments";
import { useShownDocument } from "./useShownDocument";
import { useStatusMessage } from "./useStatusMessage";
import { unreadCount } from "./reads";
import { useMarkReadWhenShown, useReads, useWhenShown } from "./useReads";
import { workingText } from "./demo/agent";
import { IS_DEMO, IS_GUIDE } from "./demo/links";
import DemoBanner from "./components/DemoBanner";
import GuidePanel from "./components/GuidePanel";
import ServerBanner from "./components/ServerBanner";
import DisplayMenu from "./components/DisplayMenu";
import MoreMenu from "./components/MoreMenu";
import { BookmarkIcon, EditorIcon, MarksIcon, OutlineIcon, PrintIcon } from "./components/HeaderIcons";
import { hasDocumentMarks, needsYouCount } from "./documentMarks";
import { useToolbarFold } from "./components/useToolbarFold";
import NotesMenu from "./components/NotesMenu";
import { sectionChanges } from "../../packages/core/src/sections";
import { statusChange } from "../../packages/core/src/metadata";
import { slugify } from "./slug";
import { noteInAnchor, resolveMessageLink } from "./messageLinks";
import { MessageLinksContext } from "./messageLinksContext";
import type { MessageLinks } from "./messageLinksContext";
import { lineOfHeading } from "./sourceLines";
import type { LineRange } from "./sourceLines";
import { BranchIcon, WorktreeIcon } from "./components/GitIcons";
import { agentsElsewhere, agentsFor, listed, recipientFor, sessionLabels } from "./agents";
import type { Recipients } from "./agents";
import { useAgents } from "./useAgents";
import LivePill from "./components/LivePill";
import { branchSentence, changesById, folderName, isOnBase, repositoryOf, statusBranchText, useGitState, useRound } from "./git";
import { commitRequest, committer, decisionsSince } from "./round";
import RoundDialog from "./components/RoundDialog";
import MessagesPanel from "./components/MessagesPanel";
import { isAboutDocument, itemHasNews, requestsOf } from "./conversations";
import { useTabAttention } from "./http/attention";
import { chatItems, commitRequestText, documentRequest, lastCommitRequest, newsLine, recentSessions, recipientsText, stateText, useRequests } from "./requests";
import type { ChatItem } from "./requests";
import type { OutgoingMessage } from "./types";
import type { AgentPanelTabState } from "./desktop";
import { panelPlace } from "./viewport";
import WhatsNewDialog from "./components/WhatsNewDialog";
import { APP_VERSION, LAST_SEEN_KEY, currentReleases, releasesAtStartup } from "./whatsNew";
import type { Release } from "../../packages/core/src/changelog";
import SettingsPanel from "./components/SettingsPanel";
import SendNotesDialog, { ReviewNotesIcon, copyText } from "./components/SendNotesDialog";
import { fileAddress, fileFromAddress } from "./files";
import { formatReviewNotes, reviewPath, shortNoteId } from "./reviewNotes";
import type { MessageAbout, UserMessage } from "./reviewNotes";
import { agentProgress, countsByDoc, defaultSelection, isCounted, isOpenQuestion, othersSentence, othersTitles, othersToSend, picked, pickedUpBy, sendDocuments, sendGroups, unsentCount } from "./sending";
import { newReplies, newsByDoc, repliedNotes, repliesParts, repliesSummary } from "./threads";
import type { AboutChoice, Picked, SendItem, StateFilter } from "./sending";
import type { Located } from "./marksView";
import type { ElsewhereHint } from "./components/AgentElsewhere";
import styles from "./App.module.css";
import type { BookmarkHeading, DocumentMeta, HighlightColor, NoteImage, ReadVersion, SendMessage, TextAnchor } from "./types";
import { getItem, setItem } from "./storage";
import { OUTLINE_PIN_WIDTH, SIDEBAR_DRAWER_WIDTH, useDrawerFocus, useNarrowerThan } from "./drawer";

const PANEL_MIN_WIDTH = 160;
const PANEL_DEFAULT_WIDTH = 260;
const PANEL_MAX_WIDTH = 600;
// Sidebar width and whether it's hidden, remembered per browser / install (storage.ts)
const SIDEBAR_KEY = "folio.sidebar";

function loadSidebar(): { width: number; collapsed: boolean } {
  try {
    const saved: unknown = JSON.parse(getItem(SIDEBAR_KEY) ?? "null");
    if (saved !== null && typeof saved === "object") {
      const { width, collapsed } = saved as Record<string, unknown>;
      return {
        width:
          typeof width === "number" && Number.isFinite(width)
            ? Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width))
            : PANEL_DEFAULT_WIDTH,
        collapsed: collapsed === true,
      };
    }
  } catch {
    // Storage unavailable or unreadable: defaults
  }
  return { width: PANEL_DEFAULT_WIDTH, collapsed: false };
}

// The sidebar's view (Documents | Files | Marks), remembered (storage.ts)
const SIDEBAR_VIEW_KEY = "folio.sidebarView";

// The document last shown, reopened at the next launch (per workspace)
const LAST_DOCUMENT_KEY = "folio.lastDocument";

// The desktop app, not a browser tab on the Folio server (http/httpApi.ts),
// which has the same API but no window of its own, menus or agent panel
const DESKTOP = window.markdownApi !== undefined && window.markdownApi.browser !== true;
// The macOS desktop app hides the title bar and insets the window buttons
// into the app's own header rows.
const IS_MAC_DESKTOP = DESKTOP && window.markdownApi?.platform === "darwin";
// The browser keeps Ctrl+Tab for its own tabs: the live demo and a tab have no shortcut
const RECENT_SHORTCUT = IS_MAC_DESKTOP ? "⌃Tab" : DESKTOP ? "Ctrl+Tab" : null;
const BOOKMARK_SHORTCUT = IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⌘D" : "Ctrl+D";
const BACK_SHORTCUT = IS_MAC_DESKTOP ? "⌘[" : "Alt+←";
const EDITOR_SHORTCUT = IS_MAC_DESKTOP ? "⌘E" : "Ctrl+E";
const FORWARD_SHORTCUT = IS_MAC_DESKTOP ? "⌘]" : "Alt+→";
const REVIEW_SHORTCUT = IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⇧⌘C" : "Ctrl+Shift+C";
const NOTES_SHORTCUT = IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⌥⌘N" : "Ctrl+Alt+N";
const PRINT_SHORTCUT = IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⌘P" : "Ctrl+P";
const OUTLINE_SHORTCUT = IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⇧⌘O" : "Ctrl+Shift+O";
// The browser keeps Ctrl+Shift+B for its bookmarks bar: the live demo has the button only
const BOOKMARKS_SHORTCUT = IS_MAC_DESKTOP ? "⇧⌘B" : DESKTOP ? "Ctrl+Shift+B" : null;
// The browser keeps Ctrl+Shift+M for its profile menu: the live demo has the button only
const MARKS_SHORTCUT = IS_MAC_DESKTOP ? "⇧⌘M" : DESKTOP ? "Ctrl+Shift+M" : null;

/** The document bar's layout buttons and Send's label: they fold after the document's own buttons, behind no divider of theirs. */
const LAYOUT_STEPS: ReadonlySet<string> = new Set(["outline", "marks", "send-label"]);

/** What the Send dialog is opened on: a document, its source, and which of its notes. */
interface SendScope {
  doc: DocumentMeta;
  source: string;
  /** The highlights it may list; undefined: all of them. */
  only?: ReadonlySet<string>;
  /** Whether the note on the document as a whole is listed. */
  withNote: boolean;
}

/** The version a changed document is compared with, while it's open. */
interface ChangeBase {
  docId: string;
  read: ReadVersion;
  baseline: boolean;
  /** That version's text; null without a snapshot of it. */
  text: string | null;
  /** The banner was closed. */
  closed: boolean;
}

// ─── Routing shell ────────────────────────────────────────────────────────────
// AppRoutes is the default export consumed by main.tsx.
// It declares both the parameterised route and a catch-all so that the same
// AppInner layout renders under / as well as /doc/:docId.

export default function AppRoutes(): React.ReactElement {
  return (
    <Routes>
      <Route path="/doc/:docId" element={<AppInner />} />
      <Route path="*" element={<AppInner />} />
    </Routes>
  );
}

// ─── Inner app (has access to route params) ───────────────────────────────────

function AppInner(): React.ReactElement {
  // ── URL params → selectedId ────────────────────────────────────────────────
  // useParams is only safe inside a <Route>; AppInner always runs inside one.
  const { docId } = useParams<{ docId?: string }>();
  const navigate = useNavigate();

  // location.hash gives us the current '#...' fragment (including the '#').
  // Stripping it yields the raw anchor id, e.g. "3-core-concepts".
  const location = useLocation();
  const anchor = location.hash.length > 0 ? location.hash.slice(1) : null;

  // Decode the URL segment back to the raw document id.
  // selectedId preserves the existing string | null contract for all children.
  const selectedId: string | null = docId !== undefined ? decodeURIComponent(docId) : null;
  // Or a file that isn't a document, from the Files tab (all-files.md)
  const shownFile = canListFiles ? fileFromAddress(location) : null;

  // ── Reading position (docs/design/reading-position.md) ───────────────────
  // Every navigation remembers where the reader was: `go` asks the viewer
  // first, and the viewer catches Back/Forward itself. Back/Forward (POP)
  // return to where that history entry was left. A document opened from the
  // Recent menu, or reopened as the app starts (`returning` state), returns
  // to where it was last left; any other open starts at its top or anchor.
  const navigationType = useNavigationType();
  const rememberPosition = useRef<(() => void) | null>(null);
  const go = useCallback(
    (to: string, options?: NavigateOptions) => {
      rememberPosition.current?.();
      navigate(to, options);
    },
    [navigate],
  );

  // ── Recent documents (recent-documents.md) ────────────────────────────────
  // Saved as soon as it changes: leaving as the window closes has no later
  // render to save it in
  const [recent, setRecent] = useState<RecentDocument[]>(loadRecent);
  const recentRef = useRef(recent);
  const updateRecent = useCallback((change: (list: readonly RecentDocument[]) => RecentDocument[]) => {
    const next = change(recentRef.current);
    recentRef.current = next;
    saveRecent(next);
    setRecent(next);
  }, []);
  const handleLeave = useCallback(
    (docId: string, position: ReadingPosition, section: string | null) => updateRecent((list) => withLeft(list, docId, position, section)),
    [updateRecent],
  );

  const returning = (location.state as { returning?: unknown } | null)?.returning === true;
  const restorePosition =
    (navigationType === "POP" ? readingPositionForEntry(location.key) : null) ??
    (returning && selectedId !== null ? (recent.find((d) => d.docId === selectedId)?.position ?? null) : null);

  // ── Focus on Folder: the list, search and count narrow to one folder ───────
  const [focus, setFocus] = useFolderFocus();

  // ── The document list ─────────────────────────────────────────────────────
  // Once loaded with no document in the URL, open one (replace: true, so the
  // browser's Back stays clean): the one last shown in this workspace if it's
  // still there, else the focused folder's README.md or first document, if it
  // has any. A reload that finds documents in a workspace that was empty
  // opens its README.md or first document.
  const { documents, loading: listLoading, error: listError } = useDocuments((docs, first) => {
    if (selectedId !== null || shownFile !== null) return;
    const lastId = first ? recallForWorkspace(LAST_DOCUMENT_KEY) : null;
    const start = first
      ? (docs.find((doc) => doc.id === lastId) ?? startDocument(docs, focus) ?? startDocument(docs, null))
      : startDocument(docs, null);
    if (start === undefined) return;
    // The document last shown, where the reader left it
    navigate("/doc/" + encodeURIComponent(start.id), { replace: true, state: start.id === lastId ? { returning: true } : null });
  });
  const focusedDocuments = useMemo(() => documentsInFolder(documents, focus), [documents, focus]);
  // ── New and changed documents (see reads.ts) ──────────────────────────────
  const reads = useReads();
  // The workspace's git repositories (desktop): the status bar's branch,
  // folder icons, and the documents changed on the branch
  const git = useGitState();
  const agents = useAgents();
  // Messages sent to agents and their answers (request-answers.md): a tab of
  // the agent panel, drawn here in the room the panel keeps (agentPanel.ts)
  const requests = useRequests();
  const [agentTab, setAgentTab] = useState<AgentPanelTabState>({ tab: "agent", agent: "Claude Code" });
  // Read once at first, as the panel's room may be set before the page listens
  const [agentPlace, setAgentPlace] = useState<"bottom" | "right" | null>(panelPlace);
  const [messagesFocus, setMessagesFocus] = useState<{ id: string } | null>(null);
  // The document Messages is filtered on (messages-history.md §4): kept here, as the panel comes and goes
  const [messagesFilter, setMessagesFilter] = useState<DocumentMeta | null>(null);
  const openMessages = useCallback((focusId: string | null = null) => {
    setMessagesFocus(focusId === null ? null : { id: focusId });
    void window.markdownApi?.agentPanel.show("messages");
  }, []);
  useEffect(() => {
    const api = window.markdownApi?.agentPanel;
    if (api === undefined) return;
    let cancelled = false;
    void api.tab().then((state) => {
      if (!cancelled && state !== null) setAgentTab(state);
    });
    const offTab = api.onTabChange(setAgentTab);
    const offLayout = api.onLayoutChange(setAgentPlace);
    return () => {
      cancelled = true;
      offTab();
      offLayout();
    };
  }, []);
  // Messages opened for something the filter hides: every conversation shows
  const showHidden = useCallback(
    (wanted: (item: ChatItem) => boolean) =>
      setMessagesFilter((filter) => {
        if (filter === null) return null;
        const api = window.markdownApi;
        const doc = { path: reviewPath(filter.location, api?.workspacePath, api?.platform), location: filter.location };
        return chatItems(requests).some((item) => wanted(item) && !isAboutDocument(item, doc)) ? null : filter;
      }),
    [requests],
  );
  const openNews = useCallback(() => {
    showHidden(itemHasNews);
    openMessages();
  }, [showHidden, openMessages]);
  const openConversation = useCallback(
    (id: string) => {
      showHidden((item) => requestsOf(item).some((r) => r.id === id));
      openMessages(id);
    },
    [showHidden, openMessages],
  );
  useEffect(() => window.markdownApi?.requests.onShow(openNews), [openNews]);
  // The sessions the user chose since the window opened, latest first, then
  // those notes and messages went to: where Send starts with several in a
  // loop (review-loop.md)
  const [usedSessions, setUsedSessions] = useState<readonly number[]>([]);
  const chooseSession = useCallback((pid: number) => setUsedSessions((prev) => [pid, ...prev.filter((p) => p !== pid)]), []);
  const sendFromMessages = useCallback(async (message: OutgoingMessage): Promise<string | null> => {
    const api = window.markdownApi;
    if (!api) return null;
    try {
      const sent = await api.requests.send(message);
      if (sent !== null && message.to[0] !== undefined) chooseSession(message.to[0]);
      return sent?.id ?? null;
    } catch {
      return null;
    }
  }, [chooseSession]);
  const seeRequests = useCallback((ids: string[]) => void window.markdownApi?.requests.seen(ids).catch(() => {}), []);
  const requestNews = newsLine(requests);
  // A dot on the Messages tab in the agent's header while there's news
  useEffect(() => window.markdownApi?.agentPanel.setMessagesNews(requestNews !== null), [requestNews]);
  // A browser tab: its title asks for attention while it's hidden
  useTabAttention(window.markdownApi?.browser === true, requestNews);
  // The open folder, named in the status bar (a new workspace reloads the page)
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  useEffect(() => {
    let current = true;
    fetchWorkspace()
      .then((info) => current && setWorkspace(info))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  const branchChanges = useMemo(() => changesById(git, documents), [git, documents]);
  const changedIds = useMemo(() => (branchChanges === null ? null : new Set(branchChanges.keys())), [branchChanges]);
  const changedInFocus = useMemo(
    () => (changedIds === null ? 0 : focusedDocuments.filter((doc) => changedIds.has(doc.id)).length),
    [focusedDocuments, changedIds],
  );
  // ── Status, tag, Unread and branch filters: the list, search and count narrow further ─
  // (not the Marks view, which has nowhere to show them). The open document
  // stays listed under Unread once it's read
  const [metaFilters, setMetaFilters] = useMetaFilters();
  // spec-kit features and OpenSpec changes (framework-presets.md), and the
  // documents of those waiting for review
  const units = useMemo(() => unitsByFolder(documents), [documents]);
  const waitingDocIds = useMemo(() => waitingIds(units.values()), [units]);
  const unitList = useMemo(() => [...units.values()], [units]);
  const waitingInFocus = useMemo(() => waitingCount(focusedDocuments, units), [focusedDocuments, units]);
  const listedDocuments = useMemo(
    () => filterByMeta(focusedDocuments, metaFilters, reads.unreadIds, selectedId, changedIds, waitingDocIds),
    [focusedDocuments, metaFilters, reads.unreadIds, selectedId, changedIds, waitingDocIds],
  );
  const unreadInFocus = useMemo(
    () => unreadCount(focusedDocuments.map((doc) => doc.id), reads.unreadIds),
    [focusedDocuments, reads.unreadIds],
  );
  // Counted within the focused folder, so no choice leads to an empty list
  const metaOptions = useMemo(() => filterOptions(focusedDocuments, metaFilters), [focusedDocuments, metaFilters]);

  // ── The shown document's content, refreshed in place on live reload ───────
  const contentState = useShownDocument(selectedId);

  // ── Search (sidebar) → highlights and scrolling in the viewer ─────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState<SearchFocus | null>(null);

  // ── Bookmarks and highlights (kept outside the workspace; see useMarks.ts) ─
  const marks = useMarks();
  // Missing files' marks follow the folder focus, as the listed documents do
  const missingInFocus = useMemo(
    () => (focus === null ? marks.missing : marks.missing.filter((m) => inFolder(m.location, focus))),
    [marks.missing, focus],
  );
  // The Documents list counts what's left to look at; resolved notes are only
  // mentioned in a document's hover card
  const highlightCounts = useMemo(() => countsByDoc(marks.byDoc, isCounted), [marks.byDoc]);
  const resolvedCounts = useMemo(() => countsByDoc(marks.byDoc, (h) => !isCounted(h)), [marks.byDoc]);
  const questionCounts = useMemo(() => countsByDoc(marks.byDoc, isOpenQuestion), [marks.byDoc]);
  const bookmarkedIds = useMemo(
    () => new Set([...marks.byDoc].flatMap(([id, m]) => (findBookmark(m.bookmarks, null) ? [id] : []))),
    [marks.byDoc],
  );
  const [sidebarView, setSidebarView] = useState<SidebarView>(() => {
    const saved = getItem(SIDEBAR_VIEW_KEY);
    return saved === "marks" || (saved === "files" && canListFiles) ? saved : "documents";
  });
  const chooseSidebarView = useCallback((view: SidebarView) => {
    setSidebarView(view);
    setItem(SIDEBAR_VIEW_KEY, view);
  }, []);
  const showDocumentsView = useCallback(() => chooseSidebarView("documents"), [chooseSidebarView]);
  const sidebarTabs = <SidebarTabs view={sidebarView} onChange={chooseSidebarView} unread={unreadInFocus} files={canListFiles} />;
  // A mark to scroll to once its document is shown (opened from the Marks view)
  const [markFocus, setMarkFocus] = useState<(MarkFocus & { docId: string }) | null>(null);
  // Leaving its document uses it up, so Back to that document returns to the
  // saved scroll position, not to the mark again (reset while rendering)
  const [focusSeenIn, setFocusSeenIn] = useState(selectedId);
  if (focusSeenIn !== selectedId) {
    setFocusSeenIn(selectedId);
    if (markFocus !== null && markFocus.docId === focusSeenIn) setMarkFocus(null);
  }
  // The open document's highlights found in its text (the viewer reports them)
  const [located, setLocated] = useState<Located | null>(null);

  // ── Back / forward (desktop app only; null in the browser) ─────────────────
  const history = useDesktopHistory();

  // ── Open in editor (desktop app only) ───────────────────────────────────────
  // undefined: not the desktop app; null: the system's default app
  const [editorName, setEditorName] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const api = window.markdownApi;
    if (!api || !DESKTOP) return;
    let cancelled = false;
    void api.getEditorName().then((name) => {
      if (!cancelled) setEditorName(name);
    });
    const unsubscribe = api.onEditorChange(setEditorName);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // ── Opening from the system (desktop app only) ─────────────────────────────
  // A file of this workspace opened from Finder, the command line or a drop
  // is shown like any other navigation, so Back returns to where you were.
  const dragging = useFileDrop();

  // The main process dispatches it with a user gesture (see openPath in
  // desktop/src/main.ts), so the new history entry isn't skipped by Back.
  useEffect(() => {
    function onOpenDocument(e: Event) {
      const id = (e as CustomEvent<unknown>).detail;
      if (typeof id === "string") go("/doc/" + encodeURIComponent(id));
    }
    window.addEventListener("folio:open-document", onOpenDocument);
    return () => window.removeEventListener("folio:open-document", onOpenDocument);
  }, [go]);

  // ── Display options (header menu) ─────────────────────────────────────────
  const [theme, setTheme] = useTheme();
  const [readingWidth, setReadingWidth] = useReadingWidth();
  const [fontSize, setFontSize] = useFontSize();
  const [docStyle, setDocStyle] = useDocStyle();
  const [smartValues, setSmartValues] = useSmartValues();
  useCustomCss();
  const [outlinePinned, setOutlinePinned] = useOutlinePinned();
  const [notePlace, setNotePlace] = useNotePlace();
  const [showResolved, setShowResolved] = useShowResolved();
  // Beside chosen, but the view too narrow for the column: notes are shown inline
  const [notesShownInline, setNotesShownInline] = useState(false);
  const [groupByFolder, setGroupByFolder] = useGroupByFolder();
  const [documentSort, setDocumentSort] = useDocumentSort();
  const [searchDocumentText, setSearchDocumentText] = useSearchDocumentText();
  const reviewIntro = useReviewIntro();
  // The opening line of copied review notes: undefined for the default, null for none
  const reviewIntroText = !reviewIntro.on ? null : reviewIntro.text.trim() === "" ? undefined : reviewIntro.text;

  // ── Settings panel: ⌘, (the Settings… menu item in the desktop app) or the
  // status bar's gear ─────────────────────────────────────────────────────────
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const api = window.markdownApi;
    if (api && DESKTOP) return api.settings.onShow(() => setSettingsOpen(true));
    // Browser: no menu, so the shortcut is handled here
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // ── Panel / divider state ──────────────────────────────────────────────────
  const [panelWidth, setPanelWidth] = useState(() => loadSidebar().width);
  const [collapsed, setCollapsed] = useState(() => loadSidebar().collapsed);

  // Remember the sidebar once a drag or resize settles
  useEffect(() => {
    const timer = setTimeout(() => setItem(SIDEBAR_KEY, JSON.stringify({ width: panelWidth, collapsed })), 300);
    return () => clearTimeout(timer);
  }, [panelWidth, collapsed]);
  const isDragging = useRef(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // ── Images in the workspace, for Obsidian's ![[image.png]] embeds ──────────
  // Loaded once, and again when the workspace changes (desktop live reload)
  const [attachments, setAttachments] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchAttachments()
        .then((list) => {
          if (!cancelled) setAttachments(list);
        })
        .catch(() => {
          // Embeds by name show as "not found"; everything else still works
        });
    };
    load();
    const unsubscribe = onWorkspaceChange(load);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // ── Navigation handler passed to DocumentList ──────────────────────────────
  // Replaces the old setSelectedId callback; pushes a new history entry so
  // the user can navigate back with the browser back-button.
  // A search result also asks the viewer to scroll to its match; for the
  // document already shown, that's all it does (no duplicate history entry).
  const handleSelect = useCallback(
    (id: string, occurrence?: number) => {
      if (occurrence !== undefined) setSearchFocus({ docId: id, occurrence, nonce: Date.now() });
      if (id !== selectedId || occurrence === undefined) go("/doc/" + encodeURIComponent(id));
    },
    [go, selectedId],
  );

  // ── Anchor-click handler passed to MarkdownViewer ─────────────────────────
  // Called when the user clicks an in-document '#...' link (e.g. a TOC entry).
  // We push a full history entry so the browser Back button restores the
  // previous location (document + anchor, or document root if no anchor).
  // The viewer remembered where the reader was before it scrolled to it.
  const handleAnchorClick = useCallback(
    (anchorId: string) => {
      if (selectedId === null) return; // guard: no document selected yet
      navigate("/doc/" + encodeURIComponent(selectedId) + "#" + anchorId);
    },
    [navigate, selectedId],
  );

  // ── Cross-document link handler passed to MarkdownViewer ────────────────
  // A link to another workspace document opens it (optionally at an anchor),
  // pushing a history entry like any other document switch.
  const handleOpenDocument = useCallback(
    (id: string, anchorId: string | null) => {
      go("/doc/" + encodeURIComponent(id) + (anchorId ? "#" + anchorId : ""));
    },
    [go],
  );

  // ── Drag handlers ──────────────────────────────────────────────────────────
  const handleDividerMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      isDragging.current = true;
      dragStartX.current = e.clientX;
      dragStartWidth.current = panelWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [panelWidth],
  );

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!isDragging.current) return;
      const delta = e.clientX - dragStartX.current;
      const next = Math.max(PANEL_MIN_WIDTH, dragStartWidth.current + delta);
      // Don't exceed 40% of container width
      const maxWidth = containerRef.current
        ? containerRef.current.offsetWidth * 0.4
        : PANEL_MAX_WIDTH;
      setPanelWidth(Math.min(next, maxWidth));
      // If dragged wide while collapsed, expand
      if (delta > 20) setCollapsed(false);
    }

    function onMouseUp() {
      if (!isDragging.current) return;
      isDragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const toggleCollapse = useCallback(() => {
    setCollapsed((c) => !c);
  }, []);

  // ── The drawer: in a narrow window the document list slides in over the
  // document, and closes once used. Not remembered: the list's setting above
  // is for when there's room, and applies again when there is ──────────────
  const sidebarAsDrawer = useNarrowerThan(SIDEBAR_DRAWER_WIDTH);
  const [drawer, setDrawer] = useState<"documents" | null>(null);
  // Resizing or rotating into another layout closes the open drawer
  const [shownDrawerLayout, setShownDrawerLayout] = useState(sidebarAsDrawer);
  if (sidebarAsDrawer !== shownDrawerLayout) {
    setShownDrawerLayout(sidebarAsDrawer);
    setDrawer(null);
  }
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const sidebarShown = sidebarAsDrawer ? drawer === "documents" : !collapsed;

  // ── The outline (docs/design/outline-dropdown.md): a drop-down from its
  // button, or pinned as a column beside the text where there's room for it,
  // the notes column's first ───────────────────────────────────────────────
  const outlineTooNarrowToPin = useNarrowerThan(OUTLINE_PIN_WIDTH);
  const [outlineOpen, setOutlineOpen] = useState(false);
  // ── The document's marks (docs/design/marks-dropdown.md): a drop-down
  // from its button beside the outline's; one of the two open at a time ────
  const [marksOpen, setMarksOpen] = useState(false);
  const closeMarks = useCallback(() => setMarksOpen(false), []);
  const toggleMarks = useCallback(() => {
    setOutlineOpen(false);
    setMarksOpen((open) => !open);
  }, []);
  const marksButtonRef = useRef<HTMLButtonElement>(null);
  const [outlineDocked, setOutlineDocked] = useState(false);
  const outlinePressed = outlineDocked || outlineOpen;
  const closeOutline = useCallback(() => setOutlineOpen(false), []);
  const onOutlineDockedChange = useCallback((docked: boolean) => {
    setOutlineDocked(docked);
    // Docked, it's no longer the drop-down, and shouldn't come back as one open
    if (docked) setOutlineOpen(false);
  }, []);
  // The button, or ⌘⇧O, unpins a docked outline; else opens or closes the drop-down
  const toggleOutline = useCallback(() => {
    setMarksOpen(false);
    if (outlineDocked) setOutlinePinned(false);
    else setOutlineOpen((open) => !open);
  }, [outlineDocked, setOutlinePinned]);
  const outlineButtonRef = useRef<HTMLButtonElement>(null);
  // The heading of the section being read, in the path
  const [readingSection, setReadingSection] = useState<{ id: string; text: string } | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  useDrawerFocus(sidebarAsDrawer && drawer === "documents", sidebarRef);

  const toggleSidebar = useCallback(() => {
    if (sidebarAsDrawer) setDrawer((d) => (d === "documents" ? null : "documents"));
    else setCollapsed((c) => !c);
  }, [sidebarAsDrawer]);
  const showSidebar = useCallback(() => {
    if (sidebarAsDrawer) setDrawer("documents");
    else setCollapsed(false);
  }, [sidebarAsDrawer]);

  // Escape closes a drawer, unless something in it used the key
  useEffect(() => {
    if (drawer === null) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) setDrawer(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawer]);

  // A breadcrumb folder: focus the list on it, showing the list if hidden
  const focusFolder = useCallback(
    (folder: string) => {
      setFocus(folder);
      showSidebar();
    },
    [setFocus, showSidebar],
  );


  // ⌘B / Ctrl+B toggles the sidebar, as in VS Code
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  // Print styles (see @media print rules) strip the side panel and other app
  // chrome, leaving only the rendered document.
  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // ── Derived values ─────────────────────────────────────────────────────────
  const effectivePanelWidth = collapsed ? 0 : panelWidth;

  const contentValue =
    contentState.status === "success" ? contentState.content : null;
  const contentId = contentState.status === "success" ? contentState.id : null;
  // Shown for a few seconds with the window focused: read, at the version shown
  const contentSha1 = contentState.status === "success" ? contentState.sha1 : null;
  // Open in Editor (the header, ⋯ and the File menu): at the section being read, the file alone above the first
  const readingSectionId = readingSection?.id ?? null;
  const openInEditor = useCallback(() => {
    const line = contentValue === null || readingSectionId === null ? undefined : lineOfHeading(contentValue, readingSectionId);
    void window.markdownApi?.openInEditor(line);
  }, [contentValue, readingSectionId]);
  useEffect(
    () =>
      window.markdownApi?.onFindCommand((command) => {
        if (command === "open-in-editor") openInEditor();
      }),
    [openInEditor],
  );
  useMarkReadWhenShown(contentId, contentSha1, contentId !== null && reads.unreadIds.has(contentId), reads.markRead);
  // Read, by the same measure: listed in Recent
  useWhenShown(contentId, contentId !== null, (id) => updateRecent((list) => withViewed(list, id)));
  const recentItems = useMemo(() => {
    const byId = new Map(documents.map((doc) => [doc.id, doc]));
    return recent
      .flatMap((entry): RecentItem[] => {
        const doc = byId.get(entry.docId);
        if (doc === undefined || doc.id === selectedId) return [];
        const slash = doc.location.lastIndexOf("/");
        return [
          {
            id: doc.id,
            title: doc.title,
            folder: slash < 0 ? "" : doc.location.slice(0, slash),
            filename: doc.filename,
            status: doc.meta?.status ?? null,
            section: entry.section,
            readAt: entry.readAt,
            unread: reads.unreadIds.has(doc.id),
          },
        ];
      })
      .slice(0, MAX_RECENT);
  }, [recent, documents, selectedId, reads.unreadIds]);
  const openRecent = useCallback((id: string) => go("/doc/" + encodeURIComponent(id), { state: { returning: true } }), [go]);
  const removeRecent = useCallback((id: string) => updateRecent((list) => withRemoved(list, id)), [updateRecent]);
  // The Bookmarks menu (marks-dropdown.md §4): the listed documents' bookmarks,
  // each opening its document at the top or at the heading
  const bookmarkMenuItems = useMemo(() => bookmarkedDocuments(focusedDocuments, marks.byDoc), [focusedDocuments, marks.byDoc]);
  const openBookmark = useCallback(
    (docId: string, heading: BookmarkHeading | null) => {
      setMarkFocus({ docId, target: heading === null ? { top: true } : { heading }, nonce: Date.now() });
      if (docId !== selectedId) go("/doc/" + encodeURIComponent(docId));
    },
    [go, selectedId],
  );

  // ── What changed since the version last read: captured when a changed
  // document is shown, and kept (with that version's text) until another
  // one is opened, so the banner doesn't vanish once the document is read
  const [changeBase, setChangeBase] = useState<ChangeBase | null>(null);
  if (changeBase !== null && changeBase.docId !== selectedId) setChangeBase(null);
  const contentRead = contentId === null ? undefined : reads.byDoc.get(contentId);
  const needsChangeBase =
    contentId !== null &&
    contentId === selectedId &&
    changeBase === null &&
    contentRead?.read != null &&
    contentRead.read.sha1 !== contentRead.sha1;
  useEffect(() => {
    if (!needsChangeBase || contentId === null || contentRead?.read == null) return;
    let cancelled = false;
    const { read, baseline } = contentRead;
    fetchLastRead(contentId)
      .catch(() => null)
      .then((text) => {
        if (!cancelled) setChangeBase({ docId: contentId, read, baseline, text, closed: false });
      });
    return () => {
      cancelled = true;
    };
  }, [needsChangeBase, contentId, contentRead]);
  const shownChangeBase = changeBase !== null && changeBase.docId === contentId && !changeBase.closed ? changeBase : null;
  const changes = useMemo(
    () => (shownChangeBase?.text == null || contentValue === null ? null : sectionChanges(shownChangeBase.text, contentValue)),
    [shownChangeBase, contentValue],
  );
  const shownStatusChange = useMemo(
    () => (shownChangeBase?.text == null || contentValue === null ? null : statusChange(shownChangeBase.text, contentValue)),
    [shownChangeBase, contentValue],
  );
  // Remember the shown document for the next launch (one that loaded, not a missing one)
  useEffect(() => {
    if (contentId !== null) rememberForWorkspace(LAST_DOCUMENT_KEY, contentId);
  }, [contentId]);
  const { add: addMark, recolor, setNote, remove: removeMark, setLoop, setSection, takePassage, reply, editReply, deleteReply, markSeen, toggleBookmark, removeBookmark, imagesFolder } = marks;
  const shownRounds = contentId === null ? undefined : marks.byDoc.get(contentId)?.rounds;
  const [statusMessage, setStatusMessage] = useStatusMessage();
  const [markSent, setMarkSent] = useMarkSent();
  const [guideOpen, setGuideOpen] = useGuideOpen();
  // The agents in a review loop on the shown document: its note editors
  // offer Send, which gives them one note without the Send dialog
  const shownLocation = documents.find((doc) => doc.id === contentId)?.location ?? null;
  // The latest request about the shown document: a card at the top of its notes column
  const shownRequest =
    shownLocation === null
      ? null
      : documentRequest(requests, reviewPath(shownLocation, window.markdownApi?.workspacePath, window.markdownApi?.platform));
  const shownRequestCard = useMemo(
    () =>
      shownRequest === null
        ? null
        : {
            // The state first: the line is cut at the column's width
            text: `${recipientsText(shownRequest)}: ${stateText(shownRequest, agents)} · You asked: ${shownRequest.text.split("\n")[0] ?? ""}`,
            onOpen: () => openConversation(shownRequest.id),
          },
    [shownRequest, agents, openConversation],
  );
  const recentAgents = useMemo(
    () => [...usedSessions, ...recentSessions(requests, [...marks.byDoc.values()].flatMap((m) => m.rounds ?? []))],
    [usedSessions, requests, marks.byDoc],
  );
  // One session gets them: with several, a menu beside Send picks it
  const recipients = useMemo((): Recipients | null => {
    const to = shownLocation === null ? null : recipientFor(agents, shownLocation, recentAgents);
    if (shownLocation === null || to === null) return null;
    return { sessions: agentsFor(agents, shownLocation).sort((a, b) => a.pid - b.pid), to, onChoose: chooseSession };
  }, [agents, shownLocation, recentAgents, chooseSession]);
  const sendTo = recipients === null ? null : recipients.to.client;
  // Agents in a loop, none on the shown document: its note editors say where
  // they are instead of offering Send, and offer to start the panel's in the workspace
  const elsewhere = useMemo((): ElsewhereHint | null => {
    const away = shownLocation === null ? null : agentsElsewhere(agents, shownLocation);
    if (away === null) return null;
    const panel = window.markdownApi?.agentPanel;
    return { ...away, openInWorkspace: away.inPanel && panel !== undefined ? () => void panel.openInWorkspace() : null };
  }, [agents, shownLocation]);
  const { send: recordSend } = marks;
  const sendNow = useCallback(
    (docId: string, saved: Promise<void>, target: { highlightId: string } | "document") => {
      if (recipients === null) return;
      const { to, sessions } = recipients;
      chooseSession(to.pid);
      // After the save, so the agent gets the note as written
      void saved
        .then(() =>
          recordSend(
            [{ docId, highlightIds: target === "document" ? [] : [target.highlightId], documentNote: target === "document", to: to.pid }],
            markSent,
            to.client,
          ),
        )
        .then((round) => {
          if (round !== null) setStatusMessage({ text: `Sent 1 note to ${sessions.length > 1 ? (sessionLabels(sessions).get(to.pid) ?? to.client) : to.client}` });
        });
    },
    [recipients, chooseSession, recordSend, markSent, setStatusMessage],
  );

  // ── This round (round-summary.md) ─────────────────────────────────────────
  // Opened from the branch menu's This Round…, for that repository
  const [roundLocation, setRoundLocation] = useState<string | null>(null);

  // What's new in this release (whats-new.md): once after an upgrade, and
  // from Help → What's New in Folio. Not in the demo, which has no upgrades.
  // A browser's first visit counts as a first run: it opens on a folder
  const [whatsNew, setWhatsNew] = useState<Release[] | null>(() => {
    const api = window.markdownApi;
    if (api === undefined) return null;
    const shown = releasesAtStartup(getItem(LAST_SEEN_KEY), api.workspacePath === null || api.browser === true);
    return shown.length === 0 ? null : shown;
  });
  // Recorded when it opens (or is skipped), so a quit before Close doesn't show it again
  useEffect(() => {
    if (window.markdownApi !== undefined) setItem(LAST_SEEN_KEY, APP_VERSION);
  }, []);
  useEffect(
    () =>
      window.markdownApi?.onFindCommand((command) => {
        if (command === "whats-new") setWhatsNew(currentReleases());
      }),
    [],
  );
  useEffect(() => window.markdownApi?.git.onShowRound(setRoundLocation), []);
  // And from the header's task menu once every task is done: the open document's repository
  const documentRepoLocation = shownLocation === null ? null : (repositoryOf(git, shownLocation)?.location ?? null);
  const showDocumentRound = useMemo(
    () => (documentRepoLocation === null ? undefined : () => setRoundLocation(documentRepoLocation)),
    [documentRepoLocation],
  );
  const round = useRound(roundLocation, git);
  const roundRepo = roundLocation === null ? undefined : git?.repositories.find((repo) => repo.location === roundLocation);
  const roundAgent = roundLocation === null ? null : committer(agents, roundLocation);
  const roundDecisions = useMemo(() => decisionsSince(marks.byDoc.values(), round?.since?.date ?? null), [marks.byDoc, round]);
  const roundRequest = round && roundRepo ? commitRequest(round, roundRepo.root) : null;
  const roundRoot = roundRepo?.root ?? null;
  const roundLastRequest = useMemo(() => (roundRoot === null ? null : lastCommitRequest(requests, roundRoot)), [requests, roundRoot]);
  const commitRound = useCallback(() => {
    if (roundRequest === null || roundAgent === null) return;
    const agent = roundAgent;
    setRoundLocation(null);
    // Kept as a commit request: Folio watches git for the commit that follows (request-answers.md §5)
    const commit = roundLocation ?? "";
    const text = round && roundRepo ? commitRequest(round, roundRepo.root, { answered: true }) : roundRequest;
    void recordSend([], false, agent.client, { text, to: [agent.pid], commit }).then((sent) => {
      if (sent !== null) setStatusMessage({ text: `Asked ${agent.client} to commit this round` });
    });
  }, [roundRequest, roundAgent, roundLocation, round, roundRepo, recordSend, setStatusMessage]);
  const copyRoundRequest = useCallback(() => {
    if (roundRequest === null) return;
    setRoundLocation(null);
    void copyText(roundRequest).then((ok) => setStatusMessage({ text: ok ? "Copied the request to commit this round" : "Couldn't copy the request" }));
  }, [roundRequest, setStatusMessage]);
  // Approve on a spec-kit feature or OpenSpec change (framework-presets.md §5):
  // the approval goes on its main document's note (its step, and the state
  // it was approved in), and to the agent at once when one listens here. The agent runs the
  // framework's next step; Folio writes nothing
  const unitApproval = useMemo((): UnitApproval => {
    const noteOf = (unit: FrameworkUnit) => (unit.main === null ? undefined : marks.byDoc.get(unit.main)?.note);
    return {
      asked: (unit) => {
        const note = noteOf(unit);
        return note !== undefined && note.state !== "resolved" && approvalPending(note.approval, unit);
      },
      approve: (unit) => {
        const approval = approvalFor(unit);
        if (unit.main === null || approval === null) return;
        const note = noteOf(unit);
        const saved = marks.saveDocumentNote(unit.main, {
          text: note?.text ?? null,
          requestedStatus: note?.requestedStatus ?? null,
          approval,
          state: "open",
        });
        if (sendTo !== null) sendNow(unit.main, saved, "document");
        else void saved.then(() => setStatusMessage({ text: `Approval of ${unit.name} saved: send it to the agent with Send or Copy` }));
      },
    };
  }, [marks, sendTo, sendNow, setStatusMessage]);

  // Changes to the shown document's marks, from the viewer
  const markHandlers = useMemo((): MarkHandlers | undefined => {
    if (contentId === null) return undefined;
    return {
      add: (anchor: TextAnchor, color: HighlightColor) => addMark(contentId, anchor, color),
      recolor: (id: string, color: HighlightColor) => void recolor(contentId, id, color),
      setNote: (id: string, note: string | null, images?: readonly NoteImage[]) => void setNote(contentId, id, note, images),
      remove: (id: string) => void removeMark(contentId, id),
      setLoop: (id, changes) => void setLoop(contentId, id, changes),
      setSection: (id, section) => void setSection(contentId, id, section),
      takePassage: (id, replacement) => void takePassage(contentId, id, replacement),
      reply: (id, text, choice, images) => void reply(contentId, id, text, choice, images),
      editReply: (id, replyId, text, choice, images) => void editReply(contentId, id, replyId, text, choice, images),
      deleteReply: (id, replyId) => void deleteReply(contentId, id, replyId),
      markSeen: (id) => void markSeen(contentId, id),
      toggleHeadingBookmark: (heading) => void toggleBookmark(contentId, heading),
      rounds: shownRounds,
      sendTo,
      recipients,
      elsewhere,
      saveAndSend: (id, note, images) =>
        sendNow(contentId, note === undefined ? Promise.resolve() : setNote(contentId, id, note, images), { highlightId: id }),
      replyAndSend: (id, r) =>
        sendNow(
          contentId,
          r.replyId === null
            ? reply(contentId, id, r.text, r.choice ?? undefined, r.images)
            : editReply(contentId, id, r.replyId, r.text, r.choice, r.images),
          { highlightId: id },
        ),
    };
  }, [contentId, addMark, recolor, setNote, removeMark, setLoop, setSection, takePassage, reply, editReply, deleteReply, markSeen, toggleBookmark, shownRounds, sendTo, recipients, elsewhere, sendNow]);
  const shownMarks = contentId === null ? undefined : marks.byDoc.get(contentId);
  const documentBookmarked = shownMarks !== undefined && findBookmark(shownMarks.bookmarks, null) !== undefined;
  // The Marks button: disabled with nothing to list, and the notes waiting on the reader as its count
  const documentHasMarks =
    shownMarks !== undefined && hasDocumentMarks(shownMarks.highlights, shownMarks.bookmarks, shownMarks.note);
  const marksWaiting = shownMarks === undefined ? 0 : needsYouCount(shownMarks.highlights, shownMarks.note);

  // ── The note on the document as a whole (document-notes.md) ────────────────
  const documentNote = shownMarks?.note;
  // New replies on it: a dot on the toolbar button, as on a highlight's note marker
  const documentNoteNew = documentNote !== undefined && newReplies(documentNote).length > 0;
  const shownStatus = documents.find((doc) => doc.id === contentId)?.meta?.status ?? null;
  // With the status now: once seen, a status the note asked for is no longer New
  const seeDocumentNote = useCallback(() => {
    if (contentId !== null) void markSeen(contentId, null, shownStatus);
  }, [contentId, markSeen, shownStatus]);
  const noteButtonRef = useRef<HTMLButtonElement>(null);
  // ⋯, which the note's editor opens under while its button is folded into it
  const moreAnchorRef = useRef<HTMLDivElement>(null);
  // Pressing the button while the editor is open saves and closes it (as any
  // click outside it does); the click that follows mustn't open it again
  const noteEditorWasOpen = useRef(false);
  // Open for one document: showing another closes it
  const [noteEditorFor, setNoteEditor] = useState<({ docId: string } & NoteEditorAnchor) | null>(null);
  const noteEditor = noteEditorFor !== null && noteEditorFor.docId === contentId ? noteEditorFor : null;
  // Under the toolbar button, or under what was clicked in the document (its status, Edit)
  const openNoteEditor = useCallback(
    (from?: HTMLElement) => {
      const box = (from ?? noteButtonRef.current ?? moreAnchorRef.current)?.getBoundingClientRect();
      if (box === undefined || contentId === null) return;
      setNoteEditor(
        from === undefined
          ? { docId: contentId, right: box.right, bottom: box.bottom }
          : { docId: contentId, left: box.left, bottom: box.bottom },
      );
    },
    [contentId],
  );
  // Offered in the editor after the known statuses
  const workspaceStatuses = useMemo(
    () => [...new Set(documents.flatMap((doc) => (doc.meta?.status != null ? [doc.meta.status] : [])))],
    [documents],
  );
  const documentNotes = useMemo(
    () => new Map([...marks.byDoc].flatMap(([id, m]) => (m.note !== undefined ? [[id, m.note] as const] : []))),
    [marks.byDoc],
  );

  // Open a mark from the Marks view: its document (a history entry, so Back
  // returns), scrolled to the highlight or heading. A highlight opens its
  // popover, which says which one it is where several are in view; the note
  // on the document opens its editor, with the header in view at the top
  const openMark = useCallback(
    (docId: string, target: MarkTarget) => {
      if (target !== null && "documentNote" in target) {
        setMarkFocus({ docId, target: { top: true }, nonce: Date.now() });
        // Under the toolbar button, which stays put across documents; shown once the document is
        const box = (noteButtonRef.current ?? moreAnchorRef.current)?.getBoundingClientRect();
        if (box !== undefined) setNoteEditor({ docId, right: box.right, bottom: box.bottom });
      } else if (target !== null) setMarkFocus({ docId, target, open: "highlight" in target, nonce: Date.now() });
      if (docId !== selectedId) go("/doc/" + encodeURIComponent(docId));
    },
    [go, selectedId],
  );
  // ── Links in messages (handoffs.md) ───────────────────────────────────────
  // To a document, a heading, a note or lines of it. Always a new history
  // entry, so Back returns to where the reader was, in the same document too.
  const byDocRef = useRef(marks.byDoc);
  useEffect(() => {
    byDocRef.current = marks.byDoc;
  }, [marks.byDoc]);
  const openFromMessage = useCallback(
    (docId: string, anchor: string | null, lines?: LineRange) => {
      const noteId = noteInAnchor(anchor);
      handleOpenDocument(docId, noteId === null ? anchor : null);
      if (noteId === null && anchor !== null) return;
      const note = noteId === null ? undefined : byDocRef.current.get(docId)?.highlights.find((h) => shortNoteId(h.id) === noteId);
      // The top without a place to go (a deleted note too): the document may be open already
      const target: MarkFocus["target"] = lines !== undefined ? { lines } : note !== undefined ? { highlight: note.id } : { top: true };
      // With the navigation, which is a transition: before it, the viewer would scroll away again
      startTransition(() => setMarkFocus({ docId, target, open: note !== undefined, nonce: Date.now() }));
    },
    [handleOpenDocument],
  );
  const messageLinks = useMemo<MessageLinks>(() => {
    const api = window.markdownApi;
    const idsByLocation = new Map(documents.map((doc) => [doc.location, doc.id]));
    return {
      idsByLocation,
      resolve: (href) => resolveMessageLink(href, idsByLocation, api?.workspacePath ?? null),
      onOpenDocument: openFromMessage,
      ...(api === undefined || editorName === undefined
        ? {}
        : {
            code: {
              // macOS always has one to open text in; elsewhere the default app could run a script
              editor: editorName ?? (IS_MAC_DESKTOP ? "the default text editor" : null),
              find: api.findCode,
              open: api.openCode,
            },
          }),
    };
  }, [documents, editorName, openFromMessage]);
  const contentLoading = contentState.status === "loading";
  const contentError =
    contentState.status === "error" ? contentState.message : null;

  const selectedDoc = documents.find((doc) => doc.id === selectedId) ?? null;
  const openLocation = shownFile ?? selectedDoc?.location ?? null;
  const [openFolders, setFoldersOpen] = useOpenFolders(openLocation);

  // ── Agents' new replies (docs/design/agent-integration.md): the status bar
  // says who replied to how many notes, asked how many questions or left how
  // many comments (agent-questions.md); each click opens the first with its
  // thread (a highlight's popover, or the note on the document's editor).
  // Opening it marks the replies seen, so the next click gets the next note.
  // Counted within the focused folder, as the list is; with none there, the
  // other folders' count, "in other folders", whose click ends the focus so
  // the note's document is listed
  const allReplied = useMemo(() => repliedNotes(marks.byDoc), [marks.byDoc]);
  // The Documents list marks where they are, so a reply in a document that
  // isn't open is found without the status bar
  const newsCounts = useMemo(() => newsByDoc(allReplied), [allReplied]);

  // A workspace with spec-kit or OpenSpec opens on what waits for review
  // (framework-presets.md §4), unless the agent has something new or a
  // question for the user, or filters were left on. Once per page: a new
  // workspace reloads it
  const chosenWaiting = useRef(false);
  useEffect(() => {
    if (chosenWaiting.current || listLoading || !marks.loaded) return;
    chosenWaiting.current = true;
    if (waitingInFocus === 0 || hasFilters(metaFilters) || newsCounts.size > 0 || questionCounts.size > 0) return;
    setMetaFilters({ ...NO_FILTERS, waiting: true });
  }, [listLoading, marks.loaded, waitingInFocus, metaFilters, newsCounts, questionCounts, setMetaFilters]);
  const repliedInFocus = useMemo(() => {
    if (focus === null) return allReplied;
    const ids = new Set(focusedDocuments.map((doc) => doc.id));
    return allReplied.filter((note) => ids.has(note.docId));
  }, [allReplied, focusedDocuments, focus]);
  const repliedElsewhere = repliedInFocus.length === 0 && allReplied.length > 0;
  const replied = repliedElsewhere ? allReplied : repliedInFocus;
  const repliedText = repliesSummary(replied);
  // A browser tab asks for attention for replies to notes too
  useTabAttention(window.markdownApi?.browser === true, repliedText);
  const repliedParts = repliesParts(replied);
  // The live demo has no agent panel to show its simulated agent at work
  const demoWorking = useMemo(() => (IS_DEMO ? workingText(marks.byDoc, documents, agents) : null), [marks.byDoc, documents, agents]);
  const showNextReplied = useCallback(() => {
    const note = replied[0];
    if (note === undefined) return;
    if (repliedElsewhere) setFocus(null);
    if (note.highlightId !== null) {
      setMarkFocus({ docId: note.docId, target: { highlight: note.highlightId }, open: true, nonce: Date.now() });
      if (note.docId !== selectedId) go("/doc/" + encodeURIComponent(note.docId));
    } else openMark(note.docId, { documentNote: true });
  }, [replied, repliedElsewhere, setFocus, selectedId, go, openMark]);
  // A click on the desktop's reply notification does the same: it counts the
  // whole workspace, so it too ends the focus when the note is outside it
  const showRepliedRef = useRef(showNextReplied);
  useEffect(() => {
    showRepliedRef.current = showNextReplied;
  });
  useEffect(
    () =>
      window.markdownApi?.agents.onShowReplies(() => showRepliedRef.current()),
    [],
  );

  // ── Send review notes: notes as Markdown for a coding agent
  // (docs/design/review-notes.md), picked in the Send dialog; copying records
  // a round and, with Don't send these notes again, makes them sent
  // (docs/design/sending-notes.md) ──────────────────────────────────────────────
  // `forDocument`: opened for the open document, which may leave notes in others out
  const [sending, setSending] = useState<{ title: string; docs: readonly SendScope[]; forDocument?: boolean } | null>(null);
  // The Marks view's state filter, set from the Send dialog's counts
  const [marksFilter, setMarksFilter] = useState<{ filter: readonly StateFilter[]; nonce: number } | null>(null);

  const shownHighlights = useMemo(() => shownMarks?.highlights ?? [], [shownMarks]);
  // Something to send: a highlight, or a comment or status change still to make
  const canCopyReview = useMemo(
    () =>
      contentId !== null &&
      (shownHighlights.length > 0 ||
        (documentNote !== undefined &&
          (documentNote.text !== null ||
            (documentNote.requestedStatus !== null && !requestDone(shownStatus, documentNote.requestedStatus))))),
    [contentId, shownHighlights, documentNote, shownStatus],
  );

  const marksByDoc = marks.byDoc;
  /** The Send dialog's notes for documents, from their current marks (narrowed to what the entry point gave). */
  const groupsFor = useCallback(
    (docs: readonly SendScope[]) =>
      sendGroups(
        docs.map(({ doc, source, only, withNote }) => {
          const docMarks = marksByDoc.get(doc.id);
          const highlights = (docMarks?.highlights ?? []).filter((h) => only === undefined || only.has(h.id));
          // Highlights the viewer couldn't place in the open document's current text are out of date
          // (a note kept on a heading of its section can still be sent: the agent gets the section)
          const unplaced =
            located !== null && located.docId === doc.id
              ? new Set(highlights.filter((h) => !located.ids.has(h.id) && !located.atSection.has(h.id)).map((h) => h.id))
              : undefined;
          return { doc, source, highlights, note: withNote ? docMarks?.note : undefined, unplaced, ...withUnit(doc, unitList) };
        }),
      ),
    [marksByDoc, located, unitList],
  );
  const sendingGroups = useMemo(() => (sending === null ? [] : groupsFor(sending.docs)), [sending, groupsFor]);

  // What the dialog opened for one document leaves out in the others: under
  // the folders of the agents Live on it, or anywhere with none (send-other-documents.md)
  const sendingOthers = useMemo(() => {
    const open = sending?.forDocument === true && sending.docs.length === 1 ? sending.docs[0] : undefined;
    if (open === undefined) return null;
    const live = agentsFor(agents, open.doc.location);
    return othersToSend(documents, marksByDoc, open.doc.id, live.length === 0 ? null : live.map((a) => a.location));
  }, [sending, agents, documents, marksByDoc]);
  const sendingOthersBar = useMemo(() => {
    const sentence = sendingOthers === null ? null : othersSentence(sendingOthers);
    return sendingOthers === null || sentence === null ? null : { sentence, titles: othersTitles(sendingOthers.docs) };
  }, [sendingOthers]);
  // Include them: the other documents' notes join the list, with their sources
  const includeOthers = useCallback(() => {
    const open = sending?.docs[0];
    if (open === undefined || sendingOthers === null) return;
    const others = sendingOthers.docs;
    Promise.all(others.map((doc) => fetchDocumentContent(doc.id).then((d) => d.content))).then(
      (sources) =>
        setSending((current) =>
          current === null
            ? null
            : {
                title: `${others.length + 1} documents`,
                docs: [open, ...others.map((doc, i) => ({ doc, source: sources[i] ?? "", withNote: true }))],
                // Still opened for the document: the message's chip moves to their folder (send-message.md)
                forDocument: true,
              },
        ),
      () => setStatusMessage({ text: "Couldn't read the other documents" }),
    );
  }, [sending, sendingOthers, setStatusMessage]);

  /** The text the agent gets for picked notes. */
  const formatPicks = useCallback(
    (picks: readonly Picked[], message?: UserMessage) =>
      formatReviewNotes(
        picks.map(({ group: { doc, source }, highlights, note }) => ({
          ...withUnit(doc, unitList),
          docId: doc.id,
          path: reviewPath(doc.location, window.markdownApi?.workspacePath, window.markdownApi?.platform),
          name: doc.filename,
          source,
          highlights,
          note,
          status: doc.meta?.status ?? null,
          statusLine: doc.meta?.statusLine ?? null,
        })),
        reviewIntroText,
        { message, imagesFolder },
      ),
    [reviewIntroText, unitList, imagesFolder],
  );

  // The agents Send reaches
  const sendingAgents = useMemo(
    () => (sending === null ? [] : agents.filter((a) => sending.docs.some((d) => agentsFor([a], d.doc.location).length > 0))),
    [agents, sending],
  );

  /** An **About** choice in Messages as the agent is given it: the path the notes use, a folder's with its separator. */
  const messageAboutOf = useCallback((choice: AboutChoice): MessageAbout | undefined => {
    if (choice.kind === "workspace") return undefined;
    const platform = window.markdownApi?.platform;
    const where = reviewPath(choice.location, window.markdownApi?.workspacePath, platform);
    return { kind: choice.kind, path: choice.kind === "folder" ? where + (platform === "win32" ? "\\" : "/") : where };
  }, []);

  // Recording a send, with Undo in the status bar
  const { unsend } = marks;
  const recordSent = useCallback(
    (picks: readonly Picked[], sent: boolean, agent: string | null = null, message: SendMessage | null = null) => {
      const count = picks.reduce((n, p) => n + p.highlights.length + (p.note === undefined ? 0 : 1), 0);
      const docs = picks.length > 1 ? ` from ${picks.length} documents` : "";
      const notes = `${count} note${count !== 1 ? "s" : ""}${docs}`;
      // A message copied alone: nothing to record
      if (count === 0 && agent === null) {
        setStatusMessage({ text: "Copied the message" });
        return;
      }
      const sessionOf = (doc: DocumentMeta) => (agent === null ? null : recipientFor(agents, doc.location, recentAgents));
      const targets = [...new Set(picks.map((p) => sessionOf(p.group.doc)).filter((s) => s !== null))];
      if (targets.length === 1 && targets[0] !== undefined) chooseSession(targets[0].pid);
      const labels = sessionLabels(agents);
      const to = agents.length > 1 ? listed(targets.map((s) => labels.get(s.pid) ?? s.client)) : agent;
      void recordSend(sendDocuments(picks, sessionOf), sent, agent, agent === null ? null : message).then((round) => {
        if (round === null) return;
        // No Undo: the waiting agent has the notes within a second
        if (agent !== null) {
          const what = message === null ? notes : count === 0 ? "a message" : `${notes} and a message`;
          setStatusMessage({ text: `Sent ${what} to ${to}` });
          return;
        }
        setStatusMessage({
          text: `${sent ? "Sent" : "Copied"} ${notes}${message === null ? "" : " and the message"}`,
          action: { label: "Undo", run: () => void unsend(round) },
        });
      });
    },
    [recordSend, unsend, setStatusMessage, agents, recentAgents, chooseSession],
  );

  /** The open document, as the Send dialog's scope. */
  const openScope = useCallback((): SendScope | null => {
    if (contentId === null || contentValue === null || selectedDoc === null || selectedDoc.id !== contentId) return null;
    return { doc: selectedDoc, source: contentValue, withNote: true };
  }, [contentId, contentValue, selectedDoc]);

  // On a narrow window the document bar's buttons fold into ⋯ in this order,
  // and last Send's label (docs/design/document-toolbar.md §5), leaving the
  // summary of the header its room (document-bar.md §4)
  const barRef = useRef<HTMLDivElement>(null);
  const foldSteps = useMemo(
    () => ["bookmark", "note", ...(editorName !== undefined ? ["editor"] : []), "outline", "marks", "send-label"],
    [editorName],
  );
  // What folding each gives the summary: an icon button and its gap; the last of
  // the document's buttons takes its group's divider too; Send's label
  const foldWidths = useMemo(() => {
    const lastDocumentStep = foldSteps.filter((step) => !LAYOUT_STEPS.has(step)).at(-1);
    // The Marks button is wider with its count
    return foldSteps.map((step) =>
      step === "send-label" ? 36 : step === lastDocumentStep ? 30 + 13 : step === "marks" && marksWaiting > 0 ? 30 + 18 : 30,
    );
  }, [foldSteps, marksWaiting]);
  const foldedCount = useToolbarFold(barRef, "[data-bar-room]", 160, foldWidths, shownFile === null);
  const folded = new Set(foldSteps.slice(0, foldedCount));

  // The open document's notes the dialog would tick: the count on the Send button
  const unsent = useMemo(() => {
    const scope = openScope();
    return scope === null ? 0 : unsentCount(groupsFor([scope]));
  }, [openScope, groupsFor]);

  // Only with notes: a message on its own is written in Messages (request-answers.md)
  const openSendDialog = useCallback(() => {
    const scope = openScope();
    if (scope !== null && canCopyReview) setSending({ title: scope.doc.filename, docs: [scope], forDocument: true });
  }, [openScope, canCopyReview]);

  // From the Marks view: what it shows, with the documents' sources (the open one is loaded already)
  const showReviewNotes = useCallback(
    (selection: readonly ReviewSelection[]) => {
      if (selection.length === 0) return;
      Promise.all(
        selection.map(({ doc }) =>
          doc.id === contentId && contentValue !== null
            ? contentValue
            : fetchDocumentContent(doc.id).then((d) => d.content),
        ),
      ).then(
        (sources) =>
          setSending({
            title: selection.length === 1 ? (selection[0]?.doc.filename ?? "") : `${selection.length} documents`,
            docs: selection.map(({ doc, highlights, note }, i) => ({
              doc,
              source: sources[i] ?? "",
              only: new Set(highlights.map((h) => h.id)),
              withNote: note,
            })),
          }),
        () => setStatusMessage({ text: "Couldn't read the documents to send" }),
      );
    },
    [contentId, contentValue, setStatusMessage],
  );

  // ⇧⌘C / Ctrl+Shift+C (or Edit → Copy Review Notes): the open document's
  // unsent notes, copied straight away; with none (or no clipboard), the dialog
  const copyReviewNotes = useCallback(() => {
    const scope = openScope();
    if (scope === null || !canCopyReview) {
      setStatusMessage({ text: "No highlights or notes to send" });
      return;
    }
    const groups = groupsFor([scope]);
    const picks = picked(groups, defaultSelection(groups));
    if (picks.length === 0) {
      setSending({ title: scope.doc.filename, docs: [scope], forDocument: true });
      return;
    }
    void copyText(formatPicks(picks).text).then((ok) => {
      if (ok) recordSent(picks, markSent);
      else setSending({ title: scope.doc.filename, docs: [scope], forDocument: true });
    });
  }, [openScope, canCopyReview, groupsFor, formatPicks, recordSent, markSent, setStatusMessage]);

  /** Not for the agent, from the Send dialog: the note leaves it. */
  const { setLoop: setNoteLoop, setDocumentNoteLoop } = marks;
  const makePrivate = useCallback(
    (item: SendItem) => {
      if (item.highlight === null) void setDocumentNoteLoop(item.docId, { private: true });
      // A bare highlight sent to the agent goes back to private by default
      else void setNoteLoop(item.docId, item.highlight.id, { private: item.highlight.note === null ? null : true });
    },
    [setNoteLoop, setDocumentNoteLoop],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copyReviewNotes();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "copy-review-notes") copyReviewNotes();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [copyReviewNotes]);

  // ⇧⌘O / Ctrl+Shift+O, or View → Outline: the outline
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === "KeyO") {
        e.preventDefault();
        if (contentValue !== null) toggleOutline();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "outline" && contentValue !== null) toggleOutline();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [toggleOutline, contentValue]);

  // ⇧⌘M / Ctrl+Shift+M, or View → Marks in This Document: the document's
  // marks. Not in the browser, which keeps the key
  useEffect(() => {
    if (MARKS_SHORTCUT === null) return;
    const toggle = () => {
      if (contentValue !== null && documentHasMarks) toggleMarks();
    };
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === "KeyM") {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "marks") toggle();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [toggleMarks, contentValue, documentHasMarks]);

  // ⌥⌘N / Ctrl+Alt+N (or View → Notes): the next of Inline, Beside and Icons,
  // or the one picked in the desktop menu
  useEffect(() => {
    const toggle = () => setNotePlace(nextNotePlace(notePlace.id));
    function onKeyDown(e: KeyboardEvent) {
      // By code: on macOS ⌥N types a dead key
      if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === "KeyN") {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "inline-notes") toggle();
      else if (command === "notes-inline") setNotePlace("inline");
      else if (command === "notes-beside") setNotePlace("beside");
      else if (command === "notes-icons") setNotePlace("icons");
      else if (command === "notes-resolved") setShowResolved(!showResolved);
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [notePlace, setNotePlace, showResolved, setShowResolved]);

  // The agent panel (desktop): View → Toggle Agent Panel (⌘J / Ctrl+J) or the
  // status bar's button. A new session starts in the workspace, whatever
  // folder is focused: focus filters the list, Open Agent Here moves the agent
  const [agentPanelShown, setAgentPanelShown] = useState(false);
  const messagesOpen = agentPanelShown && agentTab.tab === "messages";
  const agentShown = agentPanelShown && agentTab.tab === "agent";
  // Opened again by its tab, Messages starts at the newest, not where a card
  // or This Round… once opened it
  useEffect(() => {
    if (!messagesOpen) return;
    return () => setMessagesFocus(null);
  }, [messagesOpen]);
  const footerRef = useRef<HTMLElement>(null);
  const toggleAgentPanel = useCallback(() => void window.markdownApi?.agentPanel.toggle(), []);
  // The empty workspace's Start with Claude Code: shows the agent's tab, never hides it
  const showAgentPanel = useCallback(async () => {
    await window.markdownApi?.agentPanel.show("agent");
  }, []);
  useEffect(() => {
    const api = window.markdownApi?.agentPanel;
    if (api === undefined) return;
    let cancelled = false;
    void api.isVisible().then((visible) => {
      if (!cancelled) setAgentPanelShown(visible);
    });
    const unsubscribe = api.onVisibleChange(setAgentPanelShown);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "agent-panel") toggleAgentPanel();
    });
    return () => unsubscribe?.();
  }, [toggleAgentPanel]);
  // The panel sits above the status bar: tell the main process its height
  useEffect(() => {
    const footer = footerRef.current;
    const api = window.markdownApi?.agentPanel;
    if (footer === null || api === undefined) return;
    const report = () => api.setBottomGap(footer.getBoundingClientRect().height);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  // ⌘D / Ctrl+D (or Edit → Bookmark Document): bookmark the shown document, or remove its bookmark
  useEffect(() => {
    const toggle = () => {
      if (contentId !== null) void toggleBookmark(contentId, null);
    };
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const unsubscribe = window.markdownApi?.onFindCommand((command) => {
      if (command === "bookmark") toggle();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe?.();
    };
  }, [contentId, toggleBookmark]);
  const toggleLabel = sidebarShown ? "Hide document list (⌘B)" : "Show document list (⌘B)";

  // ── Render ─────────────────────────────────────────────────────────────────
  // The status bar shows the branch of the open document's repository: the
  // workspace's, unless the document is in a nested one
  const gitRepo = repositoryOf(git, selectedDoc?.location ?? "");
  // Named when it might not be the repository the list shows: there are
  // several, or the open document is in a nested one
  const gitRepoNamed = gitRepo !== null && ((git?.repositories.length ?? 0) > 1 || gitRepo.location !== "");

  // The document's buttons, in the document bar over its text (document-bar.md):
  // the title bar keeps the window's, and the path
  const marksLabel = !documentHasMarks
    ? "No marks in this document"
    : marksWaiting > 0
      ? `Marks in this document: ${marksWaiting} ${marksWaiting === 1 ? "needs" : "need"} you`
      : "Marks in this document";
  // Disabled with no marks, so its tooltip says how to make the first one (first-run.md §4)
  const marksTitle = !documentHasMarks
    ? `${marksLabel}: select text to highlight it or leave a note`
    : MARKS_SHORTCUT !== null
      ? `${marksLabel} (${MARKS_SHORTCUT})`
      : marksLabel;

  const documentToolbar = (
    <>
      {!folded.has("bookmark") && (
        <button
          className={`${styles.iconBtn} ${documentBookmarked ? styles.iconBtnOn : ""}`}
          onClick={() => {
            if (contentId !== null) void toggleBookmark(contentId, null);
          }}
          disabled={contentId === null}
          aria-pressed={documentBookmarked}
          aria-label={`${documentBookmarked ? "Remove bookmark" : "Bookmark document"} (${BOOKMARK_SHORTCUT})`}
          title={`${documentBookmarked ? "Remove bookmark" : "Bookmark document"} (${BOOKMARK_SHORTCUT})`}
          type="button"
        >
          <BookmarkIcon filled={documentBookmarked} />
        </button>
      )}
      {!folded.has("note") && (
        <button
          ref={noteButtonRef}
          className={`${styles.iconBtn} ${documentNote !== undefined ? styles.iconBtnOn : ""} ${documentNoteNew ? styles.iconBtnNew : ""}`}
          onPointerDown={() => {
            noteEditorWasOpen.current = noteEditor !== null;
          }}
          onClick={() => {
            if (noteEditorWasOpen.current) noteEditorWasOpen.current = false;
            else if (noteEditor === null) openNoteEditor();
          }}
          disabled={contentId === null}
          aria-haspopup="dialog"
          aria-expanded={noteEditor !== null}
          aria-label={documentNote !== undefined ? `Edit the note on this document${documentNoteNew ? " (new replies)" : ""}` : "Note on this document"}
          title={documentNote !== undefined ? `Edit the note on this document${documentNoteNew ? ": new replies" : ""}` : "Note on this document"}
          type="button"
        >
          <DocumentNoteIcon />
        </button>
      )}
      {noteEditor !== null && contentId !== null && (
        <DocumentNoteEditor
          anchor={noteEditor}
          currentStatus={shownStatus}
          note={documentNote}
          workspaceStatuses={workspaceStatuses}
          onSave={(changes) => void marks.saveDocumentNote(contentId, changes)}
          sendTo={sendTo}
          recipients={recipients}
          elsewhere={elsewhere}
          onSaveAndSend={(changes) =>
            sendNow(contentId, changes === null ? Promise.resolve() : marks.saveDocumentNote(contentId, changes), "document")
          }
          pickedBy={pickedUpBy(shownRounds, null)}
          progress={documentNote === undefined ? null : agentProgress(documentNote, shownRounds, null, recipients?.sessions ?? [])}
          onReplyAndSend={(r) =>
            sendNow(
              contentId,
              r.replyId === null
                ? marks.reply(contentId, null, r.text, undefined, r.images)
                : marks.editReply(contentId, null, r.replyId, r.text, undefined, r.images),
              "document",
            )
          }
          onRemove={() => void marks.removeDocumentNote(contentId)}
          onSetState={(state) => void marks.setDocumentNoteLoop(contentId, { state })}
          onReply={(text, images) => void marks.reply(contentId, null, text, undefined, images)}
          onEditReply={(replyId, text, images) => void marks.editReply(contentId, null, replyId, text, undefined, images)}
          onDeleteReply={(replyId) => void marks.deleteReply(contentId, null, replyId)}
          onSeen={seeDocumentNote}
          onClose={() => setNoteEditor(null)}
        />
      )}

      {editorName !== undefined && !folded.has("editor") && (
        <button
          className={styles.iconBtn}
          onClick={() => openInEditor()}
          disabled={contentValue === null}
          aria-label={`Open in ${editorName ?? "editor"} (${EDITOR_SHORTCUT})`}
          title={`Open in ${editorName ?? "editor"} (${EDITOR_SHORTCUT})`}
          type="button"
        >
          <EditorIcon />
        </button>
      )}

      {/* Gone with the last of the document's buttons */}
      {foldSteps.some((step) => !LAYOUT_STEPS.has(step) && !folded.has(step)) && (
        <span className={styles.toolbarDivider} aria-hidden="true" />
      )}

      {!folded.has("outline") && (
        <button
          ref={outlineButtonRef}
          className={`${styles.iconBtn} ${outlinePressed ? styles.iconBtnPressed : ""}`}
          onClick={toggleOutline}
          disabled={contentValue === null}
          aria-pressed={outlinePressed}
          aria-label={outlinePressed ? "Hide outline" : "Show outline"}
          title={`${outlinePressed ? "Hide outline" : "Show outline"} (${OUTLINE_SHORTCUT})`}
          type="button"
        >
          <OutlineIcon shown={outlinePressed} />
        </button>
      )}

      {!folded.has("marks") && (
        <button
          ref={marksButtonRef}
          className={`${styles.iconBtn} ${marksWaiting > 0 ? styles.iconBtnArrow : ""} ${marksOpen ? styles.iconBtnPressed : ""}`}
          onClick={toggleMarks}
          disabled={contentValue === null || !documentHasMarks}
          aria-expanded={marksOpen}
          aria-label={marksLabel}
          title={marksTitle}
          type="button"
        >
          <MarksIcon />
          {marksWaiting > 0 && (
            <span className={styles.marksWaiting} aria-hidden="true">
              {marksWaiting}
            </span>
          )}
        </button>
      )}

      <NotesMenu
        notePlace={notePlace.id}
        notesShownInline={notesShownInline}
        onNotePlaceChange={setNotePlace}
        showResolved={showResolved}
        onShowResolvedChange={setShowResolved}
        shortcut={NOTES_SHORTCUT}
        buttonClassName={`${styles.iconBtn} ${styles.iconBtnArrow}`}
      />

      <span className={styles.toolbarDivider} aria-hidden="true" />

      <DisplayMenu
        theme={theme}
        onThemeChange={setTheme}
        readingWidth={readingWidth.id}
        onReadingWidthChange={setReadingWidth}
        fontSize={fontSize.id}
        onFontSizeChange={setFontSize}
        docStyle={docStyle.id}
        onDocStyleChange={setDocStyle}
        smartValues={smartValues}
        onSmartValuesChange={setSmartValues}
        buttonClassName={styles.iconBtn}
      />

      <MoreMenu
        anchorRef={moreAnchorRef}
        buttonClassName={`${styles.iconBtn} ${folded.has("note") && documentNoteNew ? styles.iconBtnNew : ""}`}
        items={[
          ...(folded.has("bookmark")
            ? [
                {
                  id: "bookmark",
                  label: documentBookmarked ? "Remove bookmark" : "Bookmark document",
                  shortcut: BOOKMARK_SHORTCUT,
                  disabled: contentId === null,
                  onSelect: () => {
                    if (contentId !== null) void toggleBookmark(contentId, null);
                  },
                  icon: <BookmarkIcon filled={documentBookmarked} />,
                },
              ]
            : []),
          ...(folded.has("note")
            ? [
                {
                  id: "note",
                  label: documentNote !== undefined ? `Edit the note on this document${documentNoteNew ? " (new replies)" : ""}` : "Note on this document",
                  disabled: contentId === null,
                  onSelect: () => openNoteEditor(),
                  icon: <DocumentNoteIcon />,
                },
              ]
            : []),
          ...(editorName !== undefined && folded.has("editor")
            ? [
                {
                  id: "editor",
                  label: `Open in ${editorName ?? "editor"}`,
                  shortcut: EDITOR_SHORTCUT,
                  disabled: contentValue === null,
                  onSelect: () => openInEditor(),
                  icon: <EditorIcon />,
                },
              ]
            : []),
          ...(folded.has("outline")
            ? [
                {
                  id: "outline",
                  label: outlinePressed ? "Hide outline" : "Show outline",
                  shortcut: OUTLINE_SHORTCUT,
                  disabled: contentValue === null,
                  onSelect: toggleOutline,
                  icon: <OutlineIcon shown={outlinePressed} />,
                },
              ]
            : []),
          ...(folded.has("marks")
            ? [
                {
                  id: "marks",
                  label: marksLabel,
                  ...(MARKS_SHORTCUT === null ? {} : { shortcut: MARKS_SHORTCUT }),
                  disabled: contentValue === null || !documentHasMarks,
                  onSelect: toggleMarks,
                  icon: <MarksIcon />,
                },
              ]
            : []),
          {
            id: "print",
            label: "Print…",
            shortcut: PRINT_SHORTCUT,
            disabled: contentValue === null,
            separatorBefore: foldedCount > 0 && !(foldedCount === 1 && folded.has("send-label")),
            onSelect: handlePrint,
            icon: <PrintIcon />,
          },
        ]}
      />

      {/* The main action, at the end and filled while there are notes to send. Shown even
          with nothing to send (disabled), so it's found and the toolbar keeps its place */}
      <button
        className={`${styles.sendBtn} ${unsent > 0 ? styles.sendBtnReady : ""} ${folded.has("send-label") ? styles.sendBtnCompact : ""}`}
        onClick={openSendDialog}
        disabled={!canCopyReview}
        aria-label={
          !canCopyReview
            ? "Send review notes"
            : unsent > 0
              ? `Send review notes: ${unsent} not sent yet`
              : "Send review notes: nothing new to send"
        }
        title={
          canCopyReview
            ? `Send review notes: ${REVIEW_SHORTCUT} copies the unsent ones`
            : "Send review notes: highlight a passage, or add a note on the document, first"
        }
        type="button"
      >
        <ReviewNotesIcon size={14} />
        {!folded.has("send-label") && <span>Send</span>}
        {unsent > 0 && (
          <span className={styles.sendCount} aria-hidden="true">
            {unsent}
          </span>
        )}
      </button>
    </>
  );

  // Messages, in the agent panel's room on its side (shown on the Messages tab)
  const messagesPanel = window.markdownApi ? (
    <MessagesPanel
      requests={requests}
      sessions={agents}
      onSend={sendFromMessages}
      onSeen={seeRequests}
      onRemove={(ids) => void window.markdownApi?.requests.remove(ids)}
      filter={messagesFilter}
      onFilter={setMessagesFilter}
      onClose={() => void window.markdownApi?.agentPanel.hide()}
      agent={agentTab.agent}
      onShowAgent={DESKTOP ? () => void window.markdownApi?.agentPanel.show("agent") : undefined}
      position={agentPlace ?? "right"}
      onResize={(side, size) => window.markdownApi?.agentPanel.setSize(side, size)}
      onOpenPath={(where) => {
        const api = window.markdownApi;
        const doc = documents.find((d) => reviewPath(d.location, api?.workspacePath, api?.platform) === where);
        if (doc !== undefined) go("/doc/" + encodeURIComponent(doc.id));
      }}
      focus={messagesFocus}
      doc={selectedDoc}
      messageAbout={messageAboutOf}
    />
  ) : null;

  // The demo's guide: the spec its step is about
  const openGuideDocument = (id: string, anchorId: string | null) => {
    if (id !== selectedId || anchorId !== null) handleOpenDocument(id, anchorId);
  };
  const guideStrip = sidebarAsDrawer || !guideOpen;
  const guidePanel = IS_GUIDE ? (
    <GuidePanel narrow={sidebarAsDrawer} open={guideOpen} onOpenChange={setGuideOpen} onOpenDocument={openGuideDocument} />
  ) : null;

  return (
    <MessageLinksContext.Provider value={messageLinks}>
    <div
      className={styles.appRoot}
      ref={containerRef}
      data-titlebar={IS_MAC_DESKTOP ? "inset" : undefined}
      data-doc-style={docStyle.id}
      style={{ "--reading-width": readingWidth.value, "--reading-font-size": fontSize.value } as React.CSSProperties}
    >
      {IS_DEMO && <DemoBanner />}
      {window.markdownApi?.folioServer !== undefined && (
        <ServerBanner server={window.markdownApi.folioServer} browser={!DESKTOP} inset={IS_MAC_DESKTOP} />
      )}
      <div className={styles.workbench}>
        {/* ── Left panel (document list) ── */}
        <aside
          ref={sidebarRef}
          className={
            sidebarAsDrawer
              ? `${styles.leftPanel} ${styles.drawer} ${sidebarShown ? styles.drawerOpen : ""}`
              : styles.leftPanel
          }
          style={sidebarAsDrawer ? undefined : { width: effectivePanelWidth }}
          aria-label="Document list"
          inert={!sidebarShown}
          tabIndex={sidebarAsDrawer ? -1 : undefined}
        >
          <div className={styles.sidebarView} hidden={sidebarView !== "marks"}>
            <MarksPanel
              tabs={sidebarTabs}
              {...(sidebarAsDrawer ? { onCollapse: closeDrawer } : {})}
              documents={focusedDocuments}
              current={selectedDoc}
              byDoc={marks.byDoc}
              located={located}
              onOpen={(docId, target) => {
                closeDrawer();
                openMark(docId, target);
              }}
              onRemoveHighlight={(docId, id) => void removeMark(docId, id)}
              onRemoveBookmark={(docId, id) => void removeBookmark(docId, id)}
              onRemoveDocumentNote={(docId) => void marks.removeDocumentNote(docId)}
              missing={missingInFocus}
              missingElsewhere={marks.missing.length - missingInFocus.length}
              onShowAllDocuments={() => setFocus(null)}
              allDocuments={documents}
              onRelink={(recordId, docId) => void marks.relink(recordId, docId)}
              onForget={(recordId) => void marks.forget(recordId)}
              onCopyNotes={showReviewNotes}
              filterRequest={marksFilter}
            />
          </div>
          {canListFiles && (
            <div className={styles.sidebarView} hidden={sidebarView !== "files"}>
              <FileList
                active={sidebarView === "files" && sidebarShown}
                tabs={sidebarTabs}
                {...(sidebarAsDrawer ? { onCollapse: closeDrawer } : {})}
                selected={openLocation}
                expanded={openFolders}
                onFoldersOpen={setFoldersOpen}
                documents={documents}
                unreadIds={reads.unreadIds}
                highlightCounts={highlightCounts}
                newsCounts={newsCounts}
                onOpenDocument={(id) => {
                  closeDrawer();
                  handleSelect(id);
                }}
                onOpenFile={(location) => {
                  closeDrawer();
                  if (location !== shownFile) go(fileAddress(location));
                }}
                focus={focus}
                onFocusChange={setFocus}
              />
            </div>
          )}
          {/* Kept mounted while hidden, so its search and folders stay as they were */}
          <div className={styles.sidebarView} hidden={sidebarView !== "documents"}>
          <DocumentList
            tabs={sidebarTabs}
            expanded={openFolders}
            onFoldersOpen={setFoldersOpen}
            {...(sidebarAsDrawer ? { onCollapse: closeDrawer } : {})}
            bookmarkedIds={bookmarkedIds}
            reads={reads.byDoc}
            unreadIds={reads.unreadIds}
            unreadCount={unreadInFocus}
            onMarkRead={(id) => {
              const entry = reads.byDoc.get(id);
              if (entry !== undefined) reads.markRead(id, entry.sha1);
            }}
            onMarkUnread={reads.markUnread}
            onMarkFolderRead={reads.markFolderRead}
            documentNotes={documentNotes}
            documents={listedDocuments}
            selectedId={selectedId}
            onSelect={(id, occurrence) => {
              closeDrawer();
              handleSelect(id, occurrence);
            }}
            onOpenSection={(id, anchorId) => {
              closeDrawer();
              handleOpenDocument(id, anchorId);
            }}
            onSearchQueryChange={setSearchQuery}
            grouped={groupByFolder}
            onGroupedChange={setGroupByFolder}
            sort={documentSort}
            onSortChange={setDocumentSort}
            fullText={searchDocumentText}
            onFullTextChange={setSearchDocumentText}
            onSearchText={showDocumentsView}
            focus={focus}
            onFocusChange={setFocus}
            filters={metaFilters}
            filterOptions={metaOptions}
            onFiltersChange={setMetaFilters}
            highlightCounts={highlightCounts}
            resolvedCounts={resolvedCounts}
            questionCounts={questionCounts}
            newsCounts={newsCounts}
            git={git}
            agents={agents}
            branchChanges={branchChanges}
            branchCount={changedInFocus}
            units={units}
            waitingCount={waitingInFocus}
            loading={listLoading}
            error={listError}
          />
          </div>
        </aside>

        {/* ── Divider ── */}
        {!sidebarAsDrawer && <div
          className={styles.divider}
          onMouseDown={handleDividerMouseDown}
          onDoubleClick={toggleCollapse}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panels"
          aria-valuenow={effectivePanelWidth}
          aria-valuemin={PANEL_MIN_WIDTH}
          aria-valuemax={PANEL_MAX_WIDTH}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setPanelWidth((w) => Math.max(PANEL_MIN_WIDTH, w - 20));
              setCollapsed(false);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setPanelWidth((w) => Math.min(w + 20, PANEL_MAX_WIDTH));
              setCollapsed(false);
            }
          }}
        />}

        {/* ── Right panel ── */}
        <main className={styles.rightPanel} aria-label="Markdown viewer">
          <header
            className={`${styles.editorHeader} ${sidebarAsDrawer || collapsed ? styles.editorHeaderInset : ""}`}
          >
            <button
              className={styles.iconBtn}
              onClick={toggleSidebar}
              aria-label={toggleLabel}
              aria-pressed={sidebarShown}
              title={toggleLabel}
              type="button"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" stroke="currentColor" />
                <line x1="6" y1="3" x2="6" y2="13" stroke="currentColor" />
                {sidebarShown && <rect x="2" y="3" width="4" height="10" fill="currentColor" opacity="0.35" />}
              </svg>
            </button>

            {history !== null && (
              <>
                <button
                  className={styles.iconBtn}
                  onClick={() => navigate(-1)}
                  disabled={!history.canGoBack}
                  aria-label={`Go back (${BACK_SHORTCUT})`}
                  title={`Go back (${BACK_SHORTCUT})`}
                  type="button"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M13 8H3.5M7.5 3.5L3 8l4.5 4.5" stroke="currentColor" strokeWidth="1.2" />
                  </svg>
                </button>
                <button
                  className={styles.iconBtn}
                  onClick={() => navigate(1)}
                  disabled={!history.canGoForward}
                  aria-label={`Go forward (${FORWARD_SHORTCUT})`}
                  title={`Go forward (${FORWARD_SHORTCUT})`}
                  type="button"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3 8h9.5M8.5 3.5L13 8l-4.5 4.5" stroke="currentColor" strokeWidth="1.2" />
                  </svg>
                </button>
              </>
            )}
            <RecentMenu items={recentItems} onOpen={openRecent} onRemove={removeRecent} shortcut={RECENT_SHORTCUT} buttonClassName={styles.iconBtn} />
            <BookmarksMenu
              documents={bookmarkMenuItems}
              onOpen={openBookmark}
              onRemove={(docId, id) => void removeBookmark(docId, id)}
              shortcut={BOOKMARKS_SHORTCUT}
              bookmarkShortcut={BOOKMARK_SHORTCUT}
              buttonClassName={styles.iconBtn}
            />

            <Breadcrumb
              location={openLocation}
              {...(shownFile === null ? {} : { icon: <FileIcon /> })}
              onFolderClick={focusFolder}
              section={contentId !== null && contentId === selectedDoc?.id ? (readingSection?.text ?? null) : null}
              onSectionClick={outlineDocked ? undefined : () => setOutlineOpen(true)}
            />

          </header>

          {shownFile !== null ? (
            <FilePage
              key={shownFile}
              location={shownFile}
              path={reviewPath(shownFile, window.markdownApi?.workspacePath, window.markdownApi?.platform)}
              editor={
                // Without one on Windows and Linux: the default app could run a script
                editorName === undefined || (editorName === null && !IS_MAC_DESKTOP)
                  ? null
                  : { label: `Open in ${editorName ?? "editor"}`, open: () => void window.markdownApi?.openCode(shownFile) }
              }
              onOpenInApp={DESKTOP ? () => void window.markdownApi?.openLinkedFile(shownFile) : null}
            />
          ) : (
            <MarkdownViewer
              smartValues={smartValues}
              toolbar={documentToolbar}
              barRef={barRef}
              emptyState={
                // No folder open (the desktop app's first run): the ways in
                window.markdownApi !== undefined && window.markdownApi.workspacePath === null ? (
                  <Welcome
                    onOpenFolder={() => void window.markdownApi?.settings.chooseWorkspace()}
                    onNewProject={() => void window.markdownApi?.settings.newProject()}
                    onOpenSample={() => void window.markdownApi?.settings.openSample()}
                  />
                ) : !listLoading && listError === null && documents.length === 0 ? (
                  <EmptyWorkspace onShowAgent={window.markdownApi !== undefined ? showAgentPanel : undefined} />
                ) : undefined
              }
              content={contentValue}
              contentId={contentId}
              loading={contentLoading}
              error={contentError}
              selectedId={selectedId}
              anchor={anchor}
              navigationKey={location.key}
              restorePosition={restorePosition}
              rememberPositionRef={rememberPosition}
              onLeave={handleLeave}
              onShowRound={showDocumentRound}
              onAnchorClick={handleAnchorClick}
              documents={documents}
              attachments={attachments}
              currentLocation={selectedDoc?.location ?? null}
              onOpenDocument={handleOpenDocument}
              changes={
                shownChangeBase !== null && contentId !== null
                  ? {
                      readAt: shownChangeBase.read.at,
                      baseline: shownChangeBase.baseline,
                      changes,
                      statusChange: shownStatusChange,
                      unread: reads.unreadIds.has(contentId),
                      onOpenSection: (heading) => handleOpenDocument(contentId, slugify(heading.text)),
                      onMarkRead: () => {
                        if (contentSha1 !== null) reads.markRead(contentId, contentSha1);
                        setChangeBase({ ...shownChangeBase, closed: true });
                      },
                      onClose: () => setChangeBase({ ...shownChangeBase, closed: true }),
                    }
                  : undefined
              }
              documentNote={documentNote}
              onEditDocumentNote={openNoteEditor}
              unitApproval={unitApproval}
              searchQuery={searchQuery}
              searchFocus={searchFocus}
              outline={{
                pinned: outlinePinned && !outlineTooNarrowToPin,
                open: outlineOpen,
                onClose: closeOutline,
                anchorRef: folded.has("outline") ? moreAnchorRef : outlineButtonRef,
                onPinnedChange: outlineTooNarrowToPin ? undefined : setOutlinePinned,
              }}
              onOutlineDockedChange={onOutlineDockedChange}
              marksMenu={{
                open: marksOpen,
                onClose: closeMarks,
                anchorRef: folded.has("marks") ? moreAnchorRef : marksButtonRef,
                onOpenHighlight: (id) => {
                  if (contentId !== null) setMarkFocus({ docId: contentId, target: { highlight: id }, open: true, nonce: Date.now() });
                },
                onOpenNote: () => {
                  if (contentId !== null) openMark(contentId, { documentNote: true });
                },
              }}
              onSectionChange={setReadingSection}
              inlineNotes={notePlace.id === "inline"}
              notesBeside={notePlace.id === "beside"}
              showResolved={showResolved}
              requestCard={shownRequestCard}
              onNotesShownInline={setNotesShownInline}
              {...(shownMarks === undefined ? {} : { highlights: shownMarks.highlights, bookmarks: shownMarks.bookmarks })}
              {...(markHandlers === undefined ? {} : { markHandlers })}
              markFocus={markFocus}
              onLocatedChange={setLocated}
            />
          )}
        </main>
        {window.markdownApi && (
          <div className={styles.agentSideSlot} aria-hidden={!(messagesOpen && agentPlace === "right")}>
            {messagesOpen && agentPlace === "right" && messagesPanel}
          </div>
        )}
        {!guideStrip && guidePanel}
      </div>
      {guideStrip && guidePanel}

      {/* Behind an open drawer: a tap outside it closes it */}
      {sidebarAsDrawer && (
        <div
          className={`${styles.scrim} ${drawer !== null ? styles.scrimShown : ""}`}
          onClick={closeDrawer}
          aria-hidden="true"
        />
      )}

      {dragging && (
        <div className={styles.dropOverlay} aria-hidden="true">
          <span className={styles.dropLabel}>Drop a Markdown file or folder to open it</span>
        </div>
      )}

      {roundLocation !== null && (
        <RoundDialog
          round={round}
          decisions={roundDecisions}
          agent={roundAgent}
          editor={editorName ?? null}
          onCommit={commitRound}
          onCopy={copyRoundRequest}
          onOpenInEditor={() => void window.markdownApi?.git.openInEditor(roundLocation)}
          onOpenDocument={(location) => {
            const doc = documents.find((d) => d.location === location);
            setRoundLocation(null);
            if (doc !== undefined) go("/doc/" + encodeURIComponent(doc.id));
          }}
          onClose={() => setRoundLocation(null)}
          lastRequest={roundLastRequest === null ? null : commitRequestText(roundLastRequest, agents)}
          onOpenRequest={
            roundLastRequest === null
              ? undefined
              : () => {
                  setRoundLocation(null);
                  openConversation(roundLastRequest.id);
                }
          }
        />
      )}
      {whatsNew !== null && <WhatsNewDialog releases={whatsNew} onClose={() => setWhatsNew(null)} />}
      {sending !== null && (
        <SendNotesDialog
          title={sending.title}
          agents={sendingAgents}
          recent={recentAgents}
          onChooseSession={chooseSession}
          groups={sendingGroups}
          format={formatPicks}
          markSent={markSent}
          onMarkSentChange={setMarkSent}
          onSent={recordSent}
          onClose={() => setSending(null)}
          onOpenNote={(docId, highlightId) => {
            setSending(null);
            openMark(docId, highlightId === null ? { documentNote: true } : { highlight: highlightId });
          }}
          onMakePrivate={makePrivate}
          onShowPrivate={() => {
            setSending(null);
            setMarksFilter({ filter: ["private"], nonce: Date.now() });
            chooseSidebarView("marks");
            showSidebar();
          }}
          onShowUnplaced={() => {
            setSending(null);
            chooseSidebarView("marks");
            showSidebar();
          }}
          others={sendingOthersBar}
          onIncludeOthers={includeOthers}
        />
      )}

      {/* ── Status bar ── */}
      {settingsOpen && (
        <SettingsPanel
          onClose={() => setSettingsOpen(false)}
          frameworks={detectedPresets(documents)}
          theme={theme}
          onThemeChange={setTheme}
          docStyle={docStyle.id}
          onDocStyleChange={setDocStyle}
          readingWidth={readingWidth.id}
          onReadingWidthChange={setReadingWidth}
          fontSize={fontSize.id}
          onFontSizeChange={setFontSize}
          smartValues={smartValues}
          onSmartValuesChange={setSmartValues}
          groupByFolder={groupByFolder}
          onGroupByFolderChange={setGroupByFolder}
          outlinePinned={outlinePinned}
          onOutlinePinnedChange={setOutlinePinned}
          searchDocumentText={searchDocumentText}
          onSearchDocumentTextChange={setSearchDocumentText}
          reviewIntroOn={reviewIntro.on}
          onReviewIntroOnChange={reviewIntro.setOn}
          reviewIntro={reviewIntro.text}
          onReviewIntroChange={reviewIntro.setText}
        />
      )}

      {window.markdownApi && (
        <div className={styles.agentSlot} aria-hidden={!(messagesOpen && agentPlace === "bottom")}>
          {messagesOpen && agentPlace === "bottom" && messagesPanel}
        </div>
      )}
      <footer className={styles.statusBar} ref={footerRef}>
        <button
          type="button"
          className={styles.statusBtn}
          onClick={() => setSettingsOpen(true)}
          aria-label={`Settings (${IS_MAC_DESKTOP || navigator.platform.toUpperCase().includes("MAC") ? "⌘," : "Ctrl+,"})`}
          title="Settings"
        >
          {/* A gear */}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <circle cx="8" cy="8" r="2.2" />
            <path d="M8 1.5v2M8 12.5v2M14.5 8h-2M3.5 8h-2M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4M12.6 12.6l-1.4-1.4M4.8 4.8L3.4 3.4" strokeLinecap="round" />
          </svg>
        </button>
        {/* The open folder, beside its branch (the title bar has no room for it): its menu
            reveals it, copies its path and switches to a recent folder */}
        {workspace !== null && (
          <button
            type="button"
            className={styles.statusWorkspace}
            // A tab stays on the folder its agent opened: no menu to switch
            disabled={!DESKTOP}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              void window.markdownApi?.showWorkspaceMenu(box.left, box.top);
            }}
            aria-label={`Workspace: ${workspace.name}`}
            title={workspace.path ?? workspace.name}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
              <path d="M1.5 3.5h4.5l1.5 1.5h7v8.5h-13z" />
            </svg>
            <span className={styles.statusBranchName}>{workspace.name}</span>
          </button>
        )}
        {gitRepo !== null && (
          <button
            type="button"
            className={styles.statusBranch}
            onClick={(e) => {
              // A tab has no native menu: its This Round… opens straight away
              if (!DESKTOP) {
                setRoundLocation(gitRepo.location);
                return;
              }
              const box = e.currentTarget.getBoundingClientRect();
              void window.markdownApi?.git.showMenu(gitRepo.location, box.left, box.top);
            }}
            aria-label={`Branch: ${statusBranchText(gitRepo, gitRepoNamed)}${gitRepo.mainCheckout !== null ? ", in a worktree" : ""}`}
            title={[
              `${folderName(gitRepo.mainCheckout ?? gitRepo.root)}: ${branchSentence(gitRepo).toLowerCase()}`,
              isOnBase(gitRepo) ? null : `Changes are compared with ${gitRepo.base}`,
              gitRepo.mainCheckout !== null ? `Worktree of ${gitRepo.mainCheckout}` : null,
            ]
              .filter(Boolean)
              .join("\n")}
          >
            <BranchIcon size={14} />
            <span className={styles.statusBranchName}>{statusBranchText(gitRepo, gitRepoNamed)}</span>
            {gitRepo.mainCheckout !== null && <WorktreeIcon size={14} />}
          </button>
        )}
        {/* Every review loop in the workspace, in one place whatever the list shows
            (folders, a search, the Marks view): its menu says where each is and ends it */}
        <LivePill
          agents={agents}
          // The live demo's simulated agent has no loop to end
          onClick={
            IS_DEMO
              ? undefined
              : (e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  void window.markdownApi?.agents.showMenu(
                    agents.map((a) => a.pid),
                    box.left,
                    box.top,
                  );
                }
          }
        />
        <span className={styles.statusSpacer} />
        {demoWorking !== null && (
          <span className={styles.statusItem} role="status">
            {demoWorking}
          </span>
        )}
        {/* "Sent 1 note" gives way to the agent at work on it; an action, as Undo, stays */}
        {statusMessage !== null && (demoWorking === null || statusMessage.action !== undefined) && (
          <span className={styles.statusItem} role="status">
            {statusMessage.text}
            {statusMessage.action !== undefined && (
              <>
                {" · "}
                <button
                  type="button"
                  className={styles.statusAction}
                  onClick={() => {
                    statusMessage.action?.run();
                    setStatusMessage(null);
                  }}
                >
                  {statusMessage.action.label}
                </button>
              </>
            )}
          </span>
        )}
        {repliedText !== null && repliedParts !== null && (
          <span className={styles.statusItem} aria-live="polite">
            <button
              type="button"
              className={styles.statusAction}
              onClick={showNextReplied}
              aria-label={repliedElsewhere ? `${repliedText} in other folders` : repliedText}
              title={
                repliedElsewhere
                  ? "Show All Documents and open the first of them"
                  : replied.length === 1
                    ? "Open the note"
                    : "Open the first of them"
              }
            >
              {/* The count in a pill, as the app's badge in the Dock: it waits on the user */}
              {repliedParts.who} {repliedParts.did} <span className={styles.repliedPill}>{repliedParts.count}</span>
              {repliedParts.rest}
              {repliedElsewhere && " in other folders"}
            </button>
          </span>
        )}
        {requestNews !== null && !messagesOpen && (
          <span className={styles.statusItem} aria-live="polite">
            <button type="button" className={styles.statusAction} onClick={openNews} title="Open Messages">
              {requestNews}
            </button>
          </span>
        )}
        {marks.error !== null && (
          <span className={`${styles.statusItem} ${styles.statusError}`} role="alert">
            {marks.error}
          </span>
        )}
        <span className={styles.statusItem} aria-live="polite">
          {listLoading
            ? "Loading…"
            : focus !== null || hasFilters(metaFilters)
              ? `${listedDocuments.length} of ${documents.length} documents`
              : `${documents.length} document${documents.length !== 1 ? "s" : ""}`}
        </span>
        {window.markdownApi && (
          <button
            type="button"
            className={styles.statusBtn}
            onClick={() => {
              if (!messagesOpen) setMessagesFocus(null);
              void window.markdownApi?.agentPanel.toggleTab("messages");
            }}
            aria-pressed={messagesOpen}
            aria-label="Messages"
            title={messagesOpen ? "Hide Messages" : "Messages: what you asked the agent from Folio, and its answers"}
          >
            {/* A speech bubble */}
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
              <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        {DESKTOP && (
          <button
            type="button"
            className={`${styles.statusBtn} ${styles.agentBtn}`}
            onClick={() => void window.markdownApi?.agentPanel.toggleTab("agent")}
            aria-pressed={agentShown}
            aria-label={`Agent Panel (${IS_MAC_DESKTOP ? "⌘J" : "Ctrl+J"})`}
            title={
              agentShown
                ? "Hide the agent panel"
                : "Open the agent panel: Claude Code, which answers the notes you send"
            }
          >
            {/* A terminal prompt */}
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
              <path d="M4.5 6.5l2 1.5-2 1.5M8 10h3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {/* Named, so a new user finds the panel (background-wait.md, "First run") */}
            <span aria-hidden="true">Claude Code</span>
          </button>
        )}
      </footer>
    </div>
    </MessageLinksContext.Provider>
  );
}
