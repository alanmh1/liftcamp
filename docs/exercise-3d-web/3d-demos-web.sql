-- 3D demos on the web: schema, storage bucket, beginner notes for the 3D exercises that had none,
-- and the split squat catalog fix. Run once in the Supabase SQL editor (liftcamp-prod).
-- Idempotent: safe to run twice.

begin;

-- 1. YouTube Short link per exercise. Null until the Short is posted; the page shows the
--    "Watch the narrated walkthrough" card only when this is set.
alter table public.exercises add column if not exists youtube_short_id text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exercises_youtube_short_id_format') then
    alter table public.exercises add constraint exercises_youtube_short_id_format
      check (youtube_short_id is null or youtube_short_id ~ '^[A-Za-z0-9_-]{11}$');
  end if;
end $$;

-- When the Short goes public. A Short scheduled in YouTube Studio has its ID before it is
-- public, so the page shows the card only once this time has passed.
alter table public.exercises add column if not exists youtube_short_published_at timestamptz;

-- /admin writes both through this; it refuses non-admins. Pass nulls to clear.
create or replace function public.admin_set_youtube_short(p_slug text, p_video text, p_published_at timestamptz)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.current_user_is_admin() then raise exception 'not allowed'; end if;
  update public.exercises
     set youtube_short_id = nullif(btrim(p_video), ''),
         youtube_short_published_at = case when nullif(btrim(p_video), '') is null then null
                                           else coalesce(p_published_at, now()) end
   where slug = p_slug and owner_id is null and motion is not null;
  if not found then raise exception 'No 3D exercise with slug %', p_slug; end if;
end $fn$;
revoke all on function public.admin_set_youtube_short(text, text, timestamptz) from public, anon;
grant execute on function public.admin_set_youtube_short(text, text, timestamptz) to authenticated;

-- 2. Public bucket for the rendered loops and posters: exercise-demos/<slug>-<male|female>.mp4 and .webp
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-demos', 'exercise-demos', true, 5242880, array['video/mp4', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 3. Split squats: the catalog row described the jumping version and listed hamstrings as the
--    main muscle. The 3D demo (and every routine using it) is the standard split squat.
update public.exercises set
  primary_muscle = 'quads',
  all_primary_muscles = 'quads',
  secondary_muscles = 'glutes|hamstrings|calves',
  description = $d$Stand tall and take a long step back with one foot, so your feet sit about hip width apart side to side. Your back heel stays off the floor.
Keep your chest up and your weight over your front foot.
Bend both knees and lower straight down until your back knee is an inch or two above the floor.
Push through your front heel to stand back up, keeping your feet where they are.
Finish all your reps on one side, then switch legs.$d$
where slug = 'split-squats' and owner_id is null;

-- 4. Beginner notes. Every slug and substitute slug must exist, or nothing is written.
create temp table _notes (
  slug text primary key, muscles_question text, muscles_md text, starting_weight_md text,
  form_breakdown_md text, substitution_heading text, substitution_md text, subs text[]
) on commit drop;

insert into _notes values
('alternating-hang-clean',
 'What muscles does the kettlebell hang clean work?',
 $m$The hang clean mainly works your hamstrings and glutes, which snap your hips forward to move the bell. Your upper back, traps and forearms guide it up to your shoulder.$m$,
 $s$Two light kettlebells, 8 to 12 kg each (about 18 to 26 lb), for 3 sets of 5 cleans per arm. Learn the swing first. The clean uses the same hip snap.

Start with the bells hanging between your knees and your hips pushed back, like the top of a deadlift.$s$,
 $f$You curl the bell up with your arm. Let your hips throw it, and keep your elbow close to your body so the bell rides up your side.

The bell flips over and hits your forearm. Loosen your grip at the top and punch your hand through as the bell arrives at your shoulder.

You squat the bell up. Bend your knees a little and hinge at the hips. Your hips do the work.$f$,
 'If the kettlebells are taken',
 $u$The kettlebell swing trains the same hip snap with less technique. The power clean is the barbell version, and the Romanian deadlift builds the hamstring strength behind both.$u$,
 array['kettlebell-swing', 'power-clean', 'romanian-deadlift']),

