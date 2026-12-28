import type { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** A date-time string at UTC, such as 2019-12-03T09:54:33Z, compliant with the date-time format. */
  DateTime: { input: string; output: string; }
};

export type ActivityType =
  | 'ANSWERED'
  | 'MANAGER_REVIEWED'
  | 'PHOTO_SKIPPED'
  | 'SAFETY_CHECKED'
  | 'SUBMITTED'
  | 'TRIAGE_COMPLETED'
  | 'TRIAGE_FAILED'
  | 'TRIAGE_STARTED';

export type AnswerClarificationsInput = {
  /** One for every open question, 1 to 3. */
  answers: Array<ClarificationAnswerInput>;
  requestId: Scalars['ID']['input'];
};

export type Clarification = {
  __typename?: 'Clarification';
  answer?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  kind: ClarificationKind;
  question: Scalars['String']['output'];
};

export type ClarificationAnswerInput = {
  /** 1 to 500 characters for a TEXT question; YES, NO or NOT_SURE for a YES_NO question. A danger in up to 2000 characters still counts. */
  answer: Scalars['String']['input'];
  clarificationId: Scalars['ID']['input'];
};

export type ClarificationKind =
  | 'TEXT'
  | 'YES_NO';

export type DatabaseStatus =
  | 'DOWN'
  | 'UP';

export type Health = {
  __typename?: 'Health';
  database: DatabaseStatus;
  status: HealthStatus;
};

export type HealthStatus =
  | 'DEGRADED'
  | 'OK';

export type MaintenanceCategory =
  | 'APPLIANCE'
  | 'DOORS_WINDOWS_LOCKS'
  | 'ELECTRICAL'
  | 'GENERAL'
  | 'HEATING_COOLING'
  | 'PEST_CONTROL'
  | 'PLUMBING'
  | 'STRUCTURAL';

export type ManagedMaintenanceRequest = {
  __typename?: 'ManagedMaintenanceRequest';
  accessInstructions?: Maybe<Scalars['String']['output']>;
  /** Oldest first. */
  activities: Array<RequestActivity>;
  category?: Maybe<MaintenanceCategory>;
  clarifications: Array<Clarification>;
  contactEmail?: Maybe<Scalars['String']['output']>;
  contactName: Scalars['String']['output'];
  contactPhone: Scalars['String']['output'];
  createdAt: Scalars['DateTime']['output'];
  description: Scalars['String']['output'];
  hazards: Array<SafetyHazard>;
  id: Scalars['ID']['output'];
  permissionToEnter: Scalars['Boolean']['output'];
  /** Why a person has to look at it. Null when nobody has to. */
  reviewReason?: Maybe<ReviewReason>;
  /** Whether a manager can set category and urgency now. */
  reviewable: Scalars['Boolean']['output'];
  safetyRules: Array<Scalars['String']['output']>;
  status: RequestStatus;
  /** Of the latest round that has a result. */
  triage?: Maybe<TriageResult>;
  unit: Unit;
  updatedAt: Scalars['DateTime']['output'];
  urgency?: Maybe<Urgency>;
  visitWindows: Array<VisitWindow>;
};

export type ManagedRequestFilter = {
  /** True for requests that have a reviewReason or wait for the tenant's answers, false for the others. */
  needsReview?: InputMaybe<Scalars['Boolean']['input']>;
  status?: InputMaybe<RequestStatus>;
  urgency?: InputMaybe<Urgency>;
};

export type ManagedRequestPage = {
  __typename?: 'ManagedRequestPage';
  items: Array<ManagedRequestSummary>;
  totalCount: Scalars['Int']['output'];
};

export type ManagedRequestSummary = {
  __typename?: 'ManagedRequestSummary';
  category?: Maybe<MaintenanceCategory>;
  createdAt: Scalars['DateTime']['output'];
  description: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  /** Why a person has to look at it. Null when nobody has to. */
  reviewReason?: Maybe<ReviewReason>;
  status: RequestStatus;
  unit: Unit;
  urgency?: Maybe<Urgency>;
};

