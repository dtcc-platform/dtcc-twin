"""Resolve, update, and verify pinned dtcc-core and dtcc-sim revisions for DTCC Engine."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import sys
import time
import tomllib
import urllib.error
import urllib.parse
import urllib.request


REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DOCKERFILE = REPO_ROOT / "apps/engine/Dockerfile"
DEFAULT_VERSIONS_FILE = REPO_ROOT / "apps/engine/versions.json"
DEFAULT_GITHUB_API_URL = "https://api.github.com"
DEFAULT_SIM_REPO = "dtcc-platform/dtcc-sim"
DEFAULT_CORE_REPO = "dtcc-platform/dtcc-core"

SHA_RE = re.compile(r"^[0-9a-f]{40}$")
RELEASE_TAG_RE = re.compile(r"^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$")
SEMVER_RE = re.compile(r"^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$")
CORE_ARG_RE = re.compile(r"^(ARG DTCC_CORE_COMMIT=)(\S+)\s*$", re.MULTILINE)
SIM_ARG_RE = re.compile(r"^(ARG DTCC_SIM_COMMIT=)(\S+)\s*$", re.MULTILINE)
CORE_ARG_LINE_RE = re.compile(r"^ARG DTCC_CORE_COMMIT=(\S+)[ \t]*$")
SIM_ARG_LINE_RE = re.compile(r"^ARG DTCC_SIM_COMMIT=(\S+)[ \t]*$")
PARSER_DIRECTIVE_RE = re.compile(r"^[ \t]*#[ \t]*([a-zA-Z0-9_.-]+)[ \t]*=[ \t]*(.*?)[ \t]*$")
ARG_LINE_RE = re.compile(r"^[ \t]*arg[ \t]+(.+)$", re.IGNORECASE)
CORE_REQ_NAME_RE = re.compile(r"^dtcc-core(?:\[[^\]\n]+\])?(?:\s|@|[<>=!~;]|$)")
CORE_BASE_GIT_TAG_RE = re.compile(
    r"^dtcc-core\s*@\s*git\+https://github\.com/dtcc-platform/dtcc-core\.git@"
    r"(v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$"
)
CORE_VOLUME_GIT_TAG_RE = re.compile(
    r"^dtcc-core\[volume\]\s*@\s*git\+https://github\.com/dtcc-platform/dtcc-core\.git@"
    r"(v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$"
)
CORE_GIT_TAG_RE = re.compile(
    r"^dtcc-core(?:\[[^\]\n]+\])?\s*@\s*git\+https://github\.com/dtcc-platform/dtcc-core\.git@"
    r"(v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$"
)

MAX_TAG_PEEL_DEPTH = 5
MAX_TRANSIENT_RETRIES = 3
TRANSIENT_HTTP_CODES = {429, 500, 502, 503, 504}
# Pre-release baseline commits; versions.json may be absent only while both Dockerfile ARGs match this pair.
BOOTSTRAP_PINS = (
    "ba560768d9ceb03e5b230ddcb8ca67f34dfe5cf3",
    "a07b840643f0f6be685dbab69fcafd2def15a641",
)


def github_api_request(
    api_url: str,
    path: str,
    accept: str,
    token: str = "",
    timeout: int = 20,
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> str:
    """Perform a read-only GitHub REST API GET with bounded retries on transient errors."""
    url = api_url.rstrip("/") + path
    headers = {
        "Accept": accept,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "dtcc-twin-engine-pins",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    attempts = max(1, retries)
    for attempt in range(1, attempts + 1):
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            if exc.code in TRANSIENT_HTTP_CODES and attempt < attempts:
                time.sleep(retry_delay * attempt)
                continue
            raise RuntimeError(
                f"GitHub API request {path} failed: HTTP {exc.code} {exc.reason}"
            ) from None
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            if attempt < attempts:
                time.sleep(retry_delay * attempt)
                continue
            raise RuntimeError(f"GitHub API request {path} failed: {exc}") from None
    raise RuntimeError(f"GitHub API request {path} failed after {attempts} attempts")


def github_api_get(
    api_url: str,
    path: str,
    token: str = "",
    timeout: int = 20,
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> dict:
    """Fetch and parse a JSON object from the GitHub REST API."""
    raw = github_api_request(
        api_url,
        path,
        "application/vnd.github+json",
        token=token,
        timeout=timeout,
        retries=retries,
        retry_delay=retry_delay,
    )
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"GitHub API request {path} returned invalid JSON: {exc}") from None
    if not isinstance(data, dict):
        raise RuntimeError(f"GitHub API request {path} returned unexpected JSON type")
    return data


def github_api_get_raw(
    api_url: str,
    path: str,
    token: str = "",
    timeout: int = 20,
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> str:
    """Fetch raw file content from the GitHub Contents API without the 1 MB base64 JSON limit."""
    return github_api_request(
        api_url,
        path,
        "application/vnd.github.raw",
        token=token,
        timeout=timeout,
        retries=retries,
        retry_delay=retry_delay,
    )


def resolve_immutable_release(
    repo: str,
    tag: str,
    github_api_url: str = DEFAULT_GITHUB_API_URL,
    github_token: str = "",
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> str:
    """Verify a published, non-draft, non-prerelease immutable GitHub release and peel its tag to a commit SHA."""
    if not RELEASE_TAG_RE.fullmatch(tag):
        raise ValueError(f"Release tag for {repo} must match vX.Y.Z, got {tag!r}")

    release = github_api_get(
        github_api_url,
        f"/repos/{repo}/releases/tags/{tag}",
        token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    if release.get("tag_name") != tag:
        raise RuntimeError(
            f"GitHub API release tag_name {release.get('tag_name')!r} does not match requested release {tag!r}"
        )
    if release.get("draft") is not False:
        raise RuntimeError(f"{repo} release {tag} is a draft release and cannot be pinned")
    if release.get("prerelease") is not False:
        raise RuntimeError(f"{repo} release {tag} is a prerelease and cannot be pinned")
    if release.get("immutable") is not True:
        raise RuntimeError(
            f"{repo} release {tag} is not an immutable GitHub release (immutable={release.get('immutable')!r})"
        )

    ref_data = github_api_get(
        github_api_url,
        f"/repos/{repo}/git/ref/tags/{tag}",
        token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    obj = ref_data.get("object")
    for peel in range(MAX_TAG_PEEL_DEPTH + 1):
        if not isinstance(obj, dict):
            raise RuntimeError(f"GitHub API returned invalid tag ref object for {repo} {tag}")
        obj_type = obj.get("type")
        sha = obj.get("sha", "")
        if not SHA_RE.fullmatch(sha):
            raise RuntimeError(f"GitHub API returned invalid tag SHA for {repo} {tag}")
        if obj_type == "commit":
            return sha
        if obj_type != "tag":
            raise RuntimeError(
                f"GitHub API returned unexpected tag target type {obj_type!r} for {repo} {tag}"
            )
        if peel == MAX_TAG_PEEL_DEPTH:
            break
        tag_obj = github_api_get(
            github_api_url,
            f"/repos/{repo}/git/tags/{sha}",
            token=github_token,
            retries=retries,
            retry_delay=retry_delay,
        )
        obj = tag_obj.get("object")
    raise RuntimeError(
        f"GitHub API tag {tag} for {repo} exceeded maximum peel depth ({MAX_TAG_PEEL_DEPTH})"
    )


def extract_core_pin_from_sim(pyproject_text: str, lock_text: str) -> tuple[str, str]:
    """Extract and cross-check the dtcc-core release tag and locked commit SHA from dtcc-sim metadata."""
    pyproject = tomllib.loads(pyproject_text)
    project = pyproject.get("project")
    if not isinstance(project, dict):
        raise ValueError("dtcc-sim pyproject.toml is missing [project]")

    deps = project.get("dependencies", [])
    if not isinstance(deps, list):
        raise ValueError("dtcc-sim pyproject.toml [project].dependencies must be a list")
    base_core_reqs = [item.strip() for item in deps if isinstance(item, str) and CORE_REQ_NAME_RE.match(item.strip())]
    if len(base_core_reqs) != 1:
        raise ValueError(
            f"Expected exactly 1 base dtcc-core dependency in dtcc-sim pyproject.toml, found {len(base_core_reqs)}"
        )
    base_match = CORE_BASE_GIT_TAG_RE.fullmatch(base_core_reqs[0])
    if not base_match:
        raise ValueError(
            "dtcc-sim pyproject.toml base dtcc-core dependency must pin a release tag vX.Y.Z, "
            f"got {base_core_reqs[0]!r}"
        )
    tags: set[str] = {base_match.group(1)}

    opt_deps = project.get("optional-dependencies", {})
    if not isinstance(opt_deps, dict):
        raise ValueError("dtcc-sim pyproject.toml [project.optional-dependencies] must be a table")
    helmholtz_deps = opt_deps.get("helmholtz-mesh")
    if not isinstance(helmholtz_deps, list):
        raise ValueError("dtcc-sim pyproject.toml is missing [project.optional-dependencies].helmholtz-mesh")
    volume_core_reqs = [
        item.strip() for item in helmholtz_deps if isinstance(item, str) and CORE_REQ_NAME_RE.match(item.strip())
    ]
    if len(volume_core_reqs) != 1:
        raise ValueError(
            "Expected exactly 1 dtcc-core[volume] dependency in helmholtz-mesh, "
            f"found {len(volume_core_reqs)}"
        )
    volume_match = CORE_VOLUME_GIT_TAG_RE.fullmatch(volume_core_reqs[0])
    if not volume_match:
        raise ValueError(
            "dtcc-sim pyproject.toml helmholtz-mesh must pin dtcc-core[volume] to a release tag vX.Y.Z, "
            f"got {volume_core_reqs[0]!r}"
        )
    tags.add(volume_match.group(1))

    for group_name, group in opt_deps.items():
        if not isinstance(group, list):
            continue
        for item in group:
            if not isinstance(item, str):
                continue
            req = item.strip()
            if not CORE_REQ_NAME_RE.match(req):
                continue
            match = CORE_GIT_TAG_RE.fullmatch(req)
            if not match:
                raise ValueError(
                    f"dtcc-sim pyproject.toml optional group {group_name!r} dtcc-core requirement must pin "
                    f"a release tag vX.Y.Z, got {req!r}"
                )
            tags.add(match.group(1))

    if len(tags) != 1:
        raise ValueError(
            f"dtcc-sim pyproject.toml pins conflicting dtcc-core tags: {', '.join(sorted(tags))}"
        )
    core_tag = next(iter(tags))

    lock = tomllib.loads(lock_text)
    core_pkgs = [
        pkg
        for pkg in lock.get("package", [])
        if isinstance(pkg, dict) and pkg.get("name") == "dtcc-core"
    ]
    if len(core_pkgs) != 1:
        raise ValueError(f"Expected 1 dtcc-core package entry in dtcc-sim uv.lock, found {len(core_pkgs)}")

    source = core_pkgs[0].get("source")
    git_url = source.get("git", "") if isinstance(source, dict) else ""
    base_and_query, sep, locked_sha = git_url.partition("#")
    if not sep or not SHA_RE.fullmatch(locked_sha):
        raise ValueError(f"Invalid dtcc-core git source in dtcc-sim uv.lock: {git_url!r}")
    base_url, has_query, query = base_and_query.partition("?")
    if base_url != "https://github.com/dtcc-platform/dtcc-core.git":
        raise ValueError(f"Unexpected dtcc-core repository URL in dtcc-sim uv.lock: {base_url!r}")
    if not has_query or not query:
        raise ValueError(
            f"dtcc-sim uv.lock dtcc-core source {git_url!r} is missing a rev or tag selector"
        )
    params = urllib.parse.parse_qsl(query, keep_blank_values=True)
    selectors = [(key, value) for key, value in params if key in ("rev", "tag", "branch")]
    if len(selectors) != 1 or selectors[0][0] not in ("rev", "tag") or selectors[0][1] != core_tag:
        raise ValueError(
            f"dtcc-sim uv.lock dtcc-core source {git_url!r} must have exactly one rev or tag selector "
            f"matching {core_tag!r} (and no branch selector)"
        )

    return core_tag, locked_sha


def resolve_sim_release_pins(
    sim_tag: str,
    github_api_url: str = DEFAULT_GITHUB_API_URL,
    sim_repo: str = DEFAULT_SIM_REPO,
    core_repo: str = DEFAULT_CORE_REPO,
    github_token: str = "",
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> dict[str, dict[str, str]]:
    """Resolve one immutable dtcc-sim release and derive + verify its matching immutable dtcc-core release."""
    sim_commit = resolve_immutable_release(
        sim_repo,
        sim_tag,
        github_api_url=github_api_url,
        github_token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    pyproject_text = github_api_get_raw(
        github_api_url,
        f"/repos/{sim_repo}/contents/pyproject.toml?ref={sim_commit}",
        token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    lock_text = github_api_get_raw(
        github_api_url,
        f"/repos/{sim_repo}/contents/uv.lock?ref={sim_commit}",
        token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    core_tag, locked_core_commit = extract_core_pin_from_sim(pyproject_text, lock_text)
    resolved_core_commit = resolve_immutable_release(
        core_repo,
        core_tag,
        github_api_url=github_api_url,
        github_token=github_token,
        retries=retries,
        retry_delay=retry_delay,
    )
    if locked_core_commit != resolved_core_commit:
        raise RuntimeError(
            f"{sim_repo} {sim_tag} uv.lock pins dtcc-core to {locked_core_commit}, "
            f"but {core_repo} release {core_tag} resolves to {resolved_core_commit}"
        )
    return {
        "dtcc-core": {"version": core_tag[1:], "commit": resolved_core_commit},
        "dtcc-sim": {"version": sim_tag[1:], "commit": sim_commit},
    }


def _ends_with_continuation(line: str, escape: str) -> tuple[bool, str]:
    """Match BuildKit's setEscapeToken continuation rule: final escape alone, not preceded by another escape."""
    trimmed = line.rstrip(" \t")
    if trimmed.endswith(escape) and not trimmed.endswith(escape * 2):
        return True, trimmed[:-1]
    return False, line


