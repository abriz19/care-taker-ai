import { Command } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { PhotoUpload } from "../../services/request-photos.service";

export class CreatePhotoUploadCommand extends Command<PhotoUpload> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