export type Mutation = {
  __typename?: 'Mutation';
  /** Every open question once. The same answers again return the request as it is now. An answer that shows a danger raises the request in every state. */
  answerClarifications: TenantMaintenanceRequest;
  /** Only while the request is reviewable, or to raise one that is ready for dispatch to an emergency. */
  reviewMaintenanceRequest: ManagedMaintenanceRequest;
  submitMaintenanceRequest: TenantMaintenanceRequest;
  syncCurrentUser: User;
};


export type MutationAnswerClarificationsArgs = {
  input: AnswerClarificationsInput;
};


export type MutationReviewMaintenanceRequestArgs = {
  input: ReviewMaintenanceRequestInput;
};


export type MutationSubmitMaintenanceRequestArgs = {
  input: SubmitMaintenanceRequestInput;
};

export type Query = {
  __typename?: 'Query';
  health: Health;
  managedMaintenanceRequest: ManagedMaintenanceRequest;
  /** 25 per page, emergencies first. */
  managedMaintenanceRequests: ManagedRequestPage;
  me: User;
  myMaintenanceRequest: TenantMaintenanceRequest;
  /** The newest 50. */
  myMaintenanceRequests: Array<TenantMaintenanceRequest>;
  myUnits: Array<Unit>;
};


export type QueryManagedMaintenanceRequestArgs = {
  id: Scalars['ID']['input'];
};


export type QueryManagedMaintenanceRequestsArgs = {
  filter?: InputMaybe<ManagedRequestFilter>;
  page?: Scalars['Int']['input'];
};


export type QueryMyMaintenanceRequestArgs = {
  id: Scalars['ID']['input'];
};

export type RequestActivity = {
  __typename?: 'RequestActivity';
  /** False means the system did it. */
  byUser: Scalars['Boolean']['output'];
  createdAt: Scalars['DateTime']['output'];
  fromStatus?: Maybe<RequestStatus>;
  id: Scalars['ID']['output'];
  note?: Maybe<Scalars['String']['output']>;
  toStatus?: Maybe<RequestStatus>;
  type: ActivityType;
};

export type RequestStatus =
  | 'EMERGENCY'
  | 'NEEDS_INFORMATION'
  | 'READY_FOR_DISPATCH'
  | 'SUBMITTED'
  | 'TRIAGING';

export type ReviewMaintenanceRequestInput = {
  category: MaintenanceCategory;
  requestId: Scalars['ID']['input'];
  /** The updatedAt of the request that the manager saw. A CONFLICT when it has changed since. */
  seenUpdatedAt: Scalars['DateTime']['input'];
  urgency: Urgency;
};

export type ReviewReason =
  | 'AI_INVALID_OUTPUT'
  | 'AI_NOT_CONFIGURED'
  | 'AI_REFUSED'
  | 'AI_UNAVAILABLE'
  | 'LOW_CONFIDENCE';

export type SafetyGuidance = {
  __typename?: 'SafetyGuidance';
  steps: Array<Scalars['String']['output']>;
  title: Scalars['String']['output'];
};

export type SafetyHazard =
  | 'CARBON_MONOXIDE'
  | 'ELECTRICAL'
  | 'FIRE'
  | 'FLOODING'
  | 'GAS_LEAK'
  | 'SEWAGE'
  | 'STRUCTURAL';

export type SubmitMaintenanceRequestInput = {
  accessInstructions?: InputMaybe<Scalars['String']['input']>;
  contactEmail?: InputMaybe<Scalars['String']['input']>;
  contactName: Scalars['String']['input'];
  contactPhone: Scalars['String']['input'];
  description: Scalars['String']['input'];
  permissionToEnter: Scalars['Boolean']['input'];
  /** What the tenant says is happening right now. */
  reportedHazards: Array<SafetyHazard>;
  /** A UUID made by the form. The same id with the same content returns the first request. */
  submissionId: Scalars['ID']['input'];
  unitId: Scalars['ID']['input'];
  /** At least one, unless a danger is reported. */
  visitWindows: Array<VisitWindowInput>;
};

