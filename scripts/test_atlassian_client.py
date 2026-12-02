import base64
import io
import json
import os
import unittest

from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

from atlassian_client import (
    AtlassianClient,
    AtlassianError,
    ApiError,
    ConfigurationError,
    NoRedirectHandler,
    validate_site_url,
)


SITE = "https://example.atlassian.net"
CLOUD_ID = "dfcd68c8-5aa4-48ff-b6fa-e01a3425df85"


def make_response(payload):
    return io.BytesIO(
        json.dumps(payload).encode("utf-8")
    )


def make_http_error(status, headers=None):
    return HTTPError(
        SITE,
        status,
        "Test HTTP error",
        headers or {},
        io.BytesIO(b""),
    )


class AtlassianClientTests(unittest.TestCase):

    def setUp(self):
        self.opener = Mock()
        self.sleeper = Mock()

        self.client = AtlassianClient(
            SITE,
            "tester@example.com",
            "fake-test-token",
            opener=self.opener,
            sleeper=self.sleeper,
        )

    def test_valid_site_url(self):
        self.assertEqual(
            validate_site_url(SITE + "/"),
            SITE,
        )

    def test_rejects_http_site(self):
        with self.assertRaises(ConfigurationError):
            validate_site_url(
                "http://example.atlassian.net"
            )

    def test_rejects_external_site(self):
        with self.assertRaises(ConfigurationError):
            validate_site_url(
                "https://example.com"
            )

    def test_rejects_url_credentials(self):
        with self.assertRaises(ConfigurationError):
            validate_site_url(
                "https://user:pass@example.atlassian.net"
            )

    def test_rejects_url_path(self):
        with self.assertRaises(ConfigurationError):
            validate_site_url(SITE + "/jira")

    def test_jira_url(self):
        self.assertEqual(
            self.client._build_url(
                "jira", "/rest/api/3/myself"
            ),
            SITE + "/rest/api/3/myself",
        )

    def test_confluence_url(self):
        self.assertEqual(
            self.client._build_url(
                "confluence", "/wiki/api/v2/spaces"
            ),
            SITE + "/wiki/api/v2/spaces",
        )

    def test_scoped_token_url(self):
        client = AtlassianClient(
            SITE,
            "tester@example.com",
            "fake-token",
            cloud_id=CLOUD_ID,
        )

        self.assertEqual(
            client._build_url(
                "jira", "/rest/api/3/myself"
            ),
            "https://api.atlassian.com/ex/jira/"
            + CLOUD_ID
            + "/rest/api/3/myself",
        )

    def test_scoped_confluence_url(self):
        client = AtlassianClient(
            SITE,
            "tester@example.com",
            "fake-token",
            cloud_id=CLOUD_ID,
        )

        self.assertEqual(
            client._build_url(
                "confluence", "/wiki/api/v2/spaces"
            ),
            "https://api.atlassian.com/ex/confluence/"
            + CLOUD_ID
            + "/wiki/api/v2/spaces",
        )

    def test_invalid_cloud_id(self):
        with self.assertRaises(ConfigurationError):
            AtlassianClient(
                SITE,
                "tester@example.com",
                "fake-token",
                cloud_id="invalid",
            )

    def test_query_encoding(self):
        url = self.client._build_url(
            "jira",
            "/rest/api/3/search/jql",
            {"jql": "project = CFPAY"},
        )

        self.assertIn(
            "jql=project+%3D+CFPAY",
            url,
        )

    def test_rejects_absolute_api_path(self):
        with self.assertRaises(ConfigurationError):
            self.client._build_url(
                "jira",
                "https://example.com/collect",
            )

    def test_rejects_path_traversal(self):
        with self.assertRaises(ConfigurationError):
            self.client._build_url(
                "jira",
                "/rest/api/3/../../test",
            )

    def test_redirects_are_blocked(self):
        handler = NoRedirectHandler()

        self.assertIsNone(
            handler.redirect_request(
                None, None, 302, "", {},
                "https://example.com"
            )
        )

    def test_successful_get(self):
        self.opener.open.return_value = (
            make_response({"accountId": "test-id"})
        )

        result = self.client.jira(
            "GET", "/rest/api/3/myself"
        )

        self.assertEqual(
            result["accountId"], "test-id"
        )

        request = self.opener.open.call_args.args[0]

        expected = base64.b64encode(
            b"tester@example.com:fake-test-token"
        ).decode("ascii")

        self.assertEqual(
            request.get_header("Authorization"),
            "Basic " + expected,
        )

    def test_successful_post(self):
        self.opener.open.return_value = (
            make_response({"key": "CFPAY-1"})
        )

        result = self.client.jira(
            "POST",
            "/rest/api/3/issue",
            payload={"fields": {"summary": "Demo"}},
        )

        self.assertEqual(result["key"], "CFPAY-1")

        request = self.opener.open.call_args.args[0]

        self.assertEqual(
            json.loads(request.data.decode("utf-8")),
            {"fields": {"summary": "Demo"}},
        )

    def test_empty_response(self):
        self.opener.open.return_value = io.BytesIO(b"")

        self.assertIsNone(
            self.client.jira(
                "POST", "/rest/api/3/issue/CFPAY-1/transitions"
            )
        )

    def test_invalid_json_response(self):
        self.opener.open.return_value = (
            io.BytesIO(b"not-json")
        )

        with self.assertRaises(AtlassianError):
            self.client.jira(
                "GET", "/rest/api/3/myself"
            )

    def test_get_retries_rate_limit(self):
        self.opener.open.side_effect = [
            make_http_error(
                429, {"Retry-After": "2"}
            ),
            make_response({"success": True}),
        ]

        result = self.client.jira(
            "GET", "/rest/api/3/myself"
        )

        self.assertTrue(result["success"])
        self.sleeper.assert_called_once_with(2.0)

    def test_get_retries_server_failure(self):
        self.opener.open.side_effect = [
            make_http_error(503),
            make_response({"success": True}),
        ]

        result = self.client.jira(
            "GET", "/rest/api/3/myself"
        )

        self.assertTrue(result["success"])
        self.assertEqual(
            self.opener.open.call_count, 2
        )

    def test_get_retries_connection_failure(self):
        self.opener.open.side_effect = [
            URLError("connection failed"),
            make_response({"success": True}),
        ]

        result = self.client.jira(
            "GET", "/rest/api/3/myself"
        )

        self.assertTrue(result["success"])

    def test_post_is_not_retried(self):
        self.opener.open.side_effect = (
            make_http_error(503)
        )

        with self.assertRaises(ApiError):
            self.client.jira(
                "POST",
                "/rest/api/3/issue",
                payload={"fields": {}},
            )

        self.assertEqual(
            self.opener.open.call_count, 1
        )

        self.sleeper.assert_not_called()

    def test_write_transport_failure_is_not_retried(self):
        self.opener.open.side_effect = (
            URLError("connection failed")
        )

        with self.assertRaisesRegex(
            AtlassianError, "outcome may be unknown"
        ):
            self.client.jira(
                "POST",
                "/rest/api/3/issue",
                payload={"fields": {}},
            )

        self.assertEqual(
            self.opener.open.call_count, 1
        )

    def test_unauthorized_is_not_retried(self):
        self.opener.open.side_effect = (
            make_http_error(401)
        )

        with self.assertRaises(ApiError) as error:
            self.client.jira(
                "GET", "/rest/api/3/myself"
            )

        self.assertEqual(error.exception.status, 401)
        self.assertEqual(
            self.opener.open.call_count, 1
        )

    def test_retry_limit_is_enforced(self):
        self.opener.open.side_effect = (
            make_http_error(503)
        )

        with self.assertRaises(ApiError):
            self.client.jira(
                "GET", "/rest/api/3/myself"
            )

        self.assertEqual(
            self.opener.open.call_count, 4
        )

    def test_large_retry_after_stops_request(self):
        self.opener.open.side_effect = (
            make_http_error(
                429, {"Retry-After": "300"}
            )
        )

        with self.assertRaises(AtlassianError):
            self.client.jira(
                "GET", "/rest/api/3/myself"
            )

        self.sleeper.assert_not_called()

    def test_errors_do_not_include_credentials(self):
        self.opener.open.side_effect = (
            make_http_error(403)
        )

        with self.assertRaises(ApiError) as error:
            self.client.jira(
                "GET", "/rest/api/3/myself"
            )

        self.assertNotIn(
            "fake-test-token", str(error.exception)
        )

    def test_missing_environment_variables(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(ConfigurationError):
                AtlassianClient.from_env()

    def test_loads_environment_configuration(self):
        with patch.dict(
            os.environ,
            {
                "ATLASSIAN_SITE_URL": SITE,
                "ATLASSIAN_EMAIL": "tester@example.com",
                "ATLASSIAN_API_TOKEN": "fake-token",
            },
            clear=True,
        ):
            client = AtlassianClient.from_env()

        self.assertEqual(client.site_url, SITE)
        self.assertIsNone(client.cloud_id)


if __name__ == "__main__":
    unittest.main()
