import {
  availablePlates,
  barWeight,
  CONTACT_EMAIL,
  CONTACT_MAILTO,
  deleteAccountConfirmation,
  formatPlate,
  NOT_DELETED_TITLE,
  planLabel,
  EQUIPMENT_ACCESS,
  EQUIPMENT_ACCESS_LABELS,
  formatBirthday,
  IMPORT_SOURCE_LABEL,
  IMPORT_SOURCES,
  scheduleSummary,
  tidyWeight,
  TRAINING_LEVEL_LABELS,
  TRAINING_LEVELS,
  TRAINING_TIME_LABELS,
  TRAINING_TIMES,
  DEFAULT_TRAINING_TIME,
  weeklyTargetForDays,
  type EquipmentAccess,
  type ImportSource,
  type TrainingLevel,
  type TrainingTime,
  type WeightUnit,
} from '@liftcamp/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Sheet, type SheetRef } from '@/components/BottomSheet';
import { useAuth } from '@/components/auth-provider';
import { Avatar, avatarUrl } from '@/components/avatar';
import { BirthdaySheet, BodyweightSheet } from '@/components/body-sheets';
import { ChoiceSheet } from '@/components/choice-sheet';
import { useOnboarding } from '@/components/onboarding-provider';
import { openCommunityRules } from '@/components/social/community-rules-sheet';
import { ListAction, ListGroup, ListRow, ListStepper, ListSwitch, Section, settingsStyles } from '@/components/settings-ui';
import { SkeletonText } from '@/components/skeleton';
import { Text } from '@/components/text';
import { TrainingDaysSheet } from '@/components/training-days';
import { useWeightUnit } from '@/components/unit-provider';
import { UsernameSheet } from '@/components/username-sheet';
import {
  ensureUsername,
  getBodyProfile,
  getTrainingPrefs,
  getTrainingSchedule,
  getWeeklyTarget,
  setBirthday,
  setBodyweight,
  setSex,
  setTrainingPrefs,
  setTrainingSchedule,
  setWeeklyTarget,
  SEX_LABELS,
  SEXES,
  WEEKLY_TARGET_OPTIONS,
  type BodyProfile,
  type Sex,
  type TrainingPrefs,
  type TrainingSchedule,
} from '@/data/home';
import { getImportedCount, removeImported } from '@/data/import';
import { chooseOption } from '@/lib/action-sheet';
import {
  DEMO_MODEL_LABELS,
  getDemoModelChoice,
  rememberSexForDemoModel,
  setDemoModelChoice,
  type DemoModelChoice,
} from '@/lib/demo-model';
import {
  clearDeviceAfterDeletion,
  deleteAccount,
  hasAppleIdentity,
  type DeleteOutcome,
} from '@/lib/delete-account';
import { startFreshAsNewUser } from '@/lib/dev-reset';
import { PlatesSettingsSheet } from '@/components/plates-settings-sheet';
import {
  getProPrefs,
  getRepTrigger,
  setPlatePrefs,
  setRepTrigger,
  setWarmupsEnabled,
  type ProPrefs,
} from '@/data/pro-inputs';
import { EVENTS, track } from '@/lib/analytics';
import { reschedulePlannedNudges } from '@/lib/nudges';
import { syncServerPro, useDevProgression, usePro, useProPlan, useProUpsell } from '@/lib/pro';
import { purchasesAvailable, restorePurchases, showManageSubscriptions } from '@/lib/purchases';
import { proInputs, rememberRepTrigger, setProInputs } from '@/lib/pro-inputs';
import { SCROLL_END_PADDING, scrollInsetProps } from '@/lib/scroll-insets';
import { useSocialOn } from '@/lib/social-access';
import { clearAvatar } from '@/lib/avatars';
import { avatarHidden, setAvatarHidden } from '@/data/social';
import { usePendingMerge } from '@/lib/use-pending-merge';
import { useSyncStatus } from '@/lib/use-sync-status';
import { useTheme, THEME_SETTINGS, type ThemeSetting } from '@/theme/theme-provider';
import { radius, spacing, type } from '@/theme/tokens';

/**
 * Settings, pushed from the gear on Profile. One row per field, the label
 * on the left and the current value on the right in the accent; tapping
 * the row opens its picker. Every field saves as soon as it is picked.
 */

const PROVIDER_LABELS: Record<string, string> = { apple: 'Apple', google: 'Google' };

