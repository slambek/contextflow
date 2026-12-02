"""ContextFlow synthetic engineering demo data generator."""

import argparse
import json
import sys

from pathlib import Path

from atlassian_client import (
    AtlassianClient,
    AtlassianError,
)

from jira_seeder import (
    JiraSeeder,
    validate_project_key,
    make_issue_label,
)

from confluence_seeder import (
    ConfluenceSeeder,
    validate_space_key,
    document_marker,
)


DATASET_PATH = (
    Path(__file__).resolve().parent / "demo_data.json"
)

SCENARIOS = (
    "payments",
    "authentication",
    "infrastructure",
)


def require(condition, message):
    if not condition:
        raise AtlassianError(message)


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def validate_dataset(data):
    require(
        isinstance(data, dict),
        "Dataset must be a JSON object.",
    )

    require(
        data.get("schemaVersion") == 1,
        "Unsupported dataset schema version.",
    )

    scenarios = data.get("scenarios")

    require(
        isinstance(scenarios, list) and scenarios,
        "Dataset must contain scenarios.",
    )

    scenario_ids = set()
    project_keys = set()
    record_ids = set()
    page_titles = set()

    for scenario in scenarios:
        require(
            isinstance(scenario, dict),
            "Invalid scenario record.",
        )

        scenario_id = scenario.get("id")

        require(
            scenario_id in SCENARIOS,
            "Unknown scenario ID.",
        )

        require(
            scenario_id not in scenario_ids,
            "Duplicate scenario ID.",
        )

        scenario_ids.add(scenario_id)

        project_key = validate_project_key(
            scenario.get("projectKey")
        )

        space_key = validate_space_key(
            scenario.get("spaceKey")
        )

        require(
            project_key not in project_keys,
            "Duplicate Jira project key.",
        )

        # Only dedicated demo destinations are allowed.
        require(
            project_key in (
                "CFPAY",
                "CFAUTH",
                "CFINFRA",
            ),
            "Unexpected demo project key.",
        )

        require(
            space_key == "CFENG",
            "Unexpected demo space key.",
        )

        project_keys.add(project_key)

        require(
            nonempty(scenario.get("projectName")),
            "Missing project name.",
        )

        issues = scenario.get("issues")
        documents = scenario.get("documents")

        require(
            isinstance(issues, list) and issues,
            "Scenario must contain Jira issues.",
        )

        require(
            isinstance(documents, list) and documents,
            "Scenario must contain Confluence documents.",
        )

        done_ids = set()

        for issue in issues:
            require(
                isinstance(issue, dict),
                "Invalid Jira issue record.",
            )

            record_id = issue.get("id")

            make_issue_label(record_id)

            require(
                record_id not in record_ids,
                "Duplicate record ID: " + record_id,
            )

            record_ids.add(record_id)

            require(
                nonempty(issue.get("summary")),
                "Missing issue summary.",
            )

            require(
                len(issue["summary"]) <= 255,
                "Issue summary is too long.",
            )

            require(
                nonempty(issue.get("priority")),
                "Missing issue priority.",
            )

            state = issue.get("state")

            require(
                state in ("done", "open"),
                "Invalid issue state.",
            )

            if state == "done":
                done_ids.add(record_id)

                for field in (
                    "symptoms",
                    "rootCause",
                    "resolution",
                    "verification",
                ):
                    require(
                        nonempty(issue.get(field)),
                        "Missing historical issue field: "
                        + field,
                    )

            else:
                require(
                    nonempty(issue.get("description")),
                    "Missing open issue description.",
                )

        for document in documents:
            require(
                isinstance(document, dict),
                "Invalid Confluence document record.",
            )

            record_id = document.get("id")

            document_marker(record_id)

            require(
                record_id not in record_ids,
                "Duplicate record ID: " + record_id,
            )

            record_ids.add(record_id)

            title = document.get("title")

            require(
                nonempty(title),
                "Missing document title.",
            )

            require(
                len(title.strip()) <= 200,
                "Document title is too long.",
            )

            title_key = (
                space_key,
                title.strip().casefold(),
            )

            require(
                title_key not in page_titles,
                "Duplicate document title.",
            )

            page_titles.add(title_key)

            sections = document.get("sections")

            require(
                isinstance(sections, dict) and sections,
                "Missing document sections.",
            )

            for heading, items in sections.items():
                require(
                    nonempty(heading),
                    "Invalid section heading.",
                )

                require(
                    isinstance(items, list)
                    and items
                    and all(nonempty(item) for item in items),
                    "Invalid section content.",
                )

            references = document.get("relatedIssueIds")

            require(
                isinstance(references, list)
                and references
                and all(nonempty(ref) for ref in references),
                "Missing document issue references.",
            )

            require(
                set(references).issubset(done_ids),
                "Document references unknown or open issues.",
            )

    require(
        scenario_ids == set(SCENARIOS),
        "Dataset does not contain all required scenarios.",
    )

    return data