def _iter_dockerfile_instructions(dockerfile_text: str) -> list[tuple[str, str, bool]]:
    """Return (logical_text, raw_first_line, was_continued) tuples honoring Docker parser directives and continuations."""
    lines = dockerfile_text.splitlines()
    escape = "\\"
    idx = 0
    seen_directives: set[str] = set()
    while idx < len(lines):
        match = PARSER_DIRECTIVE_RE.fullmatch(lines[idx])
        if not match:
            break
        directive = match.group(1).lower()
        if directive in seen_directives:
            break
        seen_directives.add(directive)
        if directive == "escape":
            value = match.group(2)
            if value not in ("\\", "`"):
                raise ValueError(f"Unsupported Dockerfile escape directive: {value!r}")
            escape = value
        idx += 1

    instructions: list[tuple[str, str, bool]] = []
    while idx < len(lines):
        line = lines[idx]
        if not line.strip() or line.lstrip(" \t").startswith("#"):
            idx += 1
            continue
        raw_first_line = line
        was_continued = False
        parts: list[str] = []
        cont, piece = _ends_with_continuation(line, escape)
        idx += 1
        while cont:
            was_continued = True
            parts.append(piece)
            while idx < len(lines) and (not lines[idx].strip() or lines[idx].lstrip(" \t").startswith("#")):
                idx += 1
            if idx >= len(lines):
                piece = ""
                break
            cont, piece = _ends_with_continuation(lines[idx], escape)
            idx += 1
        if piece:
            parts.append(piece)
        instructions.append(("".join(parts), raw_first_line, was_continued))
    return instructions