const UNITS: { label: string; value: WeightUnit }[] = [
  { label: 'lbs', value: 'lb' },
  { label: 'kg', value: 'kg' },
];

/** Long enough for Apple's sign-in sheet to finish closing before an alert. */
const ALERT_AFTER_SHEET_MS = 600;

const GUEST_FOOTER =
  "Guests can log one workout. Create a free account to keep training. Everything you've logged comes with you.";

const APPEARANCE_LABELS: Record<ThemeSetting, string> = { light: 'Light', dark: 'Dark', auto: 'Auto' };

const TARGET_OPTIONS = WEEKLY_TARGET_OPTIONS.map((n) => ({ label: String(n), value: n }));
const LEVEL_OPTIONS = TRAINING_LEVELS.map((l) => ({ label: TRAINING_LEVEL_LABELS[l], value: l }));
const EQUIPMENT_OPTIONS = EQUIPMENT_ACCESS.map((e) => ({ label: EQUIPMENT_ACCESS_LABELS[e], value: e }));
const TIME_OPTIONS = TRAINING_TIMES.map((t) => ({ label: TRAINING_TIME_LABELS[t], value: t }));

/**
 * Which third-party identity a signed-in user has, read from `identities`.
 * An anonymous user has no identity rows, so an account that started as a
 * guest and was linked lists only what it linked. The `anonymous` filter
 * below is a guard, not a case that occurs.
 */
function providerLabel(user: { identities?: { provider: string }[] } | undefined): string | null {
  const real = user?.identities?.map((i) => i.provider).filter((p) => p !== 'anonymous') ?? [];
  const labels = real.map((p) => PROVIDER_LABELS[p] ?? p[0].toUpperCase() + p.slice(1));
  return labels.length > 0 ? labels.join(' and ') : null;
}

/**
 * The "Signed in with" value: Apple or Google when the account has one,
 * else the email it signs in with by code.
 */
function signedInWith(user: { identities?: { provider: string }[]; email?: string } | undefined): string {
  const social = (user?.identities ?? [])
    .map((i) => i.provider)
    .filter((p) => p in PROVIDER_LABELS)
    .map((p) => PROVIDER_LABELS[p]);
  if (social.length > 0) return social.join(' and ');
  return user?.email ?? 'Email';
}