('barbell-guillotine-bench-press',
 'What muscles does the guillotine press work?',
 $m$The guillotine press mainly works your upper chest. Your front delts and triceps help press the bar back up.$m$,
 $s$Use about half of your regular bench press, or the empty 45 lb bar if you're new to benching, for 3 sets of 8. Only do this lift in a rack with the safety arms set just below neck height, or with a spotter.

Grip a little wider than your regular bench grip. The bar comes down over your upper chest and collarbone, so your elbows flare more than usual.$s$,
 $f$You let the bar sink fast at the bottom. Lower it slowly for 2 or 3 seconds and stop an inch above your chest.

You go too heavy. This lift puts more stress on your shoulders than a regular bench press, so treat it as a light accessory and keep your reps clean.

Your shoulders roll forward off the bench. Pinch your shoulder blades together before you unrack and keep them pinned.$f$,
 'If the bench is taken',
 $u$The regular bench press works the same muscles with less shoulder stress. The incline bench press is the safer way to bias your upper chest, and dumbbells let each arm find its own path.$u$,
 array['barbell-bench-press', 'incline-barbell-bench-press', 'dumbbell-bench-press']),

('bent-arm-dumbbell-pullover',
 'What muscles does the bent-arm dumbbell pullover work?',
 $m$The bent-arm pullover works your chest and lats together. Your triceps hold your elbows in place as the dumbbell travels behind your head.$m$,
 $s$One dumbbell of 15 to 25 lb, held in both hands, for 3 sets of 10 to 12. Lie with your upper back across the bench and your hips at bench height or slightly below.

Cup the inside of the top plate with both palms. Keep a soft, fixed bend in your elbows for the whole set.$s$,
 $f$Your elbows bend and straighten each rep. Keep the same bend throughout, so the movement comes from your shoulders.

You lower the dumbbell too far. Stop when your upper arms are in line with your ears or when you feel a strong stretch through your chest, whichever comes first.

Your hips rise as the weight goes back. Keep them low and still.$f$,
 'If the bench is taken',
 $u$The straight-arm pullover is the same movement with straighter arms. The straight-arm pulldown trains the lat side of it on a cable, and dumbbell flyes cover the chest side.$u$,
 array['straight-arm-dumbbell-pullover', 'straight-arm-pulldown', 'dumbbell-flyes']),

('cable-one-arm-tricep-extension',
 'What muscles does the one-arm cable tricep extension work?',
 $m$The one-arm cable tricep extension works your triceps, one arm at a time. The underhand grip puts extra work on the inner, medial head.$m$,
 $s$The lightest one or two plates on the stack, usually 10 to 20 lb, for 3 sets of 12 per arm. One arm takes a lot less weight than a two-hand pushdown.

Hold the handle with your palm facing up and pin your elbow to your side before the first rep.$s$,
 $f$Your elbow drifts forward as you push. Keep it locked at your side and move only your forearm.

You twist your torso to help. Stand square to the cable and brace your other hand on your hip or the machine.

You stop before your arm is straight. Finish each rep with a full lockout and a short pause.$f$,
 'If the cable station is busy',
 $u$The single-arm pushdown is the same lift with an overhand grip. The reverse-grip pushdown uses both arms, and the regular pushdown takes the most weight.$u$,
 array['single-arm-cable-triceps-pushdown', 'reverse-grip-triceps-pushdown', 'triceps-pushdown']),

