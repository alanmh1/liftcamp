import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import type { ExerciseInfo } from '@/data/workouts';
import { demoBuildNow, demoUrl, useDemoModel } from '@/lib/demo-model';
import { useColors } from '@/theme/theme-provider';
import { radius } from '@/theme/tokens';

type MediaExercise = Pick<ExerciseInfo, 'id' | 'name' | 'slug' | 'gif_url_sm' | 'gif_url' | 'image_url'>;

/**
 * The first available source for an exercise. `animated` prefers the 360px
 * GIF for the info sheet; the thumbnail wants the 180px one.
 */
function pickSource(ex: MediaExercise, animated: boolean): string | null {
  return (animated ? ex.gif_url : ex.gif_url_sm) ?? ex.image_url ?? null;
}

/**
 * The image ExerciseThumb draws for an exercise, or null for the letter
 * tile. The summary's share cards draw their thumbnails from this too, so
 * the feed and the cards agree on which image an exercise gets.
 */
export function thumbSource(ex: MediaExercise): string | null {
  return demoUrl(ex.slug, demoBuildNow(), 'webp') ?? pickSource(ex, false);
}

/** The letter ExerciseThumb's tile shows for an exercise with no image. */
export function thumbLetter(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

/**
 * Neutral tile with the exercise's first letter, for the 16 rows with no
 * media at all and for anything that fails to load.
 */
function LetterTile({ name, size, big }: { name: string; size: number; big: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: c.surface2 }]}>
      <Text style={[styles.letter, { color: c.text3, fontSize: big ? 48 : 18 }]}>
        {thumbLetter(name)}
      </Text>
    </View>
  );
}

/**
 * The leading thumbnail: 48pt in list rows, 40pt in workout card headers.
 *
 * `animated` off (the picker): a GIF shows its first frame and never plays,
 * because 898 animating GIFs would not scroll. `animated` on (the workout
 * card, where only a few are visible): the GIF plays, and flipping the prop
 * pauses or resumes it in place through the native ref, so the caller can
 * stop it when the app backgrounds without remounting.
 *
 * recyclingKey ties the decoded frame to this exercise so a recycled list row
 * does not briefly show the old image, and the surface2 background plus a
 * short fade covers the load so rows do not flash.
 */
export function ExerciseThumb({
  exercise,
  size = 48,
  animated = false,
}: {
  exercise: MediaExercise;
  size?: number;
  animated?: boolean;
}) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  const ref = useRef<Image>(null);
  // Exercises with a 3D demo use its poster, a still of our own model in the body Settings picks; it is
  // the same file the exercise screen shows first, so a list that drew the thumbnail has cached it there.
  // Static on purpose: a list of playing loops would not scroll. Null build: storage not read yet.
  const build = useDemoModel();
  const poster = exercise.slug && build ? demoUrl(exercise.slug, build, 'webp') : null;
  const waiting = !!exercise.slug && build == null && demoUrl(exercise.slug, 'male', 'webp') != null;
  const uri = poster ?? pickSource(exercise, false);
  const plays = animated && !poster;

  // autoplay only applies on mount; runtime changes go through the ref.
  //
  // Guarded three ways. The first run is skipped because autoplay already set
  // the mount state, and calling into the native view before it is attached
  // is what raised "ViewNotFound: Unable to find the 'ImageView' view with
  // tag". The ref is re-checked at call time because a recycled list row or an
  // unmounted card can clear it between render and effect. And the promise is
  // caught, because the native side rejects rather than no-ops when the view
  // is gone, and a rejection here is not an error worth surfacing.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const view = ref.current;
    if (!view) return;
    const call = plays ? view.startAnimating() : view.stopAnimating();
    call.catch(() => {
      /* view unmounted or recycled between the check and the call */
    });
  }, [plays]);

  if (waiting) return <View style={[styles.tile, { width: size, height: size, backgroundColor: c.surface2 }]} />;
  if (!uri || failed) return <LetterTile name={exercise.name} size={size} big={false} />;
  return (
    <Image
      ref={ref}
      source={{ uri }}
      recyclingKey={exercise.id}
      onError={() => setFailed(true)}
      autoplay={plays}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={150}
      accessibilityIgnoresInvertColors
      style={[styles.tile, { width: size, height: size, backgroundColor: c.surface2 }]}
    />
  );
}

/**
 * The animation in the info sheet.
 *
 * expo-image renders nothing for an animated file until the whole thing is
 * decoded, and the 360px GIF averages 283KB, so on its own the hero sat blank
 * for a beat. The 180px GIF is passed as the placeholder: the picker has
 * almost always already cached it, so its first frame appears at once and the
 * full animation swaps in over it when ready. A spinner sits over the image
 * until then.
 *
 * Rendered at the full sheet width, which keeps it well above the small-image
 * threshold where expo-image on iOS has been seen not to animate.
 */
export function ExerciseHero({ exercise, size }: { exercise: MediaExercise; size: number }) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const uri = pickSource(exercise, true);
  if (!uri || failed) return <LetterTile name={exercise.name} size={size} big />;

  // Only a real thumbnail is a useful placeholder. When the full source is
  // already the small GIF or the photo there is nothing smaller to show first.
  const placeholder = exercise.gif_url_sm && exercise.gif_url_sm !== uri ? exercise.gif_url_sm : null;

  return (
    <View style={{ width: size, height: size }}>
      <Image
        source={{ uri }}
        placeholder={placeholder ? { uri: placeholder } : undefined}
        placeholderContentFit="contain"
        onLoad={() => setReady(true)}
        onError={() => setFailed(true)}
        autoplay
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={200}
        accessibilityIgnoresInvertColors
        // White in both modes: the GIFs are drawn on white, and the photos
        // sit better on it than on the beige surface. The letter tile keeps
        // surface2; it has no artwork to match.
        style={[styles.tile, { width: size, height: size, backgroundColor: '#FFFFFF' }]}
      />
      {!ready ? (
        <View style={styles.spinner} pointerEvents="none">
          <ActivityIndicator size="small" color={c.text2} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: radius.input,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { fontWeight: '700' },
  spinner: {
    position: 'absolute',
    right: 10,
    bottom: 10,
  },
});
