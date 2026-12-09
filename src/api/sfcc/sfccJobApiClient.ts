import { APIRequestContext } from '@playwright/test';
import { BaseApiClient } from '../common/baseApiClient';
import { SfccSettings } from './sfccConfig';
import { SfccJobExecution } from './sfccJobTypes';

/**
 * SCAPI Jobs API. Postman: "SFCC --- SCAPI --- OMS" → "Job Execution" and
 * "Job Execution Status". The token needs the `sfcc.jobs.rw` scope. No assertions.
 */
export class SfccJobApiClient extends BaseApiClient {
  constructor(request: APIRequestContext) {
    super(request, 'SFCC');
  }

  /**
   * `POST /operation/jobs/v1/organizations/{organizationId}/jobs/{jobId}/executions` with `{}`.
   * Returns `null` when SCAPI answers 400 "Job Already Running" (another run started the job),
   * so the caller can wait and start it again.
   */
  async startJobExecution(jobId: string, accessToken: string): Promise<SfccJobExecution | null> {
    const response = await this.request.post(this.executionsUrl(jobId), {
      headers: this.headers(accessToken),
      data: {},
    });
    if (response.status() === 400) {
      const body = await response.text().catch(() => '');
      if (/job-already-running|already running/i.test(body)) return null;
    }
    return (await this.readJson(response, `start job ${jobId}`)) as SfccJobExecution;
  }

  /** `GET /operation/jobs/v1/organizations/{organizationId}/jobs/{jobId}/executions/{id}`. */
  async getJobExecution(
    jobId: string,
    executionId: string,
    accessToken: string,
  ): Promise<SfccJobExecution> {
    const response = await this.request.get(
      `${this.executionsUrl(jobId)}/${encodeURIComponent(executionId)}`,
      { headers: this.headers(accessToken) },
    );
    return (await this.readJson(
      response,
      `job ${jobId} execution ${executionId}`,
    )) as SfccJobExecution;
  }

  private executionsUrl(jobId: string): string {
    return (
      `${SfccSettings.apiBaseUrl}/operation/jobs/v1/organizations/` +
      `${encodeURIComponent(SfccSettings.organizationId)}/jobs/${encodeURIComponent(jobId)}/executions`
    );
  }

  private headers(accessToken: string) {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }
}
