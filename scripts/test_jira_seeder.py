import unittest

from unittest.mock import Mock

from atlassian_client import (
    AtlassianError,
    ApiError,
)

from jira_seeder import (
    JiraSeeder,
    DEMO_LABEL,
    DEMO_MARKER,
    build_issue_description,
    make_issue_label,
    validate_project_key,
    status_category,
)


OPEN_RECORD = {
    "id": "PAY-B01",
    "summary": "Payment is broken",
    "state": "open",
    "priority": "Medium",
    "description": "Checkout sometimes fails.",
}

DONE_RECORD = {
    "id": "PAY-H01",
    "summary": "Payment gateway timeout",
    "state": "done",
    "priority": "High",
    "symptoms": "Checkout failed.",
    "rootCause": "Gateway timeout.",
    "resolution": "Adjusted timeout.",
    "verification": "Test checkout succeeded.",
}

SCENARIO = {
    "projectKey": "CFPAY",
    "projectName": "ContextFlow Payments",
    "issues": [DONE_RECORD, OPEN_RECORD],
}


def make_issue(category, labels=None):
    return {
        "key": "CFPAY-1",
        "fields": {
            "status": {
                "statusCategory": {
                    "key": category,
                }
            },
            "labels": (
                [DEMO_LABEL]
                if labels is None else labels
            ),
        },
    }


