export interface CronPreset {
  label: string;
  expression: string;
  description: string;
}

export const CRON_PRESETS: CronPreset[] = [
  { label: 'Hourly', expression: '0 * * * *', description: 'At minute 0 of every hour' },
  { label: 'Every 6 hours', expression: '0 */6 * * *', description: 'Every 6 hours on the hour' },
  { label: 'Every 12 hours', expression: '0 */12 * * *', description: 'Every 12 hours on the hour' },
  { label: 'Daily (Midnight)', expression: '0 0 * * *', description: 'Every day at 00:00' },
  { label: 'Weekly (Sunday)', expression: '0 0 * * 0', description: 'Every Sunday at 00:00' },
];

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  const parts = field.split(',');

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) return null;

    if (trimmed === '*') {
      for (let i = min; i <= max; i++) values.add(i);
      continue;
    }

    const stepMatch = /^(\*|\d+-\d+)\/(\d+)$/.exec(trimmed);
    if (stepMatch) {
      const step = Number(stepMatch[2]);
      if (!Number.isInteger(step) || step <= 0) return null;
      let start = min;
      let end = max;
      if (stepMatch[1] !== '*') {
        const [a, b] = stepMatch[1].split('-').map(Number);
        if (a < min || b > max || a > b) return null;
        start = a;
        end = b;
      }
      for (let i = start; i <= end; i += step) values.add(i);
      continue;
    }

    const rangeMatch = /^(\d+)-(\d+)$/.exec(trimmed);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) {
        return null;
      }
      for (let i = a; i <= b; i++) values.add(i);
      continue;
    }

    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n < min || n > max) return null;
      values.add(n);
      continue;
    }

    return null;
  }

  return values.size > 0 ? values : null;
}

interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

export function parseCronExpression(expression: string): ParsedCron | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;

  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const daysOfMonth = parseCronField(fields[2], 1, 31);
  const months = parseCronField(fields[3], 1, 12);
  const daysOfWeek = parseCronField(fields[4], 0, 7);

  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeek) {
    return null;
  }

  // Normalize Sunday 7 -> 0
  if (daysOfWeek.has(7)) {
    daysOfWeek.add(0);
    daysOfWeek.delete(7);
  }

  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function validateCronExpression(expression: string): {
  valid: boolean;
  nextRunAt: string | null;
  error?: string;
} {
  const parsed = parseCronExpression(expression);
  if (!parsed) {
    return {
      valid: false,
      nextRunAt: null,
      error: 'Use standard 5-field cron format: minute hour day month weekday (e.g. 0 */6 * * *).',
    };
  }
  const nextRunAt = computeNextRun(expression, new Date());
  if (!nextRunAt) {
    return {
      valid: false,
      nextRunAt: null,
      error: 'Cron expression does not match any date in the next 365 days.',
    };
  }
  return { valid: true, nextRunAt };
}

export function matchesCronAt(parsed: ParsedCron, date: Date): boolean {
  const m = date.getMinutes();
  const h = date.getHours();
  const dom = date.getDate();
  const mon = date.getMonth() + 1;
  const dow = date.getDay();

  return (
    parsed.minutes.has(m) &&
    parsed.hours.has(h) &&
    parsed.daysOfMonth.has(dom) &&
    parsed.months.has(mon) &&
    parsed.daysOfWeek.has(dow)
  );
}

export function computeNextRun(expression: string, fromDate = new Date()): string | null {
  const parsed = parseCronExpression(expression);
  if (!parsed) return null;

  const candidate = new Date(fromDate.getTime());
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  // Search up to 366 days minute-by-minute efficiently (max ~527,040 steps, fast in V8; skip non-matching days/hours)
  const maxDate = new Date(fromDate.getTime() + 366 * 24 * 60 * 60 * 1000);

  while (candidate <= maxDate) {
    if (!parsed.months.has(candidate.getMonth() + 1)) {
      candidate.setMonth(candidate.getMonth() + 1, 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    if (!parsed.daysOfMonth.has(candidate.getDate()) || !parsed.daysOfWeek.has(candidate.getDay())) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    if (!parsed.hours.has(candidate.getHours())) {
      candidate.setHours(candidate.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!parsed.minutes.has(candidate.getMinutes())) {
      candidate.setMinutes(candidate.getMinutes() + 1, 0, 0);
      continue;
    }
    return candidate.toISOString();
  }

  return null;
}
