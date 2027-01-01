import { registerAs } from "@nestjs/config";
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
} from "class-validator";

import { validateConfig } from "./validate-config";

const DEFAULT_PORT = 465;
const REQUIRED = [
  "MAIL_HOST",
  "MAIL_USER",
  "MAIL_PASSWORD",
  "MAIL_FROM",
  "WEB_URL",
] as const;

export interface MailConfig {
  /** False when a setting is missing: nobody is emailed, and the history says so. */
  isOn: boolean;
  /** True when not even one setting is there, so nobody tried to set email up. */
  isEmpty: boolean;
  /** The names of the settings that are not there. */
  missing: string[];
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  /** Where the links in an email lead, without a slash at the end. */
  webUrl: string;
}

class MailEnvironmentVariables {
  @IsString()
  @IsOptional()
  MAIL_HOST?: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  MAIL_PORT?: number;

  @IsString()
  @IsOptional()
  MAIL_USER?: string;

  @IsString()
  @IsOptional()
  MAIL_PASSWORD?: string;

  @IsEmail()
  @IsOptional()
  MAIL_FROM?: string;

  @IsUrl({
    protocols: ["http", "https"],
    require_protocol: true,
    require_tld: false,
    allow_query_components: false,
    allow_fragments: false,
    disallow_auth: true,
  })
  @IsOptional()
  WEB_URL?: string;
}

/** An empty line in a settings file means "not set", also for the port and the addresses. */
const given = (name: keyof MailEnvironmentVariables): string | undefined =>
  process.env[name]?.trim() || undefined;

export const mailConfig = registerAs("mail", (): MailConfig => {
  const env = validateConfig(
    {
      MAIL_HOST: given("MAIL_HOST"),
      MAIL_PORT: given("MAIL_PORT"),
      MAIL_USER: given("MAIL_USER"),
      MAIL_PASSWORD: given("MAIL_PASSWORD"),
      MAIL_FROM: given("MAIL_FROM"),
      WEB_URL: given("WEB_URL"),
    },
    MailEnvironmentVariables,
  );
  const missing = REQUIRED.filter((name) => !env[name]);

  return {
    isOn: missing.length === 0,
    isEmpty: missing.length === REQUIRED.length,
    missing,
    port: env.MAIL_PORT ?? DEFAULT_PORT,
    host: env.MAIL_HOST ?? "",
    user: env.MAIL_USER ?? "",
    password: env.MAIL_PASSWORD ?? "",
    from: env.MAIL_FROM ?? "",
    webUrl: env.WEB_URL?.replace(/\/+$/, "") ?? "",
  };
});
