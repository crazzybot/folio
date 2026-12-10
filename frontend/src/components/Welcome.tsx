/**
 * Welcome — What the document area shows while no folder is open, on the
 * desktop app's first run (docs/design/first-run.md §1): the ways in, each
 * with what happens next (§2 for the sample). Folio no longer opens the folder dialog by
 * itself; this page offers it beside starting a new project.
 */

import styles from "./Welcome.module.css";

/** The user docs' Getting started guide. The welcome page shows only in the
 *  desktop app, so the link is absolute, not the demo's relative one. */
const GETTING_STARTED_DOCS = "https://crazzybot.github.io/folio/docs/guide/getting-started";

interface WelcomeProps {
  /** File → Open Folder…'s dialog. */
  onOpenFolder: () => void;
  /** File → New Project…'s dialog, for an empty folder. */
  onNewProject: () => void;
  /** Help → Try It on a Sample…: the sample project, in a new folder. */
  onOpenSample: () => void;
}

export default function Welcome({ onOpenFolder, onNewProject, onOpenSample }: WelcomeProps): React.ReactElement {
  const ways = [
    {
      label: "Open a Folder…",
      description: "A folder of specs, ADRs or notes. Folio shows its documents, and you leave notes on them for your coding agent.",
      onClick: onOpenFolder,
    },
    {
      label: "Start a New Project…",
      description: "Name it and choose where it goes. Folio makes its folder and shows the agent panel, to ask Claude Code for its first document.",
      onClick: onNewProject,
    },
    {
      label: "Try It on a Sample…",
      description: "A small project's specs and ADRs, with notes and questions a coding agent left on them. Folio copies it to a folder you choose.",
      onClick: onOpenSample,
    },
  ];

  return (
    <div className={styles.welcome}>
      <h2 className={styles.title}>Welcome to Folio</h2>
      <p className={styles.text}>
        Read and review the Markdown your coding agent writes, and send it your notes.
      </p>
      <ul className={styles.ways}>
        {ways.map(({ label, description, onClick }) => (
          <li key={label}>
            <button type="button" className={styles.way} onClick={onClick}>
              <span className={styles.label}>{label}</span>
              <span className={styles.description}>{description}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.text}>
        New to Folio? Read{" "}
        <a className={styles.link} href={GETTING_STARTED_DOCS} target="_blank" rel="noopener noreferrer">
          Getting started
        </a>
        .
      </p>
    </div>
  );
}