export default function SettingsScreen() {
  const { session, signOut } = useAuth();
  const sync = useSyncStatus();
  const { startOver } = useOnboarding();
  const { colors: c, setting, setSetting } = useTheme();
  const { unit, label: unitLabel, setUnit, loading: unitLoading } = useWeightUnit();
  const router = useRouter();
  const [devProgression, setDevProgression] = useDevProgression();
  const user = session?.user;
  const userId = user?.id;
  const anonymous = !!user?.is_anonymous;
  // Blocked is a social screen; it shows with the flag only.
  const socialOn = useSocialOn() === true;
  const merge = usePendingMerge(userId);
  // "Show my Google photo" (docs/profile-photos-spec.md): only for an
  // account whose sign-in carries a photo. Null until read.
  const hasGooglePhoto = !!avatarUrl(user?.user_metadata);
  const [photoShown, setPhotoShown] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userId || !socialOn || anonymous || !hasGooglePhoto) return;
    let cancelled = false;
    void avatarHidden(userId).then((r) => {
      if (!cancelled && r.ok) setPhotoShown(!r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, socialOn, anonymous, hasGooglePhoto]);
  const pickPhotoShown = useCallback(
    async (on: boolean) => {
      if (!userId) return;
      setPhotoShown(on);
      clearAvatar(userId);
      const result = await setAvatarHidden(userId, !on);
      if (!result.ok) {
        setPhotoShown(!on);
        Alert.alert('Could not save', result.message);
      }
    },
    [userId],
  );

  const [body, setBody] = useState<BodyProfile | null>(null);
  const birthdayRef = useRef<SheetRef>(null);
  const bodyweightRef = useRef<SheetRef>(null);
  // Minted here if the account has none yet, the same as the summary does.
  // Undefined until that read returns; null when there is none.
  const [username, setUsername] = useState<string | null | undefined>(undefined);
  const usernameRef = useRef<SheetRef>(null);
  // Training: the weekly target Home's week strip counts against, and the
  // two answers that pick Home's starter routines.
  const [target, setTarget] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<TrainingPrefs | null>(null);
  const targetRef = useRef<SheetRef>(null);
  const levelRef = useRef<SheetRef>(null);
  const equipmentRef = useRef<SheetRef>(null);
  // The training schedule: the days and window the planned-day reminders use.
  const [schedule, setSchedule] = useState<TrainingSchedule | null>(null);
  const daysRef = useRef<SheetRef>(null);
  const timeRef = useRef<SheetRef>(null);
  // Pro only: the Warm-up sets switch. Null until read.
  const proOpen = usePro();
  const proPlan = useProPlan();
  const upsell = useProUpsell();
  const proSheetRef = useRef<SheetRef>(null);
  const [restoring, setRestoring] = useState(false);
  const [warmups, setWarmups] = useState<boolean | null>(null);
  // Pro only: "Move up when I hit N+ reps". Undefined until read, null when off.
  const [repTrigger, setRepTriggerState] = useState<number | null | undefined>(undefined);
  // Pro only: Settings → Plates. Null until read.
  const [platePrefs, setPlatePrefsState] = useState<ProPrefs | null>(null);
  const platesRef = useRef<SheetRef>(null);
  useEffect(() => {
    if (!userId || !proOpen) return;
    getProPrefs(userId).then((p) => {
      setWarmups(p?.warmups_enabled ?? null);
      setPlatePrefsState(p);
    });
    getRepTrigger(userId).then(setRepTriggerState);
  }, [userId, proOpen, unit]);
  const pickRepTrigger = useCallback(
    (next: number | null) => {
      if (!userId) return;
      setRepTriggerState(next);
      void setRepTrigger(userId, next);
      rememberRepTrigger(userId, next);
      // An open workout picks it up on its next render.
      const current = proInputs(userId);
      if (current) setProInputs({ ...current, repTrigger: next });
    },
    [userId],
  );
  const pickPlates = useCallback(
    (next: { bar: number; plates: number[] }) => {
      if (!userId) return;
      setPlatePrefsState((p) => (p ? { ...p, bar_weight: next.bar, plate_inventory: next.plates } : p));
      void setPlatePrefs(userId, next.bar, next.plates);
      const current = proInputs(userId);
      if (current) setProInputs({ ...current, barWeight: next.bar, plates: next.plates });
    },
    [userId],
  );
  const pickWarmups = useCallback(
    (on: boolean) => {
      if (!userId) return;
      setWarmups(on);
      void setWarmupsEnabled(userId, on);
      // An open workout picks it up for cards it has not decided yet.
      const current = proInputs(userId);
      if (current) setProInputs({ ...current, warmups: on });
    },
    [userId],
  );
  useEffect(() => {
    if (!userId) return;
    getBodyProfile(userId).then((b) => {
      setBody(b);
      rememberSexForDemoModel(b.sex);
    });
    getWeeklyTarget(userId).then(setTarget);
    getTrainingPrefs(userId).then(setPrefs);
    getTrainingSchedule(userId).then(setSchedule);
    if (user) ensureUsername(user).then(setUsername);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const pickTarget = useCallback(
    (n: number) => {
      if (!userId) return;
      setTarget(n);
      void setWeeklyTarget(userId, n);
    },
    [userId],
  );

  /**
   * Saving days also sets the weekly target to their count (kept inside
   * 2 to 5), and reschedules the reminders. No days turns them off. A
   * first set of days takes the default window, evening.
   */
  const saveDays = useCallback(
    (days: number[]) => {
      if (!userId) return;
      const time = days.length > 0 ? (schedule?.time ?? DEFAULT_TRAINING_TIME) : null;
      setSchedule({ days, time });
      if (days.length > 0) setTarget(weeklyTargetForDays(days.length));
      void setTrainingSchedule(userId, { days, time }).then(() => reschedulePlannedNudges({ userId, days, time }));
    },
    [userId, schedule?.time],
  );

  const saveTime = useCallback(
    (time: TrainingTime) => {
      if (!userId) return;
      const days = schedule?.days ?? [];
      setSchedule({ days, time });
      void setTrainingSchedule(userId, { days, time }).then(() => reschedulePlannedNudges({ userId, days, time }));
    },
    [userId, schedule?.days],
  );

  // There is no way back to "not answered", since that state only means
  // the question was never asked.
  const pickPrefs = useCallback(
    (next: Partial<TrainingPrefs>) => {
      if (!userId) return;
      setPrefs((p) => ({ level: null, equipment: null, ...p, ...next }));
      void setTrainingPrefs(userId, next);
    },
    [userId],
  );

  const patchBody = useCallback((next: Partial<BodyProfile>) => {
    setBody((b) => (b ? { ...b, ...next } : b));
  }, []);

  function pickSex() {
    chooseOption(
      SEXES.map((s) => ({ label: SEX_LABELS[s], value: s })),
      (sex: Sex) => {
        if (!userId) return;
        patchBody({ sex });
        rememberSexForDemoModel(sex);
        void setSex(userId, sex);
      },
    );
  }

  // Which body the exercise demos show. Kept on this phone; "Match Sex" follows the Sex row.
  const [demoModel, setDemoModel] = useState<DemoModelChoice | null>(null);
  useEffect(() => {
    void getDemoModelChoice().then(setDemoModel);
  }, []);
  function pickDemoModel() {
    chooseOption(
      (['auto', 'male', 'female'] as const).map((m) => ({ label: DEMO_MODEL_LABELS[m], value: m })),
      (m: DemoModelChoice) => {
        setDemoModel(m);
        setDemoModelChoice(m);
      },
      'Body shown in exercise demos',
    );
  }

  const saveBirthday = useCallback(
    (iso: string) => {
      if (!userId) return;
      patchBody({ birthday: iso });
      void setBirthday(userId, iso);
    },
    [userId, patchBody],
  );

  const saveBodyweight = useCallback(
    (value: number | null) => {
      if (!userId) return;
      patchBody({ bodyweight: value });
      void setBodyweight(userId, value);
    },
    [userId, patchBody],
  );

  /**
   * Bodyweight is stored in the profile's unit, so it converts in the same
   * write. The row changes only once that write lands; every screen showing
   * a weight re-renders from the context when it does.
   */
  function pickUnit() {
    chooseOption(UNITS, async (next) => {
      if (next === unit || !body) return;
      const result = await setUnit(next, body.bodyweight);
      if (!result) {
        Alert.alert('Could not change units.', 'Try again.');
        return;
      }
      patchBody({ bodyweight: result.bodyweight, weightUnit: next });
    });
  }

  function pickAppearance() {
    chooseOption(
      THEME_SETTINGS.map((s) => ({ label: APPEARANCE_LABELS[s], value: s })),
      setSetting,
    );
  }

  /** Restore purchases. In Settings whether or not Pro is on sale, so a buyer can always find it. */
  async function runRestore() {
    if (restoring) return;
    setRestoring(true);
    void track(EVENTS.restoreTapped, { source: 'settings' });
    const outcome = await restorePurchases();
    setRestoring(false);
    if (!outcome.ok) {
      Alert.alert('Could not restore purchases', 'Could not reach the App Store. Try again.');
    } else if (outcome.isPro) {
      syncServerPro();
      proSheetRef.current?.dismiss();
      Alert.alert('Purchases restored', 'LiftCamp Pro is on for this account.');
    } else {
      Alert.alert('Nothing to restore', 'No LiftCamp Pro purchase was found for this Apple ID.');
    }
  }

  /** The confirm reads differently for an account that can come back and one that cannot. */
  function confirmStartFresh() {
    const startFresh = { text: 'Start fresh', style: 'destructive' as const, onPress: () => void startFreshAsNewUser() };
    const cancel = { text: 'Cancel', style: 'cancel' as const };
    if (anonymous) {
      Alert.alert(
        'Start fresh as a new user?',
        'This guest account has no email, so its workouts will not be reachable again unless you save an email to it first.',
        [cancel, { text: 'Save with email', onPress: () => router.push('/link-account') }, startFresh],
      );
      return;
    }
    const provider = providerLabel(user);
    const back = user?.email
      ? `sign back in any time with a code sent to ${user.email}`
      : `sign back in any time with ${provider ?? 'your account'}`;
    Alert.alert('Start fresh as a new user?', `Your account and its workouts are kept. You can ${back}.`, [cancel, startFresh]);
  }

  const [deleting, setDeleting] = useState(false);
  // Why the last delete did not go through, shown under the button until
  // the next attempt.
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * Confirm, then delete on the server, then clear the device. On success
   * the root holds on its spinner while the device is cleared and lands on
   * onboarding, and this screen unmounts with the rest of the signed-in
   * stack, so nothing here runs after `startOver`.
   */
  /**
   * Contact us: the mail app at hello@liftcamp.app, or the address to copy
   * when no mail app takes it. Plain Linking in try/catch, as the Workout
   * tab's request-a-routine row does, so no native module is needed.
   */
  async function contactUs() {
    try {
      await Linking.openURL(CONTACT_MAILTO);
      return;
    } catch {
      // No mail app took it; offer the address instead.
    }
    Alert.alert('Contact us', `Email us at ${CONTACT_EMAIL}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy', onPress: () => void Clipboard.setStringAsync(CONTACT_EMAIL) },
    ]);
  }

  function confirmDelete() {
    if (!user || deleting) return;
    const { title, message } = deleteAccountConfirmation({
      anonymous,
      apple: hasAppleIdentity(user),
      appStore: Platform.OS === 'ios',
    });
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => void runDelete() },
    ]);
  }

  /**
   * Every attempt ends in one of three ways: deleted (onboarding), closed
   * Apple's sheet (nothing to say), or "Your account was not deleted",
   * shown both under the button and as an alert. The footer is the one
   * that cannot be missed: iOS drops an alert presented while Apple's sheet
   * is still closing, so the alert also waits `ALERT_AFTER_SHEET_MS`.
   */
  async function runDelete() {
    if (!user) return;
    setDeleting(true);
    setDeleteError(null);
    let outcome: DeleteOutcome;
    try {
      outcome = await deleteAccount(user);
    } catch {
      outcome = { ok: false, cancelled: false, error: 'Something went wrong. Try again.' };
    }
    if (outcome.ok) {
      await startOver(clearDeviceAfterDeletion, 'deleted');
      return;
    }
    setDeleting(false);
    if (outcome.cancelled) return;
    const message = outcome.error;
    setDeleteError(message);
    setTimeout(() => Alert.alert(NOT_DELETED_TITLE, message), ALERT_AFTER_SHEET_MS);
  }

  // Workouts imported per source, for the Remove rows. Read on every
  // focus, so coming back from the import screen shows them. A source is
  // missing until read or when its read failed; a guest has none.
  const [imported, setImported] = useState<Partial<Record<ImportSource, number>>>({});
  const [removing, setRemoving] = useState<ImportSource | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!userId || anonymous) return;
      let cancelled = false;
      for (const source of IMPORT_SOURCES) {
        getImportedCount(userId, source).then((n) => {
          if (cancelled || n == null) return;
          setImported((prev) => ({ ...prev, [source]: n }));
        });
      }
      return () => {
        cancelled = true;
      };
    }, [userId, anonymous]),
  );

  /** A guest's history would be lost with the guest, so importing asks for an account first. */
  function openImport() {
    if (anonymous) {
      Alert.alert('Importing needs an account', 'Create a free account so your history is saved.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Create account', onPress: () => router.push('/link-account') },
      ]);
      return;
    }
    router.push('/import');
  }

  function confirmRemoveImported(source: ImportSource) {
    const n = imported[source];
    if (!userId || !n || removing) return;
    Alert.alert(
      `Remove ${n.toLocaleString('en-US')} imported ${n === 1 ? 'workout' : 'workouts'}?`,
      "Workouts you logged in LiftCamp stay. Medals you've earned stay.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(source);
            const ok = await removeImported(userId, source);
            setRemoving(null);
            if (!ok) {
              Alert.alert('Could not remove them.', 'Try again.');
              return;
            }
            setImported((prev) => ({ ...prev, [source]: 0 }));
          },
        },
      ],
    );
  }

  const bodyweight = body?.bodyweight ?? null;

  return (
    <View style={[styles.fill, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content} {...scrollInsetProps}>
        <View style={styles.identity}>
          <Avatar meta={user?.user_metadata} username={username ?? null} size={72} guest={anonymous} />
          {username === undefined ? (
            <SkeletonText variant={type.exerciseName} width={120} />
          ) : username ? (
            <Text style={[type.exerciseName, { color: c.text }]}>@{username}</Text>
          ) : null}
        </View>

        {proPlan ? (
          <ListGroup>
            <ListRow
              label="LiftCamp Pro"
              value={planLabel(proPlan)}
              onPress={purchasesAvailable ? () => proSheetRef.current?.present() : undefined}
            />
          </ListGroup>
        ) : upsell.available ? (
          <ListGroup>
            <ListAction label="LiftCamp Pro" color={c.accentText} onPress={() => upsell.open('settings')} chevron />
          </ListGroup>
        ) : null}

        <ListGroup
          title="Training"
          footer="Your days and time set your reminders. Experience and equipment choose the starter routines on Home.">
          <ListRow
            label="Training days"
            value={schedule ? (scheduleSummary(schedule.days) ?? 'Not set') : null}
            loading={schedule == null}
            onPress={() => daysRef.current?.present()}
          />
          {schedule?.days?.length ? (
            <ListRow
              label="Usual time"
              value={TRAINING_TIME_LABELS[schedule.time ?? DEFAULT_TRAINING_TIME]}
              onPress={() => timeRef.current?.present()}
            />
          ) : null}
          <ListRow
            label="Weekly target"
            value={target != null ? `${target} a week` : null}
            loading={target == null}
            onPress={() => targetRef.current?.present()}
          />
          <ListRow
            label="Experience"
            value={prefs?.level ? TRAINING_LEVEL_LABELS[prefs.level] : null}
            loading={prefs == null}
            onPress={() => levelRef.current?.present()}
          />
          <ListRow
            label="Equipment"
            value={prefs?.equipment ? EQUIPMENT_ACCESS_LABELS[prefs.equipment] : null}
            loading={prefs == null}
            onPress={() => equipmentRef.current?.present()}
          />
          {proOpen ? (
            <ListSwitch label="Warm-up sets" value={warmups} onChange={pickWarmups} />
          ) : upsell.available ? (
            <ListRow label="Warm-up sets" value="Pro" onPress={() => upsell.open('warmups')} />
          ) : null}
          {proOpen ? (
            <ListSwitch
              label={`Move up when I hit ${repTrigger ?? REP_TRIGGER_DEFAULT}+ reps`}
              value={repTrigger === undefined ? null : repTrigger != null}
              onChange={(on) => pickRepTrigger(on ? REP_TRIGGER_DEFAULT : null)}
              hint={repTrigger != null ? "Counts your first working set. Hit it and the weight goes up with fewer reps to aim for. Below it, you'll see the same weight again." : undefined}
            />
          ) : null}
          {proOpen && repTrigger != null ? (
            <ListStepper
              label="Reps to move up"
              value={repTrigger}
              min={REP_TRIGGER_MIN}
              max={REP_TRIGGER_MAX}
              onChange={pickRepTrigger}
            />
          ) : null}
          {!proOpen && upsell.available ? (
            <ListRow
              label={`Move up when I hit ${REP_TRIGGER_DEFAULT}+ reps`}
              value="Pro"
              onPress={() => upsell.open('rep_trigger')}
            />
          ) : null}
          {proOpen ? (
            <ListRow
              label="Plates"
              value={platePrefs ? `${formatPlate(barWeight(unit, platePrefs))} ${unitLabel} bar` : null}
              loading={platePrefs == null}
              onPress={() => platesRef.current?.present()}
            />
          ) : upsell.available ? (
            <ListRow label="Plates" value="Pro" onPress={() => upsell.open('plate_calculator')} />
          ) : null}
        </ListGroup>

        <ListGroup title="About you" footer="Private. Used for your strength level.">
          <ListRow
            label="Sex"
            value={body?.sex ? SEX_LABELS[body.sex] : null}
            loading={body == null}
            onPress={pickSex}
          />
          <ListRow
            label="Birthday"
            value={formatBirthday(body?.birthday)}
            loading={body == null}
            onPress={() => birthdayRef.current?.present()}
          />
          <ListRow
            label="Bodyweight"
            value={bodyweight != null ? `${tidyWeight(bodyweight, unit)} ${unitLabel}` : null}
            loading={body == null}
            onPress={() => bodyweightRef.current?.present()}
          />
        </ListGroup>

        <ListGroup title="Preferences">
          <ListRow label="Weight unit" value={unitLabel} loading={unitLoading} onPress={pickUnit} />
          <ListRow label="Appearance" value={APPEARANCE_LABELS[setting]} onPress={pickAppearance} />
          <ListRow
            label="Demo model"
            value={demoModel ? DEMO_MODEL_LABELS[demoModel] : null}
            loading={demoModel == null}
            onPress={pickDemoModel}
          />
        </ListGroup>

        <ListGroup title="Your data">
          <ListAction label="Import workouts" color={c.text} onPress={openImport} chevron />
          {IMPORT_SOURCES.map((source) => {
            const n = imported[source];
            if (!n) return null;
            const label = IMPORT_SOURCE_LABEL[source];
            const busy = removing === source;
            return (
              <View key={source} style={styles.importedRow}>
                <View style={styles.importedText}>
                  <Text style={[styles.importedLabel, { color: c.text }]}>{`Imported from ${label}`}</Text>
                  <Text style={[type.meta, styles.tabular, { color: c.text2 }]}>
                    {`${n.toLocaleString('en-US')} ${n === 1 ? 'workout' : 'workouts'}`}
                  </Text>
                </View>
                <Pressable
                  onPress={() => confirmRemoveImported(source)}
                  disabled={removing != null}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${n} workouts imported from ${label}`}
                  style={({ pressed }) => (pressed || busy) && settingsStyles.pressed}>
                  <Text style={[styles.importedAction, { color: c.danger }]}>Remove</Text>
                </Pressable>
              </View>
            );
          })}
        </ListGroup>

        <ListGroup title="Account" footer={anonymous ? GUEST_FOOTER : undefined}>
          <ListRow
            label="Username"
            value={username ? `@${username}` : null}
            loading={username === undefined}
            onPress={() => usernameRef.current?.present()}
          />
          {anonymous ? (
            <ListAction
              label="Create a free account"
              color={c.accentText}
              onPress={() => router.push('/link-account')}
              chevron
            />
          ) : (
            <ListRow label="Signed in with" value={signedInWith(user)} />
          )}
          {socialOn && !anonymous && hasGooglePhoto ? (
            <ListSwitch
              label="Show my Google photo"
              value={photoShown}
              onChange={(on) => void pickPhotoShown(on)}
              hint="Friends see your Google profile photo. Turn this off to show your initials."
            />
          ) : null}
          {socialOn && !anonymous ? (
            <ListAction label="Blocked" color={c.text} onPress={() => router.push('/blocked')} chevron />
          ) : null}
          {purchasesAvailable ? (
            <ListAction
              label="Restore purchases"
              color={c.accentText}
              onPress={() => void runRestore()}
              busy={restoring}
            />
          ) : null}
        </ListGroup>

        {/* Only when the server has refused a queued write for good (see
            data/write-queue.ts). Each one is also logged to app_events. */}
        {sync.failed > 0 ? (
          <ListGroup title="Sync" footer="The server refused these changes. They are kept on this phone.">
            <ListRow label="Changes not saved" value={String(sync.failed)} />
          </ListGroup>
        ) : null}

        {/* A guest's workouts not yet moved into the account they signed in
            to (lib/guest-merge.ts). Tried again on launch and foreground too. */}
        {merge.pending ? (
          <ListGroup
            title="Guest workouts"
            footer={
              merge.pending.stuck
                ? "They're kept on this phone. If trying again does not work, write to hello@liftcamp.app"
                : "They're kept on this phone and will be added when LiftCamp reaches the server."
            }>
            <ListRow label="Not added yet" value="Try again" onPress={merge.retry} loading={merge.retrying} />
          </ListGroup>
        ) : null}

        {/* For everyone, social or not. */}
        <ListGroup title="Help">
          <ListAction label="Contact us" color={c.text} onPress={() => void contactUs()} chevron />
          <ListAction label="Community rules" color={c.text} onPress={openCommunityRules} chevron />
        </ListGroup>

        {/* Not for guests: signing out of an anonymous account leaves no
            way back into it, so its workouts would be stranded. */}
        {anonymous ? null : (
          <ListGroup>
            <ListAction label="Sign out" color={c.text} onPress={signOut} centered />
          </ListGroup>
        )}

        <ListGroup
          footer={
            deleteError
              ? `${NOT_DELETED_TITLE}. ${deleteError}`
              : `Deletes ${anonymous ? 'this guest account' : 'your account'} and every workout on it. This cannot be undone.`
          }
          footerColor={deleteError ? c.danger : undefined}>
          <ListAction label="Delete account" color={c.danger} onPress={confirmDelete} busy={deleting} centered />
        </ListGroup>

        {/* Dev builds only. Start fresh becomes a brand new anonymous user,
            the way a fresh install would, without touching the old
            account's rows. The alert says what that means for the account
            in hand. The gallery draws the Home week card in every state, and What's new
            card draws that card whatever the account's eligibility. */}
        {__DEV__ ? (
          <Section title="Developer" c={c}>
            <Pressable
              onPress={() => router.push('/dev/week-card')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.devButton,
                { borderColor: c.border },
                pressed && settingsStyles.pressed,
              ]}>
              <Text style={[type.button, { color: c.text }]}>Week card gallery</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/dev/whats-new')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.devButton,
                { borderColor: c.border },
                pressed && settingsStyles.pressed,
              ]}>
              <Text style={[type.button, { color: c.text }]}>What&apos;s new card</Text>
            </Pressable>
            <Pressable
              onPress={() => confirmStartFresh()}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.devButton,
                { borderColor: c.border },
                pressed && settingsStyles.pressed,
              ]}>
              <Text style={[type.button, { color: c.text }]}>Start fresh as a new user</Text>
            </Pressable>
            <Text style={[type.meta, { color: c.text2 }]}>
              Signs out, forgets everything stored on this phone, signs in as a new guest
              and reloads. The old account and its workouts are not deleted.
            </Text>
            <View style={styles.devToggle}>
              <Text style={[type.button, styles.devToggleLabel, { color: c.text }]}>Preview Pro progression</Text>
              <Switch
                value={devProgression}
                onValueChange={setDevProgression}
                trackColor={{ true: c.accent }}
                accessibilityLabel="Preview Pro progression"
              />
            </View>
            <Text style={[type.meta, { color: c.text2 }]}>
              Stands in for Pro in dev builds only. Release, preview and production builds follow
              RevenueCat and the user's entitlement row.
            </Text>
          </Section>
        ) : null}
      </ScrollView>

      <BirthdaySheet ref={birthdayRef} current={body?.birthday ?? null} onSave={saveBirthday} />
      {/* Plan, then the two things Apple's rules want in reach. */}
      <Sheet ref={proSheetRef}>
        <Text style={[type.exerciseName, { color: c.text }]}>LiftCamp Pro</Text>
        {proPlan ? <Text style={[type.meta, { color: c.text2 }]}>{planLabel(proPlan)}</Text> : null}
        {proPlan && !proPlan.tester && !proPlan.lifetime ? (
          <ListAction
            label="Manage subscription"
            color={c.accentText}
            onPress={() => void showManageSubscriptions()}
            chevron
          />
        ) : null}
        <ListAction
          label="Restore purchases"
          color={c.accentText}
          onPress={() => void runRestore()}
          busy={restoring}
        />
      </Sheet>

      {proOpen ? (
        <PlatesSettingsSheet
          ref={platesRef}
          unit={unit}
          unitLabel={unitLabel}
          bar={barWeight(unit, platePrefs)}
          plates={availablePlates(unit, platePrefs)}
          onChange={pickPlates}
        />
      ) : null}
      <BodyweightSheet
        ref={bodyweightRef}
        current={bodyweight == null ? null : tidyWeight(bodyweight, unit)}
        unit={unit}
        label={unitLabel}
        onSave={saveBodyweight}
      />
      <ChoiceSheet
        ref={targetRef}
        title="Weekly target"
        options={TARGET_OPTIONS}
        selected={target}
        onPick={(v) => pickTarget(v as number)}
        numeral
        hint="Workouts per week."
      />
      <TrainingDaysSheet ref={daysRef} current={schedule?.days ?? null} onSave={saveDays} />
      <ChoiceSheet
        ref={timeRef}
        title="Usual time"
        options={TIME_OPTIONS}
        selected={schedule?.time ?? DEFAULT_TRAINING_TIME}
        onPick={(v) => saveTime(v as TrainingTime)}
      />
      <ChoiceSheet
        ref={levelRef}
        title="Experience"
        options={LEVEL_OPTIONS}
        selected={prefs?.level ?? null}
        onPick={(v) => pickPrefs({ level: v as TrainingLevel })}
      />
      <ChoiceSheet
        ref={equipmentRef}
        title="Equipment"
        options={EQUIPMENT_OPTIONS}
        selected={prefs?.equipment ?? null}
        onPick={(v) => pickPrefs({ equipment: v as EquipmentAccess })}
      />
      <UsernameSheet ref={usernameRef} userId={userId} current={username ?? null} onSaved={setUsername} />
    </View>
  );
}

/** "Move up when I hit N+ reps": the number turning it on writes, and the stepper's range (the column's CHECK). */
const REP_TRIGGER_DEFAULT = 13;
const REP_TRIGGER_MIN = 5;
const REP_TRIGGER_MAX = 30;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.xl, paddingBottom: SCROLL_END_PADDING },
  identity: { alignItems: 'center', gap: spacing.sm },
  importedRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.card,
    paddingVertical: spacing.sm,
  },
  importedText: { flex: 1, gap: 2 },
  importedLabel: { fontSize: 16 },
  importedAction: { fontSize: 16, fontWeight: '500' },
  tabular: { fontVariant: ['tabular-nums'] },
  devToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  devToggleLabel: {
    flex: 1,
  },
  devButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.bar,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
