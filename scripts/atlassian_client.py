"""Minimal Atlassian Cloud REST client for demo data seeding."""

import base64
import json
import os
import re
import time
import uuid

from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import (
    Request,
    HTTPRedirectHandler,
    build_opener,
)


class AtlassianError(RuntimeError):
    """Base exception for Atlassian API operations."""


class ConfigurationError(AtlassianError):
    """Invalid or missing client configuration."""


class ApiError(AtlassianError):
    """An unsuccessful Atlassian API response."""

    def __init__(self, status, method, path):
        self.status = status
        self.method = method
        self.path = path

        super().__init__(
            "{} {} failed: HTTP {}".format(
                method, path, status
            )
        )


class NoRedirectHandler(HTTPRedirectHandler):
    """Prevent credentials from following HTTP redirects."""

    def redirect_request(
        self, req, fp, code, msg, headers, newurl
    ):
        return None


def validate_site_url(value):
    if not isinstance(value, str):
        raise ConfigurationError("Invalid Atlassian site URL.")

    value = value.strip().rstrip("/")
    parsed = urlsplit(value)

    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.netloc != parsed.hostname
        or parsed.path
        or parsed.query
        or parsed.fragment
        or not re.fullmatch(
            r"[a-z0-9-]+\.atlassian\.net",
            parsed.hostname,
        )
    ):
        raise ConfigurationError(
            "Expected https://your-site.atlassian.net"
        )

    return value


class AtlassianClient:
    RETRYABLE_STATUS_CODES = {
        429, 500, 502, 503, 504
    }

    def __init__(
        self,
        site_url,
        email,
        api_token,
        cloud_id=None,
        timeout=30,
        max_retries=3,
        opener=None,
        sleeper=None,
    ):
        self.site_url = validate_site_url(site_url)

        if not email or not api_token:
            raise ConfigurationError(
                "Atlassian email and API token are required."
            )

        if ":" in email or "\n" in email or "\r" in email:
            raise ConfigurationError(
                "Invalid Atlassian account email."
            )

        if cloud_id:
            try:
                cloud_id = str(uuid.UUID(cloud_id))
            except (ValueError, TypeError, AttributeError):
                raise ConfigurationError(
                    "Invalid Atlassian Cloud ID."
                ) from None

        if timeout <= 0 or max_retries < 0:
            raise ConfigurationError(
                "Invalid timeout or retry configuration."
            )

        self.cloud_id = cloud_id
        self.timeout = timeout
        self.max_retries = max_retries

        credentials = "{}:{}".format(
            email, api_token
        ).encode("utf-8")

        self._authorization = (
            "Basic "
            + base64.b64encode(credentials).decode("ascii")
        )

        self._opener = (
            opener
            if opener is not None
            else build_opener(NoRedirectHandler())
        )

        self._sleep = sleeper or time.sleep

    @classmethod
    def from_env(cls):
        required = (
            "ATLASSIAN_SITE_URL",
            "ATLASSIAN_EMAIL",
            "ATLASSIAN_API_TOKEN",
        )

        missing = [
            name for name in required
            if not os.environ.get(name)
        ]

        if missing:
            raise ConfigurationError(
                "Missing environment variables: "
                + ", ".join(missing)
            )

        return cls(
            site_url=os.environ["ATLASSIAN_SITE_URL"],
            email=os.environ["ATLASSIAN_EMAIL"],
            api_token=os.environ["ATLASSIAN_API_TOKEN"],
            cloud_id=os.environ.get("ATLASSIAN_CLOUD_ID"),
        )

    def _build_url(self, product, path, query=None):
        if product not in ("jira", "confluence"):
            raise ConfigurationError(
                "Unsupported Atlassian product."
            )

        if not isinstance(path, str):
            raise ConfigurationError("Invalid API path.")

        if (
            not path.startswith("/")
            or path.startswith("//")
            or "?" in path
            or "#" in path
            or "\\" in path
            or ".." in path
            or "%" in path
            or any(ord(char) < 32 for char in path)
        ):
            raise ConfigurationError("Invalid API path.")

        if product == "jira":
            if not path.startswith("/rest/api/"):
                raise ConfigurationError(
                    "Invalid Jira REST API path."
                )

        elif not path.startswith(
            ("/wiki/api/", "/wiki/rest/api/")
        ):
            raise ConfigurationError(
                "Invalid Confluence REST API path."
            )

        if self.cloud_id:
            base = (
                "https://api.atlassian.com/ex/"
                + product
                + "/"
                + self.cloud_id
            )
        else:
            base = self.site_url

        url = base + path

        if query:
            url += "?" + urlencode(query, doseq=True)

        return url

    def _retry_delay(self, headers, attempt):
        retry_after = (
            headers.get("Retry-After")
            if headers is not None
            else None
        )

        if retry_after:
            try:
                delay = max(0.0, float(retry_after))
                if delay > 120:
                    raise AtlassianError(
                        "Retry-After exceeds 120 seconds. "
                        "Retry the operation later."
                    )
                return delay
            except ValueError:
                pass

        return min(2 ** attempt, 30)

    def request(
        self,
        product,
        method,
        path,
        query=None,
        payload=None,
    ):
        method = method.upper()

        if method not in ("GET", "POST", "PUT"):
            raise ConfigurationError(
                "Unsupported HTTP method."
            )

        if method == "GET" and payload is not None:
            raise ConfigurationError(
                "GET requests must not include a body."
            )

        url = self._build_url(
            product, path, query
        )

        headers = {
            "Accept": "application/json",
            "Authorization": self._authorization,
            "User-Agent": "ContextFlow-Demo-Seeder/1.0",
        }

        body = None

        if payload is not None:
            body = json.dumps(
                payload, ensure_ascii=False
            ).encode("utf-8")

            headers["Content-Type"] = "application/json"

        # Writes must never be retried automatically.
        retry_limit = (
            self.max_retries if method == "GET" else 0
        )

        for attempt in range(retry_limit + 1):
            request = Request(
                url,
                data=body,
                headers=headers,
                method=method,
            )

            try:
                with self._opener.open(
                    request,
                    timeout=self.timeout,
                ) as response:
                    raw = response.read()

                    if not raw:
                        return None

                    try:
                        return json.loads(
                            raw.decode("utf-8")
                        )
                    except (ValueError, UnicodeError):
                        raise AtlassianError(
                            "Atlassian returned invalid JSON."
                        ) from None

            except HTTPError as error:
                status = error.code
                retry_headers = error.headers
                error.close()

                if (
                    status in self.RETRYABLE_STATUS_CODES
                    and attempt < retry_limit
                ):
                    self._sleep(
                        self._retry_delay(
                            retry_headers, attempt
                        )
                    )
                    continue

                raise ApiError(
                    status, method, path
                ) from None

            except (URLError, TimeoutError, OSError):
                if attempt < retry_limit:
                    self._sleep(
                        min(2 ** attempt, 30)
                    )
                    continue

                if method != "GET":
                    raise AtlassianError(
                        "Write request failed at transport level. "
                        "Its outcome may be unknown. "
                        "Check existing records before retrying."
                    ) from None

                raise AtlassianError(
                    "Atlassian connection failed."
                ) from None

        raise AtlassianError(
            "Atlassian retry limit exceeded."
        )

    def jira(
        self, method, path, query=None, payload=None
    ):
        return self.request(
            "jira", method, path, query, payload
        )

    def confluence(
        self, method, path, query=None, payload=None
    ):
        return self.request(
            "confluence", method, path, query, payload
        )