('close-grip-ez-bar-curl-with-band',
 'What muscles does the close-grip EZ-bar curl work?',
 $m$The close-grip EZ-bar curl mainly works your biceps, with extra focus on the outer long head. Your forearms help hold the bar.$m$,
 $s$An empty EZ bar, usually 15 to 25 lb, with a light band, for 3 sets of 10. The band adds the most tension at the top of the curl, so start lighter than your normal curl.

Stand on the middle of the band and hold the inner bends of the bar, hands a little narrower than your shoulders.$s$,
 $f$You swing the bar up with your back. Keep your elbows at your sides and your torso still.

The band snaps the bar down. Lower it for a slow 2 count.

Your wrists curl in at the top. Keep them straight and let your elbows do the bending.$f$,
 'If the EZ bars are all in use',
 $u$The regular EZ-bar curl is the same lift without the band. A straight-bar curl or dumbbell curls work the same muscles.$u$,
 array['ez-bar-curl', 'barbell-curl', 'dumbbell-bicep-curl']),

('dumbbell-one-arm-triceps-extension',
 'What muscles does the one-arm overhead tricep extension work?',
 $m$The one-arm overhead extension works your triceps, especially the long head, which gets a strong stretch with your arm overhead.$m$,
 $s$A light dumbbell, 8 to 15 lb, for 3 sets of 10 per arm. Sit on a bench with back support if you have one. It keeps your lower back from arching.

Press the dumbbell straight up, then lower it behind your head by bending only your elbow.$s$,
 $f$Your elbow flares out to the side. Keep it pointing at the ceiling and close to your head.

Your upper arm drops forward as you tire. Keep it vertical. Your free hand can hold your working elbow in place.

You rush the bottom. Lower slowly and stop when you feel a stretch, before the dumbbell reaches your neck.$f$,
 'If the dumbbells you need are taken',
 $u$The two-hand standing extension uses one heavier dumbbell. Either cable rope extension gives the same overhead stretch with smoother tension.$u$,
 array['standing-dumbbell-triceps-extension', 'cable-rope-overhead-triceps-extension', 'triceps-overhead-extension-with-rope']),

('front-cable-raise',
 'What muscles does the front cable raise work?',
 $m$The front cable raise works your front delts. Your upper chest and traps help at the top of the raise.$m$,
 $s$The lightest plate on the stack, often 5 to 10 lb, for 3 sets of 12 to 15 per arm. Front delts get a lot of work from pressing, so this lift needs very little weight.

Face away from the low pulley with the handle in front of your thigh.$s$,
 $f$You lean back to lift the weight. Brace your stomach and keep your torso upright.

You raise the handle too high. Stop at shoulder height.

You lift with a bent elbow that changes each rep. Keep a soft bend and hold it there.$f$,
 'If the cable station is busy',
 $u$The dumbbell front raise is the same movement. The raise that goes from side to front covers your front and side delts, and any overhead press trains the front delts too.$u$,
 array['front-dumbbell-raise', 'side-laterals-to-front-raise', 'dumbbell-shoulder-press']),

('incline-hammer-curls',
 'What muscles does the incline hammer curl work?',
 $m$The incline hammer curl works your biceps and brachialis, the muscle under your biceps. The neutral grip also brings in your forearms.$m$,
 $s$Dumbbells 5 to 10 lb lighter than your standing hammer curl, for 3 sets of 10. Set the bench to about 45 degrees.

Let your arms hang straight down from your shoulders with your palms facing each other. That starting stretch is what the incline adds.$s$,
 $f$Your elbows drift forward as you curl. Keep your upper arms hanging straight down.

You lift your head and shoulders off the bench. Stay pressed against the pad.

You drop the dumbbells fast. Lower them slowly all the way to a straight arm.$f$,
 'If the incline benches are taken',
 $u$Standing hammer curls work the same muscles. The incline dumbbell curl uses a palms-up grip, and the rope hammer curl on a cable keeps tension the whole way.$u$,
 array['hammer-curls', 'incline-dumbbell-curl', 'cable-hammer-curls-rope-attachment']),

