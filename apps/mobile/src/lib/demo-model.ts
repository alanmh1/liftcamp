import AsyncStorage from '@react-native-async-storage/async-storage';
import { demoEntry, demoFileUrl, type DemoBuild } from '@liftcamp/shared';
import { useEffect, useState } from 'react';

import { useAuth } from '@/components/auth-provider';
import { getBodyProfile, type Sex } from '@/data/home';

/**
 * Which body the exercise demos show (clip, poster and 3D). Settings > Demo model sets it; until someone
 * picks one it follows the Sex setting: female shows the female model, anything else the male one.
 * Stored on this phone only. `auto` is remembered from the last Sex read, so the screen knows the body
 * before the profile read returns and never loads the wrong clip first.
 */
// The clips and posters live in the public `exercise-demos` bucket, the same files the website uses.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://mnsigwjyskxfuszeegtp.supabase.co';

/** True when this exercise has rendered 3D clips. */
export function hasExerciseDemo(slug: string | null | undefined): slug is string {
  return demoEntry(slug) != null;
}

/** The clip or its poster (first frame, about 8 KB), or null when the exercise has no demo. */
export function demoUrl(slug: string | null | undefined, build: DemoBuild, ext: 'mp4' | 'webp'): string | null {
  const e = demoEntry(slug);
  return e && slug ? demoFileUrl(SUPABASE_URL, slug, build, ext, e.rev) : null;
}

export type DemoModelChoice = 'auto' | DemoBuild;

const CHOICE_KEY = 'lc-demo-model';
const AUTO_KEY = 'lc-demo-model-auto';

export const DEMO_MODEL_LABELS: Record<DemoModelChoice, string> = {
  auto: 'Match Sex',
  male: 'Male',
  female: 'Female',
};

export const buildForSex = (sex: Sex | null | undefined): DemoBuild => (sex === 'female' ? 'female' : 'male');

let choice: DemoModelChoice | null = null;
let auto: DemoBuild | null = null;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load(): Promise<void> {
  return (loaded ??= AsyncStorage.multiGet([CHOICE_KEY, AUTO_KEY])
    .then(([[, c], [, a]]) => {
      if (choice == null) choice = c === 'male' || c === 'female' ? c : 'auto';
      if (auto == null && (a === 'male' || a === 'female')) auto = a;
    })
    .catch(() => {
      choice ??= 'auto';
    }));
}

function resolve(): DemoBuild | null {
  if (choice == null) return null;
  return choice === 'auto' ? auto : choice;
}

/** The body right now, for code outside React (share cards). Male until storage has been read. */
export function demoBuildNow(): DemoBuild {
  return resolve() ?? 'male';
}

/** Settings: the stored choice. */
export async function getDemoModelChoice(): Promise<DemoModelChoice> {
  await load();
  return choice ?? 'auto';
}

export function setDemoModelChoice(next: DemoModelChoice): void {
  choice = next;
  void AsyncStorage.setItem(CHOICE_KEY, next).catch(() => {});
  emit();
}

/** Call wherever Sex is read or changed, so `auto` follows it. */
export function rememberSexForDemoModel(sex: Sex | null | undefined): void {
  const b = buildForSex(sex);
  if (b === auto) return;
  auto = b;
  void AsyncStorage.setItem(AUTO_KEY, b).catch(() => {});
  emit();
}

/**
 * The body to show, or null for the moment it takes to read storage (and, the first time ever,
 * the profile). Re-reads Sex once per launch when following it, in case it changed on another device.
 */
let sexChecked = false;
export function useDemoModel(): DemoBuild | null {
  const { session } = useAuth();
  const userId = session?.user?.id;
  const [build, setBuild] = useState<DemoBuild | null>(resolve);

  useEffect(() => {
    const update = () => setBuild(resolve());
    listeners.add(update);
    void load().then(() => {
      update();
      if (choice !== 'auto' || sexChecked) return;
      if (!userId) {
        if (auto == null) rememberSexForDemoModel(null);
        return;
      }
      sexChecked = true;
      getBodyProfile(userId)
        .then((b) => rememberSexForDemoModel(b.sex))
        .catch(() => {
          if (auto == null) rememberSexForDemoModel(null);
        });
    });
    return () => {
      listeners.delete(update);
    };
  }, [userId]);

  return build;
}