class JiraSeederTests(unittest.TestCase):

    def setUp(self):
        self.client = Mock()
        self.seeder = JiraSeeder(self.client)

    def test_valid_project_key(self):
        self.assertEqual(
            validate_project_key("CFPAY"),
            "CFPAY",
        )

    def test_invalid_project_key(self):
        with self.assertRaises(AtlassianError):
            validate_project_key("../PAY")

    def test_stable_issue_label(self):
        self.assertEqual(
            make_issue_label("PAY-H01"),
            "contextflow-demo-pay-h01",
        )

    def test_invalid_issue_label(self):
        with self.assertRaises(AtlassianError):
            make_issue_label('PAY-"invalid"')

    def test_open_issue_description(self):
        result = build_issue_description(
            OPEN_RECORD
        )

        self.assertEqual(result["type"], "doc")
        self.assertEqual(result["version"], 1)

        self.assertEqual(
            result["content"][0]["content"][0]["text"],
            OPEN_RECORD["description"],
        )

    def test_historical_issue_description(self):
        result = build_issue_description(
            DONE_RECORD
        )

        headings = [
            node["content"][0]["text"]
            for node in result["content"]
            if node["type"] == "heading"
        ]

        self.assertEqual(
            headings,
            [
                "Symptoms",
                "Root cause",
                "Resolution",
                "Verification",
            ],
        )

    def test_invalid_issue_state(self):
        record = dict(OPEN_RECORD, state="unknown")

        with self.assertRaises(AtlassianError):
            build_issue_description(record)

    def test_status_category(self):
        self.assertEqual(
            status_category(make_issue("done")),
            "done",
        )

    def test_reuses_demo_project(self):
        project = {
            "id": "10001",
            "key": "CFPAY",
            "description": DEMO_MARKER,
        }

        self.client.jira.return_value = project

        result = self.seeder.ensure_project(
            SCENARIO
        )

        self.assertEqual(result, project)
        self.assertEqual(
            self.client.jira.call_count, 1
        )

    def test_rejects_unrelated_existing_project(self):
        self.client.jira.return_value = {
            "key": "CFPAY",
            "description": "Real customer project",
        }

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_project(SCENARIO)

    def test_creates_missing_project(self):
        self.client.jira.side_effect = [
            ApiError(
                404, "GET",
                "/rest/api/3/project/CFPAY",
            ),
            {"accountId": "test-account"},
            {"id": "10001", "key": "CFPAY"},
        ]

        result = self.seeder.ensure_project(
            SCENARIO
        )

        self.assertEqual(result["key"], "CFPAY")

        payload = (
            self.client.jira.call_args.kwargs["payload"]
        )

        self.assertEqual(
            payload["description"],
            DEMO_MARKER,
        )

    def test_missing_project_permission_fails(self):
        self.client.jira.side_effect = ApiError(
            403, "GET", "/rest/api/3/project/CFPAY"
        )

        with self.assertRaises(ApiError):
            self.seeder.ensure_project(SCENARIO)

    def test_discovers_bug_type(self):
        self.client.jira.return_value = {
            "issueTypes": [
                {"id": "1", "name": "Task"},
                {"id": "2", "name": "Bug"},
            ]
        }

        self.assertEqual(
            self.seeder.get_bug_type_id("CFPAY"),
            "2",
        )

    def test_discovers_localized_bug_type(self):
        self.client.jira.return_value = {
            "issueTypes": [
                {"id": "2", "name": "Баг"},
            ]
        }

        self.assertEqual(
            self.seeder.get_bug_type_id("CFPAY"),
            "2",
        )

    def test_missing_bug_type_fails(self):
        self.client.jira.return_value = {
            "issueTypes": []
        }

        with self.assertRaises(AtlassianError):
            self.seeder.get_bug_type_id("CFPAY")

    def test_find_existing_issue(self):
        issue = make_issue("new")

        self.client.jira.return_value = {
            "issues": [issue],
            "isLast": True,
        }

        result = self.seeder.find_issue(
            "CFPAY", "PAY-B01"
        )

        self.assertEqual(result["key"], "CFPAY-1")

    def test_rejects_duplicate_issues(self):
        self.client.jira.return_value = {
            "issues": [
                make_issue("new"),
                make_issue("new"),
            ]
        }

        with self.assertRaises(AtlassianError):
            self.seeder.find_issue(
                "CFPAY", "PAY-B01"
            )

    def test_rejects_incomplete_search(self):
        self.client.jira.return_value = {
            "issues": [],
            "nextPageToken": "next",
        }

        with self.assertRaises(AtlassianError):
            self.seeder.find_issue(
                "CFPAY", "PAY-B01"
            )

    def test_reuses_existing_demo_issue(self):
        self.client.jira.return_value = {
            "issues": [make_issue("new")]
        }

        key = self.seeder.ensure_issue(
            "CFPAY", "2", {}, OPEN_RECORD
        )

        self.assertEqual(key, "CFPAY-1")
        self.assertEqual(
            self.client.jira.call_count, 1
        )

    def test_rejects_unmarked_existing_issue(self):
        self.client.jira.return_value = {
            "issues": [make_issue("new", [])]
        }

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_issue(
                "CFPAY", "2", {}, OPEN_RECORD
            )

    def test_creates_issue_with_stable_labels(self):
        self.client.jira.side_effect = [
            {"issues": [], "isLast": True},
            {"key": "CFPAY-1"},
        ]

        fields = {
            "labels": {},
            "priority": {
                "allowedValues": [
                    {"id": "3", "name": "Medium"}
                ]
            },
        }

        key = self.seeder.ensure_issue(
            "CFPAY", "2", fields, OPEN_RECORD
        )

        self.assertEqual(key, "CFPAY-1")

        payload = (
            self.client.jira.call_args.kwargs["payload"]
        )

        self.assertEqual(
            payload["fields"]["labels"],
            [
                DEMO_LABEL,
                "contextflow-demo-pay-b01",
            ],
        )

        self.assertEqual(
            payload["fields"]["priority"],
            {"id": "3"},
        )

    def test_requires_labels_field(self):
        self.client.jira.return_value = {
            "issues": []
        }

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_issue(
                "CFPAY", "2", {}, OPEN_RECORD
            )

    def test_already_done_is_not_modified(self):
        self.client.jira.return_value = (
            make_issue("done")
        )

        self.seeder.ensure_done("CFPAY-1")

        self.assertEqual(
            self.client.jira.call_count, 1
        )

    def test_transitions_historical_issue_to_done(self):
        self.client.jira.side_effect = [
            make_issue("new"),
            {
                "transitions": [
                    {
                        "id": "31",
                        "to": {
                            "statusCategory": {
                                "key": "done"
                            }
                        },
                    }
                ]
            },
            None,
            make_issue("done"),
        ]

        self.seeder.ensure_done("CFPAY-1")

        calls = self.client.jira.call_args_list

        self.assertEqual(calls[2].args[0], "POST")

        self.assertEqual(
            calls[2].kwargs["payload"],
            {"transition": {"id": "31"}},
        )

    def test_refuses_non_demo_transition(self):
        self.client.jira.return_value = (
            make_issue("new", [])
        )

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_done("CFPAY-1")

    def test_missing_transition_fails(self):
        self.client.jira.side_effect = [
            make_issue("new"),
            {"transitions": []},
        ]

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_done("CFPAY-1")


if __name__ == "__main__":
    unittest.main()
