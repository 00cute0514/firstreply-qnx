export function replay(text: string, path: string, budgetUs: number) {
  if (!Number.isSafeInteger(budgetUs) || budgetUs <= 0)
    throw Error("Supply a positive budget in whole microseconds.");
  const samples: {
    openUs: number | null;
    readUs: number | null;
    totalUs: number;
    bytes: number;
    error: number | null;
  }[] = [];
  let start: number | undefined, opened: number | undefined;
  let previous = -1;
  let illustrative = false;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line.startsWith("# illustrative")) illustrative = true;
    if (line.startsWith("#") || !line.trim()) continue;
    const parts = /^FR1 (\d+) (probe|opened|reply|failed) (\S+) (\d+)$/.exec(line.trim());
    const bad = (why: string) => Error(`Trace line ${i + 1} • ${why}`);
    if (!parts) throw bad("Expected FR1 time_us event /path value.");
    const [, ts, event, node, val] = parts;
    const time = Number(ts),
      value = Number(val);
    if (node !== path) throw bad(`Path differs from ${path}.`);
    if (!Number.isSafeInteger(time) || !Number.isSafeInteger(value) || time < previous)
      throw bad("Use monotonic integer timestamps and values.");
    previous = time;
    if (event === "probe" && start === undefined && value === 0) start = time;
    else if (event === "opened" && start !== undefined && opened === undefined && value === 0)
      opened = time;
    else if (
      start !== undefined &&
      ((event === "reply" && opened !== undefined && value > 0) || event === "failed")
    ) {
      samples.push({
        openUs: opened === undefined ? null : opened - start,
        readUs: opened === undefined || event === "failed" ? null : time - opened,
        totalUs: time - start,
        bytes: event === "reply" ? value : 0,
        error: event === "failed" ? value : null,
      });
      start = undefined;
      opened = undefined;
    } else throw bad(`Unexpected ${event} or invalid value. Use serial probes.`);
  }
  if (start !== undefined || !samples.length)
    throw Error("Incomplete trace. Include a reply or failure for every probe.");
  const replies = samples.filter((s) => s.error === null);
  const worstUs = replies.length ? replies.reduce((max, s) => Math.max(max, s.totalUs), 0) : null;
  return {
    illustrative,
    budgetUs,
    samples,
    worstUs,
    failed: samples.length - replies.length,
    late: replies.filter((s) => s.totalUs > budgetUs).length,
  };
}
