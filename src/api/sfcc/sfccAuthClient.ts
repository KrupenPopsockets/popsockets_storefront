import { APIRequestContext } from '@playwright/test';
import { BaseApiClient } from '../common/baseApiClient';
import { SfccSettings } from './sfccConfig';
import { SfccAccessToken } from './sfccOrderTypes';

/** Account Manager OAuth. Postman: "SFCC SCAPI" → "Access token". No assertions. */
export class SfccAuthClient extends BaseApiClient {
  constructor(request: APIRequestContext) {
    super(request, 'SFCC');
  }

  /** Client-credentials grant; client id/secret go in the Basic Authorization header. */
  async getAccessToken(): Promise<SfccAccessToken> {
    const credentials = Buffer.from(`${SfccSettings.clientId}:${SfccSettings.clientSecret}`);
    const response = await this.request.post(SfccSettings.tokenUrl, {
      headers: { Authorization: `Basic ${credentials.toString('base64')}` },
      form: { grant_type: 'client_credentials', scope: SfccSettings.scope },
    });
    const body = await this.readJson(response, 'access token');
    return {
      accessToken: String(body.access_token ?? ''),
      tokenType: String(body.token_type ?? ''),
      expiresIn: Number(body.expires_in ?? 0),
      scope: String(body.scope ?? ''),
    };
  }
}
