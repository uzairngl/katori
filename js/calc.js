// Target calculations. Pure functions only: no screen, no storage, so every
// number here can be checked by tests/calc.test.js.

export const ACTIVITY = {
  sedentary: { factor: 1.2, name: 'Mostly sitting', hint: 'Desk or study, little walking' },
  light: { factor: 1.375, name: 'Lightly active', hint: 'Walking around campus, or 1-3 light workouts a week' },
  moderate: { factor: 1.55, name: 'Moderately active', hint: 'Proper exercise 3-5 days a week' },
  active: { factor: 1.725, name: 'Very active', hint: 'Hard exercise 6-7 days a week' },
  extreme: { factor: 1.9, name: 'Extremely active', hint: 'Physical job plus hard training' },
};

// `paces` are kcal added to maintenance. The first number of a goal's range is
// the gentlest. `protein` is grams per kg of body weight.
export const GOALS = {
  lose: {
    name: 'Lose weight',
    hint: 'Eat 300-500 kcal below maintenance',
    protein: 1.6,
    defaultPace: -400,
    paces: [
      { value: -300, name: 'Gentle' },
      { value: -400, name: 'Steady' },
      { value: -500, name: 'Faster' },
    ],
  },
  recomp: {
    name: 'Lose fat, keep weight',
    hint: 'Recomposition: high protein plus strength training',
    protein: 1.6,
    defaultPace: -100,
    paces: [
      { value: 0, name: 'None' },
      { value: -100, name: 'Slight' },
      { value: -200, name: 'More' },
    ],
  },
  maintain: { name: 'Maintain', hint: 'Stay at maintenance', protein: 1.2, defaultPace: 0, paces: [] },
  gain: {
    name: 'Gain muscle',
    hint: 'A small surplus plus strength training',
    protein: 1.6,
    defaultPace: 250,
    paces: [
      { value: 150, name: 'Lean' },
      { value: 250, name: 'Steady' },
      { value: 350, name: 'Faster' },
    ],
  },
};

export const FAT_SHARE = 0.28;
export const SODIUM_LIMIT = 2000;
export const POTASSIUM_GOAL = 3510;
export const KCAL_PER_KG = 7700;
export const MIN_AGE = 18;
export const UNDERWEIGHT_BMI = 18.5;

export const RANGES = {
  age: [MIN_AGE, 100],
  heightCm: [120, 230],
  weightKg: [30, 300],
  goalWeightKg: [30, 300],
  bodyFat: [3, 65],
  waistCm: [45, 200],
};

export const OVERRIDE_RANGES = {
  protein: [20, 350],
  fat: [20, 250],
  carbs: [0, 900],
  sodium: [500, 5000],
  potassium: [1000, 6000],
};
const MAX_KCAL = 6000;

// One formatter per precision. Building a new one on every call is very slow.
const formats = [0, 1, 2].map((d) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d }));
export const num = (n, digits = 0) => formats[digits].format(n);
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const inRange = (n, [lo, hi]) => isNumber(n) && n >= lo && n <= hi;

export const bmiOf = (kg, cm) => kg / (cm / 100) ** 2;
export const weightAtBmi = (bmi, cm) => bmi * (cm / 100) ** 2;

export function bmrOf({ sex, weightKg, heightCm, age }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

/**
 * Relative Fat Mass (Woolcott and Bergman 2018, doi.org/10.1038/s41598-018-29362-1):
 * body fat % from waist and height. Null when the result makes no sense.
 */
export function estimateBodyFat({ sex, heightCm, waistCm }) {
  if (!isNumber(waistCm)) return null;
  const percent = 64 - 20 * (heightCm / waistCm) + (sex === 'female' ? 12 : 0);
  return percent >= 3 && percent <= 65 ? percent : null;
}

/** Age today, given the age typed in on `setOn` (YYYY-MM-DD). */
export function currentAge(age, setOn, today = new Date()) {
  if (!setOn) return age;
  const [y, m, d] = setOn.split('-').map(Number);
  let years = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) years -= 1;
  return age + Math.max(0, years);
}

/** Editing something else must not restart the count to the next birthday. */
export function keepBirthday(age, old, today) {
  const [y, m, d] = today.split('-').map(Number);
  if (old && currentAge(old.age, old.ageSetOn, new Date(y, m - 1, d)) === age) return { age: old.age, ageSetOn: old.ageSetOn };
  return { age, ageSetOn: today };
}

