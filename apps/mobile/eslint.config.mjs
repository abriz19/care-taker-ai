import base, { restrictEnvAccess } from "@abriz/config/eslint/base";
import react from "@abriz/config/eslint/react";

export default [...base, ...react, restrictEnvAccess];
