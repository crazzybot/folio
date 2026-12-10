/**
 * Welcome — What the document area shows while no folder is open, on the
 * desktop app's first run (docs/design/first-run.md §1): the ways in, each
 * with what happens next. Folio no longer opens the folder dialog by
 * itself; this page offers it beside starting a new project.
 */

import styles from "./Welcome.module.css";

interface WelcomeProps {
  /** File → Open Folder…'s dialog. */
  onOpenFolder: () => void;
  /** File → New Project…'s dialog, for an empty folder. */
  onNewProject: () => void;
}

export default function Welcome({ onOpenFolder, onNewProject }: WelcomeProps): React.ReactElement {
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
    </div>
  );
}
