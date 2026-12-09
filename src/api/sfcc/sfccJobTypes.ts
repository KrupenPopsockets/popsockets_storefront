/**
 * SCAPI Jobs API (`operation/jobs/v1`) job execution, as returned by "Job Execution" and
 * "Job Execution Status". Only the fields the flow reads are typed.
 */
export type SfccJobExecution = {
  /** Execution id, used by "Job Execution Status". */
  id: string;
  jobId?: string;
  /** `pending` | `running` | `finished` | `aborted` */
  executionStatus?: string;
  /** `OK` | `ERROR` | `RUNNING` | `PENDING` | ... */
  status?: string;
  exitStatus?: { code?: string; message?: string; status?: string };
  startTime?: string;
  endTime?: string;
  duration?: number;
};
