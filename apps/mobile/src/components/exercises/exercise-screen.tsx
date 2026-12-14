import {
  availablePlates,
  barWeight,
  barWeightFor,
  BODY_CROP,
  bodyHighlights,
  canonMuscleList,
  cardioRecords,
  cardioSessionSeconds,
  EXERCISE_CHART_DEFAULT_PRESET,
  exerciseRecords,
  exerciseTabFromParam,
  formatCardioTime,
  formatDateLabel,
  formatDistance,
  formatEquipmentLabel,
  isCardio,
  isCustomExercise,
  isRepBased,
  metricValue,
  muscleLabel,
  parseSteps,
  rangeFor,
  roundForDisplay,
  showsExerciseChart,
  subMuscleLabel,
  subMuscleList,
  tidyWeight,
  usesBar,
  type CardioRecords,
  type ExerciseChartPreset,
  type ExerciseRecords,
  type ExerciseSession,
  type ExerciseTab,
  type ProgressMetric,
  type WeightUnit,
} from '@liftcamp/shared';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Sheet, type SheetRef } from '@/components/BottomSheet';
import { PlateSheet, type PlateTarget } from '@/components/plate-sheet';
import { useAuth } from '@/components/auth-provider';
import { CustomExerciseSheet } from '@/components/exercises/custom-exercise-sheet';
import { useNavHref } from '@/components/tab-layout';
import { BodyDiagram } from '@/components/body-diagram';
import { EquipmentIcon } from '@/components/equipment-icon';
import { ExerciseDemo, hasExerciseDemo } from '@/components/exercise-demo';
import { ExerciseHero, ExerciseThumb } from '@/components/exercise-media';
import { ExerciseSteps } from '@/components/exercise-steps';
import { ChartRangeControl, ExerciseProgressCard } from '@/components/exercises/exercise-progress-card';
import { Paragraphs } from '@/components/exercises/paragraphs';
import { ProgressChart, type ChartKind, type ChartPoint } from '@/components/exercises/progress-chart';
import { Segmented } from '@/components/exercises/segmented';
import { StrengthLevelSection } from '@/components/exercises/strength-level-section';
import { SetTable, SetTableSkeleton } from '@/components/history/set-table';
import { Reveal, Skeleton, SkeletonText } from '@/components/skeleton';
import { Text } from '@/components/text';
import { useWeightUnit } from '@/components/unit-provider';
import { getExerciseProgress, getExerciseSessions, type SessionDetail } from '@/data/exercise-progress';
import { getBeginnerNotes, type BeginnerNotes } from '@/data/exercises';
import { getPrSetIds } from '@/data/history';
import { exercisesByIds } from '@/data/home';
import { scanCache } from '@/data/scan-cache';
import { getProPrefs, type ProPrefs } from '@/data/pro-inputs';
import { getBodyweight, getExercise, type ExerciseInfo } from '@/data/workouts';
import { handOffExerciseChart } from '@/lib/exercise-chart-handoff';
import { usePro, useProUpsell } from '@/lib/pro';
import { markScreen } from '@/lib/launch-timing';
import { openProgressiveOverloadGuide } from '@/lib/open-guide';
import { SCROLL_END_PADDING, scrollInsetProps } from '@/lib/scroll-insets';
import { useTheme } from '@/theme/theme-provider';
import { cardSurface, listSurface, radius, spacing, type } from '@/theme/tokens';


const SEGMENTS: { key: ExerciseTab; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'history', label: 'History' },
  { key: 'howto', label: 'How to' },
];

/** A custom exercise has no steps, notes or standards, so no How to segment. */
const CUSTOM_SEGMENTS = SEGMENTS.filter((s) => s.key !== 'howto');

const LOAD_METRICS: { key: ProgressMetric; label: string }[] = [
  { key: 'estimatedMax', label: 'Estimated max' },
  { key: 'heaviest', label: 'Heaviest weight' },
  { key: 'volume', label: 'Session volume' },
];
const REP_METRICS: { key: ProgressMetric; label: string }[] = [
  { key: 'mostReps', label: 'Most reps' },
  { key: 'totalReps', label: 'Total reps' },
];

const EMPTY_COPY = 'Log this exercise to see your progress here.';
const SESSION_PAGE = 20;
/** The two body figures side by side. */
const BODIES_WIDTH = 260;

/**
 * The first date inside a preset, as YYYY-MM-DD, or null for all time.
 * The same dates the Trends presets and the History card cover (rangeFor).
 */
