import copy
import io
import unittest

from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import Mock, patch

from atlassian_client import AtlassianError

from seed_demo import (
    load_dataset,
    validate_dataset,
    select_scenarios,
    summarize_plan,
    apply_scenarios,
    build_parser,
    main,
)


class DatasetTests(unittest.TestCase):

    def setUp(self):
        self.data = load_dataset()

    def test_dataset_loads(self):
        self.assertEqual(
            self.data["schemaVersion"], 1
        )

    def test_total_scenarios(self):
        self.assertEqual(
            len(self.data["scenarios"]), 3
        )

    def test_total_record_counts(self):
        result = summarize_plan(
            self.data["scenarios"]
        )

        self.assertEqual(
            result,
            {
                "scenarios": 3,
                "projects": 3,
                "spaces": 1,
                "issues": 15,
                "historical": 9,
                "open": 6,
                "documents": 6,
            },
        )

    def test_payments_plan(self):
        result = summarize_plan(
            select_scenarios(
                self.data, "payments"
            )
        )

        self.assertEqual(result["issues"], 5)
        self.assertEqual(result["historical"], 3)
        self.assertEqual(result["open"], 2)
        self.assertEqual(result["documents"], 2)

    def test_authentication_selection(self):
        scenarios = select_scenarios(
            self.data, "authentication"
        )

        self.assertEqual(
            scenarios[0]["projectKey"],
            "CFAUTH",
        )

    def test_infrastructure_selection(self):
        scenarios = select_scenarios(
            self.data, "infrastructure"
        )

        self.assertEqual(
            scenarios[0]["projectKey"],
            "CFINFRA",
        )

    def test_unknown_scenario_fails(self):
        with self.assertRaises(AtlassianError):
            select_scenarios(
                self.data, "unknown"
            )

    def test_invalid_schema_version(self):
        self.data["schemaVersion"] = 99

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_duplicate_record_id(self):
        issues = self.data["scenarios"][0]["issues"]

        issues.append(
            copy.deepcopy(issues[0])
        )

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_duplicate_scenario(self):
        self.data["scenarios"].append(
            copy.deepcopy(
                self.data["scenarios"][0]
            )
        )

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_rejects_non_demo_project(self):
        self.data["scenarios"][0]["projectKey"] = "PAY"

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_rejects_non_demo_space(self):
        self.data["scenarios"][0]["spaceKey"] = "ENG"

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_missing_root_cause(self):
        del self.data["scenarios"][0]["issues"][0][
            "rootCause"
        ]

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_missing_open_description(self):
        del self.data["scenarios"][0]["issues"][3][
            "description"
        ]

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_unknown_document_reference(self):
        self.data["scenarios"][0]["documents"][0][
            "relatedIssueIds"
        ] = ["UNKNOWN-H01"]

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_open_document_reference(self):
        self.data["scenarios"][0]["documents"][0][
            "relatedIssueIds"
        ] = ["PAY-B01"]

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_duplicate_document_title(self):
        documents = self.data["scenarios"][0]["documents"]

        documents[1]["title"] = documents[0]["title"]

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)

    def test_invalid_document_sections(self):
        self.data["scenarios"][0]["documents"][0][
            "sections"
        ] = {}

        with self.assertRaises(AtlassianError):
            validate_dataset(self.data)


class CliTests(unittest.TestCase):

    def test_default_mode_is_safe(self):
        args = build_parser().parse_args([])

        self.assertFalse(args.apply)
        self.assertEqual(args.scenario, "all")

    def test_modes_are_mutually_exclusive(self):
        with redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                build_parser().parse_args(
                    ["--apply", "--dry-run"]
                )

    @patch("seed_demo.AtlassianClient.from_env")
    def test_dry_run_never_loads_credentials(
        self, client_factory
    ):
        output = io.StringIO()

        with redirect_stdout(output):
            result = main(["--dry-run"])

        self.assertEqual(result, 0)
        client_factory.assert_not_called()

        self.assertIn(
            "No network requests made",
            output.getvalue(),
        )

    @patch("seed_demo.AtlassianClient.from_env")
    def test_default_mode_never_creates_client(
        self, client_factory
    ):
        with redirect_stdout(io.StringIO()):
            result = main([])

        self.assertEqual(result, 0)
        client_factory.assert_not_called()

    def test_apply_requires_site_confirmation(self):
        with redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                main(["--apply"])

    @patch("seed_demo.apply_scenarios")
    @patch("seed_demo.AtlassianClient.from_env")
    def test_apply_rejects_wrong_site(
        self, client_factory, apply
    ):
        client_factory.return_value.site_url = (
            "https://example.atlassian.net"
        )

        with redirect_stdout(io.StringIO()):
            with redirect_stderr(io.StringIO()):
                result = main([
                    "--apply",
                    "--confirm-site",
                    "https://wrong.atlassian.net",
                ])

        self.assertEqual(result, 1)
        apply.assert_not_called()

    @patch("seed_demo.apply_scenarios")
    @patch("seed_demo.AtlassianClient.from_env")
    def test_apply_with_matching_site(
        self, client_factory, apply
    ):
        client_factory.return_value.site_url = (
            "https://example.atlassian.net"
        )

        apply.return_value = {}

        with redirect_stdout(io.StringIO()):
            result = main([
                "--apply",
                "--scenario",
                "payments",
                "--confirm-site",
                "https://example.atlassian.net",
            ])

        self.assertEqual(result, 0)

        scenarios = apply.call_args.args[1]

        self.assertEqual(len(scenarios), 1)

        self.assertEqual(
            scenarios[0]["id"], "payments"
        )

    @patch("seed_demo.ConfluenceSeeder")
    @patch("seed_demo.JiraSeeder")
    def test_orchestration_passes_real_issue_mapping(
        self, jira_class, confluence_class
    ):
        client = Mock()

        scenarios = select_scenarios(
            load_dataset(), "payments"
        )

        mapping = {
            "PAY-H01": "CFPAY-1",
            "PAY-H02": "CFPAY-2",
            "PAY-H03": "CFPAY-3",
        }

        jira = jira_class.return_value
        confluence = confluence_class.return_value

        jira.seed_scenario.return_value = mapping

        confluence.seed_scenario.return_value = {}

        with redirect_stdout(io.StringIO()):
            result = apply_scenarios(
                client, scenarios
            )

        confluence.seed_scenario.assert_called_once_with(
            scenarios[0], mapping
        )

        self.assertEqual(
            result["payments"]["issues"],
            mapping,
        )


if __name__ == "__main__":
    unittest.main()