('lying-dumbbell-tricep-extension',
 'What muscles does the lying dumbbell tricep extension work?',
 $m$The lying dumbbell extension works your triceps, especially the long head. Your shoulders hold your arms steady over your chest.$m$,
 $s$Two light dumbbells, 8 to 15 lb each, for 3 sets of 10 to 12. Lie on a flat bench and hold them straight up over your shoulders, palms facing each other.

Lower the dumbbells toward your ears by bending only your elbows.$s$,
 $f$Your elbows flare out. Keep them pointing at the ceiling, about shoulder width apart.

Your upper arms swing back and forth. Hold them still and move only your forearms.

You drop the dumbbells toward your head. Lower them for 2 seconds and stop beside your ears.$f$,
 'If the bench is taken',
 $u$The EZ-bar skull crusher is the barbell version. The standing overhead extension works the long head from a different angle, and the pushdown needs no bench.$u$,
 array['lying-triceps-press', 'standing-dumbbell-triceps-extension', 'triceps-pushdown']),

('reverse-grip-bent-over-rows',
 'What muscles does the reverse-grip barbell row work?',
 $m$The reverse-grip row works your upper back and lats. The palms-up grip brings your biceps in more than a regular row.$m$,
 $s$The empty 45 lb bar for 3 sets of 8, adding 5 to 10 lb at a time. Expect to use a little less than your overhand row.

Grip shoulder width with your palms facing forward. Hinge until your torso is about 45 degrees to the floor.$s$,
 $f$You stand up as you pull. Hold the same hinge angle for every rep.

You curl the bar with your arms. Drive your elbows back past your torso and pull the bar to your lower stomach.

Your lower back rounds. Brace before each set and lower the weight if you can't keep your back flat.$f$,
 'If the barbells are taken',
 $u$The overhand bent-over row is the closest match. A dumbbell row lets each arm work on its own, and the seated cable row takes your lower back out of it.$u$,
 array['bent-over-barbell-row', 'bent-over-two-dumbbell-row', 'seated-cable-rows']),

('rope-straight-arm-pulldown',
 'What muscles does the rope straight-arm pulldown work?',
 $m$The rope straight-arm pulldown works your lats, with no biceps help. Your triceps and abs hold your body steady.$m$,
 $s$About a third of what you use on the lat pulldown, often 20 to 40 lb, for 3 sets of 12. Set the rope at the top of a high pulley and step back until your arms are straight out in front of you.

Hinge forward slightly at the hips and keep a soft bend in your elbows.$s$,
 $f$You bend your elbows and turn it into a pushdown. Keep your arms nearly straight and pull from your shoulders.

You fold forward to finish the rep. Hold your torso angle and stop when your hands reach your thighs.

You let the rope fly back up. Control it on the way up.$f$,
 'If the cable station is busy',
 $u$The bar version of the straight-arm pulldown works the same way. A dumbbell pullover on a bench trains your lats through the same arc, and the lat pulldown adds your biceps.$u$,
 array['straight-arm-pulldown', 'straight-arm-dumbbell-pullover', 'wide-grip-lat-pulldown']),

('see-saw-press-alternating-side-press',
 'What muscles does the see-saw press work?',
 $m$The see-saw press works your shoulders, one arm at a time. Your abs and obliques work hard to keep you upright while one arm is overhead.$m$,
 $s$Dumbbells about 5 lb lighter than your seated dumbbell press, for 3 sets of 8 per arm. Stand with your feet hip width apart and your stomach braced.

Press one dumbbell up as the other comes down, so one arm is always moving.$s$,
 $f$You lean away from the pressing arm. Squeeze your stomach and glutes so your torso stays straight.

You press forward. Finish each rep with the dumbbell over your shoulder and your bicep near your ear.

You rush the switch. Lower one dumbbell under control while the other goes up.$f$,
 'If the dumbbells you need are taken',
 $u$The seated dumbbell press uses both arms at once. The one-arm press works one side at a time, and the Arnold press adds a palm rotation.$u$,
 array['dumbbell-shoulder-press', 'dumbbell-one-arm-shoulder-press', 'arnold-dumbbell-press']),

