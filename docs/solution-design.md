# Caretaker AI: Solution Design Document (verbatim, provided by the user 2026-12-24)

1. Executive Summary
   Caretaker AI is an autonomous maintenance coordination agent designed for residential property managers and small landlords managing approximately 10–200 rental units.
   Managing property maintenance involves coordinating several parties: tenants who report problems, property managers who oversee requests, and vendors who perform repairs. Even a relatively simple maintenance issue can require multiple emails, phone calls, scheduling discussions, reminders, and follow-ups. When these activities are handled manually, requests can be delayed, communication can become fragmented, and urgent issues may not receive timely attention.
   Caretaker AI aims to automate this coordination process.
   Tenants can submit maintenance requests through a web interface, describe the issue, and attach photos. The agent analyzes the request, determines its urgency, identifies the appropriate maintenance category, and selects a suitable vendor from the property manager's configured vendor directory. It then coordinates the repair through email, processes vendor responses, arranges appointments, and follows up until the tenant confirms that the issue has been resolved.
   The system also monitors weather forecasts to identify potential property risks and sends preventive notifications when configured conditions are detected.
   The objective is to build more than an AI-powered classification tool. Caretaker AI is intended to function as an autonomous coordination agent that manages the maintenance workflow while keeping property managers informed and allowing them to intervene when human approval is required.
2. Problem Statement
   Property maintenance coordination is a repetitive and communication-intensive responsibility.
   A typical maintenance request involves several activities:
   A tenant identifies a problem and reports it to the property manager.
   The manager reviews the request and determines its urgency.
   The manager identifies an appropriate maintenance vendor.
   The vendor is contacted and asked to provide availability.
   The manager coordinates a suitable appointment with the tenant.
   The repair is performed.
   The manager follows up with the tenant to confirm whether the issue was resolved.
   If the vendor does not respond or the repair is unsuccessful, the manager must take further action.
   These activities are often handled through separate emails, phone calls, spreadsheets, or messaging applications.
   This creates several challenges:
   Delayed responses: Requests may remain unattended because managers must manually review and prioritize them.
   Inconsistent prioritization: Urgent problems can be overlooked when there is no consistent triage process.
   Communication overhead: Managers spend time coordinating availability between tenants and vendors.
   Lack of follow-up: Vendors may fail to respond, appointments may be missed, and unresolved repairs may remain open.
   Limited visibility: Managers may struggle to understand the status of all ongoing maintenance requests.
   Reactive maintenance: Potential problems caused by severe weather may not be identified until damage has already occurred.
   Caretaker AI addresses these problems by automating the coordination process and maintaining a consistent record of each maintenance request.
3. Target Users and Business Context
   3.1 Primary User: Property Manager
   The primary user is a property manager or small landlord responsible for maintaining residential rental properties.
   The property manager will be able to:
   Register and manage properties and rental units.
   Maintain tenant and vendor information.
   Configure vendor availability and emergency contacts.
   Define spending approval limits.
   Monitor maintenance requests and their statuses.
   Review emergency alerts and escalations.
   Approve maintenance work when required.
   Monitor preventive maintenance alerts.
   Review maintenance activity and daily summaries.

