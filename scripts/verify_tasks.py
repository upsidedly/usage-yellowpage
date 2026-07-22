from __future__ import annotations

import argparse
import contextlib
import functools
import http.server
import importlib.metadata
import ipaddress
import json
import math
import os
import random
import re
import socket
import sys
import threading
import wave
from array import array
from collections.abc import Iterator
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
TASKS_PATH = ROOT / "catalog" / "tasks.json"
BUILD_CATALOG_PATH = ROOT / "catalog" / ".build" / "catalog.json"
PUBLIC_CATALOG_DIR = ROOT / "public" / "catalog"

EXPECTED_SCHEMA_VERSION = 1
MINIMUM_TASK_COUNT = 50
REQUIRED_LIBRARY_IDS = {
    "gdown",
    "huggingface_hub",
    "ipython",
    "librosa",
    "matplotlib",
    "numpy",
    "pandas",
    "pillow",
    "python",
    "requests",
    "safetensors",
    "sklearn",
    "scipy",
    "tokenizers",
    "torch",
    "tqdm",
    "transformers",
}
FIXTURE_IDS = {
    "csv-file",
    "loopback-binary",
    "loopback-json",
    "rgb-image",
    "tone-wav",
}
VERIFICATION_LEVELS = {"offline-executed", "loopback-executed"}
LOOPBACK_FIXTURES = {"loopback-binary", "loopback-json"}
PACKAGE_DISTRIBUTIONS = {
    "huggingface_hub": "huggingface-hub",
    "ipython": "ipython",
    "pillow": "pillow",
    "sklearn": "scikit-learn",
}
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z_]\w*$")


class VerificationError(RuntimeError):
    pass


class QuietRequestHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return


def load_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise VerificationError(f"Required file is missing: {path}") from error
    except json.JSONDecodeError as error:
        raise VerificationError(f"Malformed JSON in {path}: {error}") from error
    if not isinstance(value, dict):
        raise VerificationError(f"Expected a JSON object in {path}")
    return value


def load_catalog() -> dict[str, Any]:
    if BUILD_CATALOG_PATH.exists():
        return load_json(BUILD_CATALOG_PATH)

    manifest = load_json(PUBLIC_CATALOG_DIR / "manifest.json")
    details: list[dict[str, Any]] = []
    for url in manifest.get("detailShards", []):
        shard_path = ROOT / "public" / str(url).removeprefix("/")
        shard = load_json(shard_path)
        details.extend(shard.values())
    return {
        "pythonVersion": manifest.get("pythonVersion"),
        "libraries": manifest.get("libraries", []),
        "records": details,
        "details": details,
    }


def require(condition: bool, message: str) -> None:
    if not condition:
        raise VerificationError(message)


def string_list(value: Any, label: str, *, allow_empty: bool = True) -> list[str]:
    require(isinstance(value, list), f"{label} must be an array")
    require(all(isinstance(item, str) and item.strip() for item in value), f"{label} must contain non-empty strings")
    if not allow_empty:
        require(bool(value), f"{label} must not be empty")
    return value


