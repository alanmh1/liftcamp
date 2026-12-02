import { Link } from "@tanstack/react-router";
import type { BeginnerNotes, PublicExercise } from "@/lib/public-catalog.functions";
import { musclesWorkedCopy, musclesWorkedRows, type MuscleChip } from "@/lib/muscles-worked";

/** "What muscles does the pull-up work?" with its authored answer and the
 *  muscles as chips linking to their pages. The route emits the same question
 *  and answer first in FAQPage, so the markup and the page cannot drift.
 *  Renders nothing until both muscle columns are authored. */
export function MusclesWorked({
  notes,
  exercise,
}: {
  notes: BeginnerNotes | null;
  exercise: Pick<
    PublicExercise,
    "primary_muscle" | "all_primary_muscles" | "secondary_muscles" | "sub_muscles"
  >;
}) {
  const copy = musclesWorkedCopy(notes);
  if (!copy) return null;
  const { primary, secondary } = musclesWorkedRows(exercise);

  return (
    <section aria-labelledby="muscles-worked" className="mx-auto max-w-7xl px-ds-lg pb-ds-2xl">
      <h2
        id="muscles-worked"
        className="font-heading text-3xl font-extrabold tracking-tight text-foreground md:text-4xl"
      >
        {copy.question}
      </h2>
      <p className="mt-ds-sm max-w-3xl font-body text-body text-foreground/80">{copy.answer}</p>
      <div className="mt-ds-md space-y-ds-sm">
        {primary.length > 0 && <ChipRow label="Primary" chips={primary} />}
        {secondary.length > 0 && <ChipRow label="Secondary" chips={secondary} />}
      </div>
    </section>
  );
}

function ChipRow({ label, chips }: { label: string; chips: MuscleChip[] }) {
  return (
    <div className="flex flex-col gap-ds-xs md:flex-row md:items-center md:gap-ds-md">
      <p className="font-label text-label uppercase tracking-widest text-muted-foreground md:w-32 md:shrink-0">
        {label}
      </p>
      <ul className="flex flex-wrap gap-2 p-0">
        {chips.map((chip) => (
          <li key={chip.label} className="list-none">
            {chip.slug ? (
              <Link
                to="/exercises/$slug"
                params={{ slug: chip.slug }}
                className="inline-block rounded-full border border-border bg-card px-3 py-1 text-sm text-foreground transition-colors hover:border-primary hover:text-primary"
              >
                {chip.label}
              </Link>
            ) : (
              <span className="inline-block rounded-full border border-border bg-card px-3 py-1 text-sm text-foreground">
                {chip.label}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
