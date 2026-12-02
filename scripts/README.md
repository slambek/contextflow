# ContextFlow Demo Data Generator

A standalone Python CLI for provisioning synthetic engineering
incidents and knowledge base documentation in Atlassian Cloud.

## Features

- Three independent engineering scenarios:
  - Payments
  - Authentication
  - Kubernetes infrastructure
- Three dedicated Jira projects.
- Fifteen synthetic Jira issues.
- Nine historical incidents in the Done status category.
- Six unresolved bug reports.
- Six Confluence knowledge base documents.
- Real Jira references inside generated Confluence pages.
- Stable record identifiers and ownership markers.
- Sequential duplicate prevention.
- Dry-run mode without credentials or network requests.
- Explicit target-site confirmation before writes.
- No third-party Python dependencies.

## Requirements

- Python 3.9 or newer.
- Python 3.11 or newer recommended.
- Atlassian Cloud site with Jira and Confluence.
- Atlassian account with sufficient project, issue,
  transition, space and page creation permissions.
- Atlassian API token for live operations.

## Architecture

```text
scripts/
  demo_data.json
  seed_demo.py
  atlassian_client.py
  jira_seeder.py
  confluence_seeder.py
  test_atlassian_client.py
  test_jira_seeder.py
  test_confluence_seeder.py
  test_seed_demo.py
  README.md
```

The generator runs locally and is independent of the deployed
Forge application. API credentials are not required by the
ContextFlow Rovo agent or its Forge backend.

## Demo scenarios

| Scenario | Jira project | Historical | Open | Documents |
|----------|--------------|------------|------|-----------|
| Payments | CFPAY | 3 | 2 | 2 |
| Authentication | CFAUTH | 3 | 2 | 2 |
| Infrastructure | CFINFRA | 3 | 2 | 2 |
| Total | 3 projects | 9 | 6 | 6 |

Confluence space: CFENG.

All records are synthetic and intended for demonstrations.

## Dry run

Run from the repository root:

```bash
python3 scripts/seed_demo.py --dry-run
```

Preview an individual scenario:

```bash
python3 scripts/seed_demo.py --scenario payments --dry-run
```

Available scenarios:

- all
- payments
- authentication
- infrastructure

Dry-run is the default mode. It does not load credentials,
perform network requests or modify Atlassian data.

## Authentication

Configure environment variables using your own account
and a dedicated Atlassian Cloud demo site.

```bash
export ATLASSIAN_SITE_URL="https://your-site.atlassian.net"
export ATLASSIAN_EMAIL="your-email@example.com"
```

For zsh, enter the API token without displaying it:

```bash
read -rs "ATLASSIAN_API_TOKEN?Enter Atlassian API token: "
export ATLASSIAN_API_TOKEN
echo
```

For an unscoped API token:

```bash
unset ATLASSIAN_CLOUD_ID
```

The HTTP client also supports scoped tokens through the
ATLASSIAN_CLOUD_ID environment variable. Appropriate scopes
and permissions are required. Scoped-token URL construction
is unit-tested but live scoped-token authentication has not
been verified.

Never commit API tokens or include them in logs.

## Apply

Create a single scenario:

```bash
python3 scripts/seed_demo.py \
  --scenario payments \
  --apply \
  --confirm-site https://your-site.atlassian.net
```

Create the complete dataset:

```bash
python3 scripts/seed_demo.py \
  --scenario all \
  --apply \
  --confirm-site https://your-site.atlassian.net
```

The confirmation URL must match ATLASSIAN_SITE_URL.

## Duplicate prevention

The generator uses stable Jira labels, project ownership
markers, Confluence page titles and document markers.

Sequential repeated runs reuse matching demo records
instead of creating new copies.

Existing issue descriptions and Confluence page content
are not overwritten.

Existing historical demo issues may be transitioned to Done
if they are not already in that status category.

## Safety and limitations

- Dry-run does not inspect live Atlassian state.
- Existing unrelated projects and pages are rejected.
- Confluence spaces are initially created as private.
- No automatic deletion or destructive cleanup is performed.
- Write requests are not automatically retried.
- Read requests support bounded retries.
- Concurrent executions are not supported.
- Jira search indexing can introduce visibility delays.
- Operations are not transactional.
- Interrupted runs may leave partially created datasets.
- Inspect existing records before retrying failed writes.
- Custom workflows and required fields may need adaptation.
- Done status does not necessarily imply a populated
  Jira resolution field.
- Sharing demo content requires appropriate site permissions.

## Automated tests

```bash
python3 -m unittest discover -s scripts -p 'test_*.py' -v
python3 -m compileall -q scripts
```

Test counts by suite:

| Suite | Tests |
|-------|------:|
| Atlassian REST client | 29 |
| Jira seeder | 26 |
| Confluence seeder | 24 |
| Dataset and CLI | 26 |
| Total | 105 |

Unit tests use mocked API responses and do not require
credentials or network access.

## Live verification

Verified on an Atlassian Cloud development demo site:

- Jira and Confluence authentication.
- Creation of all three Jira projects.
- Creation of all fifteen Jira issues.
- Nine historical issues transitioned to Done.
- Six unresolved issues retained in the new status category.
- Creation of one Confluence space.
- Creation of all six Confluence documents.
- Valid Jira references inside document bodies.
- Sequential payment scenario rerun reused all nine objects.
- Final dataset verification found no duplicate demo records.
- ContextFlow Rovo searches returned relevant historical
  incidents and documentation across engineering domains.

Rovo source-link accuracy, evidence attribution and
response formatting remain separate hardening tasks.

## Security cleanup

After completing live verification:

```bash
unset ATLASSIAN_API_TOKEN
unset ATLASSIAN_EMAIL
unset ATLASSIAN_SITE_URL
unset ATLASSIAN_CLOUD_ID
```

Revoke the temporary API token in Atlassian account settings.

The generated Atlassian data and deployed Forge application
remain available after token revocation.
