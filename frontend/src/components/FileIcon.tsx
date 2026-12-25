import React from "react";

/** A page: the icon of a file that isn't a document, or a picture's. */
export default function FileIcon({ image = false, className }: { image?: boolean; className?: string | undefined }): React.ReactElement {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {image ? (
        <>
          <path d="M1.5 3.5h13v9h-13z" />
          <path d="M2 11.5l3.5-3.5 2.5 2.5 2.5-2.5 3.5 3.5" />
          <circle cx="10.5" cy="6" r="0.8" />
        </>
      ) : (
        <path d="M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3" />
      )}
    </svg>
  );
}