def _find_pin_arg_instructions(
    instructions: list[tuple[str, str, bool]], name: str
) -> list[tuple[str, bool]]:
    """Find every logical ARG instruction that declares `name`, returning (raw_first_line, was_continued)."""
    found: list[tuple[str, bool]] = []
    for logical_text, raw_first_line, was_continued in instructions:
        match = ARG_LINE_RE.match(logical_text)
        if not match:
            continue
        for token in match.group(1).split():
            if token.split("=", 1)[0] == name:
                found.append((raw_first_line, was_continued))
    return found


def parse_dockerfile_pins(dockerfile_text: str) -> tuple[str, str]:
    """Parse and require exactly one canonical single-line DTCC_CORE_COMMIT and DTCC_SIM_COMMIT ARG."""
    instructions = _iter_dockerfile_instructions(dockerfile_text)
    core_decls = _find_pin_arg_instructions(instructions, "DTCC_CORE_COMMIT")
    sim_decls = _find_pin_arg_instructions(instructions, "DTCC_SIM_COMMIT")
    if len(core_decls) != 1:
        raise ValueError(f"Expected exactly 1 ARG DTCC_CORE_COMMIT declaration, found {len(core_decls)}")
    if len(sim_decls) != 1:
        raise ValueError(f"Expected exactly 1 ARG DTCC_SIM_COMMIT declaration, found {len(sim_decls)}")

    core_raw, core_continued = core_decls[0]
    sim_raw, sim_continued = sim_decls[0]
    core_match = None if core_continued else CORE_ARG_LINE_RE.fullmatch(core_raw)
    sim_match = None if sim_continued else SIM_ARG_LINE_RE.fullmatch(sim_raw)
    if not core_match:
        raise ValueError("DTCC_CORE_COMMIT must be declared as a single canonical 'ARG DTCC_CORE_COMMIT=<sha>' line")
    if not sim_match:
        raise ValueError("DTCC_SIM_COMMIT must be declared as a single canonical 'ARG DTCC_SIM_COMMIT=<sha>' line")

    if len(CORE_ARG_RE.findall(dockerfile_text)) != 1:
        raise ValueError("DTCC_CORE_COMMIT canonical line must appear exactly once in raw Dockerfile text")
    if len(SIM_ARG_RE.findall(dockerfile_text)) != 1:
        raise ValueError("DTCC_SIM_COMMIT canonical line must appear exactly once in raw Dockerfile text")

    core_commit = core_match.group(1)
    sim_commit = sim_match.group(1)
    if not SHA_RE.fullmatch(core_commit):
        raise ValueError(f"DTCC_CORE_COMMIT must be a full lowercase 40-character SHA, got {core_commit!r}")
    if not SHA_RE.fullmatch(sim_commit):
        raise ValueError(f"DTCC_SIM_COMMIT must be a full lowercase 40-character SHA, got {sim_commit!r}")
    return core_commit, sim_commit


