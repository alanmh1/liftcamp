// Loose types for engine.js, the 3D engine copied byte-for-byte from the
// motion workspace. Only what the web viewer calls is declared.
export type StageMuscles = { primary: string[]; secondary: string[]; sub?: string[] };

export type Stage = {
  show(motion: unknown, muscles?: StageMuscles): void;
  setBuild(build: "male" | "female", muscles?: StageMuscles): void;
  setMuscles(on: boolean): void;
  setPlaying(playing: boolean): void;
  resetRotate(): void;
};

export function createStage(el: HTMLElement, opts?: { mesh?: unknown }): Stage;
