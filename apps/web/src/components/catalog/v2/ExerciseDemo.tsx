import { useEffect, useRef, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { DEMO_BUILDS, type DemoBuild, type ExerciseDemo as Demo } from "@/lib/exercise-demos";
import { getExerciseMotion } from "@/lib/public-catalog.functions";
import type { Stage } from "./exercise-3d-viewer";

const BUILD_KEY = "lc-3d-build";
const BUILD_LABEL: Record<DemoBuild, string> = { male: "Male", female: "Female" };

type Mode = "video" | "loading" | "3d";
type Muscles = { primary: string[]; secondary: string[] };

function readBuild(): DemoBuild | null {
  try {
    const v = localStorage.getItem(BUILD_KEY);
    return v === "male" || v === "female" ? v : null;
  } catch {
    return null;
  }
}

function saveBuild(build: DemoBuild) {
  try {
    localStorage.setItem(BUILD_KEY, build);
  } catch {
    // Private mode or storage off: the choice lasts for this page only.
  }
}

/**
 * The exercise page hero for the 139 lifts with a rendered 3D loop: the
 * poster, then a silent orbit video over it, a Male / Female toggle, and a
 * Rotate in 3D button that loads the interactive viewer on tap.
 *
 * The server HTML always renders Male; a saved choice is read after mount so
 * hydration matches. Reduced motion skips autoplay and shows a Play button.
 */
export function ExerciseDemo({ slug, name, demo }: { slug: string; name: string; demo: Demo }) {
  const [build, setBuild] = useState<DemoBuild>("male");
  const [reduced, setReduced] = useState(false);
  // Reduced motion only: whether the reader pressed Play.
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<Mode>("video");
  const [failed, setFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const musclesRef = useRef<Muscles>({ primary: [], secondary: [] });
  const firstSrc = useRef(true);
  // The build as it stands, for a 3D load that finishes after a toggle.
  const buildRef = useRef<DemoBuild>("male");
  buildRef.current = build;

  const shouldPlay = !reduced || started;

  // After mount: the saved build and the motion preference.
  useEffect(() => {
    const saved = readBuild();
    if (saved) setBuild(saved);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setReduced(mq.matches);
      if (mq.matches) {
        // The server HTML carries autoPlay, so a reduced-motion reader's
        // video may already be running when this lands.
        const v = videoRef.current;
        if (v) {
          v.pause();
          v.currentTime = 0;
        }
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // A new build swaps the video's source; <source> changes need load().
  useEffect(() => {
    if (firstSrc.current) {
      firstSrc.current = false;
      return;
    }
    const v = videoRef.current;
    if (v) {
      v.load();
      if (shouldPlay && mode === "video") v.play().catch(() => {});
    }
    stageRef.current?.setBuild(build, musclesRef.current);
    // Only the build drives this; play state is read as it stands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build]);

  function pickBuild(next: DemoBuild) {
    if (next === build) return;
    setBuild(next);
    saveBuild(next);
  }

  function playVideo() {
    setStarted(true);
    videoRef.current?.play().catch(() => {});
  }

  async function rotate() {
    setFailed(false);
    if (stageRef.current) {
      videoRef.current?.pause();
      stageRef.current.setPlaying(true);
      setMode("3d");
      return;
    }
    setMode("loading");
    try {
      const [viewer, mesh, motion] = await Promise.all([
        import("./exercise-3d-viewer"),
        fetch("/3d/body.json").then((r) => {
          if (!r.ok) throw new Error(`body.json ${r.status}`);
          return r.json() as Promise<unknown>;
        }),
        getExerciseMotion({ data: { slug } }),
      ]);
      if (!motion || !hostRef.current) throw new Error("No motion for this exercise");
      musclesRef.current = { primary: motion.primary, secondary: motion.secondary };
      stageRef.current = viewer.mountViewer(
        hostRef.current,
        mesh,
        motion.motion,
        musclesRef.current,
        buildRef.current,
      );
      videoRef.current?.pause();
      setMode("3d");
    } catch (e) {
      console.error("[ExerciseDemo] 3D view failed", e);
      // A canvas the renderer left behind would sit over the video.
      hostRef.current?.replaceChildren();
      setFailed(true);
      setMode("video");
    }
  }

  function backToVideo() {
    stageRef.current?.setPlaying(false);
    setMode("video");
    if (shouldPlay) videoRef.current?.play().catch(() => {});
  }

  const in3d = mode === "3d";

  return (
    <div>
      <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-[#0E131B] shadow-sm">
        <video
          ref={videoRef}
          autoPlay={!reduced}
          muted
          loop
          playsInline
          preload="auto"
          poster={demo.poster(build)}
          aria-label={`${name}, 3D demonstration`}
          aria-hidden={in3d || undefined}
          className={`absolute inset-0 h-full w-full object-cover ${in3d ? "invisible" : ""}`}
        >
          <source src={demo.video(build)} type="video/mp4" />
        </video>

        {/* The viewer's canvas. Laid out the whole time (visibility, not
            display) so the stage always measures a real size. */}
        <div
          ref={hostRef}
          className={`absolute inset-0 touch-none [&>canvas]:block [&>canvas]:h-full [&>canvas]:w-full ${in3d ? "" : "invisible pointer-events-none"}`}
        />

        {reduced && !started && mode === "video" && (
          <button
            type="button"
            onClick={playVideo}
            aria-label={`Play the ${name} demonstration`}
            className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Play className="ml-0.5 h-6 w-6" fill="currentColor" aria-hidden />
          </button>
        )}

        {mode === "loading" && (
          <div
            role="status"
            className="absolute inset-0 flex items-center justify-center bg-[#0E131B]/60"
          >
            <Loader2 className="h-8 w-8 animate-spin text-white" aria-hidden />
            <span className="sr-only">Loading the 3D view</span>
          </div>
        )}

        <div
          role="group"
          aria-label="Body"
          className="absolute right-ds-sm top-ds-sm flex rounded-full bg-[#0E131B]/70 p-0.5"
        >
          {DEMO_BUILDS.map((b) => (
            <button
              key={b}
              type="button"
              aria-pressed={build === b}
              onClick={() => pickBuild(b)}
              className={`min-h-9 rounded-full px-ds-md font-label text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                build === b ? "bg-background text-foreground" : "text-white hover:bg-white/10"
              }`}
            >
              {BUILD_LABEL[b]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-ds-md flex flex-wrap items-center gap-x-ds-md gap-y-ds-sm">
        {in3d ? (
          <button
            type="button"
            onClick={backToVideo}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-background px-ds-lg font-label text-label font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Back to video
          </button>
        ) : (
          <button
            type="button"
            onClick={rotate}
            disabled={mode === "loading"}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-ds-lg font-label text-label font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70"
          >
            Rotate in 3D
          </button>
        )}
        <p className="m-0 font-caption text-caption text-muted-foreground">
          Highlighted muscles are the ones this exercise works.
        </p>
      </div>

      {failed && (
        <p role="status" className="mt-ds-sm font-body text-sm text-muted-foreground">
          3D view isn't available on this browser.
        </p>
      )}
    </div>
  );
}
