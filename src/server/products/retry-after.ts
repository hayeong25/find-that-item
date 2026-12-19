export type RetryAfter = { seconds: number } | { timestamp: string };

export function parseRetryAfter(header: string | null, time = Date.now()): RetryAfter | undefined {
  if (!header) return undefined;
  if (/^[0-9]+$/.test(header)) {
    const seconds = Number(header);
    return Number.isSafeInteger(seconds) && seconds <= 2_147_483_647 ? { seconds } : undefined;
  }

  const obsolete = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-([A-Z][a-z]{2})-(\d{2}) (\d{2}:\d{2}:\d{2}) GMT$/.exec(header);
  let utc = header;
  if (obsolete) {
    const [, day, month, shortYear, clock] = obsolete;
    const limit = new Date(time);
    limit.setUTCFullYear(limit.getUTCFullYear() + 50);
    let year = Math.floor(limit.getUTCFullYear() / 100) * 100 + Number(shortYear);
    if (Date.parse(`${day} ${month} ${year} ${clock} GMT`) > +limit) year -= 100;
    utc = `${day} ${month} ${year} ${clock} GMT`;
  } else if (/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} (?: \d|\d{2}) \d{2}:\d{2}:\d{2} \d{4}$/.test(header)) {
    utc = `${header} GMT`;
  } else if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(header)) {
    return undefined;
  }

  const timestamp = Date.parse(utc);
  return Number.isFinite(timestamp) ? { timestamp: new Date(timestamp).toISOString() } : undefined;
}
