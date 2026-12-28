# Unofficial Internal Warehouse Management System

[Polski](README.md) | [English](README.en.md)

**Warehouse operations, people and collaboration in one application.**

I am developing an internal system that connects materials and tool management with the way a company is organized. I bring deliveries, issues, returns, purchase orders, employees, conversations and schedules together. I started the project as an unofficial tool used at work, and I have permission to present it in my CV.

[Features](#features) | [Example workflow](#example-workflow) | [Gallery](#gallery) | [Technology](#technology) | [Getting started](#getting-started) | [Roadmap](docs/roadmap.md) | [Documentation](#documentation)

## Features

I build the system for several departments working together, rather than maintaining separate registers and spreadsheets. I associate warehouse records with a specific location, employee and document. I control access through roles and explicitly assigned permissions.

| Area | What I provide |
| --- | --- |
| Warehouse | Materials and tools, product variants, units, conversions, warehouse buildings, storage zones and minimum stock levels |
| Goods receipts and issues | Documents with multiple lines, partial deliveries, movement history and protection against duplicate submissions |
| Tools | Individual devices with serial numbers, kit contents, employee assignments and return reconciliation |
| Purchase orders | Department purchases, limits, designated approvers and delivery allocation to the correct warehouse |
| Employees | Profiles, contracts, pay rates, promotions, department transfers, employment breaks and change history |
| Organization | An owner, board members, department heads, group leaders and project or team groups |
| Permissions | Separate administrator account capabilities, department permission pools, position privileges and access approvals |
| Messaging | Private conversations, group chats, content-deduplicated attachments, bookmarks and configurable retention |
| Calendar | A weekly time grid, event details, participants and scheduling conflict detection |
| PDF invoices | Uploads, format validation, document search and a preview without an external PDF reader |
| Dashboard | Message, notification, warehouse and calendar tiles, with a layout saved for each account |

### How I handle warehouse operations

- I give each product variant its own SKU. For example, I distinguish plasterboard colors, screw applications, tool brands and power sources.
- I store quantities with their units and packaging conversions. I do not combine kilograms, pieces and liters into one total.
- I track each device separately. When issuing a tool, I record the kit items actually handed over and compare the return against that list.
- I can physically accept an incomplete return and flag it for inspection. I retain additions and replacements in the device history.
- I reconcile deliveries with orders for the correct warehouse. I treat surplus materials returned from a construction site as a separate operation.
- I send reminders from the list of employees with outstanding tools. Each recipient receives only information about their own assignments.

## Example workflow

This is how I connect the modules in a typical process:

1. I configure a department, positions and a permission pool. As the owner, I set technical administrator capabilities separately.
2. I add an employee, a contract and an optional login account. The department head receives a notification about access awaiting approval.
3. I register a product, variant, unit and storage location. I set a minimum stock level when I want to monitor shortages.
4. I submit a purchase order. The accountant designated by the matching rule makes the approval decision.
5. I record the goods actually delivered. I reconcile partial quantities and successive orders while retaining the receipt document.
6. I issue materials and individual tools to an employee. I record the kit contents, date, recipient and purpose.
7. I reconcile the returned device and its accessories. I preserve shortages and replacements in the history and send a reminder when needed.
8. I use the dashboard to check current messages, notifications, stock and the next event.

## Gallery

I captured these screenshots in the running application using a separate demonstration database. All visible people, conversations, products and events are fictional. The application interface in the screenshots is in Polish; I describe the views in English below. Expand a section to see the full screenshot.

<details>
<summary><strong>Dashboard and daily overview</strong></summary>

I bring notifications, conversations, warehouse stock and the calendar together on the dashboard. I customize the tiles in My Profile and save the layout separately for each account.

![Dashboard showing pending access approval, stock information, messages and the next event](docs/images/dashboard.jpg)

</details>

<details>
<summary><strong>Warehouse, locations and available quantities</strong></summary>

I select a warehouse and storage zone, filter products and check available quantities. From this view, I open receipts and issues with multiple lines, documents and movement history.

![Warehouse view with location selectors, filters and demonstration plasterboard and screw stock](docs/images/warehouse.jpg)

</details>

<details>
<summary><strong>Employee profile</strong></summary>

I separate personal information, employment, assigned tools, team membership, account access and history into profile sections. I display data and editing actions according to permissions.

![Fictional employee profile with an identity card, access approval status and section navigation](docs/images/employee-profile.jpg)

</details>

<details>
<summary><strong>My Department, positions and team</strong></summary>

I show the department team, positions and permission pool in My Department. I let authorized users change settings and approve access within their delegated scope.

![Warehouse department view with a team summary, positions and pending access approval](docs/images/department.jpg)

</details>

<details>
<summary><strong>Messaging</strong></summary>

I provide a list of the user's own conversations and groups. I preserve an important message with a bookmark. I support attachments up to 10 MB and limit message length and retention.

![Private conversation about a materials delivery, including a bookmarked message](docs/images/messenger.jpg)

</details>

<details>
<summary><strong>Weekly calendar</strong></summary>

I display events on a weekly time grid. Selecting an event opens its description, location and participants. I check participant availability when creating an event.

![Weekly calendar with demonstration deliveries, a warehouse briefing and event details](docs/images/calendar.jpg)

</details>

<details>
<summary><strong>Owner's account permissions panel</strong></summary>

As the owner, I decide separately whether an administrator can add employees, edit employee data, change pay rates and reset passwords. I also configure data visibility and login account creation.

![Owner's panel with separate controls for technical administrator capabilities](docs/images/account-permissions.jpg)

</details>

I store identical chat attachment content once after checking SHA-256, size and every byte. I keep separate filenames and message-based access checks, and delete the content only after its last reference is removed. I describe the details in the [messaging guide](docs/messaging.md), written in Polish.

## How I protect data and access

I distinguish a person's organizational function, their department position and their technical account role. A position title alone does not grant administrator access.

- I reserve board decisions and administrator capability settings for the owner.
- I let department heads delegate only the permissions in their assigned pool.
- I require approval for new position assignments. Changing a department or position requires approval again.
- I control pay data, password resets, employee creation and data editing separately.
- I store passwords as BCrypt hashes. Password resets and permission changes invalidate previous sessions.
- I enforce authorization in the API, including access to other employees' profiles, conversations, files and warehouse locations.
- I record the actor, time and history of important changes. Record versions protect updates from overwriting changes made in another window.
- I use transactions for warehouse operations and request identifiers to recognize retries.

## Security event analysis

I record logins, access denials, rejected requests, conflicts and server failures. I correlate application and Nginx records using a server-generated request ID. I provide structured JSON and a separate SQL event log with restricted access and retention. I exclude passwords, tokens and form contents from these records.

I document my threat model, incident analysis procedures, network diagnostics and reproducible tests in the [security documentation](docs/security/README.md), currently written in Polish. I provide a standalone lab script using fictional data. SIEM, EDR, SOAR, AV and VPN integrations remain future work; I do not present them as implemented features.

## Technology

| Layer | What I use |
| --- | --- |
| Backend | Java 25, Spring Boot, Spring Security |
| Frontend | React, TypeScript, Vite, Tailwind CSS and shared UI components |
| Database | Microsoft SQL Server 2019 |
| Data access | JdbcTemplate, SQL procedures and JPA/Hibernate dependencies |
| Migrations | Flyway |
| PDF documents | Apache PDFBox and PDF.js |
| Deployment | Docker Compose and Nginx |
| Verification | JUnit, HTTP and SQL integration tests, browser checks |

I maintain dependency details in [pom.xml](backend/pom.xml) and [package.json](frontend/package.json). I describe module boundaries in the [architecture document](docs/architecture.md).

## Getting started

For container-based startup, I need Docker with Compose and an accessible SQL Server 2019 instance. I prepare the database and accounts using the [database setup guide in Polish](docs/database.md). I run SQL Server separately.

### 1. I prepare the configuration

For manually provisioned SQL accounts, I prepare the configuration as follows:

When I use the local database setup scripts, I keep the generated .env. I copy the template below only when I prepare the database and SQL accounts manually.

```powershell
Copy-Item .env.example .env
```

I fill in the following values in my local .env:

| Variable | What I configure |
| --- | --- |
| DATABASE_URL | A JDBC connection to the correct SQL Server instance and database |
| DATABASE_USER and DATABASE_PASSWORD | The application runtime account |
| MIGRATION_USER and MIGRATION_PASSWORD | The schema migration account |
| APP_ADMIN_PASSWORD | The initial administrator password, used only when no user other than the system echo account exists |

I keep an existing .env instead of overwriting it. I leave passwords and local access details out of the repository.

### 2. I start the application

Before starting the backup agent for the first time, I prepare its private key using Python 3.11 or later. I keep an existing key and store a secure copy separately:

```powershell
if (-not (Test-Path .local/operator.backup-key -PathType Leaf)) {
    python -m venv .local/backup-venv
    .local/backup-venv/Scripts/python -m pip install -r tools/backups/requirements.txt
    .local/backup-venv/Scripts/python tools/backups/backup.py keygen --key .local/operator.backup-key
}
```

I then start the application and its agent. The default backup and maintenance window is 00:00-01:00 in Europe/Warsaw. I configure it in the [recovery panel](docs/backup-panel.md), documented in Polish.

```powershell
docker compose up --build -d
```

| Address | What I check |
| --- | --- |
| [localhost:8088](http://localhost:8088) | The application interface |
| [API information](http://localhost:8080/api/v1/system/info) | API version and availability |
| [Server health](http://localhost:8080/actuator/health) | Backend health |

During initial setup, I sign in as admin with the password configured in APP_ADMIN_PASSWORD. Restarting the application does not change an existing password. After initialization, I set APP_BOOTSTRAP_ENABLED=false and run docker compose up -d. When running the backend in a container, I use a SQL Server address reachable from that container.

### 3. I stop the application services

```powershell
docker compose down
```

I describe the dependencies for local development, JDK setup, and Maven and npm commands in [requirements.md](requirements.md).

## How I organize the code

```text
backend/
  src/main/java/pl/uiwms/        Application logic and API modules
  src/main/resources/db/        Migrations and data configuration
  src/test/                     Java tests

frontend/
  src/app/                      Application shell and navigation
  src/features/                 Feature views
  src/components/ui/            Shared components
  src/lib/                      API client and utilities
  infra/                        Nginx configuration

database/sqlserver/             Database, configuration and test scripts
docs/                          Module documentation
docs/images/                   Application screenshots used in both READMEs
compose.yaml                   Frontend and backend startup
Update.md                      Change history
requirements.md                Environment requirements
```

## How I verify behavior

I check the Java build, JUnit tests, TypeScript and the Vite bundle with:

```powershell
docker compose build
```

I maintain integration scenarios in database/sqlserver/tests. I run them against a separate backend at localhost:18080 and the uiwms_schema_test database. I cover independent administrator capabilities, profile history, warehouse reconciliation, conversation isolation, retries and concurrent writes.

For the README screenshots, I use the same working modules with fictional data. I do not include passwords or real employee data in the images.

I configure automated checks in [GitHub Actions](.github/workflows/ci.yml): I build the backend and frontend and check migrations and SQL tests on a disposable SQL Server. I configure [Dependabot](.github/dependabot.yml) to propose weekly dependency updates. I describe the scope, local execution and limitations in the [CI guide](docs/ci.md), written in Polish.

I describe formatting, readability and unused-code checks in the [code style guide](docs/code-style.md), written in Polish.

## How I keep private files separate

I scan Git history with Gitleaks in the separate [Secret scanning workflow](.github/workflows/secrets.yml). I publish the result in the Actions summary and a report that omits secret values. I describe the scope and local command in the [Gitleaks guide](docs/security/gitleaks.md), written in Polish. I configure Java, JavaScript/TypeScript and Python SAST in the [CodeQL workflow](.github/workflows/codeql.yml), with results published to GitHub Code scanning. I describe the scope and initial setup in the [CodeQL guide](docs/security/codeql.md), written in Polish. I keep the first scan and findings review in R16; I plan Trivy, OWASP ZAP and Dependency-Check in R17-R19 of the [roadmap](docs/roadmap.md).

I include only the reviewed .env.example template with placeholder values. I keep real passwords and configuration locally. My [.gitignore](.gitignore) excludes environment files, .local data, raw artifacts, database backups, exports, user uploads, private keys and certificates.

I keep only reviewed demonstration screenshots in docs/images. My tests use demonstration accounts and sample passwords restricted to the isolated environment. A .gitignore change does not automatically remove an already tracked file from Git history, so I also check tracked files and history before publishing.

## What I plan to develop next

I keep unfinished work in the [roadmap with priorities, statuses, dependencies and completion criteria](docs/roadmap.md), currently written in Polish. I record completed changes separately in [Update.md](Update.md).

I implemented [encrypted database, attachment and configuration backups with isolated restore tests](docs/backups.md), documented in Polish. I record operator and timestamp metadata, use lossless compression, verify integrity and restore into a separate SQL Server. I provide an [admin backup and recovery panel](docs/backup-panel.md), documented in Polish, with archive selection, validation, confirmed recovery and owner-assigned permissions. A separate agent defaults to midnight backups and a 00:00-01:00 maintenance window in Europe/Warsaw. I support a one-time 24-hour postponement and console recovery. Before wider deployment, I will prepare HTTPS and monitoring. My operational priorities include stocktaking, transfers between warehouses and a controlled employee offboarding process.

I will then complete calendar invitation responses and expand tool servicing, projects and costs, reports and email delivery. I leave QR codes, mobile workflows, WebSocket/STOMP, time tracking and OCR for later stages, following the dependencies in the roadmap.

I also prepared an [update discovery scaffold](docs/system-updates.md) with image metadata and commit comparison. I keep private-repository discovery disabled and installation unavailable until the next implementation stage.

The current invoice module provides a PDF archive and preview. I will agree the scope of KSeF integration and complete accounting workflows separately. I treat monthly conversions of hourly rates as estimates, rather than actual payroll calculations.

## Documentation

The detailed documents linked below are currently in Polish.

| Topic | Where I describe it |
| --- | --- |
| Setup and startup | [Requirements](requirements.md), [database](docs/database.md) |
| Project design | [Architecture](docs/architecture.md), [roadmap](docs/roadmap.md) |
| Business continuity | [Backups, validation, recovery and scheduling](docs/backups.md) |
| Versions and deployment | [Update discovery scaffold and revision comparison](docs/system-updates.md), documented in Polish |
| Accounts and employees | [Authentication](docs/auth-employees.md), [account permissions](docs/account-lifecycle.md), [employee editing](docs/employee-editing.md) |
| Organization and departments | [Hierarchy and groups](docs/organization-and-groups.md), [positions and permissions](docs/department-module.md), [bulk transfers](docs/bulk-position-transfers.md) |
| Business operations | [Warehouse](docs/inventory.md), [orders and rules](docs/governance-and-orders.md), [PDF invoices](docs/invoices.md) |
| Collaboration and dashboard | [Messaging](docs/messaging.md), [calendar](docs/calendar.md), [dashboard](docs/dashboard.md) |
| Completed changes | [Update history](Update.md) |

I record the clean-copy startup results and the scope of my sensitive-data checks in the [pre-publication check](docs/publication-check.md), written in Polish.

## License

I release my own project code under the [MIT License](LICENSE). I permit its use, modification and distribution, including commercial use, provided that the copyright notice and license text are preserved. I provide the software without warranty under the terms of MIT.

I leave the licenses of third-party libraries and other dependencies unchanged.

I prepared some of the images and graphic elements used in this project with the help of AI.
