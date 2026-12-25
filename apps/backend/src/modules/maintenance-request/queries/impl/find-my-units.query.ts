import { Query } from "@nestjs/cqrs";

import type { AuthUser } from "@infrastructure/auth";
import type { UnitView } from "../../services/unit-view";

export class FindMyUnitsQuery extends Query<UnitView[]> {
  constructor(public readonly user: AuthUser) {
    super();
  }
}