3.2 Secondary User: Tenant
Tenants interact with the system primarily through a maintenance request form.
They will be able to:
Submit a maintenance request.
Describe the issue and attach photographs.
Provide their availability for a maintenance visit.
Answer clarification questions.
Receive updates about their request.
Confirm an appointment.
Confirm whether the repair has been completed successfully.
3.3 External Participant: Maintenance Vendor
Vendors do not need a separate application for the MVP.
They will interact with Caretaker AI through email. The agent will send work orders, process vendor replies, identify available appointment windows, and coordinate the next steps. 4. Proposed Solution
Caretaker AI will coordinate the complete maintenance lifecycle:
Tenant request → AI-assisted triage → Vendor selection → Work order dispatch → Appointment coordination → Follow-up → Resolution or escalation.
The system combines AI capabilities with deterministic backend workflows.
AI will be responsible for understanding unstructured information, analyzing request descriptions and photographs, extracting information from vendor replies, and generating communication.
The backend will remain responsible for executing actions, enforcing business rules, validating workflow transitions, scheduling tasks, and maintaining reliable records.
This separation ensures that AI can assist with decisions without having unrestricted control over operational data or business-critical actions. 5. Functional Requirements
5.1 Maintenance Request Intake
Tenants will submit maintenance requests through a web form.
The form will collect:
Property and unit.
Description of the maintenance issue.
Up to three photographs.
Preferred maintenance visit windows.
Permission and instructions for property access.
Tenant contact information.
The system will create a maintenance request and initiate the triage workflow.
The primary intake channel for the MVP will be the tenant-facing web form. Email-based intake may be added if implementation time permits.
5.2 AI-Assisted Maintenance Triage
After receiving a request, Caretaker AI will use the Gemini API to analyze the submitted description and photographs.
The AI will return structured information containing:
Maintenance category or trade.
Urgency level.
Suspected cause.
Potential safety concerns.
Confidence level.
Clarifying questions, when necessary.
The urgency classification will use three levels:
Emergency
Description: Potential immediate threat to people or property.
Example: Gas smell, major flooding, or electrical danger.
Urgent
Description: Requires prompt attention but is not an immediate emergency.
Example: Broken heating during cold weather or a significant water leak.
Routine
Description: Standard maintenance that can be scheduled normally.
Example: Minor fixture repair or cosmetic damage.
Safety and validation rules:
Critical hazards will also be detected through deterministic backend rules.
AI classification will not be allowed to downgrade an emergency detected by the safety rules.
Requests with insufficient information may trigger clarification questions.
Emergency responses will prioritize safety, such as advising tenants to leave an unsafe area and contact the appropriate local emergency or utility service.
The system will not provide potentially dangerous repair instructions to tenants.
Emergency requests will trigger an immediate property manager notification and on-call vendor coordination.
The AI response will be validated against a predefined schema before the backend proceeds with the workflow.
5.3 Vendor Management and Dispatch
Property managers will maintain a directory of available maintenance vendors.
Each vendor record will contain:
Vendor name.
Contact email.
Maintenance categories or trades supported.
Availability information.
Emergency or on-call status.
Relevant service preferences.
Once a maintenance request is classified, the backend will select an appropriate vendor based on the maintenance category and configured availability.
Caretaker AI will send the vendor a work-order email containing:
Request summary.
Maintenance category and urgency.
Property and unit information.
Relevant photographs.
Tenant availability.
Access instructions.
Applicable spending limit.
For emergency requests, the system will prioritize configured on-call vendors.
If a vendor declines or fails to respond within the configured deadline, the system will initiate the escalation process.
5.4 Vendor Reply Processing
Vendors will respond to work-order emails with their availability, acceptance, decline, or estimated cost.
The system will use Gemini to extract relevant information from vendor replies, including:
Whether the vendor accepts the request.
Available appointment windows.
Estimated repair cost, if provided.
Additional questions or information requests.
Whether the vendor has declined the request.
The extracted information will be validated before the backend uses it.
Appointment matching will be performed by deterministic application logic rather than AI.
The system will identify overlapping availability between the vendor and tenant and propose a suitable appointment.
5.5 Appointment Scheduling
Once the vendor provides availability, Caretaker AI will identify possible appointment windows that also match the tenant's availability.
The tenant will receive a confirmation request.
After the tenant confirms an appointment:
The system records the confirmed appointment.
A Google Calendar event is created.
The tenant receives an appointment confirmation.
The vendor receives the confirmed appointment details.
The maintenance request moves to the scheduled state.
Calendar events will not be created before the appointment is confirmed.
5.6 Follow-up and Escalation
Caretaker AI will monitor active maintenance requests and automatically follow up when expected actions are not completed.
The MVP will use configurable response deadlines, initially defined as:
Emergency: 15 minutes.
Urgent: 4 hours.
Routine: 1 business day.
These are initial application defaults and will be configurable by the property manager.
The follow-up workflow will:
Detect requests that have exceeded their response deadline.
Send a reminder to the assigned vendor.
Contact a configured backup vendor when necessary.
Notify the property manager if the issue remains unresolved.
Record each action in the request activity history.
After a scheduled maintenance visit, the system will ask the tenant whether the issue has been resolved.
If the tenant confirms resolution, the request can be marked completed.
If the tenant reports that the problem remains unresolved, the request will be reopened and its priority may be increased according to predefined rules.
A request will not be marked completed solely because a vendor reports that the repair is finished.
5.7 Spending Approval
Property managers will be able to configure a spending approval limit.
When a vendor submits an estimated cost:
If the estimate is within the configured limit, the workflow can continue.
If the estimate exceeds the limit, the request will be paused.
The property manager will receive an approval notification.
The workflow will continue only after the required approval is recorded.
This prevents the agent from independently committing the property manager to expenses beyond the authorized limit.
5.8 Weather Monitoring and Preventive Alerts
Caretaker AI will periodically retrieve weather forecasts through the Open-Meteo API.
The system will evaluate forecast conditions against configurable thresholds.
Initial conditions to monitor include:
Condition
Initial threshold
Freezing temperature
0°C or below
Heavy rainfall
More than 25 mm per day
Strong wind gusts
More than 60 km/h
High temperature
More than 35°C

