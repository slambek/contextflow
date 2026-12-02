"""Seed isolated Confluence engineering documentation."""

import re

from html import escape

from atlassian_client import (
    AtlassianError,
    validate_site_url,
)

from jira_seeder import DEMO_MARKER


SPACE_NAME = "ContextFlow Engineering Knowledge Base"


def validate_space_key(key):
    if not isinstance(key, str) or not re.fullmatch(
        r"[A-Z][A-Z0-9]{1,19}", key
    ):
        raise AtlassianError("Invalid space key.")

    return key


def validate_numeric_id(value):
    value = str(value)

    if not re.fullmatch(r"[0-9]+", value):
        raise AtlassianError("Invalid Atlassian object ID.")

    return value


def document_marker(record_id):
    if not isinstance(record_id, str) or not re.fullmatch(
        r"[A-Z0-9-]{1,40}", record_id
    ):
        raise AtlassianError("Invalid document record ID.")

    return "ContextFlow demo document: " + record_id


def build_document_storage(document, issue_mapping, site_url):
    site_url = validate_site_url(site_url)

    marker = document_marker(document["id"])

    parts = [
        "<p><strong>{}</strong></p>".format(
            escape(DEMO_MARKER)
        ),
        "<p>{}</p>".format(escape(marker)),
        "<p><em>Synthetic engineering documentation "
        "for the ContextFlow demonstration.</em></p>",
        "<hr />",
    ]

    for title, items in document["sections"].items():
        parts.append(
            "<h2>{}</h2>".format(escape(title))
        )

        parts.append("<ul>")

        for item in items:
            parts.append(
                "<li>{}</li>".format(escape(item))
            )

        parts.append("</ul>")

    parts.append("<h2>Related historical incidents</h2>")
    parts.append("<ul>")

    for record_id in document["relatedIssueIds"]:
        issue_key = issue_mapping.get(record_id)

        if not issue_key:
            raise AtlassianError(
                "Missing Jira mapping: " + record_id
            )

        if not re.fullmatch(
            r"[A-Z][A-Z0-9]+-[0-9]+",
            issue_key,
        ):
            raise AtlassianError(
                "Invalid mapped Jira issue key."
            )

        issue_url = (
            site_url + "/browse/" + issue_key
        )

        parts.append(
            '<li><a href="{}">{}</a></li>'.format(
                escape(issue_url, quote=True),
                escape(issue_key),
            )
        )

    parts.append("</ul>")

    return "\n".join(parts)


class ConfluenceSeeder:

    def __init__(self, client):
        self.client = client

    def find_space(self, space_key):
        space_key = validate_space_key(space_key)

        result = self.client.confluence(
            "GET",
            "/wiki/api/v2/spaces",
            query={
                "keys": space_key,
                "description-format": "plain",
                "limit": 25,
            },
        )

        matches = [
            item for item in result.get("results", [])
            if item.get("key") == space_key
        ]

        if (
            len(matches) > 1
            or result.get("_links", {}).get("next")
        ):
            raise AtlassianError(
                "Ambiguous Confluence space lookup."
            )

        return matches[0] if matches else None

    def ensure_space(self, space_key):
        space_key = validate_space_key(space_key)

        existing = self.find_space(space_key)

        if existing:
            description = (
                existing.get("description", {})
                .get("plain", {})
                .get("value")
            )

            if (
                description != DEMO_MARKER
                or existing.get("status") != "current"
            ):
                raise AtlassianError(
                    "Existing space is not a current "
                    "ContextFlow demo space: " + space_key
                )

            validate_numeric_id(existing.get("id"))

            print("[REUSE] Confluence space:", space_key)

            return existing

        result = self.client.confluence(
            "POST",
            "/wiki/api/v2/spaces",
            payload={
                "key": space_key,
                "name": SPACE_NAME,
                "description": {
                    "representation": "plain",
                    "value": DEMO_MARKER,
                },
                "createPrivateSpace": True,
            },
        )

        if not result or not result.get("id"):
            raise AtlassianError(
                "Space creation result is incomplete."
            )

        validate_numeric_id(result["id"])

        print("[CREATE] Confluence space:", space_key)

        return result

    def find_page(self, space_id, title):
        space_id = validate_numeric_id(space_id)

        result = self.client.confluence(
            "GET",
            "/wiki/api/v2/pages",
            query={
                "space-id": space_id,
                "title": title,
                "status": "current",
                "limit": 25,
            },
        )

        matches = [
            page for page in result.get("results", [])
            if page.get("title") == title
            and str(page.get("spaceId")) == space_id
            and page.get("status") == "current"
        ]

        if (
            len(matches) > 1
            or result.get("_links", {}).get("next")
        ):
            raise AtlassianError(
                "Ambiguous Confluence page lookup."
            )

        return matches[0] if matches else None

    def verify_page(self, page_id, document):
        page_id = validate_numeric_id(page_id)

        page = self.client.confluence(
            "GET",
            "/wiki/api/v2/pages/" + page_id,
            query={"body-format": "storage"},
        )

        body = (
            page.get("body", {})
            .get("storage", {})
            .get("value", "")
        )

        marker = document_marker(document["id"])

        if (
            DEMO_MARKER not in body
            or marker not in body
        ):
            raise AtlassianError(
                "Existing page does not belong to "
                "the expected ContextFlow demo record."
            )

    def page_url(self, page_id):
        page_id = validate_numeric_id(page_id)

        return (
            self.client.site_url
            + "/wiki/pages/viewpage.action?pageId="
            + page_id
        )

    def ensure_page(
        self, space, document, issue_mapping
    ):
        space_id = validate_numeric_id(space["id"])

        title = document["title"].strip()

        if not title or len(title) > 200:
            raise AtlassianError(
                "Invalid Confluence document title."
            )

        storage = build_document_storage(
            document,
            issue_mapping,
            self.client.site_url,
        )

        existing = self.find_page(space_id, title)

        if existing:
            page_id = validate_numeric_id(existing["id"])

            self.verify_page(page_id, document)

            print("[REUSE] Confluence page:", title)

            return {
                "pageId": page_id,
                "title": title,
                "url": self.page_url(page_id),
                "created": False,
            }

        payload = {
            "spaceId": space_id,
            "status": "current",
            "title": title,
            "body": {
                "representation": "storage",
                "value": storage,
            },
        }

        if space.get("homepageId"):
            payload["parentId"] = validate_numeric_id(
                space["homepageId"]
            )

        page = self.client.confluence(
            "POST",
            "/wiki/api/v2/pages",
            payload=payload,
        )

        if not page or not page.get("id"):
            raise AtlassianError(
                "Page creation result is incomplete."
            )

        page_id = validate_numeric_id(page["id"])

        print("[CREATE] Confluence page:", title)

        return {
            "pageId": page_id,
            "title": title,
            "url": self.page_url(page_id),
            "created": True,
        }

    def seed_scenario(self, scenario, issue_mapping):
        space = self.ensure_space(
            scenario["spaceKey"]
        )

        pages = {}

        for document in scenario["documents"]:
            pages[document["id"]] = self.ensure_page(
                space,
                document,
                issue_mapping,
            )

        return pages