def validate_source(task_catalog: dict[str, Any], catalog: dict[str, Any]) -> None:
    require(task_catalog.get("schemaVersion") == EXPECTED_SCHEMA_VERSION, "Task schema version must be 1")
    facets = task_catalog.get("facets")
    require(isinstance(facets, dict), "Task catalog must define controlled facets")
    known_facets: dict[str, set[str]] = {}
    for key in ("inputs", "outputs", "devices"):
        values = string_list(facets.get(key), f"facets.{key}")
        require(len(values) == len(set(values)), f"facets.{key} contains duplicates")
        known_facets[key] = set(values)

    tasks = task_catalog.get("tasks")
    require(isinstance(tasks, list), "Task catalog must contain a tasks array")
    require(len(tasks) >= MINIMUM_TASK_COUNT, f"Task catalog must contain at least {MINIMUM_TASK_COUNT} tasks")

    library_versions = {
        library["id"]: library["version"]
        for library in catalog.get("libraries", [])
        if isinstance(library, dict) and "id" in library and "version" in library
    }
    require(REQUIRED_LIBRARY_IDS <= library_versions.keys(), "Catalog is missing one or more task-library versions")

    records = catalog.get("records") or catalog.get("details") or []
    record_by_name: dict[str, dict[str, Any]] = {}
    record_by_id: dict[str, dict[str, Any]] = {}
    for record in records:
        if not isinstance(record, dict):
            continue
        record_id = record.get("id")
        qualified_name = record.get("qualifiedName")
        if isinstance(record_id, str):
            record_by_id[record_id] = record
        if isinstance(qualified_name, str):
            record_by_name[qualified_name] = record
        for alias in record.get("aliases", []):
            if isinstance(alias, str):
                record_by_name[alias] = record

    seen_ids: set[str] = set()
    seen_slugs: set[str] = set()
    covered_libraries: set[str] = set()
    for index, task in enumerate(tasks):
        label = f"tasks[{index}]"
        require(isinstance(task, dict), f"{label} must be an object")
        task_id = task.get("id")
        slug = task.get("slug")
        require(task.get("recordType") == "task", f"{label} must use recordType task")
        require(isinstance(task_id, str) and task_id.startswith("task:"), f"{label}.id must use the task: prefix")
        require(task_id not in seen_ids, f"Duplicate task ID: {task_id}")
        seen_ids.add(task_id)
        require(isinstance(slug, str) and task_id == f"task:{slug}", f"{task_id} must have a matching slug")
        require(slug not in seen_slugs, f"Duplicate task slug: {slug}")
        seen_slugs.add(slug)
        for field in ("title", "summary", "category", "code", "resultVariable"):
            require(isinstance(task.get(field), str) and task[field].strip(), f"{task_id}.{field} is required")
        require(bool(IDENTIFIER_PATTERN.fullmatch(task["resultVariable"])), f"{task_id}.resultVariable must be a Python identifier")
        string_list(task.get("queryTerms"), f"{task_id}.queryTerms", allow_empty=False)
        string_list(task.get("imports"), f"{task_id}.imports")
        string_list(task.get("prerequisites"), f"{task_id}.prerequisites")
        string_list(task.get("constraints"), f"{task_id}.constraints")
        require(isinstance(task.get("alternatives"), list), f"{task_id}.alternatives must be an array")

        task_facets = task.get("facets")
        require(isinstance(task_facets, dict), f"{task_id}.facets is required")
        for key in ("inputs", "outputs", "devices"):
            values = string_list(task_facets.get(key), f"{task_id}.facets.{key}")
            unknown = set(values) - known_facets[key]
            require(not unknown, f"{task_id} uses unknown {key} facets: {', '.join(sorted(unknown))}")

        libraries = string_list(task.get("libraries"), f"{task_id}.libraries", allow_empty=False)
        covered_libraries.update(libraries)
        package_versions = task.get("packageVersions")
        require(isinstance(package_versions, dict), f"{task_id}.packageVersions must be an object")
        require(set(package_versions) == set(libraries), f"{task_id}.packageVersions must exactly match libraries")
        for library, version in package_versions.items():
            require(library in library_versions, f"{task_id} references unknown library {library}")
            require(version == library_versions[library], f"{task_id} expects {library} {version}; catalog has {library_versions[library]}")

        api_names = string_list(task.get("apiNames"), f"{task_id}.apiNames", allow_empty=False)
        api_ids = string_list(task.get("apiIds"), f"{task_id}.apiIds", allow_empty=False)
        require(len(api_names) == len(api_ids), f"{task_id} must pair every apiName with one apiId")
        for api_name, api_id in zip(api_names, api_ids, strict=True):
            record = record_by_name.get(api_name)
            require(record is not None, f"{task_id} references unknown API name {api_name}")
            require(record.get("id") == api_id, f"{task_id} maps {api_name} to incorrect API ID {api_id}")
            require(api_id in record_by_id, f"{task_id} references unknown API ID {api_id}")

        provenance = task.get("provenance")
        require(isinstance(provenance, dict) and provenance.get("kind") == "project-curated", f"{task_id} must declare project-curated provenance")
        string_list(provenance.get("sourceUrls"), f"{task_id}.provenance.sourceUrls", allow_empty=False)
        require(bool(DATE_PATTERN.fullmatch(str(task.get("verifiedAt", "")))), f"{task_id}.verifiedAt must use YYYY-MM-DD")
        level = task.get("verificationLevel")
        require(level in VERIFICATION_LEVELS, f"{task_id} has an unknown verification level")
        verification = task.get("verification")
        require(isinstance(verification, dict), f"{task_id}.verification is required")
        fixtures = string_list(verification.get("fixtureIds"), f"{task_id}.verification.fixtureIds")
        unknown_fixtures = set(fixtures) - FIXTURE_IDS
        require(not unknown_fixtures, f"{task_id} uses unknown fixtures: {', '.join(sorted(unknown_fixtures))}")
        checks = string_list(verification.get("checks"), f"{task_id}.verification.checks", allow_empty=False)
        has_loopback = bool(set(fixtures) & LOOPBACK_FIXTURES)
        expected_level = "loopback-executed" if has_loopback else "offline-executed"
        require(level == expected_level, f"{task_id} must use verificationLevel {expected_level}")

        source = "\n".join([*task["imports"], task["code"]])
        try:
            compile(source, f"<{task_id}>", "exec")
            for check in checks:
                compile(check, f"<{task_id}:check>", "eval")
        except SyntaxError as error:
            raise VerificationError(f"{task_id} contains invalid Python: {error}") from error

    missing_coverage = REQUIRED_LIBRARY_IDS - covered_libraries
    require(not missing_coverage, f"Task catalog has no recipe for: {', '.join(sorted(missing_coverage))}")