export type TenantMaintenanceRequest = {
  __typename?: 'TenantMaintenanceRequest';
  accessInstructions?: Maybe<Scalars['String']['output']>;
  contactEmail?: Maybe<Scalars['String']['output']>;
  contactName: Scalars['String']['output'];
  contactPhone: Scalars['String']['output'];
  createdAt: Scalars['DateTime']['output'];
  description: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  /** Empty unless the status is NEEDS_INFORMATION. */
  openQuestions: Array<Clarification>;
  permissionToEnter: Scalars['Boolean']['output'];
  /** Empty unless the status is EMERGENCY. */
  safetyGuidance: Array<SafetyGuidance>;
  status: RequestStatus;
  unit: Unit;
  updatedAt: Scalars['DateTime']['output'];
  visitWindows: Array<VisitWindow>;
};

export type TriageConfidence =
  | 'HIGH'
  | 'LOW'
  | 'MEDIUM';

export type TriageResult = {
  __typename?: 'TriageResult';
  category: MaintenanceCategory;
  confidence: TriageConfidence;
  createdAt: Scalars['DateTime']['output'];
  hazards: Array<SafetyHazard>;
  /** What the AI would ask, also when nobody asks the tenant. */
  questions: Array<Scalars['String']['output']>;
  safetyConcerns: Array<Scalars['String']['output']>;
  suspectedCause: Scalars['String']['output'];
  urgency: Urgency;
};

export type Unit = {
  __typename?: 'Unit';
  id: Scalars['ID']['output'];
  label: Scalars['String']['output'];
  propertyAddress: Scalars['String']['output'];
  propertyName: Scalars['String']['output'];
};

export type Urgency =
  | 'EMERGENCY'
  | 'ROUTINE'
  | 'URGENT';

export type User = {
  __typename?: 'User';
  createdAt: Scalars['DateTime']['output'];
  email?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  /** Null means the account is not linked yet. */
  role?: Maybe<UserRole>;
};

export type UserRole =
  | 'PROPERTY_MANAGER'
  | 'TENANT';

export type VisitWindow = {
  __typename?: 'VisitWindow';
  endsAt: Scalars['DateTime']['output'];
  startsAt: Scalars['DateTime']['output'];
};

export type VisitWindowInput = {
  endsAt: Scalars['DateTime']['input'];
  startsAt: Scalars['DateTime']['input'];
};

export type HealthQueryVariables = Exact<{ [key: string]: never; }>;


export type HealthQuery = { __typename?: 'Query', health: { __typename?: 'Health', status: HealthStatus, database: DatabaseStatus } };

export type UnitFieldsFragment = { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string };

export type TenantRequestFieldsFragment = { __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, safetyGuidance: Array<{ __typename?: 'SafetyGuidance', title: string, steps: Array<string> }>, openQuestions: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }> };

export type ManagedRequestFieldsFragment = { __typename?: 'ManagedMaintenanceRequest', id: string, status: RequestStatus, urgency?: Urgency | null, category?: MaintenanceCategory | null, reviewReason?: ReviewReason | null, reviewable: boolean, hazards: Array<SafetyHazard>, safetyRules: Array<string>, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, triage?: { __typename?: 'TriageResult', category: MaintenanceCategory, urgency: Urgency, hazards: Array<SafetyHazard>, suspectedCause: string, safetyConcerns: Array<string>, confidence: TriageConfidence, questions: Array<string>, createdAt: string } | null, clarifications: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }>, activities: Array<{ __typename?: 'RequestActivity', id: string, type: ActivityType, byUser: boolean, fromStatus?: RequestStatus | null, toStatus?: RequestStatus | null, note?: string | null, createdAt: string }> };

