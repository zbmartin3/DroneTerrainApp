/** Stream model bytes to the parse worker without assembling the file on the renderer thread. */
export async function streamModel(
  url: string,
  worker: Worker,
  onProgress: (loaded: number, total: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error("The terrain model could not be read.");
  }
  const totalHeader = Number(response.headers.get("content-length") ?? "0");
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The terrain model could not be read.");
  let loaded = 0;
  while (!signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    loaded += copy.byteLength;
    worker.postMessage({ type: "bytes", buffer: copy.buffer }, [copy.buffer]);
    onProgress(loaded, total);
  }
  if (signal.aborted) {
    await reader.cancel();
    return;
  }
  if (loaded <= 0) throw new Error("The terrain model file is empty.");
  worker.postMessage({ type: "finish" });
}
