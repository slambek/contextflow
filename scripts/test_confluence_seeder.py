import unittest

from unittest.mock import Mock

from atlassian_client import AtlassianError

from confluence_seeder import (
    ConfluenceSeeder,
    build_document_storage,
    document_marker,
    validate_space_key,
    validate_numeric_id,
)

from jira_seeder import DEMO_MARKER


SITE = "https://example.atlassian.net"

DOCUMENT = {
    "id": "PAY-D01",
    "title": "Payment Troubleshooting Runbook",
    "sections": {
        "Symptoms": ["Checkout fails."],
        "Investigation": ["Check application logs."],
    },
    "relatedIssueIds": ["PAY-H01"],
}

MAPPING = {
    "PAY-H01": "CFPAY-1",
}

SPACE = {
    "id": "10001",
    "key": "CFENG",
    "status": "current",
    "homepageId": "10002",
    "description": {
        "plain": {
            "value": DEMO_MARKER,
        },
    },
}

PAGE = {
    "id": "20001",
    "spaceId": "10001",
    "title": DOCUMENT["title"],
    "status": "current",
}


class ConfluenceSeederTests(unittest.TestCase):

    def setUp(self):
        self.client = Mock()
        self.client.site_url = SITE

        self.seeder = ConfluenceSeeder(self.client)

    def test_valid_space_key(self):
        self.assertEqual(
            validate_space_key("CFENG"),
            "CFENG",
        )

    def test_invalid_space_key(self):
        with self.assertRaises(AtlassianError):
            validate_space_key("../ENG")

    def test_numeric_id_validation(self):
        self.assertEqual(
            validate_numeric_id(10001),
            "10001",
        )

    def test_invalid_numeric_id(self):
        with self.assertRaises(AtlassianError):
            validate_numeric_id("../10001")

    def test_document_marker(self):
        self.assertEqual(
            document_marker("PAY-D01"),
            "ContextFlow demo document: PAY-D01",
        )

    def test_invalid_document_marker(self):
        with self.assertRaises(AtlassianError):
            document_marker("<script>")

    def test_builds_storage_document(self):
        result = build_document_storage(
            DOCUMENT, MAPPING, SITE
        )

        self.assertIn(
            "<h2>Symptoms</h2>", result
        )

        self.assertIn(
            "<li>Checkout fails.</li>", result
        )

        self.assertIn(DEMO_MARKER, result)

    def test_includes_stable_document_marker(self):
        result = build_document_storage(
            DOCUMENT, MAPPING, SITE
        )

        self.assertIn(
            document_marker(DOCUMENT["id"]),
            result,
        )

    def test_builds_absolute_jira_links(self):
        result = build_document_storage(
            DOCUMENT, MAPPING, SITE
        )

        self.assertIn(
            'href="https://example.atlassian.net'
            '/browse/CFPAY-1"',
            result,
        )

    def test_escapes_html(self):
        document = dict(
            DOCUMENT,
            sections={
                "<script>": ["<img src=x> & test"],
            },
        )

        result = build_document_storage(
            document, MAPPING, SITE
        )

        self.assertIn(
            "&lt;script&gt;", result
        )

        self.assertNotIn(
            "<img src=x>", result
        )

        self.assertIn("&amp; test", result)

    def test_missing_issue_mapping_fails(self):
        with self.assertRaises(AtlassianError):
            build_document_storage(
                DOCUMENT, {}, SITE
            )

    def test_invalid_issue_mapping_fails(self):
        with self.assertRaises(AtlassianError):
            build_document_storage(
                DOCUMENT,
                {"PAY-H01": "../invalid"},
                SITE,
            )

    def test_reuses_existing_demo_space(self):
        self.client.confluence.return_value = {
            "results": [SPACE],
        }

        result = self.seeder.ensure_space("CFENG")

        self.assertEqual(result, SPACE)

        self.assertEqual(
            self.client.confluence.call_count,
            1,
        )

    def test_rejects_unrelated_space(self):
        space = dict(
            SPACE,
            description={
                "plain": {"value": "Customer data"}
            },
        )

        self.client.confluence.return_value = {
            "results": [space],
        }

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_space("CFENG")

    def test_rejects_archived_space(self):
        self.client.confluence.return_value = {
            "results": [
                dict(SPACE, status="archived")
            ],
        }

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_space("CFENG")

    def test_creates_private_space(self):
        self.client.confluence.side_effect = [
            {"results": []},
            SPACE,
        ]

        result = self.seeder.ensure_space("CFENG")

        self.assertEqual(result["id"], "10001")

        payload = (
            self.client.confluence
            .call_args.kwargs["payload"]
        )

        self.assertTrue(payload["createPrivateSpace"])

        self.assertEqual(
            payload["description"]["value"],
            DEMO_MARKER,
        )

    def test_rejects_ambiguous_space_lookup(self):
        self.client.confluence.return_value = {
            "results": [SPACE, SPACE],
        }

        with self.assertRaises(AtlassianError):
            self.seeder.find_space("CFENG")

    def test_creates_page(self):
        self.client.confluence.side_effect = [
            {"results": []},
            PAGE,
        ]

        result = self.seeder.ensure_page(
            SPACE, DOCUMENT, MAPPING
        )

        self.assertTrue(result["created"])

        self.assertEqual(
            result["pageId"], "20001"
        )

        payload = (
            self.client.confluence
            .call_args.kwargs["payload"]
        )

        self.assertEqual(
            payload["spaceId"], "10001"
        )

        self.assertEqual(
            payload["parentId"], "10002"
        )

        self.assertEqual(
            payload["body"]["representation"],
            "storage",
        )

    def test_reuses_existing_page(self):
        self.client.confluence.side_effect = [
            {"results": [PAGE]},
            {
                "body": {
                    "storage": {
                        "value": build_document_storage(
                            DOCUMENT,
                            MAPPING,
                            SITE,
                        ),
                    },
                },
            },
        ]

        result = self.seeder.ensure_page(
            SPACE, DOCUMENT, MAPPING
        )

        self.assertFalse(result["created"])

        self.assertEqual(
            result["pageId"], "20001"
        )

        for call in self.client.confluence.call_args_list:
            self.assertEqual(call.args[0], "GET")

    def test_rejects_unmarked_page(self):
        self.client.confluence.side_effect = [
            {"results": [PAGE]},
            {
                "body": {
                    "storage": {
                        "value": "<p>Unrelated page</p>",
                    },
                },
            },
        ]

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_page(
                SPACE, DOCUMENT, MAPPING
            )

    def test_rejects_wrong_document_marker(self):
        self.client.confluence.side_effect = [
            {"results": [PAGE]},
            {
                "body": {
                    "storage": {
                        "value": (
                            DEMO_MARKER
                            + " ContextFlow demo document: PAY-D02"
                        ),
                    },
                },
            },
        ]

        with self.assertRaises(AtlassianError):
            self.seeder.ensure_page(
                SPACE, DOCUMENT, MAPPING
            )

    def test_rejects_ambiguous_page_lookup(self):
        self.client.confluence.return_value = {
            "results": [PAGE, PAGE],
        }

        with self.assertRaises(AtlassianError):
            self.seeder.find_page(
                SPACE["id"],
                DOCUMENT["title"],
            )

    def test_rejects_incomplete_page_lookup(self):
        self.client.confluence.return_value = {
            "results": [],
            "_links": {"next": "/next"},
        }

        with self.assertRaises(AtlassianError):
            self.seeder.find_page(
                SPACE["id"],
                DOCUMENT["title"],
            )

    def test_page_url(self):
        self.assertEqual(
            self.seeder.page_url("20001"),
            SITE
            + "/wiki/pages/viewpage.action?pageId=20001",
        )


if __name__ == "__main__":
    unittest.main()
