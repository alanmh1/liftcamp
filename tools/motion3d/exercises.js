// Gallery data: motion files from author.mjs plus muscles copied from the exercises table.
import EX from './exercises.json';
import MUS from './muscles.json';
const split = (s) => (s || '').split('|').map((x) => x.trim()).filter(Boolean);
export const EXERCISES = EX.map((e) => ({ ...e, muscles: { primary: split(MUS[e.slug]?.p), secondary: split(MUS[e.slug]?.s), sub: split(MUS[e.slug]?.sub) } }));   // sub: the table's sub_muscles (delt heads so far)
