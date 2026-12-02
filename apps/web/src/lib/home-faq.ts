// The homepage FAQ. FaqSection renders it, open, and the index route emits
// the same list as FAQPage JSON-LD, so the markup and the page cannot drift.
// Plain strings only: the JSON-LD needs them as text.

export const HOME_FAQ: readonly { q: string; a: string }[] = [
  {
    q: "Is LiftCamp free?",
    a: "Yes. Routines, the exercise library, unlimited workout history and progress charts are free, with no ads and no card required. LiftCamp Pro is optional at $9.99 a year or $1.99 a month and adds weight progression suggestions, warm-up sets and a plate calculator.",
  },
  {
    q: "What should a beginner look for in a workout app?",
    a: "A routine picked for you, clear steps for every exercise, and a simple way to know when to add weight. LiftCamp asks a few questions, starts you on a beginner routine, and shows how to do each lift right in the workout.",
  },
  {
    q: "I’ve never lifted before. Is this for me?",
    a: "That’s exactly who it’s built for. Pick “brand new” and LiftCamp starts you on a simple routine with clear instructions for every exercise. When you outgrow it, PHUL, Push/Pull/Legs and more are waiting.",
  },
  {
    q: "How many days a week should a beginner lift?",
    a: "Two or three full body days a week is plenty for the first few months. LiftCamp asks how many days you can train and picks a routine that fits, from two days up to six.",
  },
  {
    q: "Can I switch from Hevy, Strong or Fitbod?",
    a: "Yes. Export your history from Hevy, Strong or Fitbod and import it into LiftCamp for free. Your past workouts come with you and count toward your streaks.",
  },
  {
    q: "Do I need an account?",
    a: "Not to get started. Try a workout first, then create a free account with Apple, Google or email when you want to save it.",
  },
  {
    q: "Does it work without signal?",
    a: "Yes. Workouts are stored on your phone while you train and sync once you’re connected again.",
  },
  {
    q: "I’m on Android. Can I still use LiftCamp?",
    a: "Not yet. LiftCamp is on Android soon. Leave your email above and we will tell you the day it lands.",
  },
  {
    q: "What about my privacy?",
    a: "Your workouts are private unless you share a summary or approve someone to follow you. LiftCamp does not sell data or run ads.",
  },
];