def parse_versions_file(versions_text: str) -> dict[str, dict[str, str]]:
    """Validate apps/engine/versions.json schema and return normalized dict."""
    try:
        data = json.loads(versions_text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON in versions.json: {exc}") from None
    if not isinstance(data, dict) or set(data) != {"dtcc-core", "dtcc-sim"}:
        raise ValueError("versions.json must be a JSON object with exact keys 'dtcc-core' and 'dtcc-sim'")
    parsed: dict[str, dict[str, str]] = {}
    for component in ("dtcc-core", "dtcc-sim"):
        entry = data[component]
        if not isinstance(entry, dict) or set(entry) != {"version", "commit"}:
            raise ValueError(f"versions.json {component!r} entry must have exact keys 'version' and 'commit'")
        ver = entry["version"]
        commit = entry["commit"]
        if not isinstance(ver, str) or not SEMVER_RE.fullmatch(ver):
            raise ValueError(f"versions.json {component!r} version must match X.Y.Z, got {ver!r}")
        if not isinstance(commit, str) or not SHA_RE.fullmatch(commit):
            raise ValueError(
                f"versions.json {component!r} commit must be a full lowercase 40-character SHA, got {commit!r}"
            )
        parsed[component] = {"version": ver, "commit": commit}
    return parsed


def format_versions_json(versions: dict[str, dict[str, str]]) -> str:
    """Format versions.json consistently with Prettier (2-space indent, trailing newline)."""
    ordered = {
        "dtcc-core": {
            "version": versions["dtcc-core"]["version"],
            "commit": versions["dtcc-core"]["commit"],
        },
        "dtcc-sim": {
            "version": versions["dtcc-sim"]["version"],
            "commit": versions["dtcc-sim"]["commit"],
        },
    }
    return json.dumps(ordered, indent=2) + "\n"


def update_engine_pins(
    dockerfile_path: Path,
    versions_path: Path,
    versions: dict[str, dict[str, str]],
) -> None:
    """Validate Dockerfile and write both Dockerfile ARGs and versions.json."""
    dockerfile_text = dockerfile_path.read_text(encoding="utf-8")
    parse_dockerfile_pins(dockerfile_text)
    parse_versions_file(format_versions_json(versions))

    core_commit = versions["dtcc-core"]["commit"]
    sim_commit = versions["dtcc-sim"]["commit"]
    updated_dockerfile, core_count = CORE_ARG_RE.subn(
        lambda match: match.group(1) + core_commit, dockerfile_text
    )
    updated_dockerfile, sim_count = SIM_ARG_RE.subn(
        lambda match: match.group(1) + sim_commit, updated_dockerfile
    )
    if core_count != 1 or sim_count != 1:
        raise RuntimeError("Failed to replace exact DTCC_CORE_COMMIT and DTCC_SIM_COMMIT ARGs")

    dockerfile_path.write_text(updated_dockerfile, encoding="utf-8")
    versions_path.write_text(format_versions_json(versions), encoding="utf-8")


def check_pins(
    dockerfile_path: Path,
    versions_path: Path,
    verify_upstream: bool = False,
    github_api_url: str = DEFAULT_GITHUB_API_URL,
    sim_repo: str = DEFAULT_SIM_REPO,
    core_repo: str = DEFAULT_CORE_REPO,
    github_token: str = "",
    retries: int = MAX_TRANSIENT_RETRIES,
    retry_delay: float = 1.0,
) -> str:
    """Verify Dockerfile pins against versions.json and optionally against upstream immutable releases."""
    docker_core, docker_sim = parse_dockerfile_pins(dockerfile_path.read_text(encoding="utf-8"))

    if not versions_path.exists():
        if (docker_core, docker_sim) != BOOTSTRAP_PINS:
            raise ValueError(
                f"{versions_path} is required once Engine pins move past the pre-release bootstrap pair "
                f"(Dockerfile has core={docker_core}, sim={docker_sim})"
            )
        if verify_upstream:
            return (
                "OK: pre-release bootstrap pins in Dockerfile "
                f"(core={docker_core[:7]}, sim={docker_sim[:7]}); no versions.json to verify upstream yet"
            )
        return f"OK: pre-release bootstrap pins in Dockerfile (core={docker_core[:7]}, sim={docker_sim[:7]})"

    versions = parse_versions_file(versions_path.read_text(encoding="utf-8"))
    if versions["dtcc-core"]["commit"] != docker_core:
        raise ValueError(
            f"Dockerfile DTCC_CORE_COMMIT ({docker_core}) does not match "
            f"{versions_path} dtcc-core commit ({versions['dtcc-core']['commit']})"
        )
    if versions["dtcc-sim"]["commit"] != docker_sim:
        raise ValueError(
            f"Dockerfile DTCC_SIM_COMMIT ({docker_sim}) does not match "
            f"{versions_path} dtcc-sim commit ({versions['dtcc-sim']['commit']})"
        )

    if verify_upstream:
        sim_tag = f"v{versions['dtcc-sim']['version']}"
        resolved = resolve_sim_release_pins(
            sim_tag,
            github_api_url=github_api_url,
            sim_repo=sim_repo,
            core_repo=core_repo,
            github_token=github_token,
            retries=retries,
            retry_delay=retry_delay,
        )
        if resolved != versions:
            raise RuntimeError(
                f"{versions_path} does not match upstream release {sim_tag}: "
                f"file has {versions}, upstream resolved {resolved}"
            )
        return (
            f"OK: verified upstream immutable releases "
            f"(dtcc-sim v{versions['dtcc-sim']['version']} {docker_sim[:7]}, "
            f"dtcc-core v{versions['dtcc-core']['version']} {docker_core[:7]})"
        )

    return (
        f"OK: Dockerfile matches versions.json "
        f"(dtcc-sim v{versions['dtcc-sim']['version']} {docker_sim[:7]}, "
        f"dtcc-core v{versions['dtcc-core']['version']} {docker_core[:7]})"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--sim-release",
        help="Resolve one immutable dtcc-sim release tag (vX.Y.Z) and update Dockerfile + versions.json",
    )
    mode.add_argument(
        "--check",
        action="store_true",
        help="Verify Dockerfile pins and versions.json consistency",
    )
    parser.add_argument(
        "--verify-upstream",
        action="store_true",
        help="With --check, also verify versions.json against upstream immutable releases and Sim uv.lock",
    )
    parser.add_argument("--dockerfile", type=Path, default=DEFAULT_DOCKERFILE)
    parser.add_argument("--versions", type=Path, default=DEFAULT_VERSIONS_FILE)
    args = parser.parse_args(argv)

    if args.verify_upstream and not args.check:
        parser.error("--verify-upstream requires --check")

    github_api_url = os.environ.get("GITHUB_API_URL", DEFAULT_GITHUB_API_URL)
    sim_repo = os.environ.get("DTCC_SIM_GITHUB_REPO", DEFAULT_SIM_REPO)
    core_repo = os.environ.get("DTCC_CORE_GITHUB_REPO", DEFAULT_CORE_REPO)
    github_token = os.environ.get("GITHUB_TOKEN", "")

    if args.check:
        message = check_pins(
            args.dockerfile,
            args.versions,
            verify_upstream=args.verify_upstream,
            github_api_url=github_api_url,
            sim_repo=sim_repo,
            core_repo=core_repo,
            github_token=github_token,
        )
        print(message)
        return 0

    resolved = resolve_sim_release_pins(
        args.sim_release,
        github_api_url=github_api_url,
        sim_repo=sim_repo,
        core_repo=core_repo,
        github_token=github_token,
    )
    update_engine_pins(args.dockerfile, args.versions, resolved)
    print(
        f"Updated {args.dockerfile} and {args.versions} to "
        f"dtcc-sim v{resolved['dtcc-sim']['version']} ({resolved['dtcc-sim']['commit'][:7]}) and "
        f"dtcc-core v{resolved['dtcc-core']['version']} ({resolved['dtcc-core']['commit'][:7]})."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
