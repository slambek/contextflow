# ContextFlow — Smart Bug & Incident Resolver

**From vague bug reports to actionable engineering investigations.**

ContextFlow is an Atlassian Forge application that helps software teams investigate bugs, recover relevant engineering knowledge, and turn approved findings into Jira analyses and Confluence runbooks or postmortems. It combines a native Rovo agent, adaptive context retrieval, and a read-only MCP tool without requiring a separately hosted backend or a third-party LLM API key.

Built for Codegeist 2026 · Software teams

![Release](https://img.shields.io/badge/release-v0.6.0-blue) ![TypeScript tests](https://img.shields.io/badge/TypeScript_tests-140_passed-brightgreen) ![Python tests](https://img.shields.io/badge/Python_tests-105_passed-brightgreen) ![Platform](https://img.shields.io/badge/platform-Atlassian_Forge-0052CC)

> **Release status:** Production deployed and independently installed.
> Full workflows verified in development. Production Rovo workflow
> verification remains pending. Test badges describe recorded v0.6.0
> verification, not a live CI service.

## Why ContextFlow?

A report such as “Payment is broken” rarely provides enough information for an engineer to begin confidently. Useful findings may already exist in resolved Jira issues and Confluence documentation, but discovering and assembling them takes time. Generic AI suggestions can also confuse historical fixes with current facts.

ContextFlow retrieves traceable source records, excludes recognized previous ContextFlow output from the evidence pipeline, and proposes a structured investigation. Engineers remain responsible for verifying hypotheses and approving any changes.

## What it does

| Capability | Behavior |
| --- | --- |
| Engineering investigation | Retrieves the source issue, related completed issues from its project, and ranked Confluence pages. Produces hypotheses, diagnostic steps, priority recommendations, proposed acceptance criteria, and missing information. |
| Adaptive retrieval | If a successful Jira search has no matches, samples completed issue titles in the same project and derives alternative search terms. When Jira context is recovered, replaces the primary Confluence results with a search using the expanded terms. |
| Evidence isolation | Removes recognized managed AI analysis blocks from Jira descriptions before retrieval scoring. Excludes recognized ContextFlow-generated Confluence documents and flags unavailable or truncated evidence. |
| Jira enrichment | Writes an approved analysis as a managed ADF block, preserves the original description and manual content outside that block, optionally updates an approved priority, and attempts an audit comment. |
| Knowledge publishing | Creates a troubleshooting runbook or completed-incident postmortem in an approved Confluence space and links it to Jira. Matching managed pages are reused without overwriting. |
| Native MCP | Exposes the read-only context search action to compatible clients and Rovo Studio. Write actions are not exposed by this MCP module. |
| Reproducible demo | A standalone Python CLI creates synthetic payments, authentication, and Kubernetes scenarios. |

## Architecture

```mermaid
flowchart TD
    U[Engineer] --> R[Rovo agent]
    M[External MCP client or Rovo Studio] --> T[Native rovo:mcp module]
    R --> S[search-context]
    T --> S
    S --> J[Jira issue and completed issue search]
    S --> C[Confluence candidate search]
    J --> E[Evidence isolation and lexical ranking]
    C --> E
    E --> Q{Successful Jira search with zero matches?}
    Q -->|Yes| H[Sample completed project issue titles]
    H --> K[Expand technical keywords]
    K --> F[Secondary Jira and Confluence search]
    F --> O[Select recovered context and provenance]
    Q -->|No| O
    O --> B[Structured source records and warnings]
    B --> R
    B --> T
    R --> A[Engineering analysis and proposed changes]
    A --> P{Explicit write request and approval?}
    P -->|No| V[Read-only response]
    P -->|Yes| W[enrich-ticket or publish-runbook]
    W --> X[Jira ADF update and audit comment]
    W --> Y[Confluence page and Jira remote link]
```

The diagram is a logical overview: retrieval and ranking are bounded, and Jira and Confluence operations can partially succeed independently. The write branch selects one requested action, not both automatically.

### Adaptive retrieval in practice

An adversarial development-site test deliberately supplied `stripe payment checkout` for an infrastructure issue (`CFINFRA-4`). The primary search found no relevant Jira incidents and returned three unrelated payment/billing pages. ContextFlow then sampled three completed project issues and expanded the terms to `kubernetes`, `readiness`, `dns`, `probe`, `containers`, and `deployment`.

| Recorded result | Primary search | Final result |
| --- | ---: | ---: |
| Relevant historical Jira issues | 0 | 3 |
| Target Kubernetes documents | 0 | 2 |
| Unrelated payment/billing pages | 3 | 0 |

The complete corrected retrieval took 2.939 seconds in that invocation, excluding Rovo response generation. A subsequent ordinary Rovo investigation also exercised the fallback successfully. These are observations on the synthetic demo dataset, not a general accuracy or latency benchmark.

### Forge actions

| Action | Manifest verb | Purpose | Exposed through MCP |
| --- | --- | --- | --- |
| `search-context` | GET | Read and rank engineering context | Yes |
| `enrich-ticket` | UPDATE | Apply approved Jira analysis and optional priority | No |
| `publish-runbook` | CREATE | Publish or reuse a Confluence page and link Jira | No |

The search response includes canonical source URLs, relevance scores, evidence availability, provenance, truncation indicators, retrieval strategy, and warnings. Scores measure lexical overlap rather than causal confidence.

## Requirements

- Atlassian Cloud site with Jira and Rovo enabled.
- Confluence connected to the app for documentation retrieval and publication. The manifest requires Jira and declares Confluence optional; the complete experience uses both.
- Appropriate issue, project, space and page permissions for the intended operations.
- For source development: Node.js 22 (tested with 22.23.5), npm, and Forge CLI (tested with 16.0.0). The deployed Forge runtime is Node.js 24, ARM64.
- For optional demo provisioning: Python 3.9 or newer and an Atlassian API token with suitable permissions.

## Installation

### For evaluators

[![Install ContextFlow](https://img.shields.io/badge/Install-ContextFlow-0052CC?style=for-the-badge)](https://developer.atlassian.com/console/install/e3e799a8-b55b-4ccc-91e3-dc8a43c0422d?signature=AYABeGG7R7KTrAaq1QeQ6Jh7kKoAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBaFr%2BwKxoaIFbU%2Bz1zzfbPwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE7gp73DtGcf%2F%2BamuwIBEIA7Ak9nrCYSUk7WGkIkyJHyRg3XF6IHsEStii1ubJpVlRBgMR5wZ%2FD9EVKunoFPMaSYKH2I%2B7xFwyG9CZYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEI5h%2FbHdb7qjkLAGM9oVYCAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMaTmaWEtWK7Ma0xfAAgEQgDv03TpNpuuvWrJJn61I9WVQp6lueiK704Pc3QqwK6q%2BPgZWgbiOfsoRZ3oIOH2JI1W5VWpjZRsEy9ip1AAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXJyip0raT8uPE63wd9%2BcoUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxY6qDLqPclNzqg9XkCARCAO3tDoOWT6daWR8LVg3xme6VusCfc0lxIBOKivL%2FpJ967lDo0yIQ%2FEKmYQUIe0U1B6tzAESkFSs1sziBXAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAticV7KPP5TeUIRhYldVP%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLIob4phzDyDdY0xRF56zqh%2FgQrinh2obEPJKaJPN3bOREOKTYCKvVnSM6fJbSsOy8E0Bx3tU7IQ33zUdb10jdXOm8%3D&product=jira&product=confluence)

**Production installation is available.**

1. Open the installation link.
2. Select an Atlassian Cloud site with Jira.
3. Connect Confluence for the complete experience.
4. Review and approve the requested permissions.
5. Open Rovo Chat and select the ContextFlow agent.

Rovo Chat and Agents must be available and enabled on the
selected site.

Production installation with both Jira and Confluence has
been verified on a second Atlassian Cloud site.
Full production Rovo workflow verification remains pending
because Rovo Chat was unavailable on that test site.

The complete application workflows have been verified on
the development demo site.

- [Privacy Policy](PRIVACY.md)
- [Terms of Service](TERMS.md)
- [Support](https://github.com/slambek/contextflow/issues)

### For developers

From the repository root:

```bash
cd forge-app
npm ci
npm run typecheck
npm test
npm run lint
```

Install and authenticate the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/) if not already configured. The checked-in manifest identifies the original registered app. If you do not have access to that registration, register your own app using the Forge CLI and follow its prompts to update the app ID in your local copy. Do not deploy against someone else's registration.

For a registered app you control, deploy and install to a dedicated development site:

```bash
forge deploy -e development
forge install --site your-site.atlassian.net --product jira --environment development
forge install --site your-site.atlassian.net --product confluence --environment development
forge install list
```

Confirm both product connections are present. Follow CLI upgrade instructions if a new major app version or scope change requires approval. See [multi-app compatibility setup](https://developer.atlassian.com/platform/forge/build-an-app-compatible-with-confluence-and-jira/).

## Quick start

Open Rovo Chat on the installed site and select the **ContextFlow** agent. Use a real issue key from a project you can access.

**1. Investigate without changes**

> Investigate Jira issue CFPAY-4 using your search engineering context action. Find related historical incidents and documentation, propose root cause hypotheses and diagnostic steps, and include source references. Do not modify Jira or Confluence.

**2. Enrich a Jira bug**

> Investigate and enrich CFPAY-4. Preserve the original description and current priority. Show the full proposed analysis before making changes.

Review the preview, explicitly approve the intended change, and complete the Rovo action confirmation. Check the issue description, priority and audit comment afterwards.

**3. Publish a troubleshooting runbook**

> Prepare a troubleshooting runbook for CFINFRA-4 in Confluence space CFENG. Distinguish historical findings from current hypotheses. Show the complete document and destination before publishing.

Review content and space audience, approve, and complete the action confirmation. Open the resulting page and verify its Jira link.

**4. Prepare an incident postmortem**

> Prepare an incident postmortem for CFPAY-1 in CFENG using documented historical findings. Identify missing evidence and show the full preview before publishing.

Postmortem publication requires the source issue's status category to be Done. A missing resolution field produces a metadata warning rather than automatically disqualifying a completed issue. Done status does not prove the root cause is known.

The example issue keys assume the demo dataset has been created with those keys; use the actual keys printed by the generator if they differ.

## Demo data generator

The optional Python CLI is independent of the Forge runtime and uses only the Python standard library.

| Scenario | Project | Completed | Open | Knowledge pages |
| --- | --- | ---: | ---: | ---: |
| Payments | CFPAY | 3 | 2 | 2 |
| Authentication | CFAUTH | 3 | 2 | 2 |
| Infrastructure | CFINFRA | 3 | 2 | 2 |
| **Total** | **3 projects** | **9** | **6** | **6** |

Confluence destination: `CFENG`. All demo records are synthetic.

Preview the dataset without credentials or network access:

```bash
python3 scripts/seed_demo.py --dry-run
```

To apply it, configure the credentials described in the [generator guide](scripts/README.md), use a dedicated demo site, and explicitly confirm the site:

```bash
python3 scripts/seed_demo.py --scenario all --apply --confirm-site https://your-site.atlassian.net
```

Sequential reruns reuse matching managed records. Concurrent runs and transactional rollback are not supported. The space is initially private; grant only appropriate access. Revoke temporary API tokens after provisioning.

## Native MCP integration

The `rovo:mcp` module exposes `search-context` through Atlassian's native MCP infrastructure. No custom MCP server process is needed for the deployed app.

1. Ensure the app is installed and Rovo is enabled.
2. In Atlassian Administration, navigate to Apps → Sites → your site → Connected apps. Open the app details and enable the tools for MCP-compatible apps.
3. Connect a compatible MCP client to the endpoint for your app registration:

```text
https://mcp.atlassian.com/forge/APP_UUID
```

4. Complete the OAuth flow and choose the appropriate site. Discover the tool via the client's tools list; on the tested development installation it appeared as `search-context_development`.
5. Invoke the tool with an issue key and technical keywords:

```json
{
  "issueKey": "CFINFRA-4",
  "keywords": "stripe payment checkout"
}
```

The intentionally mismatched keywords demonstrate project-history recovery on the synthetic infrastructure scenario. Inspect the returned `retrieval` metadata and source records. No Jira or Confluence content is modified by this tool.

Verified using Rovo Studio and an external MCP Inspector client in development. MCP availability is subject to Atlassian feature availability, admin settings and client support. See the [Rovo MCP module reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/).

## Security and user control

- The Forge backend uses `api.asUser()` for Atlassian requests. Access depends on the authenticated user, granted scopes and product permissions.
- Investigation is read-only by default. The agent is instructed to preview writes, obtain explicit approval, and invoke the appropriate action only after approval. Write handlers validate the confirmation input; a boolean flag alone is not cryptographic proof of consent.
- Only the read action is listed in the MCP module. The installed app still requests write scopes for its native Rovo workflows.
- Managed Jira analysis boundaries support replacement rather than repeated appending. Malformed recognized boundaries are rejected or withheld.
- Generated-document detection uses title and content markers. This is a heuristic, not authorship verification or a general AI-content detector.
- Retrieved content is treated as untrusted reference material by the agent instructions. This reduces but does not eliminate prompt-injection or hallucination risks.
- Publication requires the user to review the destination space audience. The app does not automatically prove that every source reader permission matches the destination audience.
- Operational logs record metadata such as counts, execution duration, issue identifiers and errors; avoid secrets in source records and inspect logs before sharing.
- The manifest has no external egress permissions or remote backend declaration. Rovo and Atlassian platform processing still apply. Demo provisioning uses separate local API credentials, not Forge runtime credentials.

### Requested scopes

| Scope | Intended use |
| --- | --- |
| `read:jira-work` | Read source issues, history and Jira metadata |
| `write:jira-work` | Approved description/priority changes, comments and remote links |
| `search:confluence` | Discover relevant pages |
| `read:page:confluence` | Read selected page bodies |
| `read:space:confluence` | Resolve publication destination |
| `write:page:confluence` | Publish approved engineering documents |

## Repository structure

```text
forge-app/
  manifest.yml                 Rovo agent, actions, MCP, scopes
  src/
    index.ts                   Context retrieval orchestration
    actions/                   Jira enrichment and publication
    services/                  Jira, Confluence and site APIs
    types/                     Source and payload types
    utils/                     Evidence, ranking, URLs, ADF and storage
  tests/                       TypeScript unit and regression tests
scripts/
  demo_data.json               Synthetic engineering scenarios
  seed_demo.py                 Demo provisioning CLI
  atlassian_client.py          HTTP and authentication helpers
  jira_seeder.py               Jira provisioning
  confluence_seeder.py         Confluence provisioning
  test_*.py                    Python tests
  README.md                    Detailed generator guide
```

## Testing and verification

```bash
(cd forge-app && npm run typecheck && npm test && npm run lint)
python3 -m unittest discover -s scripts -p 'test_*.py'
git diff --check
```

Recorded release results: **140 TypeScript tests + 105 Python tests = 245 passing tests**. These are unit/regression tests, not 245 end-to-end tests. Live cloud checks were performed separately.

| Development-site check | Recorded outcome |
| --- | --- |
| External MCP context retrieval | Successful |
| Adversarial keyword recovery | Three target Jira incidents and two target Confluence pages recovered |
| Normal retrieval | Fallback not invoked when matching Jira evidence exists |
| Jira enrichment regression | Existing analysis replaced, Medium priority retained, audit comment added |
| Confluence publication regression | New runbook created and linked to source issue |
| Completed-incident publication | Postmortem published; open-issue postmortem rejected in earlier verification |
| Demo dataset provisioning | All three projects, fifteen issues and six seed pages created; sequential payment rerun reused records |

## Known limitations

- Retrieval is lexical, not semantic. Candidate limits, indexing behavior, keyword choice and mixed-domain project history can reduce recall or introduce unrelated documents.
- Adaptive expansion currently targets successful Jira searches with zero returned matches; it does not solve every partially relevant or Confluence-only search failure.
- Historical findings and synthetic sources do not establish current infrastructure or root causes. Rovo may still produce unsupported details or imperfect citations; human review is required.
- Marker-based evidence isolation does not detect all AI-generated content. Ordinary source documents are not automatically verified or human-authored.
- Source URLs currently assume standard `*.atlassian.net` site origins.
- Jira writes, comments, page publication and remote links are separate operations. Partial failures and concurrent-write races are possible; sequential reuse is not a transactional guarantee.
- Existing generated Confluence pages are reused, not automatically refreshed.
- The Markdown converter supports a limited subset. Complex Markdown, custom workflows and access policies may require adaptation.
- Production installation was verified on a second site. Full production
  Rovo workflow validation remains pending. No production SLA or
  generalized accuracy claim is made.

## Project status

- **Source release:** v0.6.0-quality-hardening (`d9ff975`).
- **Forge production version:** 2.0.0.
- **Automated tests:** 245 passed.
- **Development workflows:** verified.
- **Production distribution:** enabled.
- **Independent installation:** Jira and Confluence connected successfully.
- **Demo provisioning:** verified on two independent Atlassian Cloud sites.
- **Production Rovo workflows:** pending verification.
- **Runs on Atlassian:** eligibility confirmed by Forge deployment.

## Legal and support

- [MIT License](LICENSE)
- [Privacy Policy](PRIVACY.md)
- [Terms of Service](TERMS.md)
- [Support and feedback](https://github.com/slambek/contextflow/issues)

---

Built for [Codegeist 2026](https://codegeist2026.devpost.com/).

Powered by [Atlassian Forge](https://developer.atlassian.com/platform/forge/).
