# ContextFlow Privacy Policy

Effective date: December 3, 2026

## 1. Overview

ContextFlow is an Atlassian Forge application developed by
Alimkhan Slambek under the ContextFlow Labs project name.

This policy describes how ContextFlow accesses and processes
information when providing engineering investigation,
Jira enrichment, and Confluence publishing functionality.

## 2. Information processed

Depending on the requested operation, ContextFlow processes:

- Jira issue keys, summaries, descriptions, statuses and priorities.
- Historical engineering incidents.
- Confluence page titles and relevant document content.
- User instructions and approved engineering analyses.
- Operational metadata required for troubleshooting.

Access is subject to Atlassian permissions and granted app scopes.

## 3. Purpose of processing

Information is processed to:

- Retrieve relevant engineering context.
- Generate proposed investigations and root cause hypotheses.
- Prepare approved Jira issue updates.
- Publish approved runbooks and postmortems.
- Diagnose application errors and improve reliability.

## 4. Data storage and processing

ContextFlow runs on Atlassian Forge and uses native Rovo
and Atlassian MCP capabilities.

The current application does not maintain a separate external
database or independently hosted backend.

It does not intentionally persist personal data in a separate
application-controlled data store.

Approved Jira updates, comments, remote links and Confluence
documents are stored within the customer's Atlassian products.

Atlassian platform processing, AI processing, retention and
infrastructure policies continue to apply.

## 5. Operational logs

Application logs may contain issue identifiers, execution times,
retrieval statistics, action outcomes and error information.

Logs are used for operational troubleshooting and are subject
to Atlassian Forge logging and retention mechanisms.

Users should not include credentials, access tokens, passwords,
or unnecessary sensitive personal information in source records
or requests.

## 6. External services

ContextFlow does not use a separately hosted third-party LLM API,
external analytics service, or advertising platform.

The optional local demo data generator connects directly to
Atlassian Cloud using credentials supplied by its operator.

## 7. User control

Engineering investigations are read-only by default.

The application is designed to request explicit approval before
writing Jira analyses or publishing Confluence documents.

Users must review proposed content and verify that the intended
Confluence audience is appropriate.

Site administrators can manage app permissions, MCP availability,
and application installation through Atlassian administration.

## 8. Data retention and deletion

ContextFlow does not operate a separate persistent customer database.

Content created in Jira and Confluence remains subject to the
customer's Atlassian retention and deletion settings.

Uninstalling the application does not automatically delete
previously created Jira analyses or Confluence documents.

Privacy and deletion requests may be submitted through the
support channel below.

## 9. Atlassian privacy information

For information about Atlassian platform processing, please see:

https://www.atlassian.com/legal/privacy-policy

## 10. Contact

Developer: Alimkhan Slambek
Project: ContextFlow Labs

Support and privacy inquiries:

https://github.com/slambek/contextflow/issues

Do not include personal information, credentials, or confidential
engineering records in public GitHub issues.

## 11. Changes to this policy

This policy may be updated as the application evolves.
The latest version will be available in the project repository.