def validate_installed_versions(task_catalog: dict[str, Any]) -> None:
    expected: dict[str, str] = {}
    for task in task_catalog["tasks"]:
        for library, version in task["packageVersions"].items():
            prior = expected.setdefault(library, version)
            require(prior == version, f"Task records disagree on the {library} version")

    actual_python = ".".join(str(value) for value in sys.version_info[:3])
    for library, version in sorted(expected.items()):
        if library == "python":
            actual = actual_python
        else:
            distribution = PACKAGE_DISTRIBUTIONS.get(library, library)
            try:
                actual = importlib.metadata.version(distribution)
            except importlib.metadata.PackageNotFoundError as error:
                raise VerificationError(f"Required package is not installed: {distribution}") from error
        require(actual == version, f"Installed {library} version is {actual}; tasks require {version}")


def create_tone_wav(path: Path) -> None:
    sample_rate = 16_000
    samples = array(
        "h",
        (
            round(math.sin(2 * math.pi * 440 * index / sample_rate) * 12_000)
            for index in range(1_600)
        ),
    )
    with wave.open(str(path), "wb") as audio_file:
        audio_file.setnchannels(1)
        audio_file.setsampwidth(2)
        audio_file.setframerate(sample_rate)
        audio_file.writeframes(samples.tobytes())


@contextlib.contextmanager
def loopback_server(directory: Path) -> Iterator[str]:
    handler = functools.partial(QuietRequestHandler, directory=str(directory))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


@contextlib.contextmanager
def task_fixtures(fixture_ids: list[str], workdir: Path) -> Iterator[None]:
    if "csv-file" in fixture_ids:
        (workdir / "data.csv").write_text("x,y\n1,2\n3,4\n", encoding="utf-8")
    if "tone-wav" in fixture_ids:
        create_tone_wav(workdir / "audio.wav")
    if "rgb-image" in fixture_ids:
        from PIL import Image

        Image.new("RGB", (20, 10), "red").save(workdir / "input.png")

    if not set(fixture_ids) & LOOPBACK_FIXTURES:
        yield
        return

    if "loopback-json" in fixture_ids:
        (workdir / "data.json").write_text('{"ok": true}\n', encoding="utf-8")
    if "loopback-binary" in fixture_ids:
        (workdir / "file.bin").write_bytes(b"hello")
    with loopback_server(workdir) as base_url:
        prior_api_url = os.environ.get("API_URL")
        prior_download_url = os.environ.get("DOWNLOAD_URL")
        if "loopback-json" in fixture_ids:
            os.environ["API_URL"] = f"{base_url}/data.json"
        if "loopback-binary" in fixture_ids:
            os.environ["DOWNLOAD_URL"] = f"{base_url}/file.bin"
        try:
            yield
        finally:
            if prior_api_url is None:
                os.environ.pop("API_URL", None)
            else:
                os.environ["API_URL"] = prior_api_url
            if prior_download_url is None:
                os.environ.pop("DOWNLOAD_URL", None)
            else:
                os.environ["DOWNLOAD_URL"] = prior_download_url


