"use client";

import { useState } from "react";

// Closes the tab. Browsers only allow window.close() on script-opened tabs, so
// fall back to a clear instruction when the browser refuses.
export function ExitButton() {
  const [blocked, setBlocked] = useState(false);
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        onClick={() => {
          window.close();
          // If still here a moment later, the browser blocked it.
          setTimeout(() => setBlocked(true), 150);
        }}
        className="btn btn-primary"
      >
        Exit
      </button>
      {blocked && (
        <span className="text-[12px] text-faint">
          You can now close this tab.
        </span>
      )}
    </div>
  );
}
