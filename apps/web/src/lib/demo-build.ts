import { useSyncExternalStore } from "react";
import type { DemoBuild } from "@/lib/exercise-demos";

// Which body the exercise demos and the clay diagrams show, chosen with the
// Male / Female toggle on an exercise's 3D demo and kept in localStorage.
// Every diagram on the page follows a change at once (and other tabs follow
// through the storage event). The server and the first client render use male.
const BUILD_KEY = "lc-3d-build";
const EVENT = "lc-3d-build";

export function readBuild(): DemoBuild | null {
  try {
    const v = localStorage.getItem(BUILD_KEY);
    return v === "male" || v === "female" ? v : null;
  } catch {
    return null;
  }
}

export function saveBuild(build: DemoBuild) {
  try {
    localStorage.setItem(BUILD_KEY, build);
  } catch {
    // Private mode or storage off: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === BUILD_KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The chosen body, male until the page has read storage. */
export function useDemoBuild(): DemoBuild {
  return useSyncExternalStore(subscribe, () => readBuild() ?? "male", () => "male");
}