export type MyUnitsQueryVariables = Exact<{ [key: string]: never; }>;


export type MyUnitsQuery = { __typename?: 'Query', myUnits: Array<{ __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }> };

export type MyMaintenanceRequestsQueryVariables = Exact<{ [key: string]: never; }>;


export type MyMaintenanceRequestsQuery = { __typename?: 'Query', myMaintenanceRequests: Array<{ __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, description: string, createdAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string } }> };

export type MyMaintenanceRequestQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type MyMaintenanceRequestQuery = { __typename?: 'Query', myMaintenanceRequest: { __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, safetyGuidance: Array<{ __typename?: 'SafetyGuidance', title: string, steps: Array<string> }>, openQuestions: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }> } };

export type MyMaintenanceRequestStatusQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type MyMaintenanceRequestStatusQuery = { __typename?: 'Query', myMaintenanceRequest: { __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, updatedAt: string } };

export type ManagedMaintenanceRequestsQueryVariables = Exact<{
  filter?: InputMaybe<ManagedRequestFilter>;
  page: Scalars['Int']['input'];
}>;


export type ManagedMaintenanceRequestsQuery = { __typename?: 'Query', managedMaintenanceRequests: { __typename?: 'ManagedRequestPage', totalCount: number, items: Array<{ __typename?: 'ManagedRequestSummary', id: string, status: RequestStatus, urgency?: Urgency | null, category?: MaintenanceCategory | null, reviewReason?: ReviewReason | null, description: string, createdAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string } }> } };

export type ManagedMaintenanceRequestQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type ManagedMaintenanceRequestQuery = { __typename?: 'Query', managedMaintenanceRequest: { __typename?: 'ManagedMaintenanceRequest', id: string, status: RequestStatus, urgency?: Urgency | null, category?: MaintenanceCategory | null, reviewReason?: ReviewReason | null, reviewable: boolean, hazards: Array<SafetyHazard>, safetyRules: Array<string>, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, triage?: { __typename?: 'TriageResult', category: MaintenanceCategory, urgency: Urgency, hazards: Array<SafetyHazard>, suspectedCause: string, safetyConcerns: Array<string>, confidence: TriageConfidence, questions: Array<string>, createdAt: string } | null, clarifications: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }>, activities: Array<{ __typename?: 'RequestActivity', id: string, type: ActivityType, byUser: boolean, fromStatus?: RequestStatus | null, toStatus?: RequestStatus | null, note?: string | null, createdAt: string }> } };

export type SubmitMaintenanceRequestMutationVariables = Exact<{
  input: SubmitMaintenanceRequestInput;
}>;


export type SubmitMaintenanceRequestMutation = { __typename?: 'Mutation', submitMaintenanceRequest: { __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, safetyGuidance: Array<{ __typename?: 'SafetyGuidance', title: string, steps: Array<string> }>, openQuestions: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }> } };

export type AnswerClarificationsMutationVariables = Exact<{
  input: AnswerClarificationsInput;
}>;


export type AnswerClarificationsMutation = { __typename?: 'Mutation', answerClarifications: { __typename?: 'TenantMaintenanceRequest', id: string, status: RequestStatus, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, safetyGuidance: Array<{ __typename?: 'SafetyGuidance', title: string, steps: Array<string> }>, openQuestions: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }> } };

export type ReviewMaintenanceRequestMutationVariables = Exact<{
  input: ReviewMaintenanceRequestInput;
}>;


