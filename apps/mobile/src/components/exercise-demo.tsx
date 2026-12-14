import type { DemoBuild } from '@liftcamp/shared';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { Text } from '@/components/text';
import { demoUrl, hasExerciseDemo, useDemoModel } from '@/lib/demo-model';
import { useColors } from '@/theme/theme-provider';
import { radius, spacing, type } from '@/theme/tokens';

import { supabase } from '../../lib/supabase';

export { hasExerciseDemo };

// Rotate in 3D runs the website's own engine and body in a WebView, from liftcamp.app/3d/viewer.html.
// Dev builds load it from the web dev server (pnpm --filter @liftcamp/web dev); set
// EXPO_PUBLIC_VIEWER_ORIGIN to point anywhere else.
const VIEWER_ORIGIN =
  process.env.EXPO_PUBLIC_VIEWER_ORIGIN || (__DEV__ ? 'http://localhost:8080' : 'https://liftcamp.app');
const BODY_BASE = '/3d/';
/** Portrait, like the gallery: the lifter gets the height of the phone, not the width. */
const ASPECT = 5 / 4;
/** How long after the clip shows before the 3D page and body start loading in the background. */
const WARM_DELAY_MS = 1200;

type Muscles = { primary: string[]; secondary: string[]; sub: string[] };
type Motion = { motion: unknown; muscles: Muscles };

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
 * The 3D demo for the exercise screen, in the body Settings > Demo model picks. The clip plays first
 * (poster, then a muted loop that mixes with other audio and pauses off screen). A second after it
 * shows, a hidden WebView loads the 3D page, that one body and the motion, so Rotate in 3D only has to
 * build the scene. Back to video hides the scene and keeps it, so a second Rotate is instant.
 */
export function ExerciseDemo({ slug, name, width }: { slug: string; name: string; width: number }) {
  const build = useDemoModel();
  const height = Math.round(width * ASPECT);
  if (!hasExerciseDemo(slug)) return null;
  return (
    <View style={{ width, gap: spacing.sm }}>
      {build ? (
        <DemoBox slug={slug} name={name} build={build} width={width} height={height} />
      ) : (
        <View style={[styles.box, { width, height }]} />
      )}
    </View>
  );
}

function DemoBox({
  slug,
  name,
  build,
  width,
  height,
}: {
  slug: string;
  name: string;
  build: DemoBuild;
  width: number;
  height: number;
}) {
  const c = useColors();
  const [mode, setMode] = useState<Mode>('video');
  const [warm, setWarm] = useState(false);
  const [failed, setFailed] = useState(false);
  const web = useRef<WebView>(null);
  const motion = useRef<Motion | null>(null);
  const pageLoaded = useRef(false);
  const want3d = useRef(false);
  /** The body sent to the page, and whether the page has drawn it. */
  const shown = useRef<DemoBuild | null>(null);
  const drawn = useRef(false);
  const buildRef = useRef(build);
  buildRef.current = build;

  const js = (code: string) => web.current?.injectJavaScript(`${code}; true;`);

  // Warm up in the background: the page, the body and the motion, but no scene yet.
  useEffect(() => {
    const t = setTimeout(() => setWarm(true), WARM_DELAY_MS);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!warm || motion.current) return;
    fetchMotion(slug)
      .then((m) => {
        if (!m) throw new Error('no motion');
        motion.current = m;
        show();
      })
      .catch(() => {
        if (want3d.current) fail();
      });
    // show and fail only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warm, slug]);

  const fail = () => {
    want3d.current = false;
    setFailed(true);
    setMode('video');
  };

  // Build and draw, once the page and the motion are in and the user has asked for it.
  const show = () => {
    if (!want3d.current || !pageLoaded.current || !motion.current) return;
    if (shown.current === buildRef.current) {
      if (!drawn.current) return; // already sent; 'ready' will reveal it
      js('window.__lcPlaying(true)');
      setMode('3d');
      return;
    }
    drawn.current = false;
    const payload = { ...motion.current, build: buildRef.current, base: BODY_BASE };
    if (shown.current) js(`window.__lcBuild(${JSON.stringify(buildRef.current)}, ${JSON.stringify(motion.current.muscles)}, ${JSON.stringify(BODY_BASE)})`);
    else js(`window.__lcShow(${JSON.stringify(payload)})`);
    shown.current = buildRef.current;
  };

  // The body changed in Settings while this screen was open: the next Rotate rebuilds with the new one.
  useEffect(() => {
    if (mode === '3d' && shown.current && shown.current !== build) show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build]);

  const open3d = () => {
    setFailed(false);
    want3d.current = true;
    setWarm(true);
    if (shown.current === buildRef.current && drawn.current) {
      js('window.__lcPlaying(true)');
      setMode('3d');
      return;
    }
    setMode('loading');
    show();
  };

  const back = () => {
    want3d.current = false;
    js('window.__lcPlaying(false)');
    setMode('video');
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
      js(`window.__lcPreload(${JSON.stringify({ build: buildRef.current, base: BODY_BASE })})`);
      show();
    } else if (m.type === 'ready') {
      drawn.current = true;
      if (want3d.current) setMode('3d');
      else js('window.__lcPlaying(false)');
    } else if (m.type === 'error') {
      shown.current = null;
      drawn.current = false;
      if (want3d.current) fail();
    }
  };

  const in3d = mode !== 'video';
  return (
    <>
      <View style={[styles.box, { width, height }]}>
        <DemoVideo
          video={demoUrl(slug, build, 'mp4')!}
          poster={demoUrl(slug, build, 'webp')!}
          label={`${name}, 3D demonstration`}
          active={!in3d}
        />
        {warm ? (
          <View
            style={[StyleSheet.absoluteFill, { opacity: mode === '3d' ? 1 : 0 }]}
            pointerEvents={mode === '3d' ? 'auto' : 'none'}>
            <WebView
              ref={web}
              source={{ uri: `${VIEWER_ORIGIN}/3d/viewer.html` }}
              onMessage={onMessage}
              onError={() => {
                pageLoaded.current = false;
                if (want3d.current) fail();
              }}
              originWhitelist={['*']}
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              style={{ flex: 1, backgroundColor: 'transparent' }}
              accessibilityElementsHidden={mode !== '3d'}
              importantForAccessibility={mode === '3d' ? 'auto' : 'no-hide-descendants'}
              accessibilityLabel={`${name}, interactive 3D model. Drag to rotate.`}
            />
          </View>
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
      <Pressable
        onPress={in3d ? back : open3d}
        accessibilityRole="button"
        style={({ pressed }) => [styles.rotate, { backgroundColor: c.surface2 }, pressed && { opacity: 0.6 }]}>
        <SymbolView name={in3d ? 'play.rectangle' : 'rotate.3d'} size={18} tintColor={c.text} />
        <Text style={[type.button, { fontSize: 14, color: c.text }]}>{in3d ? 'Back to video' : 'Rotate in 3D'}</Text>
      </Pressable>
      {failed ? (
        <Text style={{ color: c.text2, fontSize: 14 }}>The 3D view isn't available right now.</Text>
      ) : null}
    </>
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

  // A different body (Settings changed): load its clip into the same player (a remount released the
  // player before the focus cleanup could pause it, which threw), and keep playing if it was.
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
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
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
  rotate: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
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
