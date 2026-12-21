import type { MyJob } from './api'

/** The visits to do come first, in the order the office gave them; finished ones sink to the bottom. Anything else is not shown. */
export function inDayOrder(jobs: MyJob[]): { todo: MyJob[]; done: MyJob[] } {
  return {
    todo: jobs.filter((job) => job.status === 'scheduled'),
    done: jobs.filter((job) => job.status === 'completed'),
  }
}
