"""Create isolated ContextFlow demo projects and Jira issues."""

import re

from atlassian_client import AtlassianError, ApiError


DEMO_MARKER = "ContextFlow synthetic demo dataset v1"

PROJECT_TEMPLATE = (
    "com.pyxis.greenhopper.jira:"
    "gh-simplified-scrum-classic"
)

DEMO_LABEL = "contextflow-demo"


def validate_project_key(key):
    if not isinstance(key, str) or not re.fullmatch(
        r"[A-Z][A-Z0-9]{1,9}", key
    ):
        raise AtlassianError("Invalid project key.")

    return key


def make_issue_label(record_id):
    if not isinstance(record_id, str) or not re.fullmatch(
        r"[A-Z0-9-]{1,40}", record_id
    ):
        raise AtlassianError("Invalid demo record ID.")

    return "contextflow-demo-" + record_id.lower()


def paragraph(text):
    return {
        "type": "paragraph",
        "content": [
            {
                "type": "text",
                "text": text,
            }
        ],
    }


def heading(text):
    return {
        "type": "heading",
        "attrs": {"level": 2},
        "content": [
            {
                "type": "text",
                "text": text,
            }
        ],
    }


def build_issue_description(record):
    content = []

    if record["state"] == "done":
        fields = [
            ("Symptoms", "symptoms"),
            ("Root cause", "rootCause"),
            ("Resolution", "resolution"),
            ("Verification", "verification"),
        ]

        for title, field in fields:
            content.append(heading(title))
            content.append(paragraph(record[field]))

    elif record["state"] == "open":
        content.append(
            paragraph(record["description"])
        )

    else:
        raise AtlassianError(
            "Unsupported demo issue state."
        )

    return {
        "type": "doc",
        "version": 1,
        "content": content,
    }


def status_category(issue):
    return (
        issue.get("fields", {})
        .get("status", {})
        .get("statusCategory", {})
        .get("key")
    )