When a configured condition is detected, the system may:
Notify affected tenants with a preventive advisory.
Create an inspection task for relevant properties or vacant units.
Notify the property manager.
Include the alert in the daily maintenance summary.
The system will avoid repeatedly sending the same notification within a configured period.
Weather thresholds are initial operational settings, not universal safety standards. They will be configurable and should be adjusted to the property location and local requirements.
5.9 Property Manager Dashboard and Reporting
The dashboard will provide an overview of maintenance operations.
It will include:
Total maintenance requests.
Requests grouped by urgency.
Requests awaiting vendor responses.
Upcoming appointments.
Overdue requests.
Requests awaiting approval.
Reopened and unresolved requests.
Recent weather alerts.
Recent maintenance activity.
Caretaker AI will also generate a daily summary containing important operational information.
The summary will be available through the dashboard and delivered to the property manager by email. 6. Core Automated Workflows
Workflow 1: Maintenance Request Intake and Triage
Trigger: A tenant submits a maintenance request.
The backend receives the request and stores its information.
Uploaded photographs are stored separately, and their references are associated with the request.
The backend evaluates the request against deterministic safety rules.
Gemini analyzes the description and available photographs.
The system validates the AI-generated structured response.
The backend combines the AI result with its safety rules.
If the request requires clarification, the tenant receives follow-up questions.
If an emergency is detected, the tenant receives a safety-first notification, the manager is alerted, and emergency vendor dispatch begins.
Otherwise, the request proceeds to vendor selection.
Expected outcome: Every submitted request is recorded, categorized, and assigned an appropriate next action.
Workflow 2: Vendor Dispatch and Appointment Coordination
Trigger: A maintenance request is ready for dispatch.
The backend identifies suitable vendors based on the maintenance category.
The system selects a vendor according to availability and configured preferences.
A work-order email is sent to the selected vendor.
The system processes the vendor's response.
Gemini extracts the vendor's availability, acceptance status, and estimated cost.
The backend validates the extracted information.
The application identifies overlapping vendor and tenant availability.
The tenant receives an appointment confirmation request.
After confirmation, the appointment is saved and a Google Calendar event is created.
The vendor and tenant receive confirmation details.
Alternative paths:
If the vendor declines, another configured vendor can be contacted.
If the vendor does not respond, the follow-up workflow begins.
If the estimated cost exceeds the approval limit, the request pauses for property manager approval.
Expected outcome: A suitable vendor is coordinated with the tenant, and a confirmed appointment is recorded.
Workflow 3: Follow-up and Escalation
Trigger: A request is awaiting a vendor response, appointment, or resolution.
The background worker checks scheduled follow-up tasks.
The system determines whether the relevant deadline has passed.
If the vendor has not responded, a reminder is sent.
If the issue remains unattended, a backup vendor may be contacted.
The property manager is notified when escalation is required.
After the appointment, the tenant receives a resolution confirmation request.
If the tenant reports that the repair was unsuccessful, the request is reopened.
All actions are recorded in the request activity history.
Expected outcome: Maintenance requests do not remain unattended indefinitely, and unresolved issues are escalated.
Workflow 4: Weather Monitoring and Daily Reporting
Trigger: A scheduled weather-monitoring task or daily reporting task runs.
The system retrieves the relevant weather forecast from Open-Meteo.
Forecast conditions are evaluated against configured thresholds.
Relevant properties are identified.
Preventive tenant notifications and inspection tasks are created where appropriate.
Duplicate notifications are avoided within the configured notification period.
The system collects maintenance statistics and outstanding actions.
A daily summary is generated and sent to the property manager.
Expected outcome: Property managers receive proactive weather-related alerts and a consistent overview of maintenance operations. 7. Technical Architecture
7.1 Proposed Technology Stack
Layer
Technology
Responsibility
Frontend
Next.js, React, TypeScript
Tenant request form and manager dashboard
Backend
NestJS, TypeScript
API, business logic, workflow orchestration
Database
PostgreSQL
Properties, users, requests, vendors, appointments, and workflow records
ORM
Prisma
Database access and schema management
AI
Google Gemini API
Request analysis, image understanding, email extraction, and communication drafting
Email
Gmail API
Tenant notifications, vendor communication, and daily reports
Calendar
Google Calendar API
Confirmed appointment scheduling
Weather
Open-Meteo API
Weather forecasts and preventive alerts
Background processing
Database-backed scheduled tasks and worker
Reminders, escalations, weather checks, and scheduled reporting
File storage
Object storage
Maintenance photographs and uploaded files

