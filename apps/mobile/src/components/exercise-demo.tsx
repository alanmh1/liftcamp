import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEMO_BUILDS, demoEntry, demoFileUrl, type DemoBuild } from '@liftcamp/shared';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Segmented } from '@/components/exercises/segmented';
import { radius, spacing } from '@/theme/tokens';

// The same clips as the website's exercise pages: a silent 360-degree loop
// of the 3D model, one per body, from the public `exercise-demos` bucket.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://mnsigwjyskxfuszeegtp.supabase.co';
const BUILD_KEY = 'lc-3d-build';
const LABEL: Record<DemoBuild, string> = { male: 'Male', female: 'Female' };

/** True when this exercise has rendered 3D clips. */
export function hasExerciseDemo(slug: string | null | undefined): boolean {
  return demoEntry(slug) != null;
}

/**
 * The 3D demo for the exercise screen: the poster paints first, then the
 * loop plays over it, muted, mixing with whatever audio is already playing.
 * It pauses when the screen loses focus. With Reduce Motion on it does not
 * autoplay: the poster shows with a Play button.
 */
export function ExerciseDemo({ slug, name, width }: { slug: string; name: string; width: number }) {
  const entry = demoEntry(slug);
  const [build, setBuild] = useState<DemoBuild>('male');

  useEffect(() => {
    AsyncStorage.getItem(BUILD_KEY)
      .then((v) => {
        if (v === 'male' || v === 'female') setBuild(v);
      })
      .catch(() => {});
  }, []);

  const pick = (b: DemoBuild) => {
    setBuild(b);
    void AsyncStorage.setItem(BUILD_KEY, b).catch(() => {});
  };

  if (!entry) return null;
  const height = Math.round((width * 9) / 16);
  return (
    <View style={{ width, gap: spacing.sm }}>
      {/* One player for both bodies: switching swaps the clip in place (a remount released the
          player before the focus cleanup could pause it, which threw). */}
      <DemoVideo
        video={demoFileUrl(SUPABASE_URL, slug, build, 'mp4', entry.rev)}
        poster={demoFileUrl(SUPABASE_URL, slug, build, 'webp', entry.rev)}
        label={`${name}, 3D demonstration, ${LABEL[build].toLowerCase()} model`}
        width={width}
        height={height}
      />
      <Segmented
        segments={DEMO_BUILDS.map((b) => ({ key: b, label: LABEL[b] }))}
        value={build}
        onChange={pick}
      />
    </View>
  );
}

function DemoVideo({
  video,
  poster,
  label,
  width,
  height,
}: {
  video: string;
  poster: string;
  label: string;
  width: number;
  height: number;
}) {
  const reduceMotion = useReducedMotion();
  const [started, setStarted] = useState(!reduceMotion);
  const focused = useRef(false);
  const player = useVideoPlayer(video, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = 'mixWithOthers';
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  // A different body: load its clip into the same player, and keep playing if it was.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    player
      .replaceAsync(video)
      .then(() => {
        if (started && focused.current) player.play();
      })
      .catch(() => {
        /* player released (screen closed) before the clip loaded */
      });
    // `started` is read at load time on purpose; only a new clip should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, video]);

  // Play while the screen is in front (and the person has not opted out of motion); pause when it is not.
  // The player can already be released when the screen closes, so the pause is guarded.
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (started) player.play();
      return () => {
        focused.current = false;
        try {
          player.pause();
        } catch {
          /* already released */
        }
      };
    }, [player, started]),
  );

  return (
    <View
      style={[styles.box, { width, height }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
      />
      {/* The poster stays on top until the loop is actually playing, so there is never a black frame. */}
      {!isPlaying || status !== 'readyToPlay' ? (
        <Image
          source={{ uri: poster }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          style={StyleSheet.absoluteFill}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {!started ? (
        <Pressable
          onPress={() => setStarted(true)}
          accessibilityRole="button"
          accessibilityLabel="Play the 3D demonstration"
          style={styles.play}>
          <SymbolView name="play.fill" size={22} tintColor="#FFFFFF" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The clips' own background is the blue gradient, so the box needs none of its own beyond the load.
  box: { borderRadius: radius.input, overflow: 'hidden', backgroundColor: '#3f5f97' },
  play: {
    position: 'absolute',
    alignSelf: 'center',
    top: '50%',
    marginTop: -28,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});
