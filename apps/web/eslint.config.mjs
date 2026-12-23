import base, { restrictEnvAccess } from "@abriz/config/eslint/base";
import nextjs from "@abriz/config/eslint/nextjs";
import react from "@abriz/config/eslint/react";

export default [...base, ...react, ...nextjs, restrictEnvAccess];
