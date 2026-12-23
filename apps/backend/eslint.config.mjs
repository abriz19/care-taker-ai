import { join } from "node:path";

import nestjs, { layerBoundaries } from "@abriz/config/eslint/nestjs";

export default [...nestjs, layerBoundaries(join(import.meta.dirname, "src"))];
