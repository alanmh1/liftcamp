// The interactive 3D viewer for an exercise page. Loaded only through
// import() from ExerciseDemo when someone taps Rotate in 3D, so three, the
// engine and the body solver stay out of the page's entry chunk.
import { createStage, type Stage, type StageMuscles } from "@/lib/exercise-3d/engine.js";

export type { Stage };

/** Mounts the stage in `el` and starts the exercise. Throws when the browser
 *  has no WebGL (three's WebGLRenderer fails to get a context). */
export function mountViewer(
  el: HTMLElement,
  mesh: unknown,
  motion: unknown,
  muscles: StageMuscles,
  build: "male" | "female",
): Stage {
  const stage = createStage(el, { mesh });
  if (build === "female") stage.setBuild(build, muscles);
  stage.show(motion, muscles);
  stage.setMuscles(true);
  return stage;
}
