import type { ClarificationKey } from "@prisma/client";

import { QUESTIONS, type ClarificationKind } from "../domain";

export interface ClarificationView {
  id: string;
  question: string;
  kind: ClarificationKind;
  answer: string | null;
}

export const toClarificationView = ({
  id,
  key,
  answer,
}: {
  id: string;
  key: ClarificationKey;
  answer: string | null;
}): ClarificationView => ({
  id,
  question: QUESTIONS[key].text,
  kind: QUESTIONS[key].kind,
  answer,
});