('split-squats',
 'What muscles do split squats work?',
 $m$Split squats mainly work your quads and glutes in your front leg. Your hamstrings, calves and core keep you balanced.$m$,
 $s$Your bodyweight, for 2 or 3 sets of 8 to 10 per leg. Hold on to a rack or wall with one hand if balance is hard at first.

Take a long step back and stay there. Your feet don't move during the set.$s$,
 $f$Your stance is too short. Your front knee should sit roughly over your ankle at the bottom.

You lean forward and push off your back foot. Keep your chest up and drive through your front heel.

You only drop a few inches. Lower until your back knee is close to the floor.$f$,
 'If you want a harder version',
 $u$Holding dumbbells makes it a weighted split squat. Putting your back foot on a bench makes it a Bulgarian split squat, and lunges add a step each rep.$u$,
 array['split-squat-with-dumbbells', 'bulgarian-split-squat', 'dumbbell-lunges']),

('triceps-pushdown-v-bar-attachment',
 'What muscles does the V-bar pushdown work?',
 $m$The V-bar pushdown works your triceps, especially the outer lateral head. The angled grip is easier on the wrists than a straight bar.$m$,
 $s$Pick a weight you can push for 12 clean reps, often 30 to 50 lb to start. Most people can use a little more on the V-bar than on the rope.

Stand close to the stack, lean forward slightly and tuck your elbows against your sides.$s$,
 $f$Your elbows travel forward and back. Keep them at your sides and move only your forearms.

You lean your bodyweight into the bar. If your heels lift, the weight is too heavy.

You stop short at the bottom. Press until your arms are straight and pause for a beat.$f$,
 'If the cable station is busy',
 $u$Any pushdown attachment works the same way. The rope lets you spread your hands at the bottom, and bench dips need only a bench.$u$,
 array['triceps-pushdown', 'triceps-pushdown-rope-attachment', 'bench-dips']),

('underhand-cable-pulldowns',
 'What muscles does the underhand pulldown work?',
 $m$The underhand pulldown works your lats, with more biceps help than a wide-grip pulldown. Your upper back pulls your shoulder blades down and together.$m$,
 $s$Start around 40 to 50% of your bodyweight for 3 sets of 10. The underhand grip lets most people pull a little more than they can with a wide grip.

Grab the bar palms facing you, hands about shoulder width, and lock your thighs under the pad.$s$,
 $f$You lean far back and row the bar. A slight lean is fine. Keep your chest up and pull straight down.

You pull with your arms only. Start each rep by pulling your shoulder blades down, then bring the bar to your upper chest.

The bar flies back up. Let it rise slowly until your arms are straight.$f$,
 'If the pulldown is taken',
 $u$The chin-up is the bodyweight version. The close-grip pulldown and wide-grip pulldown work the same muscles on the same machine.$u$,
 array['chin-up', 'close-grip-front-lat-pulldown', 'wide-grip-lat-pulldown']),

('v-bar-pulldown',
 'What muscles does the V-bar pulldown work?',
 $m$The V-bar pulldown works your lats and middle back. Your biceps help bend your elbows on the way down.$m$,
 $s$Start around 40 to 50% of your bodyweight for 3 sets of 10. The close, palms-facing grip is usually the strongest pulldown grip.

Hook the V-bar on the cable, grab both handles and lock your thighs under the pad.$s$,
 $f$You swing your torso to move the weight. Lean back a little and keep that angle for every rep.

The bar stops at your chin. Pull it to your upper chest and squeeze your shoulder blades.

Your shoulders shrug up at the top. Keep them down and away from your ears.$f$,
 'If the pulldown is taken',
 $u$The close-grip bar pulldown is almost the same lift. The seated cable row uses the same handle, and the assisted pull-up machine builds toward pull-ups.$u$,
 array['close-grip-front-lat-pulldown', 'seated-cable-rows', 'assisted-pull-up-machine']),