7.2 High-Level Architecture
The application will follow a modular full-stack architecture.
Frontend
The Next.js application will provide:
Tenant-facing maintenance request form.
Property manager dashboard.
Maintenance request details and activity timeline.
Vendor and property management interfaces.
Approval and appointment interfaces.
Backend API
The NestJS application will expose APIs for:
Authentication and authorization.
Property and unit management.
Tenant and vendor management.
Maintenance request creation and management.
AI-assisted triage.
Work-order dispatch.
Appointment coordination.
Approval management.
Maintenance activity history.
Workflow and Background Processing
A background worker will process scheduled tasks, including:
Vendor response deadlines.
Reminder notifications.
Escalation workflows.
Post-appointment follow-ups.
Weather monitoring.
Daily reporting.
Scheduled tasks will be persisted in PostgreSQL rather than relying only on in-memory timers. This allows pending work to survive application restarts.
External Integrations
The backend will communicate with Gemini, Gmail, Google Calendar, and Open-Meteo through dedicated integration modules.
7.3 AI and Backend Responsibilities
The system will not allow the AI model to directly execute arbitrary database operations.
Instead, the AI will return structured results that the backend validates and uses to determine the next permitted action.
AI responsibilities
Backend responsibilities
Understand maintenance descriptions
Validate and store requests
Analyze submitted photographs
Apply deterministic safety rules
Classify maintenance categories
Select eligible vendors
Suggest urgency and identify concerns
Enforce workflow transitions
Generate clarification questions
Send approved notifications
Extract information from vendor emails
Match appointment availability
Draft tenant and vendor messages
Create confirmed calendar events
Generate daily report summaries
Schedule tasks and enforce approvals

This approach combines AI flexibility with predictable application behavior. 8. Data Model Overview
The initial database design will contain the following entities:
Entity
Purpose
User
Application users and their roles
Property
Residential properties managed by the system
Unit
Individual rental units within a property
Tenant
Tenant information and contact details
Vendor
Maintenance providers and their capabilities
MaintenanceRequest
Main maintenance request and its current status
MaintenancePhoto
References to uploaded maintenance photographs
WorkOrder
Vendor dispatch and work-order information
Appointment
Proposed and confirmed maintenance visits
Approval
Property manager approval records
ScheduledTask
Persistent reminders, deadlines, and background jobs
WeatherAlert
Weather-related preventive notifications
ActivityLog
Historical record of request and workflow actions

The final database relationships and fields will be refined during implementation.
Photographs will be stored in object storage. PostgreSQL will store their metadata and references rather than storing image bytes directly in operational records. 9. Maintenance Request Lifecycle
The backend will manage each request through predefined workflow states.
State
Description
SUBMITTED
Tenant has submitted a request
TRIAGING
Request is being analyzed
NEEDS_INFORMATION
Additional tenant information is required
EMERGENCY
An emergency has been identified
READY_FOR_DISPATCH
Request is ready for vendor selection
AWAITING_VENDOR
A vendor has been contacted
VENDOR_DECLINED
The contacted vendor declined
AWAITING_TENANT_CONFIRMATION
Appointment options have been sent to the tenant
SCHEDULED
Appointment has been confirmed
AWAITING_RESOLUTION_CONFIRMATION
Maintenance visit has taken place and tenant confirmation is pending
REOPENED
Tenant reported that the issue was not resolved
COMPLETED
Tenant confirmed that the issue was resolved

