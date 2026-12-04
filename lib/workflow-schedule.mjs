const allDays = [0, 1, 2, 3, 4, 5, 6];
const presets = {
  'Every day at 09:00': [540, allDays], 'Weekdays at 09:00': [540, [1, 2, 3, 4, 5]],
  'Mondays at 09:00': [540, [1]], 'Mon, Wed, Fri at 10:00': [600, [1, 3, 5]]
};

export function parseWorkflowSchedule(expression) {
  if (Object.hasOwn(presets, expression)) return presets[expression];
  const invalid = () => { throw Object.assign(new Error('Use a daily or weekly time, for example 30 9 * * 1-5.'), {status:400}); };
  const match = /^Cron (\d{1,2}) (\d{1,2}) \* \* (\*|[0-6](?:[-,][0-6])*)$/.exec(expression);
  if (!match || +match[1] > 59 || +match[2] > 23) invalid();
  const minute = +match[2] * 60 + +match[1];
  if (match[3] === '*') return [minute, allDays];
  const selected = new Set();
  for (const part of match[3].split(',')) {
    const ends = part.split('-').map(Number);
    const last = ends[1] ?? ends[0];
    if (ends.length > 2 || ends[0] > last) invalid();
    for (let day=ends[0]; day<=last; day++) selected.add(day);
  }
  return [minute, [...selected].sort()];
}