/** Problems with a profile, keyed by field. Empty object means it is valid. */
export function validateProfile(p) {
  const e = {};
  if (!isNumber(p.age)) e.age = 'Enter your age in years.';
  else if (p.age < MIN_AGE) e.age = `Katori is for adults only. You need to be ${MIN_AGE} or older.`;
  else if (!inRange(p.age, RANGES.age)) e.age = 'Check your age. It should be 100 or less.';
  if (p.sex !== 'male' && p.sex !== 'female') e.sex = 'Choose one. The formula needs it.';
  if (!inRange(p.heightCm, RANGES.heightCm)) e.heightCm = 'Enter a height between 120 and 230 cm (3 ft 11 to 7 ft 6).';
  if (!inRange(p.weightKg, RANGES.weightKg)) e.weightKg = 'Enter a weight between 30 and 300 kg (66 to 661 lb).';
  if (!Object.hasOwn(ACTIVITY, p.activity ?? '')) e.activity = 'Choose the one closest to a normal week.';
  if (!Object.hasOwn(GOALS, p.goal ?? '')) e.goal = 'Choose a goal.';
  if (p.goalWeightKg != null && !inRange(p.goalWeightKg, RANGES.goalWeightKg))
    e.goalWeightKg = 'Enter a weight between 30 and 300 kg, or leave it empty.';
  if (p.bodyFat != null && !inRange(p.bodyFat, RANGES.bodyFat))
    e.bodyFat = 'Enter a percentage between 3 and 65, or leave it empty.';
  if (p.waistCm != null && !inRange(p.waistCm, RANGES.waistCm))
    e.waistCm = 'Enter a waist between 45 and 200 cm (18 to 79 in), or leave it empty.';
  return e;
}

/** Message if an override is not allowed, otherwise null. */
export function validateOverride(key, value, profile) {
  if (!isNumber(value)) return 'Enter a number.';
  if (key === 'kcal') {
    const floor = Math.ceil(bmrOf(profile));
    if (value < floor) return `Your target can't go below your BMR, ${num(floor)} kcal.`;
    if (value > MAX_KCAL) return `Enter ${num(MAX_KCAL)} kcal or less.`;
    return null;
  }
  const [lo, hi] = OVERRIDE_RANGES[key];
  return value < lo || value > hi ? `Enter a number between ${num(lo)} and ${num(hi)}.` : null;
}

/**
 * Everything the targets screen shows. `profile` must already be valid.
 * Each target has: value, auto (what the app worked out), overridden, steps.
 * `learned.offset` corrects maintenance with this person's own trend (see trend.js).
 */