function rangeStart(preset: ExerciseChartPreset): string | null {
  return preset === 'All' ? null : rangeFor(preset, new Date()).start;
}

type Loaded = {
  exercise: ExerciseInfo;
  bodyweight: number | null;
  /** Null when the scan was abandoned past its cap. */
  sessions: ExerciseSession[] | null;
  repBased: boolean;
  records: ExerciseRecords | null;
  /**
   * Cardio only: total time per session, for the chart, and the longest
   * time and distance. Null for a strength exercise, or when the scan was
   * abandoned.
   */
  cardio: { minutes: ChartPoint[]; records: CardioRecords } | null;
  prSetIds: Set<string> | null;
  notes: BeginnerNotes | null;
  substitutes: ExerciseInfo[];
};

/**
 * One exercise: what it is and how the user is doing at it. Three
 * segments under a native header. Summary is the hero, the diagrams, the
 * progress chart and the records; History is the estimated max chart card
 * (which opens the fullscreen chart) over every finished session with its
 * sets; How to is the beginner notes and the steps. The screen is one
 * FlatList so the History segment can page without a list inside a scroll
 * view: the header holds the segmented control and, for Summary and How
 * to, the whole body.
 *
 * Opens on Summary, or on the segment in the `tab` param: a finished
 * workout's exercise cards open History.
 *
 * Hosted by every tab's stack (Home, Workout and Profile), so its links go
 * through `useNavHref` and stay in that stack.
 *
 * `overWorkout`: opened over a running workout (workout-exercise/[id]). The
 * tab stacks sit under that modal, so a link there would leave the workout.
 * The workout, record and swap links are off, and so is Edit, which can
 * delete the exercise on the card underneath.
 */
