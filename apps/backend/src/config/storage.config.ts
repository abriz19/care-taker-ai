import { registerAs } from "@nestjs/config";
import { IsOptional, IsString } from "class-validator";

import { validateConfig } from "./validate-config";

export interface StorageConfig {
  /** Empty when photo uploads are off. */
  bucket: string;
}

class StorageEnvironmentVariables {
  @IsString()
  @IsOptional()
  STORAGE_BUCKET?: string;
}

export const storageConfig = registerAs("storage", (): StorageConfig => {
  const env = validateConfig(process.env, StorageEnvironmentVariables);

  // The storage package's own variables. One sends every request, photos
  // included, to another address. The other makes Google's auth library print
  // its requests and the answers, the one with the access token included. It
  // reads that one when it is loaded, so ObjectStorage loads the package only
  // after this has run.
  delete process.env.STORAGE_EMULATOR_HOST;
  delete process.env.GOOGLE_SDK_NODE_LOGGING;

  return { bucket: env.STORAGE_BUCKET?.trim() ?? "" };
});
