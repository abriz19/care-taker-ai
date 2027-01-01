import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { CqrsModule } from "@nestjs/cqrs";

import { CONFIGS } from "@config";
import { AiModule } from "@infrastructure/ai";
import { AuthModule, FirebaseGuard } from "@infrastructure/auth";
import { AllExceptionsFilter } from "@infrastructure/errors";
import { GraphQLModule } from "@infrastructure/graphql";
import { MailModule } from "@infrastructure/mail";
import { PrismaModule } from "@infrastructure/prisma";
import { StorageModule } from "@infrastructure/storage";
import { MODULES } from "../modules";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: CONFIGS }),
    CqrsModule.forRoot(),
    GraphQLModule,
    PrismaModule,
    AuthModule,
    AiModule,
    MailModule,
    StorageModule,
    ...MODULES,
  ],
  providers: [
    { provide: APP_GUARD, useClass: FirebaseGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