export function ExerciseScreen({ overWorkout = false }: { overWorkout?: boolean }) {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { session } = useAuth();
  const router = useRouter();
  const navHref = useNavHref();
  const { scheme, colors: c } = useTheme();
  const { label: unit, unit: weightUnit, loading: unitLoading } = useWeightUnit();
  const { width } = useWindowDimensions();
  const userId = session?.user.id;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [segment, setSegment] = useState<ExerciseTab>(() => exerciseTabFromParam(tab));
  const [metric, setMetric] = useState<ProgressMetric | null>(null);
  const [range, setRange] = useState<ExerciseChartPreset>(EXERCISE_CHART_DEFAULT_PRESET);
  const maxInfoRef = useRef<SheetRef>(null);
  // Pro, bar exercises only: the estimated max on the bar, from Records.
  const proOpen = usePro();
  const upsell = useProUpsell();
  const plateRef = useRef<SheetRef>(null);
  const [plateTarget, setPlateTarget] = useState<PlateTarget | null>(null);
  const [plateChoice, setPlateChoice] = useState<ProPrefs | null>(null);
  const onBar = !!loaded?.exercise && usesBar(loaded.exercise);
  useEffect(() => {
    if (!userId || !proOpen || !onBar) return;
    void getProPrefs(userId).then(setPlateChoice);
  }, [userId, proOpen, onBar]);
  // Edit, for the user's own custom exercise: the same sheet that made it.
  const editRef = useRef<SheetRef>(null);

  // History paging, by finished_at cursor, the same 20-at-a-time as the tab.
  const [history, setHistory] = useState<SessionDetail[] | null>(null);
  // Where the next page starts: the last row read, which may be a session
  // the list left out for having no completed sets.
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    markScreen('exercise', 'open');
  }, []);

  // The scan cache's generation as of the last focus. Every workout write
  // bumps it, so coming back from a workout deleted (or finished) after
  // this screen loaded reads again, as History does.
  const [scanGeneration, setScanGeneration] = useState(scanCache.generation);
  useFocusEffect(useCallback(() => setScanGeneration(scanCache.generation), []));

  useEffect(() => {
    if (!userId || !id || unitLoading) return;
    let cancelled = false;
    (async () => {
      // Every read starts at once. The progress and the PR marks need the
      // exercise and bodyweight only to score what they fetched, so they
      // take them pending; the bodyweight and the PR scan usually come from
      // the session cache.
      const exerciseRead = getExercise(id);
      const bodyweightRead = getBodyweight(userId);
      const [exercise, bodyweight, progress, prSetIds, notes] = await Promise.all([
        exerciseRead,
        bodyweightRead,
        getExerciseProgress(userId, id, exerciseRead.then((e) => e ?? {}), bodyweightRead, weightUnit),
        getPrSetIds(userId, bodyweightRead, weightUnit),
        getBeginnerNotes(id),
      ]);
      if (cancelled) return;
      if (!exercise) {
        router.back();
        return;
      }
      const substitutes = notes && notes.substitute_exercise_ids.length > 0
        ? [...(await exercisesByIds(notes.substitute_exercise_ids)).values()]
        : [];
      if (cancelled) return;
      const allSets = progress ? progress.details.flatMap((d) => d.sets) : [];
      const repBased = isRepBased(exercise, bodyweight, allSets);
      // A custom exercise has no How to segment to open on.
      if (isCustomExercise(exercise)) setSegment((s) => (s === 'howto' ? 'summary' : s));
      setLoaded({
        exercise,
        bodyweight,
        sessions: progress?.sessions ?? null,
        repBased,
        records: progress ? exerciseRecords(progress.sessions) : null,
        cardio:
          progress && isCardio(exercise)
            ? {
                // Minutes, so the bar axis ticks land on round minutes.
                minutes: progress.details
                  .map((d) => ({ date: d.workoutDate, workoutId: d.workoutId, value: cardioSessionSeconds(d.sets) / 60 }))
                  .filter((p) => p.value > 0),
                records: cardioRecords(progress.details),
              }
            : null,
        prSetIds,
        notes,
        substitutes,
      });
      markScreen('exercise', 'content');
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, id, router, weightUnit, unitLoading, scanGeneration]);

  // A unit switch or a workout write invalidates the history pages already
  // loaded; the first page reloads the next time the segment shows.
  useEffect(() => {
    setHistory(null);
    setHasMore(false);
    setCursor(null);
  }, [weightUnit, scanGeneration]);

  // The first history page loads when the segment is first opened.
  useEffect(() => {
    if (segment !== 'history' || history != null || !userId || !id || unitLoading || inFlight.current) return;
    inFlight.current = true;
    getExerciseSessions(userId, id, weightUnit, { limit: SESSION_PAGE }).then((page) => {
      setHistory(page.sessions);
      setHasMore(page.hasMore);
      setCursor(page.cursor);
      inFlight.current = false;
    });
  }, [segment, history, userId, id, weightUnit, unitLoading]);

  async function loadMore() {
    if (!userId || !id || !history || !hasMore || inFlight.current) return;
    inFlight.current = true;
    const page = await getExerciseSessions(userId, id, weightUnit, {
      limit: SESSION_PAGE,
      before: cursor,
    });
    const seen = new Set(history.map((h) => h.workoutId));
    setHistory([...history, ...page.sessions.filter((s) => !seen.has(s.workoutId))]);
    setHasMore(page.hasMore);
    setCursor(page.cursor);
    inFlight.current = false;
  }

  const metrics = loaded?.repBased ? REP_METRICS : LOAD_METRICS;
  const activeMetric: ProgressMetric = metric && metrics.some((m) => m.key === metric) ? metric : metrics[0].key;
  const loadMetric = activeMetric === 'estimatedMax' || activeMetric === 'heaviest' || activeMetric === 'volume';
  // Estimated max and heaviest weight print to 0.1 at most, on the chart,
  // its axis and the records; volume and reps print whole.
  const formatLoad = (v: number) => `${roundForDisplay(v, weightUnit).toLocaleString()} ${unit}`;
  const formatValue = (v: number) =>
    activeMetric === 'volume'
      ? `${Math.round(v).toLocaleString()} ${unit}`
      : loadMetric
        ? formatLoad(v)
        : String(Math.round(v));

  // Same rule as the web's ProgressView: session volume and total reps are
  // quantities piled up per session, so they read as bars from zero.
  // Estimated max, heaviest weight and most reps stay lines on a fitted axis,
  // where a 5 lb or one-rep gain is visible.
  const chartKind: ChartKind = activeMetric === 'volume' || activeMetric === 'totalReps' ? 'bar' : 'line';

  const points = useMemo<ChartPoint[]>(() => {
    if (!loaded?.sessions) return [];
    const start = rangeStart(range);
    if (loaded.cardio) {
      return loaded.cardio.minutes
        .filter((p) => !start || p.date >= start)
        .sort((a, b) => a.date.localeCompare(b.date));
    }
    return loaded.sessions
      .filter((s) => !start || s.workoutDate >= start)
      .map((s) => ({ date: s.workoutDate, workoutId: s.workoutId, value: metricValue(s.summary, activeMetric) }))
      .filter((p): p is ChartPoint => p.value != null)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [loaded, range, activeMetric]);

  /** The History card's tap: the fullscreen chart, on the card's range, drawn from what this screen read. */
  function openChart(preset: ExerciseChartPreset) {
    if (!loaded?.sessions || !id) return;
    handOffExerciseChart({ exerciseId: id, unit: weightUnit, name: loaded.exercise.name, sessions: loaded.sessions });
    router.push({ pathname: '/exercise-chart/[id]', params: { id, range: preset } });
  }

  function openWorkout(workoutId: string) {
    router.push(navHref({ kind: 'workout', id: workoutId, inStack: true }));
  }
  /** A record row's tap: that record's workout, when there is one to open. */
  const workoutLink = (workoutId: string | undefined) =>
    workoutId && !overWorkout ? () => openWorkout(workoutId) : undefined;

  const heroSize = Math.min(width - spacing.screen * 2, 360);

  // Same outer tree as the loaded return below, so the Reveal persists
  // across the two and crossfades the skeleton into the screen.
  if (!loaded) {
    return (
      <View style={[styles.fill, { backgroundColor: c.bg }]}>
        <Stack.Screen options={{ title: '' }} />
        <Reveal
          ready={false}
          skeleton={segment === 'history' ? <HistorySkeleton /> : <ExerciseSkeleton heroSize={heroSize} />}
          style={styles.fill}>
          {null}
        </Reveal>
      </View>
    );
  }

  const { exercise, records, repBased, notes } = loaded;
  // Cardio has no estimated max, strength level or weight chart: its chart
  // is time per session and its records the longest time and distance.
  const cardio = isCardio(exercise);
  // The user's own exercise: editable, and with no strength standards.
  const custom = isCustomExercise(exercise);
  const muscles = [
    ...(exercise.primary_muscle ? [muscleLabel(exercise.primary_muscle)] : []),
    ...subMuscleList(exercise.sub_muscles).map(subMuscleLabel),
    ...canonMuscleList(exercise.secondary_muscles).map(muscleLabel),
  ].filter((m, i, all) => m && all.indexOf(m) === i);
  const highlights = bodyHighlights(exercise.primary_muscle, exercise.secondary_muscles);
  const steps = parseSteps(exercise.description);
  const best = records?.estimatedMax;

  const summary = (
    <View style={styles.section}>
      {/* No media (a custom exercise, or a catalog row still waiting on its
          GIF): a screen-wide letter tile says nothing, so the name leads. */}
      {/* A rendered 3D demo replaces the GIF hero, at the full content width. */}
      {hasExerciseDemo(exercise.slug) && exercise.slug ? (
        <ExerciseDemo slug={exercise.slug} name={exercise.name} width={width - spacing.screen * 2} />
      ) : !exercise.gif_url && !exercise.gif_url_sm && !exercise.image_url ? null : (
        <View style={styles.heroWrap}>
          <ExerciseHero exercise={exercise} size={heroSize} />
        </View>
      )}
      <Text style={[type.screenTitle, { color: c.text }]}>{exercise.name}</Text>
      <View style={styles.bodies}>
        <View style={styles.figure}>
          <BodyDiagram type="anterior" highlights={highlights} />
        </View>
        <View style={styles.figure}>
          <BodyDiagram type="posterior" highlights={highlights} />
        </View>
      </View>
      {muscles.length > 0 ? (
        <View style={styles.row}>
          <Text style={[type.label, { color: c.text3 }]}>Muscles</Text>
          <Text style={[type.meta, { color: c.text, fontSize: 15 }]}>{muscles.join(', ')}</Text>
        </View>
      ) : null}
      {exercise.equipment ? (
        <View style={styles.row}>
          <Text style={[type.label, { color: c.text3 }]}>Equipment</Text>
          <View style={styles.equipment}>
            <EquipmentIcon equipment={exercise.equipment} size={18} color={c.text2} />
            <Text style={[type.meta, { color: c.text, fontSize: 15 }]}>{formatEquipmentLabel(exercise.equipment)}</Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.card, cardSurface(scheme, c)]}>
        <Text style={[type.label, { color: c.text3 }]}>{cardio ? 'Time per session' : 'Progress'}</Text>
        {cardio ? null : (
          <View style={styles.chipRow}>
            {metrics.map((m) => (
              <SmallChip key={m.key} label={m.label} selected={m.key === activeMetric} onPress={() => setMetric(m.key)} />
            ))}
          </View>
        )}
        {points.length > 0 ? (
          cardio ? (
            <ProgressChart
              points={points}
              format={(minutes) => formatCardioTime(minutes * 60)}
              axisFormat={(minutes) => `${Math.round(minutes)} min`}
              kind="bar"
            />
          ) : (
            <ProgressChart points={points} format={formatValue} kind={chartKind} />
          )
        ) : (
          <Text style={[type.meta, styles.empty, { color: c.text2 }]}>
            {loaded.sessions && loaded.sessions.length > 0 ? 'Nothing in this range yet.' : EMPTY_COPY}
          </Text>
        )}
        <ChartRangeControl preset={range} onChange={setRange} />
      </View>

      <View style={[styles.card, cardSurface(scheme, c)]}>
        <Text style={[type.label, { color: c.text3 }]}>Records</Text>
        {cardio ? (
          <CardioRecordRows records={loaded.cardio?.records ?? null} unit={weightUnit} onOpen={overWorkout ? undefined : openWorkout} />
        ) : !records || (!records.estimatedMax && !records.mostRepsSet) ? (
          <Text style={[type.meta, { color: c.text2 }]}>{EMPTY_COPY}</Text>
        ) : repBased ? (
          <>
            <RecordRow label="Most reps in a set" value={records.mostRepsSet ? String(records.mostRepsSet.value) : null} onPress={workoutLink(records.mostRepsSet?.workoutId)} />
            <RecordRow label="Most reps in a session" value={records.mostRepsSession ? String(records.mostRepsSession.value) : null} onPress={workoutLink(records.mostRepsSession?.workoutId)} />
          </>
        ) : (
          <>
            <RecordRow
              label="Estimated max"
              value={best ? formatLoad(best.value) : null}
              onPress={workoutLink(best?.workoutId)}
              onInfo={() => maxInfoRef.current?.present()}
              onPlates={
                !best || !onBar
                  ? undefined
                  : proOpen
                    ? () => {
                        const bar = barWeightFor(exercise, weightUnit, barWeight(weightUnit, plateChoice));
                        if (bar == null) return;
                        setPlateTarget({ weight: best.value, bar, plates: availablePlates(weightUnit, plateChoice) });
                        plateRef.current?.present();
                      }
                    : upsell.available
                      ? () => upsell.open('plate_calculator')
                      : undefined
              }
            />
            <RecordRow
              label="Best set"
              value={best ? `${tidyWeight(best.bestSet.load, weightUnit)} × ${best.bestSet.reps}` : null}
              onPress={workoutLink(best?.workoutId)}
            />
            <RecordRow
              label="Heaviest weight"
              value={records.heaviest ? `${tidyWeight(records.heaviest.value, weightUnit)} ${unit}` : null}
              onPress={workoutLink(records.heaviest?.workoutId)}
            />
            <RecordRow
              label="Most volume in a session"
              value={records.mostVolume ? `${Math.round(records.mostVolume.value).toLocaleString()} ${unit}` : null}
              onPress={workoutLink(records.mostVolume?.workoutId)}
            />
          </>
        )}
      </View>
      {/* The same estimated max Records shows, so the two never disagree. */}
      {cardio || custom ? null : <StrengthLevelSection exerciseId={exercise.id} estimatedMax={best?.value ?? null} />}
    </View>
  );

  const howTo = (
    <View style={styles.section}>
      {notes ? (
        <>
          <NoteSection title="Starting weight" body={notes.starting_weight_md} />
          <NoteSection title="Form breakdown" body={notes.form_breakdown_md} />
          <NoteSection title={notes.substitution_heading?.trim() || 'Swap it out'} body={notes.substitution_md}>
            {loaded.substitutes.map((sub) => (
              <Pressable
                key={sub.id}
                onPress={overWorkout ? undefined : () => router.push(navHref({ kind: 'exercise', id: sub.id }))}
                disabled={overWorkout}
                accessibilityRole={overWorkout ? undefined : 'button'}
                style={({ pressed }) => [styles.subRow, listSurface(scheme, c), pressed && styles.pressed]}>
                <ExerciseThumb exercise={sub} size={40} />
                <Text style={[type.exerciseName, styles.subName, { color: c.text }]} numberOfLines={2}>
                  {sub.name}
                </Text>
                {overWorkout ? null : <Text style={[styles.chevron, { color: c.text3 }]}>›</Text>}
              </Pressable>
            ))}
          </NoteSection>
        </>
      ) : null}
      {steps.length > 0 ? (
        <View style={styles.row}>
          <Text style={[type.label, { color: c.text3 }]}>How to do it</Text>
          <ExerciseSteps steps={steps} />
        </View>
      ) : null}
      {/* For everyone, Pro or not: the site's guide to adding weight. Not for
          cardio, which has no weight to add. */}
      {cardio ? null : (
        <Pressable
          onPress={openProgressiveOverloadGuide}
          accessibilityRole="link"
          style={({ pressed }) => [styles.subRow, listSurface(scheme, c), pressed && styles.pressed]}>
          <Text style={[type.exerciseName, styles.subName, { color: c.text }]}>How to add weight over time</Text>
          <Text style={[styles.chevron, { color: c.text3 }]}>›</Text>
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: c.bg }]}>
      <Stack.Screen
        options={{
          title: exercise.name,
          headerRight: custom && !overWorkout
            ? () => (
                <Pressable
                  onPress={() => editRef.current?.present()}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${exercise.name}`}
                  style={({ pressed }) => pressed && styles.pressed}>
                  <Text style={[type.button, { color: c.accentText }]}>Edit</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <Reveal ready skeleton={null} style={styles.fill}>
        <FlatList
          data={segment === 'history' ? (history ?? []) : []}
          keyExtractor={(s) => s.workoutId}
          renderItem={({ item }) => (
            <View style={[styles.card, styles.sessionCard, cardSurface(scheme, c)]}>
              <View style={styles.sessionHead}>
                <View style={styles.sessionText}>
                  <Text style={[type.exerciseName, { color: c.text }]} numberOfLines={1}>
                    {item.workoutName?.trim() || 'Workout'}
                  </Text>
                  <Text style={[type.meta, { color: c.text2 }]}>{formatDateLabel(item.workoutDate, { weekday: 'short' })}</Text>
                </View>
                {overWorkout ? null : (
                  <Pressable
                    onPress={() => openWorkout(item.workoutId)}
                    accessibilityRole="button"
                    accessibilityLabel="Open workout"
                    hitSlop={10}
                    style={({ pressed }) => pressed && styles.pressed}>
                    <SymbolView
                      name={{ ios: 'chevron.right', android: 'chevron_right' }}
                      size={18}
                      tintColor={c.text3}
                      fallback={<Text style={[styles.chevron, { color: c.text3 }]}>›</Text>}
                    />
                  </Pressable>
                )}
              </View>
              <SetTable
                sets={item.sets.map((s) => ({ ...s, completed: true }))}
                weightType={exercise.weight_type}
                unit={unit}
                prSetIds={loaded.prSetIds}
                repsOnly={repBased}
                cardio={isCardio(exercise)}
              />
            </View>
          )}
          ListHeaderComponent={
            <View style={styles.header}>
              <Segmented segments={custom ? CUSTOM_SEGMENTS : SEGMENTS} value={segment} onChange={setSegment} />
              {segment === 'summary' ? summary : segment === 'howto' ? howTo : null}
              {/* The progress line over the sessions, for an exercise with a
                  weight and two dated sessions at least. Free for everyone. */}
              {segment === 'history' && loaded.sessions && showsExerciseChart(exercise, repBased, loaded.sessions) ? (
                <ExerciseProgressCard sessions={loaded.sessions} onOpen={openChart} />
              ) : null}
              {segment === 'history' && history && history.length === 0 && !hasMore ? (
                <Text style={[type.meta, styles.empty, { color: c.text2 }]}>{EMPTY_COPY}</Text>
              ) : null}
            </View>
          }
          ListFooterComponent={
            segment === 'history' && (history == null || hasMore) ? <ActivityIndicator style={styles.footer} /> : <View style={styles.footer} />
          }
          ItemSeparatorComponent={Separator}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.5}
          {...scrollInsetProps}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      </Reveal>

      {custom ? (
        <CustomExerciseSheet
          ref={editRef}
          editing={exercise}
          hasSets={(loaded.sessions?.length ?? 0) > 0}
          onSaved={(next) => setLoaded((l) => (l ? { ...l, exercise: next } : l))}
          onDeleted={() => router.back()}
        />
      ) : null}

      <Sheet ref={maxInfoRef}>
        <Text style={[type.exerciseName, styles.sheetCentered, { color: c.text }]}>Estimated max</Text>
        <Text style={[type.meta, styles.sheetBody, styles.sheetCentered, { color: c.text }]}>
          The most you could likely lift for one rep, worked out from your best set. It uses your
          weight and reps together, so a set of 10 can beat a heavier set of 3.
        </Text>
        <Text style={[type.meta, styles.sheetBody, styles.sheetCentered, { color: c.text }]}>
          Based on sets of 12 reps or fewer. Past that, the estimate isn't reliable enough to call a max.
        </Text>
        {best ? (
          <Text style={[type.restTime, styles.sheetBest, styles.sheetCentered, { color: c.text2 }]}>
            {tidyWeight(best.bestSet.load, weightUnit)} {unit} × {best.bestSet.reps} → {formatLoad(best.value)}
          </Text>
        ) : null}
      </Sheet>
      <PlateSheet ref={plateRef} target={plateTarget} unit={weightUnit} unitLabel={unit} />
    </View>
  );
}

/**
 * The Summary segment's shape before the exercise loads: the segmented
 * control, the hero, the name, both body figures, the Progress card with
 * its chart, and the Records card.
 */
function ExerciseSkeleton({ heroSize }: { heroSize: number }) {
  const { scheme, colors: c } = useTheme();
  return (
    <ScrollView
      scrollEnabled={false}
      {...scrollInsetProps}
      contentContainerStyle={styles.list}>
      <View style={styles.header}>
        <Skeleton height={SEGMENTED_HEIGHT} />
        <View style={styles.section}>
          <View style={styles.heroWrap}>
            <Skeleton width={heroSize} height={heroSize} radius={radius.input} />
          </View>
          <SkeletonText variant={type.screenTitle} width="62%" />
          <View style={styles.bodies}>
            <Skeleton width={FIGURE_WIDTH} height={FIGURE_HEIGHT} radius={radius.card} />
            <Skeleton width={FIGURE_WIDTH} height={FIGURE_HEIGHT} radius={radius.card} />
          </View>
          <View style={styles.row}>
            <SkeletonText variant={type.label} width={64} />
            <SkeletonText variant={MUSCLE_LINE} width="48%" />
          </View>
          <View style={[styles.card, cardSurface(scheme, c)]}>
            <SkeletonText variant={type.label} width={70} />
            <View style={styles.chipRow}>
              {[108, 124, 118].map((w) => (
                <Skeleton key={w} width={w} height={CHIP_HEIGHT} radius={radius.pill} />
              ))}
            </View>
            <Skeleton height={CHART_HEIGHT} />
            <Skeleton height={RANGE_CONTROL_HEIGHT} radius={radius.pill} />
          </View>
          <View style={[styles.card, cardSurface(scheme, c)]}>
            <SkeletonText variant={type.label} width={64} />
            {(['42%', '30%', '48%', '58%'] as const).map((w, i) => (
              <View key={i} style={styles.record}>
                <SkeletonText variant={MUSCLE_LINE} width={w} />
                <SkeletonText variant={type.restTime} width={60} />
              </View>
            ))}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

/** The History segment's shape before the exercise loads: the control and two session cards. */
function HistorySkeleton() {
  const { scheme, colors: c } = useTheme();
  return (
    <ScrollView
      scrollEnabled={false}
      {...scrollInsetProps}
      contentContainerStyle={styles.list}>
      <View style={styles.header}>
        <Skeleton height={SEGMENTED_HEIGHT} />
      </View>
      {[3, 4].map((rows, i) => (
        <View key={rows}>
          {i > 0 ? <Separator /> : null}
          <View style={[styles.card, styles.sessionCard, cardSurface(scheme, c)]}>
            <View style={styles.sessionHead}>
              <View style={styles.sessionText}>
                <SkeletonText variant={type.exerciseName} width="52%" />
                <SkeletonText variant={type.meta} width="30%" />
              </View>
            </View>
            <SetTableSkeleton rows={rows} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

/** The segmented control: 3pt track padding around a button-text segment. */
const SEGMENTED_HEIGHT = 40;
/** A SmallChip: 13pt button text with 6pt of padding above and below. */
const CHIP_HEIGHT = 29;
/** The range control's segmented track. */
const RANGE_CONTROL_HEIGHT = 40;
/** ProgressChart's fixed height. */
const CHART_HEIGHT = 190;
/** One body figure: half of the pair, less the gap, at the crop's aspect. */
const FIGURE_WIDTH = (BODIES_WIDTH - spacing.md) / 2;
const FIGURE_HEIGHT = Math.round((FIGURE_WIDTH * BODY_CROP.height) / BODY_CROP.width);
/** The muscles and record-label text, meta at 15pt. */
const MUSCLE_LINE = { fontSize: 15 };

function Separator() {
  return <View style={styles.separator} />;
}

function SmallChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const c = useTheme().colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.smallChip,
        selected ? { backgroundColor: c.accentSoft } : { backgroundColor: c.surface2 },
        pressed && styles.pressed,
      ]}>
      <Text style={[type.button, { fontSize: 13, color: selected ? c.accentText : c.text2 }]}>{label}</Text>
    </Pressable>
  );
}

/** A cardio exercise's records: the longest time and the longest distance in one set. */
function CardioRecordRows({
  records,
  unit,
  onOpen,
}: {
  records: CardioRecords | null;
  unit: WeightUnit;
  /** Left out where a record links nowhere. */
  onOpen?: (workoutId: string) => void;
}) {
  const c = useTheme().colors;
  if (!records || (!records.longestTime && !records.longestDistance)) {
    return <Text style={[type.meta, { color: c.text2 }]}>{EMPTY_COPY}</Text>;
  }
  const { longestTime, longestDistance } = records;
  return (
    <>
      <RecordRow
        label="Longest time"
        value={longestTime ? formatCardioTime(longestTime.value) : null}
        onPress={longestTime && onOpen ? () => onOpen(longestTime.workoutId) : undefined}
      />
      <RecordRow
        label="Longest distance"
        value={longestDistance ? formatDistance(longestDistance.value, unit) : null}
        onPress={longestDistance && onOpen ? () => onOpen(longestDistance.workoutId) : undefined}
      />
    </>
  );
}

/** A record: the label, and the value as a link to the workout it came from. */
function RecordRow({
  label,
  value,
  onPress,
  onInfo,
  onPlates,
}: {
  label: string;
  value: string | null;
  onPress?: () => void;
  onInfo?: () => void;
  /** Pro: a small plates glyph that opens the plate calculator for the value. */
  onPlates?: () => void;
}) {
  const c = useTheme().colors;
  return (
    <View style={styles.record}>
      <View style={styles.recordLabel}>
        <Text style={[type.meta, { color: c.text2, fontSize: 15 }]}>{label}</Text>
        {onInfo ? (
          <Pressable onPress={onInfo} hitSlop={10} accessibilityRole="button" accessibilityLabel="About estimated max">
            <SymbolView
              name={{ ios: 'info.circle', android: 'info' }}
              size={16}
              tintColor={c.text3}
              fallback={<Text style={[type.meta, { color: c.text3 }]}>ⓘ</Text>}
            />
          </Pressable>
        ) : null}
        {onPlates ? (
          <Pressable onPress={onPlates} hitSlop={10} accessibilityRole="button" accessibilityLabel="Plates for this weight">
            <SymbolView
              name={{ ios: 'circle.grid.2x1.fill', android: 'fitness_center' }}
              size={16}
              tintColor={c.accentText}
              fallback={<Text style={[type.meta, { color: c.accentText }]}>Plates</Text>}
            />
          </Pressable>
        ) : null}
      </View>
      {value && onPress ? (
        <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={({ pressed }) => pressed && styles.pressed}>
          <Text style={[type.restTime, { color: c.accentText }]}>{value}</Text>
        </Pressable>
      ) : (
        <Text style={[type.restTime, { color: c.text3 }]}>{value ?? 'Not yet'}</Text>
      )}
    </View>
  );
}

function NoteSection({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  const c = useTheme().colors;
  return (
    <View style={styles.row}>
      <Text style={[type.label, { color: c.text3 }]}>{title}</Text>
      <Paragraphs text={body} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingHorizontal: spacing.screen, paddingBottom: SCROLL_END_PADDING },
  header: { gap: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.md },
  section: { gap: spacing.md },
  heroWrap: { alignItems: 'center' },
  bodies: { flexDirection: 'row', gap: spacing.md, alignSelf: 'center', width: BODIES_WIDTH },
  figure: { flex: 1 },
  row: { gap: 4 },
  equipment: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  card: { borderRadius: radius.card, padding: spacing.card, gap: spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  smallChip: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radius.pill },
  empty: { textAlign: 'center', paddingVertical: spacing.lg },
  record: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  recordLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flex: 1 },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.bar,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  subName: { flex: 1 },
  chevron: { fontSize: 22, lineHeight: 24 },
  sessionCard: { gap: spacing.sm },
  sessionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sessionText: { flex: 1, gap: 2 },
  separator: { height: spacing.md },
  footer: { paddingVertical: spacing.lg },
  sheetBody: { fontSize: 15, lineHeight: 22, paddingTop: spacing.sm },
  sheetBest: { paddingTop: spacing.md },
  // The estimated max sheet shows information only, so it centres (apps/mobile/CLAUDE.md, Sheets).
  sheetCentered: { textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