def load_dataset(path=DATASET_PATH):
    try:
        with Path(path).open(
            "r", encoding="utf-8"
        ) as file:
            data = json.load(file)

    except (OSError, ValueError):
        raise AtlassianError(
            "Could not load demo dataset."
        ) from None

    return validate_dataset(data)


def select_scenarios(data, selected):
    if selected == "all":
        return data["scenarios"]

    result = [
        scenario
        for scenario in data["scenarios"]
        if scenario["id"] == selected
    ]

    require(
        len(result) == 1,
        "Requested scenario not found.",
    )

    return result


def summarize_plan(scenarios):
    return {
        "scenarios": len(scenarios),
        "projects": len({
            item["projectKey"]
            for item in scenarios
        }),
        "spaces": len({
            item["spaceKey"]
            for item in scenarios
        }),
        "issues": sum(
            len(item["issues"])
            for item in scenarios
        ),
        "historical": sum(
            issue["state"] == "done"
            for item in scenarios
            for issue in item["issues"]
        ),
        "open": sum(
            issue["state"] == "open"
            for item in scenarios
            for issue in item["issues"]
        ),
        "documents": sum(
            len(item["documents"])
            for item in scenarios
        ),
    }


def print_plan(scenarios):
    print()
    print("ContextFlow Demo Data Plan")
    print("=" * 60)

    for scenario in scenarios:
        print()
        print("Scenario:", scenario["id"])
        print("Jira project:", scenario["projectKey"])
        print("Confluence space:", scenario["spaceKey"])

        for issue in scenario["issues"]:
            print(
                "  [ISSUE] {} [{}] {}".format(
                    issue["id"],
                    issue["state"].upper(),
                    issue["summary"],
                )
            )

        for document in scenario["documents"]:
            print(
                "  [PAGE]  {} {}".format(
                    document["id"],
                    document["title"],
                )
            )

    print()
    print("Planned dataset objects:")

    for name, count in summarize_plan(
        scenarios
    ).items():
        print("  {}: {}".format(name, count))


def apply_scenarios(client, scenarios):
    jira = JiraSeeder(client)
    confluence = ConfluenceSeeder(client)

    results = {}

    for scenario in scenarios:
        scenario_id = scenario["id"]

        print()
        print("[SCENARIO]", scenario_id)

        issue_mapping = jira.seed_scenario(
            scenario
        )

        pages = confluence.seed_scenario(
            scenario,
            issue_mapping,
        )

        results[scenario_id] = {
            "projectKey": scenario["projectKey"],
            "spaceKey": scenario["spaceKey"],
            "issues": issue_mapping,
            "documents": pages,
        }

    return results


def print_results(results, site_url):
    print()
    print("ContextFlow demo data ready")
    print("=" * 60)

    for scenario_id, result in results.items():
        print()
        print("Scenario:", scenario_id)

        for record_id, issue_key in (
            result["issues"].items()
        ):
            print(
                "  {} -> {} -> {}/browse/{}".format(
                    record_id,
                    issue_key,
                    site_url,
                    issue_key,
                )
            )

        for record_id, page in (
            result["documents"].items()
        ):
            print(
                "  {} -> {} -> {}".format(
                    record_id,
                    page["title"],
                    page["url"],
                )
            )


def build_parser():
    parser = argparse.ArgumentParser(
        description=(
            "Create isolated synthetic engineering "
            "demo data for ContextFlow."
        )
    )

    parser.add_argument(
        "--scenario",
        choices=("all",) + SCENARIOS,
        default="all",
        help="Scenario to seed (default: all).",
    )

    mode = parser.add_mutually_exclusive_group()

    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview dataset without network requests.",
    )

    mode.add_argument(
        "--apply",
        action="store_true",
        help="Create missing demo records in Atlassian.",
    )

    parser.add_argument(
        "--confirm-site",
        help="Exact target site URL; required with --apply.",
    )

    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.apply and not args.confirm_site:
        parser.error(
            "--apply requires --confirm-site."
        )

    try:
        data = load_dataset()

        scenarios = select_scenarios(
            data,
            args.scenario,
        )

        print_plan(scenarios)

        if not args.apply:
            print()
            print("[DRY RUN] No network requests made.")
            print("[DRY RUN] No Atlassian data modified.")
            return 0

        client = AtlassianClient.from_env()

        require(
            args.confirm_site.rstrip("/")
            == client.site_url,
            "Confirmed site does not match target site.",
        )

        print()
        print("[APPLY] Target site:", client.site_url)

        results = apply_scenarios(
            client,
            scenarios,
        )

        print_results(
            results,
            client.site_url,
        )

        return 0

    except AtlassianError as error:
        print(
            "[ERROR] " + str(error),
            file=sys.stderr,
        )

        if args.apply:
            print(
                "The operation may have partially completed. "
                "Inspect existing records before restarting.",
                file=sys.stderr,
            )

        return 1

    except KeyboardInterrupt:
        print(
            "\nOperation interrupted. "
            "Inspect existing records before retrying.",
            file=sys.stderr,
        )

        return 130


if __name__ == "__main__":
    sys.exit(main())
