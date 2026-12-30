import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Configuration } from "@config";
import type { AuthUser } from "./auth-user";

export const FIREBASE_JWKS = Symbol("FIREBASE_JWKS");

export const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

/** Verifies Firebase ID tokens with Google's public keys; needs no credentials. */
@Injectable()
export class TokenVerifier {
  constructor(
    @Inject(FIREBASE_JWKS) private readonly keys: JWTVerifyGetKey,
    private readonly config: ConfigService<Configuration, true>,
  ) {}

  async verify(token: string): Promise<AuthUser> {
    const projectId = this.config.get("auth.firebaseProjectId", {
      infer: true,
    });
    if (!projectId) {
      throw new ServiceUnavailableException("Sign-in is not configured.");
    }

    try {
      const { payload } = await jwtVerify(token, this.keys, {
        algorithms: ["RS256"],
        audience: projectId,
        issuer: `https://securetoken.google.com/${projectId}`,
        requiredClaims: ["sub", "exp"],
      });
      if (!payload.sub) throw new errors.JWTInvalid("Empty subject");

      return {
        firebaseUid: payload.sub,
        ...(typeof payload.email === "string" && { email: payload.email }),
        emailVerified: payload.email_verified === true,
        // In whole seconds, like every time in a token.
        ...(Number.isSafeInteger(payload.auth_time) && {
          signedInAt: new Date(Number(payload.auth_time) * 1000),
        }),
      };
    } catch (error) {
      if (
        error instanceof errors.JOSEError &&
        !(error instanceof errors.JWKSTimeout)
      ) {
        throw new UnauthorizedException("Your session is invalid or expired.", {
          cause: error,
        });
      }

      throw new ServiceUnavailableException("Could not verify the session.", {
        cause: error,
      });
    }
  }
}