('wide-grip-barbell-bench-press',
 'What muscles does the wide-grip bench press work?',
 $m$The wide-grip bench press works your chest more and your triceps less than a regular grip. Your front delts help through the whole press.$m$,
 $s$The empty 45 lb bar for 2 sets of 5, then build up. Expect to lift about the same as your regular bench press, or a little less.

Grip a few inches wider than your normal grip on each side. Your forearms should still point straight up at the bottom.$s$,
 $f$Your grip is too wide. If your shoulders ache, move your hands in an inch.

You bounce the bar off your chest. Lower it with control and touch lightly at nipple height.

Your shoulder blades slip apart. Pinch them together before you unrack and keep them there.$f$,
 'If the bench is taken',
 $u$The regular bench press is the closest match. Dumbbell bench presses work the same muscles, and wide push-ups need no equipment at all.$u$,
 array['barbell-bench-press', 'dumbbell-bench-press', 'push-up-wide']),

('wide-grip-decline-barbell-bench-press',
 'What muscles does the wide-grip decline bench press work?',
 $m$The wide-grip decline bench press mainly works your lower chest. Your front delts and triceps help press the bar up.$m$,
 $s$The empty 45 lb bar for 2 sets of 5. Have a spotter hand you the bar, since unracking on a decline is awkward.

Hook your feet firmly under the foot pad before you lie back. Grip a few inches wider than your normal bench grip.$s$,
 $f$You slide down the bench. Lock your ankles under the pad and keep pressure on it.

The bar lands too high. Bring it down to your lower chest, below your nipples.

You lose the bar over your face when you rack it. Press straight up and let your spotter guide it back to the hooks.$f$,
 'If the decline bench is taken',
 $u$The regular-grip decline press is the closest match. Decline dumbbell presses work the same angle, and chest dips also train your lower chest.$u$,
 array['decline-barbell-bench-press', 'decline-dumbbell-bench-press', 'dips-chest-version']);

do $$
declare missing text;
begin
  select string_agg(s, ', ') into missing from (
    select slug as s from _notes
    union select unnest(subs) from _notes
  ) x
  where not exists (select 1 from public.exercises e where e.slug = x.s and e.owner_id is null);
  if missing is not null then raise exception 'Missing exercise slugs: %', missing; end if;
end $$;

insert into public.beginner_notes (exercise_id, muscles_question, muscles_md, starting_weight_md,
  form_breakdown_md, substitution_heading, substitution_md, substitute_exercise_ids)
select e.id, n.muscles_question, n.muscles_md, n.starting_weight_md, n.form_breakdown_md,
  n.substitution_heading, n.substitution_md,
  array(select x.id from unnest(n.subs) with ordinality u(s, o)
        join public.exercises x on x.slug = u.s and x.owner_id is null order by u.o)
from _notes n join public.exercises e on e.slug = n.slug and e.owner_id is null
on conflict (exercise_id) do update set
  muscles_question = excluded.muscles_question, muscles_md = excluded.muscles_md,
  starting_weight_md = excluded.starting_weight_md, form_breakdown_md = excluded.form_breakdown_md,
  substitution_heading = excluded.substitution_heading, substitution_md = excluded.substitution_md,
  substitute_exercise_ids = excluded.substitute_exercise_ids;

commit;

-- Check: expect 137 of the 139 3D exercises with notes (ez-bar-skullcrusher and
-- stiff-leg-barbell-good-morning get a canonical in code instead).
select count(*) filter (where b.exercise_id is not null) as with_notes, count(*) as with_motion
from public.exercises e left join public.beginner_notes b on b.exercise_id = e.id
where e.owner_id is null and e.motion is not null;
