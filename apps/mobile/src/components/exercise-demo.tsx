import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEMO_BUILDS, demoEntry, demoFileUrl, type DemoBuild } from '@liftcamp/shared';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Segmented } from '@/components/exercises/segmented';
import { Text } from '@/components/text';
import { useColors } from '@/theme/theme-provider';
import { radius, spacing, type } from '@/theme/tokens';

import { supabase } from '../../lib/supabase';

// The same clips as the website's exercise pages, from the public `exercise-demos` bucket,
// and the same 3D engine and body for Rotate in 3D, in a WebView on liftcamp.app/3d/viewer.html.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://mnsigwjyskxfuszeegtp.supabase.co';
// Dev builds load the viewer from the web dev server (pnpm --filter @liftcamp/web dev); set
// EXPO_PUBLIC_VIEWER_ORIGIN to point anywhere else.
const VIEWER_ORIGIN =
  process.env.EXPO_PUBLIC_VIEWER_ORIGIN || (__DEV__ ? 'http://localhost:8080' : 'https://liftcamp.app');
const BUILD_KEY = 'lc-3d-build';
const LABEL: Record<DemoBuild, string> = { male: 'Male', female: 'Female' };
/** Portrait, like the gallery: the lifter gets the height of the phone, not the width. */
const ASPECT = 5 / 4;

type Muscles = { primary: string[]; secondary: string[]; sub: string[] };
type Motion = { motion: unknown; muscles: Muscles };

/** True when this exercise has rendered 3D clips. */
export function hasExerciseDemo(slug: string | null | undefined): boolean {
  return demoEntry(slug) != null;
}

const split = (s: string | null | undefined) =>
  (s ?? '')
    .split('|')
    .map((m) => m.trim())
    .filter(Boolean);

/** The motion and the muscles to light, the same read as the web's getExerciseMotion. */
async function fetchMotion(slug: string): Promise<Motion | null> {
  const { data, error } = await supabase
    .from('exercises')
    .select('motion, primary_muscle, all_primary_muscles, secondary_muscles, sub_muscles')
    .is('owner_id', null)
    .eq('slug', slug)
    .not('motion', 'is', null)
    .maybeSingle();
  if (error || !data?.motion) return null;
  const row = data as {
    motion: unknown;
    primary_muscle: string | null;
    all_primary_muscles: string | null;
    secondary_muscles: string | null;
    sub_muscles: string[] | null;
  };
  return {
    motion: row.motion,
    muscles: {
      primary: split(row.all_primary_muscles || row.primary_muscle),
      secondary: split(row.secondary_muscles),
      sub: row.sub_muscles ?? [],
    },
  };
}

type Mode = 'video' | 'loading' | '3d';

/**
 * The 3D demo for the exercise screen. The clip plays first (poster, then a muted loop that mixes
 * with other audio and pauses off screen). Rotate in 3D swaps in the interactive model in the same
 * box; Back to video returns. The Male / Female choice drives both and is remembered.
 */
