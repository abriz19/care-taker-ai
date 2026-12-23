import { Global, Module } from "@nestjs/common";
import { createRemoteJWKSet } from "jose";

import {
  FIREBASE_JWKS,
  FIREBASE_JWKS_URL,
  TokenVerifier,
} from "./token-verifier.service";

@Global()
@Module({
  providers: [
    TokenVerifier,
    {
      provide: FIREBASE_JWKS,
      // Fetched on first use and cached, so the app starts offline.
      useFactory: () => createRemoteJWKSet(new URL(FIREBASE_JWKS_URL)),
    },
  ],
  exports: [TokenVerifier],
})
export class AuthModule {}
