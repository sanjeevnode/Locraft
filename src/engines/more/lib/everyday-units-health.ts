// Pure maths for the Health tools in the everyday-units batch: BMI, calories and running pace.
// Every function here is unit tested; the engines only add labels and checks.

export const KG_PER_LB = 0.45359237;
export const M_PER_IN = 0.0254;
export const KM_PER_MI = 1.609344;

// ---------- BMI ----------

/** Body mass index: weight in kilograms over height in metres squared. */
export const bmi = (kg: number, m: number) => kg / (m * m);

/** WHO adult categories, judged on the BMI rounded to one decimal (the number people see). */
export function bmiCategory(value: number): { name: string; detail: string } {
  const r = Math.round(value * 10) / 10;
  if (r < 16) return { name: 'Underweight', detail: 'Severe thinness (under 16)' };
  if (r < 17) return { name: 'Underweight', detail: 'Moderate thinness (16 to 16.9)' };
  if (r < 18.5) return { name: 'Underweight', detail: 'Mild thinness (17 to 18.4)' };
  if (r < 25) return { name: 'Normal weight', detail: 'Normal range (18.5 to 24.9)' };
  if (r < 30) return { name: 'Overweight', detail: 'Pre-obesity (25 to 29.9)' };
  if (r < 35) return { name: 'Obesity class I', detail: 'Obesity class I (30 to 34.9)' };
  if (r < 40) return { name: 'Obesity class II', detail: 'Obesity class II (35 to 39.9)' };
  return { name: 'Obesity class III', detail: 'Obesity class III (40 or more)' };
}

/** The weights (kg) that give a BMI from 18.5 to 24.9 at this height. */
export const healthyRange = (m: number): [number, number] => [18.5 * m * m, 24.9 * m * m];

// ---------- calories ----------

export const ACTIVITY: { id: string; label: string; short: string; factor: number }[] = [
  { id: 'sedentary', label: 'Sedentary: little or no exercise', short: 'Sedentary', factor: 1.2 },
  { id: 'light', label: 'Light: exercise 1 to 3 days a week', short: 'Lightly active', factor: 1.375 },
  { id: 'moderate', label: 'Moderate: exercise 3 to 5 days a week', short: 'Moderate', factor: 1.55 },
  { id: 'active', label: 'Very active: hard exercise 6 to 7 days a week', short: 'Very active', factor: 1.725 },
  { id: 'extra', label: 'Extra active: hard daily exercise and a physical job', short: 'Extra active', factor: 1.9 },
];

/** Mifflin–St Jeor basal metabolic rate in kcal a day (weight kg, height cm, age years). */
export function mifflin(sex: 'male' | 'female', kg: number, cm: number, age: number): number {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161);
}

/** Daily targets around maintenance: 250 kcal a day is about 0.25 kg (0.5 lb) a week; 500 kcal about 0.5 kg (1 lb). */
export function calorieTargets(maintenance: number) {
  return { maintenance, mildLoss: maintenance - 250, loss: maintenance - 500, mildGain: maintenance + 250, gain: maintenance + 500 };
}

// ---------- running ----------

/**
 * Reads a time or a pace typed as "h:mm:ss", "mm:ss" or plain minutes ("50", "4.5"). Returns seconds, or null
 * when the text is not a time. Parts after the first may not be 60 or more ("5:75" is a typo, not 6:15).
 */
export function parseDuration(text: string): number | null {
  const s = text.trim().replace(/\s+/g, '');
  if (!s) return null;
  if (!s.includes(':')) {
    const n = Number(s);
    return /^\d*\.?\d+$/.test(s) && Number.isFinite(n) ? n * 60 : null;
  }
  const parts = s.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d*\.?\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.slice(1).some((n) => n >= 60)) return null;
  return nums.reduce((total, n) => total * 60 + n, 0);
}

/** Seconds as "m:ss" or "h:mm:ss", rounded to the nearest second. */
export function clockTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Riegel's estimate of the time for distance d2, from a time t1 over distance d1: t1 × (d2 / d1)^1.06. */
export const riegel = (t1: number, d1: number, d2: number) => t1 * (d2 / d1) ** 1.06;

export const RACES: { id: string; name: string; km: number }[] = [
  { id: '5k', name: '5K', km: 5 },
  { id: '10k', name: '10K', km: 10 },
  { id: 'half', name: 'Half marathon', km: 21.0975 },
  { id: 'marathon', name: 'Marathon', km: 42.195 },
];

/** How many splits a distance has: one per whole km or mile, plus one for a part left over. */
export const splitCount = (distance: number) => {
  const whole = Math.floor(distance + 1e-9);
  return whole + (distance - whole > 1e-6 ? 1 : 0);
};

/**
 * Even-pace splits for each whole km or mile, plus the last part split. Distance and pace use the same unit.
 * Returns nothing past `limit` splits, so a typo such as a 100,000-hour time cannot freeze the page.
 */
export function splits(distance: number, pace: number, limit = 1000): { at: number; split: number; elapsed: number }[] {
  if (!(distance > 0) || splitCount(distance) > limit) return [];
  const out: { at: number; split: number; elapsed: number }[] = [];
  const whole = Math.floor(distance + 1e-9);
  for (let i = 1; i <= whole; i++) out.push({ at: i, split: pace, elapsed: pace * i });
  const rest = distance - whole;
  if (rest > 1e-6) out.push({ at: distance, split: pace * rest, elapsed: pace * distance });
  return out;
}
