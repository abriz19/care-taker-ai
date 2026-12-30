import { ParseUUIDPipe } from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import {
  Args,
  ID,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from "@nestjs/graphql";

import { CurrentUser, type AuthUser } from "@infrastructure/auth";
import {
  AnswerClarificationsCommand,
  CreatePhotoUploadCommand,
  SubmitMaintenanceRequestCommand,
} from "../../commands";
import {
  FindMyRequestQuery,
  FindMyRequestsQuery,
  FindMyUnitsQuery,
} from "../../queries";
import { RequestPhotosService } from "../../services/request-photos.service";
import type { TenantRequest } from "../../services/tenant-request.service";
import { AnswerClarificationsInput } from "../input-types/answer-clarifications.input";
import { SubmitMaintenanceRequestInput } from "../input-types/submit-maintenance-request.input";
import { PhotoUploadModel } from "../object-types/photo-upload.model";
import { RequestPhotoModel } from "../object-types/request-photo.model";
import { TenantMaintenanceRequestModel } from "../object-types/tenant-maintenance-request.model";
import { UnitModel } from "../object-types/unit.model";

@Resolver(() => TenantMaintenanceRequestModel)
export class TenantMaintenanceRequestResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly requestPhotos: RequestPhotosService,
  ) {}

  @Query(() => [UnitModel])
  myUnits(@CurrentUser() user: AuthUser): Promise<UnitModel[]> {
    return this.queryBus.execute(new FindMyUnitsQuery(user));
  }

  @Query(() => [TenantMaintenanceRequestModel], {
    description: "The newest 50.",
  })
  myMaintenanceRequests(
    @CurrentUser() user: AuthUser,
  ): Promise<TenantMaintenanceRequestModel[]> {
    return this.queryBus.execute(new FindMyRequestsQuery(user));
  }

  @Query(() => TenantMaintenanceRequestModel)
  myMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.queryBus.execute(new FindMyRequestQuery(user, id));
  }

  @Mutation(() => PhotoUploadModel, {
    description:
      "A place for one JPEG of at most 4 MB. The link works for 10 minutes.",
  })
  createPhotoUpload(@CurrentUser() user: AuthUser): Promise<PhotoUploadModel> {
    return this.commandBus.execute(new CreatePhotoUploadCommand(user));
  }

  @Mutation(() => TenantMaintenanceRequestModel)
  submitMaintenanceRequest(
    @CurrentUser() user: AuthUser,
    @Args("input") input: SubmitMaintenanceRequestInput,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.commandBus.execute(
      new SubmitMaintenanceRequestCommand(user, input),
    );
  }

  @Mutation(() => TenantMaintenanceRequestModel, {
    description:
      "Every open question once. The same answers again return the request as it is now. An answer that shows a danger raises the request in every state.",
  })
  answerClarifications(
    @CurrentUser() user: AuthUser,
    @Args("input") input: AnswerClarificationsInput,
  ): Promise<TenantMaintenanceRequestModel> {
    return this.commandBus.execute(
      new AnswerClarificationsCommand(user, input),
    );
  }

  /** A field of its own, so that links are signed only when asked for, and after any transaction. */
  @ResolveField(() => [RequestPhotoModel])
  photos(
    @Parent() { id, photos }: TenantRequest,
  ): Promise<RequestPhotoModel[]> {
    return this.requestPhotos.linksTo(id, photos);
  }
}