export function calculate(profile, overrides = {}, learned = null) {
  const { sex, age, weightKg, heightCm, goalWeightKg, bodyFat } = profile;
  const activity = ACTIVITY[profile.activity];
  const goal = GOALS[profile.goal];
  const warnings = [];
  const warn = (id, level, text) => warnings.push({ id, level, text });

  const bmi = bmiOf(weightKg, heightCm);
  const rawBmr = bmrOf(profile);
  const bmr = Math.round(rawBmr);
  const formulaMaintenance = Math.round(rawBmr * activity.factor);
  const maintenance = learned ? Math.max(bmr, formulaMaintenance + learned.offset) : formulaMaintenance;
  const healthyMin = weightAtBmi(UNDERWEIGHT_BMI, heightCm);
  const underweight = bmi < UNDERWEIGHT_BMI;

  // Calories
  const allowed = goal.paces.map((p) => p.value);
  let adjust = allowed.includes(profile.pace) ? profile.pace : goal.defaultPace;
  if (underweight && adjust < 0) {
    adjust = 0;
    warn('underweightNow', 'danger',
      `You're already under a healthy weight for your height (BMI ${num(bmi, 1)}), so I've kept you at maintenance instead of cutting calories. Please talk to a doctor before losing weight.`);
  } else if (underweight) {
    warn('underweightNow', 'caution',
      `Your BMI is ${num(bmi, 1)}, which counts as underweight. It's worth talking to a doctor about it.`);
  }

  const floor = Math.ceil(rawBmr / 10) * 10;
  const wanted = Math.round((maintenance + adjust) / 10) * 10;
  const autoKcal = Math.max(wanted, floor);
  const kcalSteps = [
    {
      label: 'BMR, what your body burns at rest',
      expr: `10 × ${num(weightKg, 1)} kg + 6.25 × ${num(heightCm, 1)} cm − 5 × ${age} ${sex === 'male' ? '+ 5' : '− 161'}`,
      value: `${num(bmr)} kcal`,
    },
    {
      label: `Maintenance: ${activity.name.toLowerCase()}`,
      expr: `${num(bmr)} × ${activity.factor}`,
      value: `${num(formulaMaintenance)} kcal`,
    },
    ...(learned ? [{
      label: 'Adjusted to you',
      expr: `${num(formulaMaintenance)} ${maintenance < formulaMaintenance ? '−' : '+'} ${num(Math.abs(maintenance - formulaMaintenance))}, from your weight trend and food log`,
      value: `${num(maintenance)} kcal`,
    }] : []),
    {
      label: goal.name,
      expr: adjust === 0 ? 'No change from maintenance' : `${num(maintenance)} ${adjust < 0 ? '−' : '+'} ${num(Math.abs(adjust))}`,
      value: `${num(maintenance + adjust)} kcal`,
    },
  ];
  if (autoKcal > wanted) {
    kcalSteps.push({ label: 'Raised to stay above your BMR', expr: `${num(maintenance + adjust)} is below ${num(bmr)}`, value: `${num(autoKcal)} kcal` });
    warn('bmrFloor', 'caution',
      `Your goal would put you below your BMR, so I raised the target to ${num(autoKcal)} kcal. Moving more is the safer way to lose faster.`);
  } else {
    kcalSteps.push({ label: 'Rounded', expr: 'To the nearest 10', value: `${num(autoKcal)} kcal` });
  }

  let kcalValue = autoKcal;
  const kcalOverridden = isNumber(overrides.kcal);
  if (kcalOverridden) {
    kcalValue = Math.min(Math.max(overrides.kcal, Math.ceil(rawBmr)), MAX_KCAL);
    if (kcalValue !== overrides.kcal)
      warn('overrideRaised', 'caution', `Your own target of ${num(overrides.kcal)} kcal is now below your BMR, so I'm using ${num(kcalValue)}.`);
  }
  const kcal = { value: kcalValue, auto: autoKcal, overridden: kcalOverridden, steps: kcalSteps };

  // Macros. Protein first, then fat, and carbs take what is left.
  const cappedWeight = weightAtBmi(30, heightCm);
  const proteinWeight = Math.min(weightKg, cappedWeight);
  const pick = (key, auto, steps) => {
    const overridden = isNumber(overrides[key]);
    return { value: overridden ? overrides[key] : auto, auto, overridden, steps };
  };

  const proteinSteps = [];
  if (proteinWeight < weightKg)
    proteinSteps.push({ label: 'Weight used', expr: 'Protein needs level off, so this stops at BMI 30', value: `${num(proteinWeight, 1)} kg` });
  const autoProtein = Math.round(proteinWeight * goal.protein);
  proteinSteps.push({ label: `For "${goal.name.toLowerCase()}"`, expr: `${num(proteinWeight, 1)} kg × ${goal.protein} g`, value: `${num(autoProtein)} g` });
  const protein = pick('protein', autoProtein, proteinSteps);

  const autoFat = Math.round((kcalValue * FAT_SHARE) / 9);
  const fat = pick('fat', autoFat, [
    { label: `${FAT_SHARE * 100}% of your calories`, expr: `${num(kcalValue)} × ${FAT_SHARE}`, value: `${num(kcalValue * FAT_SHARE)} kcal` },
    { label: 'Fat has 9 kcal per gram', expr: `${num(kcalValue * FAT_SHARE)} ÷ 9`, value: `${num(autoFat)} g` },
  ]);

  const left = kcalValue - protein.value * 4 - fat.value * 9;
  const autoCarbs = Math.max(0, Math.round(left / 4));
  const carbs = pick('carbs', autoCarbs, [
    { label: 'Calories left after protein and fat', expr: `${num(kcalValue)} − ${num(protein.value * 4)} − ${num(fat.value * 9)}`, value: `${num(Math.max(0, left))} kcal` },
    { label: 'Carbs have 4 kcal per gram', expr: `${num(Math.max(0, left))} ÷ 4`, value: `${num(autoCarbs)} g` },
  ]);

  const macroKcal = protein.value * 4 + fat.value * 9 + carbs.value * 4;
  if (Math.abs(macroKcal - kcalValue) > 25)
    warn('macroMismatch', 'caution', `Your protein, fat and carbs add up to ${num(macroKcal)} kcal, but your calorie target is ${num(kcalValue)}.`);

  const sodium = pick('sodium', SODIUM_LIMIT, [
    { label: 'WHO limit for adults', expr: 'About 5 g of salt, just under a teaspoon', value: `under ${num(SODIUM_LIMIT)} mg` },
  ]);
  if (sodium.value > SODIUM_LIMIT)
    warn('sodiumHigh', 'caution', `Your sodium limit is above the WHO advice of ${num(SODIUM_LIMIT)} mg.`);
  const potassium = pick('potassium', POTASSIUM_GOAL, [
    { label: 'WHO goal for adults', expr: 'From food such as daal, potatoes, yogurt and fruit', value: `at least ${num(POTASSIUM_GOAL)} mg` },
  ]);

  // Pace, goal weight and safety
  const dailyGap = kcalValue - maintenance;
  const weeklyKg = (dailyGap * 7) / KCAL_PER_KG;
  const fastest = Math.min(weightKg * 0.01, 0.9);
  if (-weeklyKg > fastest)
    warn('tooFast', 'danger', `This would lose about ${num(-weeklyKg, 1)} kg a week, which is too fast for your weight. Keep it under ${num(fastest, 1)} kg.`);
  if (kcalValue < 1200)
    warn('veryLow', 'caution', 'Under 1,200 kcal it is hard to get enough nutrients. Please check this target with a doctor.');

  if (kcalOverridden && ((profile.goal === 'lose' && dailyGap >= 0) || (profile.goal === 'gain' && dailyGap <= 0)))
    warn('overrideDirection', 'caution',
      `Your own target of ${num(kcalValue)} kcal won't make you ${profile.goal === 'lose' ? 'lose' : 'gain'} weight, because maintenance is ${num(maintenance)}. The calculated target is ${num(autoKcal)}.`);

  let weeksToGoal = null;
  if (isNumber(goalWeightKg)) {
    const toGo = goalWeightKg - weightKg;
    const unsafeGoal = bmiOf(goalWeightKg, heightCm) < UNDERWEIGHT_BMI;
    if (unsafeGoal)
      warn('goalUnderweight', 'danger',
        `A goal of ${num(goalWeightKg, 1)} kg is underweight for your height. Healthy starts at about ${num(Math.ceil(healthyMin * 10) / 10, 1)} kg.`);
    if ((profile.goal === 'lose' && toGo >= 0) || (profile.goal === 'gain' && toGo <= 0))
      warn('goalDirection', 'caution',
        `Your goal is to ${profile.goal === 'lose' ? 'lose' : 'gain'} weight, but your goal weight is ${toGo === 0 ? 'the same as' : toGo > 0 ? 'above' : 'below'} your weight now.`);
    // No countdown towards losing down to an underweight goal.
    else if (toGo !== 0 && !(unsafeGoal && toGo < 0) && Math.sign(toGo) === Math.sign(weeklyKg) && Math.abs(weeklyKg) >= 0.05)
      weeksToGoal = Math.ceil(toGo / weeklyKg);
  }
  if (profile.goal === 'recomp')
    warn('strength', 'info', 'This goal only works with strength training. Aim for 2-4 sessions a week, or you will mostly just maintain.');
  if (profile.goal === 'gain')
    warn('strength', 'info', 'The extra calories only become muscle if you strength train. Without it, most of the gain is fat.');

  // Body fat does not change the target (Mifflin-St Jeor ignores it). It is a cross-check.
  let bodyComp = null;
  const estimated = !isNumber(bodyFat);
  const fatPercent = estimated ? estimateBodyFat(profile) : bodyFat;
  if (fatPercent !== null) {
    const leanKg = weightKg * (1 - fatPercent / 100);
    bodyComp = { fatPercent, estimated, leanKg, fatKg: weightKg - leanKg, katchBmr: Math.round(370 + 21.6 * leanKg) };
  }

  const order = { danger: 0, caution: 1, info: 2 };
  warnings.sort((a, b) => order[a.level] - order[b.level]);
  return { bmi, bmr, maintenance, formulaMaintenance, kcal, protein, fat, carbs, sodium, potassium, macroKcal, weeklyKg, weeksToGoal, bodyComp, warnings };
}