Additional approval-related states or flags will be used when a vendor quote requires property manager authorization.
The backend will enforce valid state transitions so that an AI response or external email cannot arbitrarily change a request's status. 10. External Integrations
10.1 Google Gemini API
Purpose:
Text-based maintenance request analysis.
Photograph analysis.
Structured urgency and category classification.
Clarification question generation.
Vendor email response extraction.
Communication drafting.
Daily report summarization.
The application will use structured output where supported and validate all responses before using them.
10.2 Gmail API
Purpose:
Send work orders to vendors.
Send tenant notifications.
Process vendor responses.
Send reminders and escalation emails.
Deliver daily maintenance summaries.
The MVP will use configured test email accounts and a shared maintenance mailbox.
10.3 Google Calendar API
Purpose:
Create calendar events for confirmed maintenance appointments.
Include property, unit, vendor, and appointment information.
Support visibility into scheduled maintenance activities.
Calendar events will only be created after the tenant confirms the proposed appointment.
10.4 Open-Meteo API
Purpose:
Retrieve weather forecasts.
Identify configured weather conditions.
Trigger preventive maintenance alerts.
Support property-specific weather monitoring.
Open-Meteo provides forecast data without requiring an API key for its applicable free service. Its usage terms and commercial-use restrictions will be checked before any production or commercial deployment.
10.5 Integration Considerations
The integrations will be implemented through dedicated backend services rather than being called directly from frontend components.
The implementation will account for:
API authentication and credential management.
Request validation.
Error handling and retries.
Rate limits and service availability.
Duplicate email and notification prevention.
Logging and integration failure visibility.
Google OAuth consent-screen configuration and refresh-token behavior will be considered when preparing the demonstration environment. API quotas and free-tier availability will be verified against the selected services and models. 11. Reliability, Security, and Safety
Because Caretaker AI can initiate real-world maintenance coordination, the system must apply clear operational safeguards.
11.1 Reliable Workflow Execution
Scheduled tasks will be persisted in the database.
Background jobs will be safe to retry.
Duplicate notifications and work orders will be prevented through idempotency controls where appropriate.
Workflow transitions will be validated by the backend.
Failed integration calls will be logged and retried according to configured policies.
11.2 Access Control
The system will distinguish between property managers and tenants.
Property managers can access and manage their properties, vendors, and maintenance operations.
Tenants can submit requests and access only the maintenance information they are authorized to see.
Sensitive integration credentials will remain on the backend.
API endpoints will enforce authorization rather than relying on frontend visibility.
11.3 AI Safety
AI-generated outputs will be validated before execution.
Deterministic safety rules will operate independently of AI classification.
AI will not downgrade an emergency identified by backend rules.
The agent will not provide dangerous repair instructions.
Financial commitments above the configured approval limit will require human authorization.
The agent will not mark a repair completed without tenant confirmation.
11.4 Operational Visibility
The system will maintain an activity history for maintenance requests.
The history will record important events such as:
Request submission.
AI triage result.
Vendor selection and dispatch.
Vendor responses.
Appointment proposals and confirmation.
Approval decisions.
Reminder and escalation actions.
Tenant resolution confirmation.
This will allow property managers to understand what the agent has done and why a request is in its current state. 12. MVP Scope and Prioritization
The implementation will prioritize a complete, working maintenance coordination workflow over a large number of disconnected features.
12.1 MVP — Must Have
Feature
MVP implementation
Tenant request intake
Web form with descriptions and photographs
AI triage
Gemini text and image analysis
Safety validation
Deterministic emergency and hazard rules
Vendor management
Configured vendor directory
Vendor dispatch
Automated work-order emails
Vendor response processing
Extract acceptance, availability, and estimates
Appointment coordination
Match vendor and tenant availability
Calendar integration
Create confirmed appointments
Follow-up
Persistent deadlines and automated reminders
Escalation
Backup vendor and manager notification
Resolution confirmation
Tenant confirmation and request reopening
Spending approval
Pause requests requiring approval
Weather monitoring
Scheduled forecast checks and preventive alerts
Manager dashboard
Request overview and operational status
Daily reporting
Automated email summary