export type ReviewMaintenanceRequestMutation = { __typename?: 'Mutation', reviewMaintenanceRequest: { __typename?: 'ManagedMaintenanceRequest', id: string, status: RequestStatus, urgency?: Urgency | null, category?: MaintenanceCategory | null, reviewReason?: ReviewReason | null, reviewable: boolean, hazards: Array<SafetyHazard>, safetyRules: Array<string>, description: string, permissionToEnter: boolean, accessInstructions?: string | null, contactName: string, contactPhone: string, contactEmail?: string | null, createdAt: string, updatedAt: string, unit: { __typename?: 'Unit', id: string, label: string, propertyName: string, propertyAddress: string }, visitWindows: Array<{ __typename?: 'VisitWindow', startsAt: string, endsAt: string }>, triage?: { __typename?: 'TriageResult', category: MaintenanceCategory, urgency: Urgency, hazards: Array<SafetyHazard>, suspectedCause: string, safetyConcerns: Array<string>, confidence: TriageConfidence, questions: Array<string>, createdAt: string } | null, clarifications: Array<{ __typename?: 'Clarification', id: string, question: string, kind: ClarificationKind, answer?: string | null }>, activities: Array<{ __typename?: 'RequestActivity', id: string, type: ActivityType, byUser: boolean, fromStatus?: RequestStatus | null, toStatus?: RequestStatus | null, note?: string | null, createdAt: string }> } };

export type MeQueryVariables = Exact<{ [key: string]: never; }>;


export type MeQuery = { __typename?: 'Query', me: { __typename?: 'User', id: string, email?: string | null, role?: UserRole | null, createdAt: string } };

export type SyncCurrentUserMutationVariables = Exact<{ [key: string]: never; }>;


export type SyncCurrentUserMutation = { __typename?: 'Mutation', syncCurrentUser: { __typename?: 'User', id: string, email?: string | null, role?: UserRole | null, createdAt: string } };

