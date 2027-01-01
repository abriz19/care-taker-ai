import { Global, Module } from "@nestjs/common";

import { MailClient } from "./mail-client.service";

@Global()
@Module({ providers: [MailClient], exports: [MailClient] })
export class MailModule {}
