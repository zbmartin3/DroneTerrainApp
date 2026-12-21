/** Local calendar date and 24-hour clock for a job-history row. */
export function dateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

/** First 8 characters of a job id, matching the runtime/jobs folder prefix. */
export function shortJobId(jobId: string): string {
  return jobId.slice(0, 8);
}
