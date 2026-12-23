import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { PUBLIC_METADATA_KEY } from "./decorators";
import { getRequest } from "./request";
import { TokenVerifier } from "./token-verifier.service";

/** Global: every operation needs a valid token unless it is @Public(). */
@Injectable()
export class FirebaseGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenVerifier: TokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      PUBLIC_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const request = getRequest(context);
    const token = /^Bearer (\S+)$/i.exec(
      request.headers.authorization ?? "",
    )?.[1];
    if (!token) throw new UnauthorizedException("Sign in to continue.");

    request.user = await this.tokenVerifier.verify(token);

    return true;
  }
}
