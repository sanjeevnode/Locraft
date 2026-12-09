// Runs the regex tools off the page's main thread. The page stops this worker when a pattern takes too long,
// so a pattern that backtracks for ever cannot freeze the tab. Nothing leaves the device.
import { runJob, type RegexJob } from './dev-encoding-regex';

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: RegexJob }>) => void) | null; postMessage: (m: unknown) => void };
scope.onmessage = (e) => {
  const { id, job } = e.data;
  try {
    scope.postMessage({ id, result: runJob(job) });
  } catch (err) {
    scope.postMessage({ id, result: { message: { tone: 'danger', title: 'Something went wrong', text: String((err as Error)?.message || err) } } });
  }
};