class JiraSeeder:

    def __init__(self, client):
        self.client = client

    def get_project(self, key):
        key = validate_project_key(key)

        try:
            return self.client.jira(
                "GET",
                "/rest/api/3/project/" + key,
            )

        except ApiError as error:
            if error.status == 404:
                return None

            raise

    def ensure_project(self, scenario):
        key = validate_project_key(
            scenario["projectKey"]
        )

        existing = self.get_project(key)

        if existing:
            if existing.get("description") != DEMO_MARKER:
                raise AtlassianError(
                    "Project {} exists but is not a "
                    "ContextFlow demo project.".format(key)
                )

            print("[REUSE] Jira project:", key)

            return existing

        account = self.client.jira(
            "GET",
            "/rest/api/3/myself",
        )

        account_id = account.get("accountId")

        if not account_id:
            raise AtlassianError(
                "Could not determine project lead."
            )

        result = self.client.jira(
            "POST",
            "/rest/api/3/project",
            payload={
                "key": key,
                "name": scenario["projectName"],
                "projectTypeKey": "software",
                "projectTemplateKey": PROJECT_TEMPLATE,
                "description": DEMO_MARKER,
                "leadAccountId": account_id,
                "assigneeType": "UNASSIGNED",
            },
        )

        if not result or not result.get("id"):
            raise AtlassianError(
                "Project creation result is incomplete."
            )

        print("[CREATE] Jira project:", key)

        return result

    def get_bug_type_id(self, project_key):
        project_key = validate_project_key(
            project_key
        )

        result = self.client.jira(
            "GET",
            "/rest/api/3/issue/createmeta/"
            + project_key
            + "/issuetypes",
            query={"maxResults": 100},
        )

        issue_types = result.get("issueTypes", [])

        matches = [
            item for item in issue_types
            if item.get("name", "").casefold()
            in ("bug", "баг", "ошибка")
            and not item.get("subtask", False)
        ]

        if len(matches) != 1:
            raise AtlassianError(
                "Expected exactly one Bug issue type "
                "in project {}.".format(project_key)
            )

        return str(matches[0]["id"])

    def get_create_fields(
        self, project_key, issue_type_id
    ):
        project_key = validate_project_key(
            project_key
        )

        if not str(issue_type_id).isdigit():
            raise AtlassianError(
                "Invalid issue type ID."
            )

        result = self.client.jira(
            "GET",
            "/rest/api/3/issue/createmeta/"
            + project_key
            + "/issuetypes/"
            + str(issue_type_id),
            query={"maxResults": 100},
        )

        fields = result.get("fields", [])

        return {
            field.get("fieldId") or field.get("key"):
                field
            for field in fields
        }

    def find_issue(self, project_key, record_id):
        project_key = validate_project_key(
            project_key
        )

        label = make_issue_label(record_id)

        result = self.client.jira(
            "GET",
            "/rest/api/3/search/jql",
            query={
                "jql": (
                    'project = "{}" AND labels = "{}"'
                    .format(project_key, label)
                ),
                "fields": "summary,status,labels",
                "maxResults": 10,
            },
        )

        issues = result.get("issues", [])

        if (
            len(issues) > 1
            or result.get("nextPageToken")
            or result.get("isLast") is False
        ):
            raise AtlassianError(
                "Duplicate or ambiguous demo records: "
                + record_id
            )

        return issues[0] if issues else None

    def ensure_issue(
        self,
        project_key,
        issue_type_id,
        create_fields,
        record,
    ):
        existing = self.find_issue(
            project_key,
            record["id"],
        )

        if existing:
            labels = (
                existing.get("fields", {})
                .get("labels", [])
            )

            if DEMO_LABEL not in labels:
                raise AtlassianError(
                    "Existing issue lacks demo marker."
                )

            print("[REUSE] Jira issue:", existing["key"])

            return existing["key"]

        if "labels" not in create_fields:
            raise AtlassianError(
                "Labels field unavailable; "
                "cannot safely seed demo issues."
            )

        fields = {
            "project": {"key": project_key},
            "issuetype": {"id": issue_type_id},
            "summary": record["summary"],
            "description": build_issue_description(record),
            "labels": [
                DEMO_LABEL,
                make_issue_label(record["id"]),
            ],
        }

        priority_meta = create_fields.get("priority", {})

        priorities = priority_meta.get(
            "allowedValues", []
        )

        matches = [
            item for item in priorities
            if item.get("name", "").casefold()
            == record["priority"].casefold()
        ]

        if len(matches) == 1:
            fields["priority"] = {
                "id": str(matches[0]["id"])
            }

        else:
            print(
                "[WARN] Requested priority unavailable; "
                "using project default:",
                record["priority"],
            )

        result = self.client.jira(
            "POST",
            "/rest/api/3/issue",
            payload={"fields": fields},
        )

        key = result.get("key") if result else None

        if not key:
            raise AtlassianError(
                "Issue creation result is incomplete."
            )

        print("[CREATE] Jira issue:", key)

        return key

    def get_issue(self, key):
        if not re.fullmatch(
            r"[A-Z][A-Z0-9]+-[0-9]+", key
        ):
            raise AtlassianError("Invalid issue key.")

        return self.client.jira(
            "GET",
            "/rest/api/3/issue/" + key,
            query={
                "fields": "status,resolution,labels"
            },
        )

    def ensure_done(self, key):
        issue = self.get_issue(key)

        labels = issue.get("fields", {}).get(
            "labels", []
        )

        if DEMO_LABEL not in labels:
            raise AtlassianError(
                "Refusing to transition a non-demo issue."
            )

        if status_category(issue) == "done":
            return

        for _ in range(3):
            result = self.client.jira(
                "GET",
                "/rest/api/3/issue/"
                + key
                + "/transitions",
            )

            transitions = result.get(
                "transitions", []
            )

            def target_category(transition):
                return (
                    transition.get("to", {})
                    .get("statusCategory", {})
                    .get("key")
                )

            done = [
                item for item in transitions
                if target_category(item) == "done"
            ]

            progress = [
                item for item in transitions
                if target_category(item) == "indeterminate"
            ]

            if len(done) == 1:
                transition = done[0]

            elif (
                not done
                and status_category(issue) == "new"
                and len(progress) == 1
            ):
                transition = progress[0]

            else:
                raise AtlassianError(
                    "No unambiguous transition to Done "
                    "for issue " + key
                )

            self.client.jira(
                "POST",
                "/rest/api/3/issue/"
                + key
                + "/transitions",
                payload={
                    "transition": {
                        "id": str(transition["id"])
                    }
                },
            )

            issue = self.get_issue(key)

            if status_category(issue) == "done":
                print("[DONE] Jira issue:", key)
                return

        raise AtlassianError(
            "Issue did not reach Done: " + key
        )

    def seed_scenario(self, scenario):
        project_key = scenario["projectKey"]

        self.ensure_project(scenario)

        issue_type_id = self.get_bug_type_id(
            project_key
        )

        create_fields = self.get_create_fields(
            project_key,
            issue_type_id,
        )

        mapping = {}

        for record in scenario["issues"]:
            key = self.ensure_issue(
                project_key,
                issue_type_id,
                create_fields,
                record,
            )

            if record["state"] == "done":
                self.ensure_done(key)

            mapping[record["id"]] = key

        return mapping