export const UnitFieldsFragmentDoc = {"kind":"Document","definitions":[{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<UnitFieldsFragment, unknown>;
export const TenantRequestFieldsFragmentDoc = {"kind":"Document","definitions":[{"kind":"FragmentDefinition","name":{"kind":"Name","value":"TenantRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"TenantMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"safetyGuidance"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"steps"}}]}},{"kind":"Field","name":{"kind":"Name","value":"openQuestions"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<TenantRequestFieldsFragment, unknown>;
export const ManagedRequestFieldsFragmentDoc = {"kind":"Document","definitions":[{"kind":"FragmentDefinition","name":{"kind":"Name","value":"ManagedRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"ManagedMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"reviewReason"}},{"kind":"Field","name":{"kind":"Name","value":"reviewable"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"safetyRules"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"triage"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"suspectedCause"}},{"kind":"Field","name":{"kind":"Name","value":"safetyConcerns"}},{"kind":"Field","name":{"kind":"Name","value":"confidence"}},{"kind":"Field","name":{"kind":"Name","value":"questions"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"clarifications"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}},{"kind":"Field","name":{"kind":"Name","value":"activities"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"type"}},{"kind":"Field","name":{"kind":"Name","value":"byUser"}},{"kind":"Field","name":{"kind":"Name","value":"fromStatus"}},{"kind":"Field","name":{"kind":"Name","value":"toStatus"}},{"kind":"Field","name":{"kind":"Name","value":"note"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<ManagedRequestFieldsFragment, unknown>;
export const HealthDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"Health"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"health"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"database"}}]}}]}}]} as unknown as DocumentNode<HealthQuery, HealthQueryVariables>;
export const MyUnitsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"MyUnits"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"myUnits"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<MyUnitsQuery, MyUnitsQueryVariables>;
export const MyMaintenanceRequestsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"MyMaintenanceRequests"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"myMaintenanceRequests"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<MyMaintenanceRequestsQuery, MyMaintenanceRequestsQueryVariables>;
export const MyMaintenanceRequestDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"MyMaintenanceRequest"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"id"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"ID"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"myMaintenanceRequest"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"id"},"value":{"kind":"Variable","name":{"kind":"Name","value":"id"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"TenantRequestFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"TenantRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"TenantMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"safetyGuidance"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"steps"}}]}},{"kind":"Field","name":{"kind":"Name","value":"openQuestions"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}}]}}]} as unknown as DocumentNode<MyMaintenanceRequestQuery, MyMaintenanceRequestQueryVariables>;
export const MyMaintenanceRequestStatusDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"MyMaintenanceRequestStatus"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"id"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"ID"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"myMaintenanceRequest"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"id"},"value":{"kind":"Variable","name":{"kind":"Name","value":"id"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}}]}}]}}]} as unknown as DocumentNode<MyMaintenanceRequestStatusQuery, MyMaintenanceRequestStatusQueryVariables>;
export const ManagedMaintenanceRequestsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"ManagedMaintenanceRequests"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"filter"}},"type":{"kind":"NamedType","name":{"kind":"Name","value":"ManagedRequestFilter"}}},{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"page"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"Int"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"managedMaintenanceRequests"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"filter"},"value":{"kind":"Variable","name":{"kind":"Name","value":"filter"}}},{"kind":"Argument","name":{"kind":"Name","value":"page"},"value":{"kind":"Variable","name":{"kind":"Name","value":"page"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"totalCount"}},{"kind":"Field","name":{"kind":"Name","value":"items"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"reviewReason"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}}]}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}}]} as unknown as DocumentNode<ManagedMaintenanceRequestsQuery, ManagedMaintenanceRequestsQueryVariables>;
export const ManagedMaintenanceRequestDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"ManagedMaintenanceRequest"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"id"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"ID"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"managedMaintenanceRequest"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"id"},"value":{"kind":"Variable","name":{"kind":"Name","value":"id"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"ManagedRequestFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"ManagedRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"ManagedMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"reviewReason"}},{"kind":"Field","name":{"kind":"Name","value":"reviewable"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"safetyRules"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"triage"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"suspectedCause"}},{"kind":"Field","name":{"kind":"Name","value":"safetyConcerns"}},{"kind":"Field","name":{"kind":"Name","value":"confidence"}},{"kind":"Field","name":{"kind":"Name","value":"questions"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"clarifications"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}},{"kind":"Field","name":{"kind":"Name","value":"activities"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"type"}},{"kind":"Field","name":{"kind":"Name","value":"byUser"}},{"kind":"Field","name":{"kind":"Name","value":"fromStatus"}},{"kind":"Field","name":{"kind":"Name","value":"toStatus"}},{"kind":"Field","name":{"kind":"Name","value":"note"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}}]}}]} as unknown as DocumentNode<ManagedMaintenanceRequestQuery, ManagedMaintenanceRequestQueryVariables>;
export const SubmitMaintenanceRequestDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"mutation","name":{"kind":"Name","value":"SubmitMaintenanceRequest"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"input"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"SubmitMaintenanceRequestInput"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"submitMaintenanceRequest"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"input"},"value":{"kind":"Variable","name":{"kind":"Name","value":"input"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"TenantRequestFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"TenantRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"TenantMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"safetyGuidance"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"steps"}}]}},{"kind":"Field","name":{"kind":"Name","value":"openQuestions"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}}]}}]} as unknown as DocumentNode<SubmitMaintenanceRequestMutation, SubmitMaintenanceRequestMutationVariables>;
export const AnswerClarificationsDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"mutation","name":{"kind":"Name","value":"AnswerClarifications"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"input"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"AnswerClarificationsInput"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"answerClarifications"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"input"},"value":{"kind":"Variable","name":{"kind":"Name","value":"input"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"TenantRequestFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"TenantRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"TenantMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"safetyGuidance"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"title"}},{"kind":"Field","name":{"kind":"Name","value":"steps"}}]}},{"kind":"Field","name":{"kind":"Name","value":"openQuestions"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}}]}}]} as unknown as DocumentNode<AnswerClarificationsMutation, AnswerClarificationsMutationVariables>;
export const ReviewMaintenanceRequestDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"mutation","name":{"kind":"Name","value":"ReviewMaintenanceRequest"},"variableDefinitions":[{"kind":"VariableDefinition","variable":{"kind":"Variable","name":{"kind":"Name","value":"input"}},"type":{"kind":"NonNullType","type":{"kind":"NamedType","name":{"kind":"Name","value":"ReviewMaintenanceRequestInput"}}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"reviewMaintenanceRequest"},"arguments":[{"kind":"Argument","name":{"kind":"Name","value":"input"},"value":{"kind":"Variable","name":{"kind":"Name","value":"input"}}}],"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"ManagedRequestFields"}}]}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"UnitFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"Unit"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"label"}},{"kind":"Field","name":{"kind":"Name","value":"propertyName"}},{"kind":"Field","name":{"kind":"Name","value":"propertyAddress"}}]}},{"kind":"FragmentDefinition","name":{"kind":"Name","value":"ManagedRequestFields"},"typeCondition":{"kind":"NamedType","name":{"kind":"Name","value":"ManagedMaintenanceRequest"}},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"status"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"reviewReason"}},{"kind":"Field","name":{"kind":"Name","value":"reviewable"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"safetyRules"}},{"kind":"Field","name":{"kind":"Name","value":"description"}},{"kind":"Field","name":{"kind":"Name","value":"permissionToEnter"}},{"kind":"Field","name":{"kind":"Name","value":"accessInstructions"}},{"kind":"Field","name":{"kind":"Name","value":"contactName"}},{"kind":"Field","name":{"kind":"Name","value":"contactPhone"}},{"kind":"Field","name":{"kind":"Name","value":"contactEmail"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}},{"kind":"Field","name":{"kind":"Name","value":"updatedAt"}},{"kind":"Field","name":{"kind":"Name","value":"unit"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"FragmentSpread","name":{"kind":"Name","value":"UnitFields"}}]}},{"kind":"Field","name":{"kind":"Name","value":"visitWindows"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"startsAt"}},{"kind":"Field","name":{"kind":"Name","value":"endsAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"triage"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"category"}},{"kind":"Field","name":{"kind":"Name","value":"urgency"}},{"kind":"Field","name":{"kind":"Name","value":"hazards"}},{"kind":"Field","name":{"kind":"Name","value":"suspectedCause"}},{"kind":"Field","name":{"kind":"Name","value":"safetyConcerns"}},{"kind":"Field","name":{"kind":"Name","value":"confidence"}},{"kind":"Field","name":{"kind":"Name","value":"questions"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}},{"kind":"Field","name":{"kind":"Name","value":"clarifications"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"question"}},{"kind":"Field","name":{"kind":"Name","value":"kind"}},{"kind":"Field","name":{"kind":"Name","value":"answer"}}]}},{"kind":"Field","name":{"kind":"Name","value":"activities"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"type"}},{"kind":"Field","name":{"kind":"Name","value":"byUser"}},{"kind":"Field","name":{"kind":"Name","value":"fromStatus"}},{"kind":"Field","name":{"kind":"Name","value":"toStatus"}},{"kind":"Field","name":{"kind":"Name","value":"note"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}}]}}]} as unknown as DocumentNode<ReviewMaintenanceRequestMutation, ReviewMaintenanceRequestMutationVariables>;
export const MeDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"query","name":{"kind":"Name","value":"Me"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"me"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"email"}},{"kind":"Field","name":{"kind":"Name","value":"role"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}}]}}]} as unknown as DocumentNode<MeQuery, MeQueryVariables>;
export const SyncCurrentUserDocument = {"kind":"Document","definitions":[{"kind":"OperationDefinition","operation":"mutation","name":{"kind":"Name","value":"SyncCurrentUser"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"syncCurrentUser"},"selectionSet":{"kind":"SelectionSet","selections":[{"kind":"Field","name":{"kind":"Name","value":"id"}},{"kind":"Field","name":{"kind":"Name","value":"email"}},{"kind":"Field","name":{"kind":"Name","value":"role"}},{"kind":"Field","name":{"kind":"Name","value":"createdAt"}}]}}]}}]} as unknown as DocumentNode<SyncCurrentUserMutation, SyncCurrentUserMutationVariables>;