export function ExerciseDemo({ slug, name, width }: { slug: string; name: string; width: number }) {
  const c = useColors();
  const entry = demoEntry(slug);
  const [build, setBuild] = useState<DemoBuild>('male');
  const [mode, setMode] = useState<Mode>('video');
  const [failed, setFailed] = useState(false);
  const web = useRef<WebView>(null);
  const motion = useRef<Motion | null>(null);
  const pageLoaded = useRef(false);
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    AsyncStorage.getItem(BUILD_KEY)
      .then((v) => {
        if (v === 'male' || v === 'female') setBuild(v);
      })
      .catch(() => {});
  }, []);

  // Send the exercise once both the page and the motion are in.
  const send = useCallback(() => {
    if (!pageLoaded.current || !motion.current) return;
    const payload = {
      motion: motion.current.motion,
      muscles: motion.current.muscles,
      build: buildRef.current,
      meshUrl: '/3d/body.json',
    };
    web.current?.injectJavaScript(`window.__lcShow(${JSON.stringify(payload)}); true;`);
  }, []);

  const open3d = () => {
    setFailed(false);
    setMode('loading');
    pageLoaded.current = false;
    if (motion.current) return;
    fetchMotion(slug)
      .then((m) => {
        if (!m) throw new Error('no motion');
        motion.current = m;
        send();
      })
      .catch(() => {
        setFailed(true);
        setMode('video');
      });
  };

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { type?: string } = {};
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.type === 'loaded') {
      pageLoaded.current = true;
      send();
    } else if (m.type === 'ready') {
      setMode('3d');
    } else if (m.type === 'error') {
      setFailed(true);
      setMode('video');
    }
  };

  const pick = (b: DemoBuild) => {
    setBuild(b);
    void AsyncStorage.setItem(BUILD_KEY, b).catch(() => {});
    if (mode !== 'video' && motion.current) {
      web.current?.injectJavaScript(`window.__lcBuild(${JSON.stringify(b)}, ${JSON.stringify(motion.current.muscles)}); true;`);
    }
  };

  if (!entry) return null;
  const height = Math.round(width * ASPECT);
  const in3d = mode !== 'video';
  return (
    <View style={{ width, gap: spacing.sm }}>
      <View style={[styles.box, { width, height }]}>
        <DemoVideo
          video={demoFileUrl(SUPABASE_URL, slug, build, 'mp4', entry.rev)}
          poster={demoFileUrl(SUPABASE_URL, slug, build, 'webp', entry.rev)}
          label={`${name}, 3D demonstration, ${LABEL[build].toLowerCase()} model`}
          active={!in3d}
        />
        {in3d ? (
          <WebView
            ref={web}
            source={{ uri: `${VIEWER_ORIGIN}/3d/viewer.html` }}
            onMessage={onMessage}
            onError={() => {
              setFailed(true);
              setMode('video');
            }}
            originWhitelist={['*']}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent', opacity: mode === '3d' ? 1 : 0 }]}
            containerStyle={StyleSheet.absoluteFill}
            accessibilityLabel={`${name}, interactive 3D model. Drag to rotate.`}
          />
        ) : null}
        {mode === 'loading' ? (
          <View style={styles.center} pointerEvents="none">
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
        {mode === '3d' ? (
          <View style={styles.hint} pointerEvents="none">
            <Text style={styles.hintText}>Drag to rotate. Pinch to zoom.</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Segmented
            segments={DEMO_BUILDS.map((b) => ({ key: b, label: LABEL[b] }))}
            value={build}
            onChange={pick}
          />
        </View>
        <Pressable
          onPress={in3d ? () => setMode('video') : open3d}
          accessibilityRole="button"
          style={({ pressed }) => [styles.rotate, { backgroundColor: c.surface2 }, pressed && { opacity: 0.6 }]}>
          <SymbolView name={in3d ? 'play.rectangle' : 'rotate.3d'} size={18} tintColor={c.text} />
          <Text style={[type.button, { fontSize: 14, color: c.text }]}>{in3d ? 'Back to video' : 'Rotate in 3D'}</Text>
        </Pressable>
      </View>
      {failed ? (
        <Text style={{ color: c.text2, fontSize: 14 }}>The 3D view isn't available right now.</Text>
      ) : null}
    </View>
  );
}

function DemoVideo({ video, poster, label, active }: { video: string; poster: string; label: string; active: boolean }) {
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
  const live = started && active;

  // A different body: load its clip into the same player (a remount released the player before
  // the focus cleanup could pause it, which threw), and keep playing if it was.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    player
      .replaceAsync(video)
      .then(() => {
        if (live && focused.current) player.play();
      })
      .catch(() => {
        /* player released (screen closed) before the clip loaded */
      });
    // `live` is read at load time on purpose; only a new clip should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, video]);

  // Play while the screen is in front, the 3D view is closed and motion is allowed; pause otherwise.
  // The player can already be released when the screen closes, so the pause is guarded.
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (live) player.play();
      else {
        try {
          player.pause();
        } catch {
          /* already released */
        }
      }
      return () => {
        focused.current = false;
        try {
          player.pause();
        } catch {
          /* already released */
        }
      };
    }, [player, live]),
  );

  return (
    <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel={label}>
      {/* The clips are landscape for now; the portrait box shows their centre until portrait renders exist. */}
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
  box: { borderRadius: radius.input, overflow: 'hidden', backgroundColor: '#3f5f97' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  hint: {
    position: 'absolute',
    bottom: spacing.sm,
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  hintText: { color: '#FFFFFF', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rotate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    borderRadius: radius.input,
  },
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
