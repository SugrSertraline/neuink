// Local only. Only aggregate the numeric measurements from the latest session.
const fs = require('node:fs');
const path = require('node:path');
const dir = process.argv[2] || path.join(process.env.NEUINK_DEV_DATA_DIR || path.resolve(__dirname, '../../../portable/data'), 'logs');
const samples = [];
for (const file of ['performance.previous.jsonl', 'performance.jsonl']) {
  const source = path.join(dir, file);
  if (!fs.existsSync(source)) continue;
  for (const line of fs.readFileSync(source, 'utf8').split('\n')) {
    if (!line) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; } // concurrent append
    if (row.op === 'session.start') samples.length = 0;
    samples.push(row);
  }
}
if (!samples.length) throw Error('No performance samples. Pass the log directory as the first argument.');
const groups = new Map();
for (const row of samples) {
  if (!groups.has(row.op)) groups.set(row.op, []);
  groups.get(row.op).push(row);
}
console.log('Session seconds', ((samples.at(-1).at - samples[0].at) / 1000).toFixed(1));
console.table([...groups].map(([op, rows]) => {
  const times = rows.map(row => row.ms).sort((a,b) => a-b);
  return { op, count: times.length, failedOrCancelled: rows.filter(row => !row.ok).length,
    p95ms: times[Math.ceil(times.length * .95) - 1], maxMs: times.at(-1), lastValue: rows.at(-1).value };
}).sort((a,b) => b.maxMs - a.maxMs));