def is_loopback_host(host: str) -> bool:
    if host.casefold() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


@contextlib.contextmanager
def block_external_network() -> Iterator[None]:
    original_connect = socket.socket.connect
    original_getaddrinfo = socket.getaddrinfo

    def guarded_connect(instance: socket.socket, address: Any) -> Any:
        host = str(address[0]) if isinstance(address, tuple) and address else ""
        if not is_loopback_host(host):
            raise OSError(f"External network is blocked during task verification: {host}")
        return original_connect(instance, address)

    def guarded_getaddrinfo(host: Any, *args: Any, **kwargs: Any) -> Any:
        candidate = str(host)
        if not is_loopback_host(candidate):
            raise OSError(f"External DNS is blocked during task verification: {candidate}")
        return original_getaddrinfo(host, *args, **kwargs)

    socket.socket.connect = guarded_connect
    socket.getaddrinfo = guarded_getaddrinfo
    try:
        yield
    finally:
        socket.socket.connect = original_connect
        socket.getaddrinfo = original_getaddrinfo


def reset_random_state() -> None:
    random.seed(0)
    try:
        import numpy as np

        np.random.seed(0)
    except ImportError:
        pass
    try:
        import torch

        torch.manual_seed(0)
        torch.set_num_threads(1)
    except ImportError:
        pass


def execute_task(task: dict[str, Any]) -> float:
    import time

    started = time.perf_counter()
    fixture_ids = task["verification"]["fixtureIds"]
    source = "\n".join([*task["imports"], task["code"]])
    prior_cwd = Path.cwd()
    reset_random_state()
    with TemporaryDirectory(prefix=f"yellowpage-{task['slug']}-") as directory:
        workdir = Path(directory)
        namespace: dict[str, Any] = {"__name__": "__task__", "Path": Path}
        try:
            os.chdir(workdir)
            with task_fixtures(fixture_ids, workdir), block_external_network():
                exec(compile(source, f"<{task['id']}>", "exec"), namespace)
                require(task["resultVariable"] in namespace, f"{task['id']} did not assign {task['resultVariable']}")
                for check in task["verification"]["checks"]:
                    try:
                        passed = bool(eval(compile(check, f"<{task['id']}:check>", "eval"), namespace))
                    except Exception as error:
                        raise VerificationError(f"{task['id']} check raised an error: {check}: {error}") from error
                    require(passed, f"{task['id']} failed check: {check}")
        except VerificationError:
            raise
        except Exception as error:
            raise VerificationError(f"{task['id']} execution failed: {type(error).__name__}: {error}") from error
        finally:
            os.chdir(prior_cwd)
    return (time.perf_counter() - started) * 1_000


def configure_environment() -> None:
    os.environ.setdefault("MPLBACKEND", "Agg")
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    os.environ["NO_PROXY"] = "127.0.0.1,localhost,::1"
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        os.environ.pop(key, None)


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate and execute the curated task catalog.")
    parser.add_argument("--validate-only", action="store_true", help="Validate records without importing packages or executing snippets.")
    arguments = parser.parse_args()
    configure_environment()
    try:
        task_catalog = load_json(TASKS_PATH)
        catalog = load_catalog()
        validate_source(task_catalog, catalog)
        if arguments.validate_only:
            print(f"Validated {len(task_catalog['tasks'])} task records.")
            return 0
        validate_installed_versions(task_catalog)
        total_ms = 0.0
        for task in task_catalog["tasks"]:
            elapsed_ms = execute_task(task)
            total_ms += elapsed_ms
            print(f"PASS {task['id']} ({elapsed_ms:.1f} ms)")
        print(f"Verified {len(task_catalog['tasks'])} tasks in {total_ms / 1000:.2f} s with external network blocked.")
        return 0
    except VerificationError as error:
        print(f"Task verification failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
