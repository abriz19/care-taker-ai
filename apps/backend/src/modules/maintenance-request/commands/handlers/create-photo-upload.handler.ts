import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UserRole } from "@prisma/client";

import { UserAccessService } from "@shared/user";
import {
  RequestPhotosService,
  type PhotoUpload,
} from "../../services/request-photos.service";
import { CreatePhotoUploadCommand } from "../impl/create-photo-upload.command";

@CommandHandler(CreatePhotoUploadCommand)
export class CreatePhotoUploadHandler implements ICommandHandler<CreatePhotoUploadCommand> {
  constructor(
    private readonly userAccess: UserAccessService,
    private readonly photos: RequestPhotosService,
  ) {}

  async execute({ user }: CreatePhotoUploadCommand): Promise<PhotoUpload> {
    const userId = await this.userAccess.requireRole(user, UserRole.TENANT);

    return this.photos.createUpload(userId);
  }
}
