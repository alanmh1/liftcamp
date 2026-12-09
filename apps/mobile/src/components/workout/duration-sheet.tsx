import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import {
  WORKOUT_DURATION_MAX_SECONDS,
  WORKOUT_DURATION_MIN_SECONDS,
  durationFields,
} from '@liftcamp/shared';
import { forwardRef, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Sheet, type SheetRef } from '@/components/BottomSheet';
import { MAX_FONT_SCALE, Text } from '@/components/text';
import { useColors } from '@/theme/theme-provider';
import { palettes, radius, spacing, type } from '@/theme/tokens';

/**
 * How long a finished workout took, as hours and minutes on the number
 * pad. Opens on `minutes`, the current length. Save hands the new length
 * in seconds to `onSave` and closes; Cancel and a swipe close with no
 * change, and the fields go back to `minutes` for the next open.
 *
 * Shared by the summary and the finished workout's edit mode; each decides
 * what Save does (data/workouts setWorkoutDuration, or the edit draft).
 * It has inputs, so it keeps the left edge (apps/mobile/CLAUDE.md, Sheets).
 */
export const DurationSheet = forwardRef<
  SheetRef,
  {
    /** The current length in whole minutes. */
    minutes: number;
    onSave: (seconds: number) => void;
  }
>(function DurationSheet({ minutes, onSave }, ref) {
  const c = useColors();
  const [hours, setHours] = useState('');
  const [mins, setMins] = useState('');

  function reset() {
    const f = durationFields(minutes);
    setHours(String(f.hours));
    setMins(String(f.minutes));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reset, [minutes]);

  const h = hours === '' ? 0 : Number.parseInt(hours, 10);
  const m = mins === '' ? 0 : Number.parseInt(mins, 10);
  const seconds = ((Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)) * 60;
  const outOfRange = seconds < WORKOUT_DURATION_MIN_SECONDS || seconds > WORKOUT_DURATION_MAX_SECONDS;
  const unchanged = seconds === minutes * 60;
  const canSave = !outOfRange && !unchanged;

  const sheet = () => (ref as React.RefObject<SheetRef | null>).current;

  function save() {
    if (!canSave) return;
    onSave(seconds);
    sheet()?.dismiss();
  }

  return (
    <Sheet ref={ref} onDismiss={reset}>
      <Text style={[type.exerciseName, styles.title, { color: c.text }]}>Workout time</Text>
      <View style={styles.fields}>
        <Field label="Hours" value={hours} onChange={setHours} maxLength={2} />
        <Field label="Minutes" value={mins} onChange={setMins} maxLength={3} autoFocus />
      </View>
      <Text style={[type.meta, styles.hint, { color: outOfRange ? c.danger : c.text3 }]}>
        Between 1 minute and 12 hours.
      </Text>
      <Pressable
        onPress={save}
        disabled={!canSave}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
        style={({ pressed }) => [styles.save, { backgroundColor: c.accent }, (pressed || !canSave) && styles.pressed]}>
        <Text style={[type.button, { color: palettes.light.bg }]}>Save</Text>
      </Pressable>
      <Pressable
        onPress={() => sheet()?.dismiss()}
        accessibilityRole="button"
        hitSlop={8}
        style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
        <Text style={[type.button, { color: c.text2 }]}>Cancel</Text>
      </Pressable>
    </Sheet>
  );
});

function Field({
  label,
  value,
  onChange,
  maxLength,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  maxLength: number;
  autoFocus?: boolean;
}) {
  const c = useColors();
  return (
    <View style={styles.fieldWrap}>
      <Text style={[type.meta, styles.label, { color: c.text2 }]}>{label}</Text>
      <View style={[styles.field, { backgroundColor: c.inputFill, borderColor: c.border }]}>
        <BottomSheetTextInput
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          value={value}
          onChangeText={(t) => onChange(t.replace(/\D/g, ''))}
          autoFocus={autoFocus}
          selectTextOnFocus
          keyboardType="number-pad"
          maxLength={maxLength}
          accessibilityLabel={label}
          placeholder="0"
          placeholderTextColor={c.text3}
          style={[styles.input, { color: c.text }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingBottom: spacing.md, paddingHorizontal: 4 },
  fields: { flexDirection: 'row', gap: spacing.md },
  fieldWrap: { flex: 1, gap: spacing.xs },
  label: { paddingHorizontal: 4 },
  field: {
    borderWidth: 1,
    borderRadius: radius.input,
    paddingHorizontal: spacing.md,
  },
  input: { fontSize: 17, paddingVertical: spacing.md, fontVariant: ['tabular-nums'] },
  hint: { paddingTop: spacing.sm, paddingBottom: spacing.md, paddingHorizontal: 4 },
  save: {
    borderRadius: radius.bar,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  cancel: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.xs },
  pressed: { opacity: 0.7 },
});