12.2 Deferred Features
The following features are outside the initial implementation scope:
Public vendor marketplace.
Vendor ratings and reviews.
Invoice processing and payments.
Lease and contract management.
SMS and WhatsApp integrations.
Native mobile applications.
Advanced predictive maintenance models.
Full natural-language command execution by the property manager.
These features may be considered after the core maintenance coordination workflow is functional. 13. MVP Acceptance Criteria
The MVP will be considered successful when the following scenarios can be demonstrated:
Routine maintenance request: A tenant submits a request, the system analyzes it, assigns an appropriate category, and initiates vendor dispatch.
Photograph analysis: A tenant uploads photographs, and Gemini uses the images as part of the maintenance assessment.
Emergency request: A request containing a critical hazard triggers deterministic safety handling, tenant safety communication, property manager notification, and on-call vendor dispatch.
Vendor response: A vendor replies to a work-order email, and the system extracts the response and available appointment windows.
Appointment confirmation: The system matches vendor and tenant availability, obtains tenant confirmation, and creates a Google Calendar event.
Vendor non-response: A vendor who does not respond within the configured deadline receives a reminder, followed by escalation when necessary.
Spending approval: A vendor estimate exceeding the configured spending limit pauses the workflow and requests property manager approval.
Unresolved repair: A tenant reports that a repair was unsuccessful, and the system reopens the request.
Weather alert: A scheduled forecast check detects a configured weather condition and generates a preventive notification.
Daily summary: The property manager receives a summary of open requests, overdue work, upcoming appointments, pending approvals, and relevant weather alerts.

14. Implementation Plan
    Implementation will be divided into the following phases.
    Phase 1: Foundation
    Initialize the frontend and backend projects.
    Configure PostgreSQL and Prisma.
    Implement authentication and role-based access.
    Create the initial database schema.
    Implement property, unit, tenant, and vendor management.
    Build the tenant request form and manager dashboard foundation.
    Phase 2: AI Triage and Vendor Dispatch
    Integrate the Gemini API.
    Implement text and photograph analysis.
    Add deterministic safety validation.
    Implement maintenance request workflow transitions.
    Build vendor selection and email dispatch.
    Implement vendor response processing.
    Phase 3: Appointment and Approval Workflows
    Implement vendor and tenant availability matching.
    Add tenant appointment confirmation.
    Integrate Google Calendar.
    Implement configurable spending limits.
    Add property manager approval workflows.
    Phase 4: Background Automation
    Implement persistent scheduled tasks.
    Build vendor response reminders.
    Implement backup vendor escalation.
    Add post-appointment tenant follow-ups.
    Implement request reopening and completion rules.
    Phase 5: Weather Monitoring and Reporting
    Integrate Open-Meteo.
    Implement scheduled forecast checks.
    Add configurable weather thresholds.
    Build preventive notifications.
    Implement the manager dashboard summary and daily email report.
    Phase 6: Testing and Demonstration
    Test the complete maintenance lifecycle.
    Test emergency and escalation scenarios.
    Test integration failures and retry behavior.
    Validate authorization and data access.
    Prepare repeatable demonstration scenarios.
    Document setup and execution instructions.
15. Assumptions and Constraints
    The MVP will operate within a controlled demonstration environment.
    The following assumptions apply:
    The property manager configures properties, tenants, and vendors before maintenance requests are processed.
    Vendors communicate through email rather than a dedicated vendor portal.
    The demonstration will use controlled test email accounts.
    Vendor availability will be represented through information supplied by the vendor in email responses.
    Weather alerts will be based on configured thresholds and available forecast data.
    The system will use free or applicable trial API tiers where available, subject to their current usage restrictions.
    External API quotas, authentication requirements, and service limitations will be verified during implementation.
    The system will not independently authorize expenses beyond the property manager's configured limit.
    The MVP is a demonstration of the proposed workflow and is not intended to replace professional emergency services or qualified maintenance inspections.
16. Expected Outcome
    Caretaker AI will demonstrate how an AI agent can take responsibility for a multi-step operational workflow rather than simply responding to individual prompts.
    The system will receive maintenance requests, understand their content, make structured assessments, communicate with external parties, coordinate appointments, monitor deadlines, and escalate unresolved work.
    The combination of Gemini, Gmail, Google Calendar, and Open-Meteo will demonstrate practical integration with external services. The backend workflow engine will ensure that actions are validated, traceable, and executed according to predefined business rules.
    The expected result is a working end-to-end maintenance coordination MVP that reduces repetitive administrative work, improves visibility into maintenance operations, and helps property managers respond more consistently.
