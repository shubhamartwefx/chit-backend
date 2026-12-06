import { S3Client } from '@aws-sdk/client-s3';
import { env } from '../../config/env';

let client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (client) return client;

  const config: ConstructorParameters<typeof S3Client>[0] = {
    region: env.AWS_REGION,
  };

  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    config.credentials = {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    };
  }

  client = new S3Client(config);
  return client;
}
