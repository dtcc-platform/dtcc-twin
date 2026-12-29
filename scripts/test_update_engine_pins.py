"""Offline stdlib unit tests for scripts/update_engine_pins.py and Engine pin workflows.

Runs with `python3 -B -m unittest discover -s scripts -p test_update_engine_pins.py -v`
without importing Celery, Redis, or dtcc_engine.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import urllib.error
import urllib.parse


REPO = Path(__file__).resolve().parents[1]
SCRIPT_PATH = REPO / "scripts/update_engine_pins.py"
REAL_DOCKERFILE = REPO / "apps/engine/Dockerfile"
REAL_VERSIONS = REPO / "apps/engine/versions.json"
CI_WORKFLOW = REPO / ".github/workflows/ci.yml"
PINS_WORKFLOW = REPO / ".github/workflows/engine-pins.yml"
ENGINE_CI_WORKFLOW = REPO / ".github/workflows/engine-ci.yml"

_SPEC = importlib.util.spec_from_file_location("update_engine_pins", SCRIPT_PATH)
update_pins = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(update_pins)

CORE_SHA = "1" * 40
SIM_SHA = "2" * 40


class FakeHttpResponse:
    def __init__(self, body: str | bytes):
        self._body = body.encode("utf-8") if isinstance(body, str) else body

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> FakeHttpResponse:
        return self

    def __exit__(self, exc_type, exc, tb) -> bool:
        return False


def make_dockerfile(core_sha: str, sim_sha: str) -> str:
    return (
        "FROM condaforge/miniforge3:26.7.2-0 AS builder\n"
        f"ARG DTCC_CORE_COMMIT={core_sha}\n"
        f"ARG DTCC_SIM_COMMIT={sim_sha}\n"
    )


def make_sim_pyproject(core_tag: str = "v0.9.8", extra_tag: str | None = None) -> str:
    vol_tag = extra_tag or core_tag
    return (
        '[project]\n'
        'name = "dtcc-sim"\n'
        'version = "0.2.0"\n'
        'dependencies = [\n'
        f'  "dtcc-core @ git+https://github.com/dtcc-platform/dtcc-core.git@{core_tag}",\n'
        '  "openpyxl>=3.1.5,<4",\n'
        ']\n'
        '[project.optional-dependencies]\n'
        f'helmholtz-mesh = ["dtcc-core[volume] @ git+https://github.com/dtcc-platform/dtcc-core.git@{vol_tag}"]\n'
    )


def make_sim_lock(core_tag: str = "v0.9.8", core_sha: str = CORE_SHA, selector: str = "rev") -> str:
    query = f"?{selector}={core_tag}" if selector else ""
    return (
        "version = 1\n"
        "revision = 5\n\n"
        "[[package]]\n"
        'name = "dtcc-core"\n'
        f'version = "{core_tag.removeprefix("v")}"\n'
        f'source = {{ git = "https://github.com/dtcc-platform/dtcc-core.git{query}#{core_sha}" }}\n'
    )


class DockerfileAndVersionsParsingTests(unittest.TestCase):
    def test_parse_dockerfile_pins_requires_exact_single_args_and_valid_shas(self) -> None:
        self.assertEqual(
            update_pins.parse_dockerfile_pins(make_dockerfile(CORE_SHA, SIM_SHA)),
            (CORE_SHA, SIM_SHA),
        )
        duplicate_core = make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG DTCC_CORE_COMMIT={CORE_SHA}\n"
        with self.assertRaisesRegex(ValueError, "Expected exactly 1 ARG DTCC_CORE_COMMIT"):
            update_pins.parse_dockerfile_pins(duplicate_core)
        other = "9" * 40
        for label, shadowed in (
            ("indented lowercase core", make_dockerfile(CORE_SHA, SIM_SHA) + f"  arg  DTCC_CORE_COMMIT={other}\n"),
            ("tabbed lowercase sim", make_dockerfile(CORE_SHA, SIM_SHA) + f"\targ DTCC_SIM_COMMIT={other}\n"),
            ("multi-arg core", make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG FOO=1 DTCC_CORE_COMMIT={other}\n"),
            ("inline hash before core", make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG FOO=#bar DTCC_CORE_COMMIT={other}\n"),
            (
                "continued multi-line core",
                make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG FOO=1 \\\n    DTCC_CORE_COMMIT={other}\n",
            ),
            (
                "continued multi-line sim with comment",
                make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG FOO=1 \\\n    # override\n    DTCC_SIM_COMMIT={other}\n",
            ),
            (
                "split identifier continuation",
                make_dockerfile(CORE_SHA, SIM_SHA) + f"ARG DTCC_CORE_\\\nCOMMIT={other}\n",
            ),
            (
                "backtick escape directive continuation",
                "# syntax=docker/dockerfile:1\n# escape=`\n"
                + make_dockerfile(CORE_SHA, SIM_SHA)
                + f"ARG FOO=1 `\n    DTCC_CORE_COMMIT={other}\n",
            ),
            (
                "double backslash ends RUN before arg",
                make_dockerfile(CORE_SHA, SIM_SHA) + f"RUN echo \\\\\narg DTCC_CORE_COMMIT={other}\n",
            ),
            (
                "triple backslash ends RUN before arg",
                make_dockerfile(CORE_SHA, SIM_SHA) + f"RUN echo \\\\\\\narg DTCC_CORE_COMMIT={other}\n",
            ),
        ):
            with self.subTest(case=label):
                with self.assertRaisesRegex(ValueError, "Expected exactly 1 ARG DTCC_"):
                    update_pins.parse_dockerfile_pins(shadowed)

        with self.subTest("canonical line swallowed by RUN plus continued ARG"):
            swallowed = (
                "FROM condaforge/miniforge3:26.7.2-0 AS builder\n"
                "RUN echo \\\n"
                f"ARG DTCC_CORE_COMMIT={CORE_SHA}\n"
                "ARG FOO=1 \\\n"
                f"    DTCC_CORE_COMMIT={other}\n"
                f"ARG DTCC_SIM_COMMIT={SIM_SHA}\n"
            )
            with self.assertRaisesRegex(ValueError, "single canonical"):
                update_pins.parse_dockerfile_pins(swallowed)

        with self.assertRaisesRegex(ValueError, "single canonical"):
            update_pins.parse_dockerfile_pins(
                f"  arg  DTCC_CORE_COMMIT={CORE_SHA}\nARG DTCC_SIM_COMMIT={SIM_SHA}\n"
            )
        with self.assertRaisesRegex(ValueError, "Expected exactly 1 ARG DTCC_SIM_COMMIT"):
            update_pins.parse_dockerfile_pins(f"ARG DTCC_CORE_COMMIT={CORE_SHA}\n")
        with self.assertRaisesRegex(ValueError, "full lowercase 40-character SHA"):
            update_pins.parse_dockerfile_pins(make_dockerfile("v0.9.8", SIM_SHA))

    def test_parse_versions_file_rejects_malformed_inputs(self) -> None:
        bad_cases = [
            ("{not-json", "Invalid JSON"),
            ("[]", "exact keys"),
            ('{"dtcc-core": {"version": "0.9.8", "commit": "' + CORE_SHA + '"}}', "exact keys"),
            (
                json.dumps(
                    {
                        "dtcc-core": {"version": "v0.9.8", "commit": CORE_SHA},
                        "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
                    }
                ),
                "must match X.Y.Z",
            ),
            (
                json.dumps(
                    {
                        "dtcc-core": {"version": "0.9.8", "commit": "short"},
                        "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
                    }
                ),
                "40-character SHA",
            ),
        ]
        for payload, match in bad_cases:
            with self.subTest(match=match):
                with self.assertRaisesRegex(ValueError, match):
                    update_pins.parse_versions_file(payload)


class SimMetadataExtractionTests(unittest.TestCase):
    def test_extract_core_pin_from_sim_validates_rev_and_tag_selectors(self) -> None:
        for selector in ("rev", "tag"):
            with self.subTest(selector=selector):
                self.assertEqual(
                    update_pins.extract_core_pin_from_sim(
                        make_sim_pyproject(), make_sim_lock(selector=selector)
                    ),
                    ("v0.9.8", CORE_SHA),
                )

    def test_extract_core_pin_from_sim_rejects_mismatches_and_non_release_pins(self) -> None:
        with self.subTest("missing base dtcc-core dependency"):
            no_base = (
                '[project]\nname = "dtcc-sim"\ndependencies = ["openpyxl>=3.1.5,<4"]\n'
                "[project.optional-dependencies]\n"
                'helmholtz-mesh = ["dtcc-core[volume] @ git+https://github.com/dtcc-platform/dtcc-core.git@v0.9.8"]\n'
            )
            with self.assertRaisesRegex(ValueError, "Expected exactly 1 base dtcc-core"):
                update_pins.extract_core_pin_from_sim(no_base, make_sim_lock())
        with self.subTest("missing helmholtz-mesh volume extra"):
            no_volume = (
                '[project]\nname = "dtcc-sim"\n'
                'dependencies = ["dtcc-core @ git+https://github.com/dtcc-platform/dtcc-core.git@v0.9.8"]\n'
                "[project.optional-dependencies]\n"
                'test = ["pytest"]\n'
            )
            with self.assertRaisesRegex(ValueError, "missing \\[project\\.optional-dependencies\\]\\.helmholtz-mesh"):
                update_pins.extract_core_pin_from_sim(no_volume, make_sim_lock())
        with self.subTest("wrong extra name in helmholtz-mesh"):
            wrong_extra = make_sim_pyproject().replace("dtcc-core[volume]", "dtcc-core[test]")
            with self.assertRaisesRegex(ValueError, "helmholtz-mesh must pin dtcc-core\\[volume\\]"):
                update_pins.extract_core_pin_from_sim(wrong_extra, make_sim_lock())
        with self.subTest("conflicting base and extra tags"):
            with self.assertRaisesRegex(ValueError, "conflicting dtcc-core tags"):
                update_pins.extract_core_pin_from_sim(
                    make_sim_pyproject("v0.9.8", extra_tag="v0.9.9"), make_sim_lock()
                )
        with self.subTest("conflicting tag in another optional group"):
            extra_conflict = make_sim_pyproject("v0.9.8") + (
                'extra = ["dtcc-core @ git+https://github.com/dtcc-platform/dtcc-core.git@v0.9.9"]\n'
            )
            with self.assertRaisesRegex(ValueError, "conflicting dtcc-core tags"):
                update_pins.extract_core_pin_from_sim(extra_conflict, make_sim_lock())
        with self.subTest("raw sha instead of release tag"):
            pyproject = make_sim_pyproject().replace("@v0.9.8", f"@{CORE_SHA}")
            with self.assertRaisesRegex(ValueError, "must pin a release tag"):
                update_pins.extract_core_pin_from_sim(pyproject, make_sim_lock())
        with self.subTest("lock missing query selector"):
            with self.assertRaisesRegex(ValueError, "missing a rev or tag selector"):
                update_pins.extract_core_pin_from_sim(
                    make_sim_pyproject("v0.9.8"), make_sim_lock("v0.9.8", CORE_SHA, selector="")
                )
        with self.subTest("lock conflicting rev and tag selectors"):
            both_lock = make_sim_lock("v0.9.8", CORE_SHA, selector="rev").replace(
                "?rev=v0.9.8#", "?rev=v0.9.8&tag=v0.9.8#"
            )
            with self.assertRaisesRegex(ValueError, "exactly one rev or tag selector"):
                update_pins.extract_core_pin_from_sim(make_sim_pyproject("v0.9.8"), both_lock)
        with self.subTest("lock tag mismatch"):
            with self.assertRaisesRegex(ValueError, "exactly one rev or tag selector matching"):
                update_pins.extract_core_pin_from_sim(
                    make_sim_pyproject("v0.9.8"), make_sim_lock("v0.9.9", CORE_SHA)
                )
        with self.subTest("lock branch selector rejected"):
            for query in (
                "?branch=v0.9.8",
                "?rev=v0.9.8&branch=develop",
                "?branch=develop&rev=v0.9.8",
                "?tag=v0.9.8&branch=develop",
                "?rev=v0.9.8&branch=",
            ):
                with self.subTest(query=query):
                    bad_lock = make_sim_lock("v0.9.8", CORE_SHA, selector="rev").replace("?rev=v0.9.8#", f"{query}#")
                    with self.assertRaisesRegex(ValueError, "exactly one rev or tag selector matching"):
                        update_pins.extract_core_pin_from_sim(make_sim_pyproject("v0.9.8"), bad_lock)
        with self.subTest("missing dtcc-core package in lock"):
            with self.assertRaisesRegex(ValueError, "Expected 1 dtcc-core package"):
                update_pins.extract_core_pin_from_sim(make_sim_pyproject(), "version = 1\n")


class UpstreamResolutionTests(unittest.TestCase):
    def test_resolve_immutable_release_peels_zero_one_five_and_rejects_six(self) -> None:
        for depth in (0, 1, 5):
            with self.subTest(depth=depth):
                tag_shas = [f"{i:040x}" for i in range(1, depth + 1)]
                tag_objs = {}
                if depth == 0:
                    tag_ref = {"object": {"sha": SIM_SHA, "type": "commit"}}
                else:
                    tag_ref = {"object": {"sha": tag_shas[0], "type": "tag"}}
                    for idx, sha in enumerate(tag_shas):
                        nxt = tag_shas[idx + 1] if idx + 1 < depth else SIM_SHA
                        nxt_type = "tag" if idx + 1 < depth else "commit"
                        tag_objs[sha] = {"object": {"sha": nxt, "type": nxt_type}}

                def fake_urlopen(req, timeout=20):
                    path = urllib.parse.urlsplit(req.full_url).path
                    if path == "/repos/dtcc-platform/dtcc-sim/releases/tags/v0.2.0":
                        return FakeHttpResponse(
                            json.dumps(
                                {
                                    "tag_name": "v0.2.0",
                                    "draft": False,
                                    "prerelease": False,
                                    "immutable": True,
                                }
                            )
                        )
                    if path == "/repos/dtcc-platform/dtcc-sim/git/ref/tags/v0.2.0":
                        return FakeHttpResponse(json.dumps(tag_ref))
                    prefix = "/repos/dtcc-platform/dtcc-sim/git/tags/"
                    if path.startswith(prefix) and path[len(prefix) :] in tag_objs:
                        return FakeHttpResponse(json.dumps(tag_objs[path[len(prefix) :]]))
                    raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

                with mock.patch.object(update_pins.urllib.request, "urlopen", fake_urlopen):
                    self.assertEqual(
                        update_pins.resolve_immutable_release(
                            "dtcc-platform/dtcc-sim", "v0.2.0", retry_delay=0.0
                        ),
                        SIM_SHA,
                    )

        with self.subTest("sixth nested tag fails without sixth fetch"):
            tag_shas = [f"{i:040x}" for i in range(1, 7)]
            tag_objs = {
                tag_shas[idx]: {
                    "object": {
                        "sha": tag_shas[idx + 1] if idx + 1 < 6 else SIM_SHA,
                        "type": "tag" if idx + 1 < 6 else "commit",
                    }
                }
                for idx in range(6)
            }
            tag_fetches: list[str] = []

            def fake_urlopen_six(req, timeout=20):
                path = urllib.parse.urlsplit(req.full_url).path
                if path == "/repos/dtcc-platform/dtcc-sim/releases/tags/v0.2.0":
                    return FakeHttpResponse(
                        json.dumps(
                            {
                                "tag_name": "v0.2.0",
                                "draft": False,
                                "prerelease": False,
                                "immutable": True,
                            }
                        )
                    )
                if path == "/repos/dtcc-platform/dtcc-sim/git/ref/tags/v0.2.0":
                    return FakeHttpResponse(json.dumps({"object": {"sha": tag_shas[0], "type": "tag"}}))
                prefix = "/repos/dtcc-platform/dtcc-sim/git/tags/"
                if path.startswith(prefix):
                    tag_fetches.append(path)
                    return FakeHttpResponse(json.dumps(tag_objs[path[len(prefix) :]]))
                raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

            with mock.patch.object(update_pins.urllib.request, "urlopen", fake_urlopen_six):
                with self.assertRaisesRegex(RuntimeError, r"exceeded maximum peel depth \(5\)"):
                    update_pins.resolve_immutable_release(
                        "dtcc-platform/dtcc-sim", "v0.2.0", retry_delay=0.0
                    )
            self.assertEqual(
                tag_fetches, [f"/repos/dtcc-platform/dtcc-sim/git/tags/{sha}" for sha in tag_shas[:5]]
            )

    def test_resolve_immutable_release_rejects_mutable_draft_prerelease_and_retries_503(self) -> None:
        bad_releases = [
            ({"tag_name": "v0.2.0", "draft": True, "prerelease": False, "immutable": True}, "draft release"),
            ({"tag_name": "v0.2.0", "draft": False, "prerelease": True, "immutable": True}, "prerelease"),
            ({"tag_name": "v0.2.0", "draft": False, "prerelease": False, "immutable": False}, "not an immutable"),
            ({"tag_name": "v0.2.0", "draft": False, "prerelease": False}, "not an immutable"),
            ({"tag_name": "v0.2.1", "draft": False, "prerelease": False, "immutable": True}, "does not match"),
        ]
        for release_payload, match in bad_releases:
            with self.subTest(match=match):
                def fake_bad(req, timeout=20, payload=release_payload):
                    return FakeHttpResponse(json.dumps(payload))

                with mock.patch.object(update_pins.urllib.request, "urlopen", fake_bad):
                    with self.assertRaisesRegex(RuntimeError, match):
                        update_pins.resolve_immutable_release(
                            "dtcc-platform/dtcc-sim", "v0.2.0", retry_delay=0.0
                        )

        with self.subTest("transient 503 retries and succeeds, 404 does not retry"):
            calls = {"503": 0, "404": 0}

            def flaky_urlopen(req, timeout=20):
                path = urllib.parse.urlsplit(req.full_url).path
                if path == "/repos/dtcc-platform/dtcc-sim/releases/tags/v0.2.0":
                    calls["503"] += 1
                    if calls["503"] < 3:
                        raise urllib.error.HTTPError(req.full_url, 503, "Service Unavailable", {}, None)
                    return FakeHttpResponse(
                        json.dumps(
                            {
                                "tag_name": "v0.2.0",
                                "draft": False,
                                "prerelease": False,
                                "immutable": True,
                            }
                        )
                    )
                if path == "/repos/dtcc-platform/dtcc-sim/git/ref/tags/v0.2.0":
                    return FakeHttpResponse(json.dumps({"object": {"sha": SIM_SHA, "type": "commit"}}))
                calls["404"] += 1
                raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

            with mock.patch.object(update_pins.urllib.request, "urlopen", flaky_urlopen):
                self.assertEqual(
                    update_pins.resolve_immutable_release(
                        "dtcc-platform/dtcc-sim", "v0.2.0", retries=3, retry_delay=0.0
                    ),
                    SIM_SHA,
                )
                with self.assertRaisesRegex(RuntimeError, "HTTP 404"):
                    update_pins.resolve_immutable_release(
                        "dtcc-platform/dtcc-sim", "v0.9.9", retries=3, retry_delay=0.0
                    )
            self.assertEqual(calls["503"], 3)
            self.assertEqual(calls["404"], 1)

    def test_resolve_sim_release_pins_uses_raw_contents_and_catches_core_mismatch(self) -> None:
        accept_headers: dict[str, str] = {}

        def make_fake_api(locked_core_sha: str):
            def fake_urlopen(req, timeout=20):
                parsed = urllib.parse.urlsplit(req.full_url)
                accept_headers[parsed.path] = req.get_header("Accept")
                if parsed.path == "/repos/dtcc-platform/dtcc-sim/releases/tags/v0.2.0":
                    return FakeHttpResponse(
                        json.dumps(
                            {"tag_name": "v0.2.0", "draft": False, "prerelease": False, "immutable": True}
                        )
                    )
                if parsed.path == "/repos/dtcc-platform/dtcc-sim/git/ref/tags/v0.2.0":
                    return FakeHttpResponse(json.dumps({"object": {"sha": SIM_SHA, "type": "commit"}}))
                if (
                    parsed.path == "/repos/dtcc-platform/dtcc-sim/contents/pyproject.toml"
                    and parsed.query == f"ref={SIM_SHA}"
                ):
                    return FakeHttpResponse(make_sim_pyproject("v0.9.8"))
                if (
                    parsed.path == "/repos/dtcc-platform/dtcc-sim/contents/uv.lock"
                    and parsed.query == f"ref={SIM_SHA}"
                ):
                    return FakeHttpResponse(make_sim_lock("v0.9.8", locked_core_sha))
                if parsed.path == "/repos/dtcc-platform/dtcc-core/releases/tags/v0.9.8":
                    return FakeHttpResponse(
                        json.dumps(
                            {"tag_name": "v0.9.8", "draft": False, "prerelease": False, "immutable": True}
                        )
                    )
                if parsed.path == "/repos/dtcc-platform/dtcc-core/git/ref/tags/v0.9.8":
                    return FakeHttpResponse(json.dumps({"object": {"sha": CORE_SHA, "type": "commit"}}))
                raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

            return fake_urlopen

        with mock.patch.object(update_pins.urllib.request, "urlopen", make_fake_api(CORE_SHA)):
            resolved = update_pins.resolve_sim_release_pins("v0.2.0", retry_delay=0.0)
        self.assertEqual(
            resolved,
            {
                "dtcc-core": {"version": "0.9.8", "commit": CORE_SHA},
                "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
            },
        )
        self.assertEqual(
            accept_headers["/repos/dtcc-platform/dtcc-sim/contents/uv.lock"],
            "application/vnd.github.raw",
        )
        self.assertEqual(
            accept_headers["/repos/dtcc-platform/dtcc-sim/contents/pyproject.toml"],
            "application/vnd.github.raw",
        )

        with mock.patch.object(update_pins.urllib.request, "urlopen", make_fake_api("9" * 40)):
            with self.assertRaisesRegex(RuntimeError, "uv.lock pins dtcc-core to"):
                update_pins.resolve_sim_release_pins("v0.2.0", retry_delay=0.0)


class UpdateAndCheckFlowTests(unittest.TestCase):
    def test_bootstrap_pins_allowed_without_versions_file_but_other_shas_require_it(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dockerfile = root / "Dockerfile"
            versions = root / "versions.json"

            dockerfile.write_text(make_dockerfile(*update_pins.BOOTSTRAP_PINS), encoding="utf-8")
            msg = update_pins.check_pins(dockerfile, versions, verify_upstream=False)
            self.assertIn("pre-release bootstrap pins", msg)
            msg_upstream = update_pins.check_pins(dockerfile, versions, verify_upstream=True)
            self.assertIn("no versions.json to verify upstream yet", msg_upstream)

            dockerfile.write_text(make_dockerfile(CORE_SHA, SIM_SHA), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "is required once Engine pins move past"):
                update_pins.check_pins(dockerfile, versions, verify_upstream=False)

    def test_update_engine_pins_is_idempotent_and_check_detects_drift(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dockerfile = root / "Dockerfile"
            versions = root / "versions.json"
            dockerfile.write_text(make_dockerfile(*update_pins.BOOTSTRAP_PINS), encoding="utf-8")

            target = {
                "dtcc-core": {"version": "0.9.8", "commit": CORE_SHA},
                "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
            }
            update_pins.update_engine_pins(dockerfile, versions, target)
            first_docker = dockerfile.read_text(encoding="utf-8")
            first_versions = versions.read_text(encoding="utf-8")

            # Second write with the same pins must be byte-identical.
            update_pins.update_engine_pins(dockerfile, versions, target)
            self.assertEqual(dockerfile.read_text(encoding="utf-8"), first_docker)
            self.assertEqual(versions.read_text(encoding="utf-8"), first_versions)
            self.assertTrue(first_versions.endswith("\n"))
            self.assertIn("OK: Dockerfile matches versions.json", update_pins.check_pins(dockerfile, versions))

            # Drift in Dockerfile fails check_pins.
            dockerfile.write_text(make_dockerfile("9" * 40, SIM_SHA), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "DTCC_CORE_COMMIT"):
                update_pins.check_pins(dockerfile, versions)

    def test_checked_in_engine_dockerfile_passes_offline_check(self) -> None:
        message = update_pins.check_pins(REAL_DOCKERFILE, REAL_VERSIONS, verify_upstream=False)
        self.assertTrue(message.startswith("OK:"), message)

    def test_verify_upstream_accepts_matching_versions_and_rejects_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dockerfile = root / "Dockerfile"
            versions = root / "versions.json"
            dockerfile.write_text(make_dockerfile(*update_pins.BOOTSTRAP_PINS), encoding="utf-8")
            target = {
                "dtcc-core": {"version": "0.9.8", "commit": CORE_SHA},
                "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
            }
            update_pins.update_engine_pins(dockerfile, versions, target)

            with mock.patch.object(update_pins, "resolve_sim_release_pins", return_value=target):
                msg = update_pins.check_pins(dockerfile, versions, verify_upstream=True)
                self.assertIn("OK: verified upstream immutable releases", msg)

            mismatched = {
                "dtcc-core": {"version": "0.9.8", "commit": "9" * 40},
                "dtcc-sim": {"version": "0.2.0", "commit": SIM_SHA},
            }
            with mock.patch.object(update_pins, "resolve_sim_release_pins", return_value=mismatched):
                with self.assertRaisesRegex(RuntimeError, "does not match upstream release v0.2.0"):
                    update_pins.check_pins(dockerfile, versions, verify_upstream=True)

    def test_cli_sim_release_leaves_files_untouched_on_upstream_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dockerfile = root / "Dockerfile"
            versions = root / "versions.json"
            original = make_dockerfile(*update_pins.BOOTSTRAP_PINS)
            dockerfile.write_text(original, encoding="utf-8")

            with mock.patch.object(
                update_pins, "resolve_sim_release_pins", side_effect=RuntimeError("boom")
            ):
                with self.assertRaisesRegex(RuntimeError, "boom"):
                    update_pins.main(
                        [
                            "--sim-release",
                            "v0.2.0",
                            "--dockerfile",
                            str(dockerfile),
                            "--versions",
                            str(versions),
                        ]
                    )
            self.assertEqual(dockerfile.read_text(encoding="utf-8"), original)
            self.assertFalse(versions.exists())


class WorkflowConfigurationTests(unittest.TestCase):
    def test_workflows_split_offline_check_upstream_pin_check_and_manual_engine_ci(self) -> None:
        ci_text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("python3 -B scripts/update_engine_pins.py --check", ci_text)
        self.assertIn("python3 -B -m unittest discover -s scripts -p test_update_engine_pins.py -v", ci_text)
        self.assertNotIn("--verify-upstream", ci_text)

        pins_text = PINS_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("workflow_dispatch:", pins_text)
        self.assertIn("pull_request:", pins_text)
        self.assertIn("contents: read", pins_text)
        self.assertIn("python3 -B scripts/update_engine_pins.py --check --verify-upstream", pins_text)

        engine_ci_text = ENGINE_CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("workflow_dispatch:", engine_ci_text)
        self.assertNotIn("pull_request:", engine_ci_text)
        self.assertNotIn("push:", engine_ci_text)
        self.assertIn("contents: read", engine_ci_text)
        self.assertIn("sh apps/engine/check-prod.sh", engine_ci_text)
        self.assertIn("df -h /", engine_ci_text)
        self.assertIn("df -Pk /", engine_ci_text)
        self.assertIn('exit "$rc"', engine_ci_text)
        self.assertNotIn("docker push", engine_ci_text)
        self.assertNotIn("upload-artifact", engine_ci_text)
        self.assertNotIn("cache-to", engine_ci_text)


if __name__ == "__main__":
    unittest.main()
