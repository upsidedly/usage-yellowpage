from __future__ import annotations

import hashlib
import importlib
import importlib.metadata
import inspect
import json
import logging
import os
import re
import sys
import tomllib
import traceback
import typing
from collections import Counter
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from types import ModuleType
from typing import Any
from urllib.parse import urljoin

from griffe import Docstring, Parser
from sphobjinv import Inventory


ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / "catalog" / "catalog.toml"
BUILD_DIR = ROOT / "catalog" / ".build"
OUTPUT_PATH = BUILD_DIR / "catalog.json"

PYTHON_ROLES = {
    "attribute",
    "class",
    "data",
    "exception",
    "function",
    "method",
    "module",
    "property",
}

ROLE_KIND = {
    "attribute": "attribute",
    "class": "class",
    "data": "constant",
    "exception": "class",
    "function": "function",
    "method": "method",
    "module": "module",
    "property": "property",
}

CALLABLE_KINDS = {"function", "class", "method"}

logging.getLogger("griffe").setLevel(logging.CRITICAL)
logging.getLogger("griffelib").setLevel(logging.CRITICAL)


@dataclass(frozen=True)
class LibraryConfig:
    id: str
    name: str
    version: str
    source: str
    roots: tuple[str, ...]
    docs_base_url: str
    inventory_url: str | None = None
    inventory_version: str | None = None


@dataclass
class Candidate:
    library: LibraryConfig
    qualified_name: str
    role: str | None = None
    docs_url: str | None = None
    runtime_object: Any = None
    resolution_error: str | None = None


@dataclass
class EnrichedObject:
    candidate: Candidate
    kind: str
    runtime_object: Any
    signatures: list[str]
    parameter_names: list[str]
    summary: str
    description: str
    sections: list[dict[str, Any]]
    deprecated: bool
    unavailable: list[str]
    identity: str | None
    aliases: list[str] = field(default_factory=list)


module_cache: dict[str, ModuleType | None] = {}


def load_config() -> tuple[dict[str, Any], list[LibraryConfig]]:
    with CONFIG_PATH.open("rb") as file:
        raw = tomllib.load(file)

    libraries = [
        LibraryConfig(
            id=item["id"],
            name=item["name"],
            version=item["version"],
            source=item["source"],
            roots=tuple(item["roots"]),
            docs_base_url=item["docs_base_url"],
            inventory_url=item.get("inventory_url"),
            inventory_version=item.get("inventory_version"),
        )
        for item in raw["libraries"]
    ]
    return raw, libraries


def is_under_roots(name: str, roots: tuple[str, ...]) -> bool:
    return any(name == root or name.startswith(f"{root}.") for root in roots)


def inventory_candidates(library: LibraryConfig) -> list[Candidate]:
    if not library.inventory_url:
        raise ValueError(f"{library.id} is missing inventory_url")

    print(f"Fetching {library.name} inventory…", flush=True)
    inventory = Inventory(url=library.inventory_url)
    expected_version = library.inventory_version or library.version
    if inventory.version != expected_version:
        raise RuntimeError(
            f"{library.id} inventory version mismatch: "
            f"expected {expected_version}, received {inventory.version}"
        )

    candidates: dict[str, Candidate] = {}
    for obj in inventory.objects:
        if obj.domain != "py" or obj.role not in PYTHON_ROLES:
            continue
        if not is_under_roots(obj.name, library.roots):
            continue

        uri = obj.uri.replace("$", obj.name)
        candidates[obj.name] = Candidate(
            library=library,
            qualified_name=obj.name,
            role=obj.role,
            docs_url=urljoin(library.docs_base_url, uri),
        )

    print(f"  discovered {len(candidates):,} documented Python objects", flush=True)
    return sorted(candidates.values(), key=lambda item: item.qualified_name.casefold())


def public_names(module: ModuleType) -> list[str]:
    declared = getattr(module, "__all__", None)
    names = declared if declared else dir(module)
    return sorted({str(name) for name in names if name and not str(name).startswith("_")})


def classify_runtime(value: Any, fallback_role: str | None = None) -> str:
    if fallback_role in ROLE_KIND:
        return ROLE_KIND[fallback_role]
    if inspect.ismodule(value):
        return "module"
    if inspect.isclass(value):
        return "class"
    if isinstance(value, property):
        return "property"
    if inspect.isroutine(value) or callable(value):
        return "function"
    if isinstance(value, Enum):
        return "enum-member"
    return "constant" if isinstance(value, (str, bytes, int, float, complex, bool, type(None))) else "attribute"


def runtime_candidates(library: LibraryConfig) -> list[Candidate]:
    print(f"Inspecting {library.name} runtime exports…", flush=True)
    candidates: dict[str, Candidate] = {}

    for root_name in library.roots:
        try:
            module = importlib.import_module(root_name)
            module_cache[root_name] = module
        except Exception as error:  # pragma: no cover - environment-specific dependency failures
            raise RuntimeError(f"Could not import public root {root_name}: {error}") from error

        candidates[root_name] = Candidate(
            library=library,
            qualified_name=root_name,
            role="module",
            docs_url=library.docs_base_url,
            runtime_object=module,
        )

        for exported_name in public_names(module):
            qualified_name = (
                exported_name
                if exported_name.startswith(f"{root_name}.")
                else f"{root_name}.{exported_name}"
            )
            value: Any = None
            resolution_error: str | None = None
            try:
                value = resolve_from_value(module, qualified_name.removeprefix(f"{root_name}."))
            except Exception as error:
                resolution_error = compact_error(error)

            kind = classify_runtime(value) if resolution_error is None else None
            candidates[qualified_name] = Candidate(
                library=library,
                qualified_name=qualified_name,
                role=runtime_role(kind),
                docs_url=library.docs_base_url,
                runtime_object=value,
                resolution_error=resolution_error,
            )

            if resolution_error is not None or not inspect.isclass(value):
                continue

            class_members = (
                inspect.getmembers_static(value)
                if library.id == "pandas"
                else sorted(vars(value).items())
            )
            for member_name, member in class_members:
                if member_name.startswith("_"):
                    continue
                member_kind = classify_class_member(member)
                member_qname = f"{qualified_name}.{member_name}"
                candidates[member_qname] = Candidate(
                    library=library,
                    qualified_name=member_qname,
                    role=runtime_role(member_kind, is_member=True),
                    docs_url=library.docs_base_url,
                    runtime_object=unwrap_class_member(member),
                )

    print(f"  discovered {len(candidates):,} exported runtime objects", flush=True)
    return sorted(candidates.values(), key=lambda item: item.qualified_name.casefold())


def resolve_from_value(value: Any, remainder: str) -> Any:
    if not remainder:
        return value
    current = value
    for part in remainder.split("."):
        current = getattr(current, part)
    return current


def classify_class_member(value: Any) -> str:
    if isinstance(value, property):
        return "property"
    if isinstance(value, (staticmethod, classmethod)):
        return "method"
    if inspect.isroutine(value) or callable(value):
        return "method"
    if isinstance(value, Enum):
        return "enum-member"
    return "attribute"


def unwrap_class_member(value: Any) -> Any:
    if isinstance(value, (staticmethod, classmethod)):
        return value.__func__
    return value


def runtime_role(kind: str | None, is_member: bool = False) -> str | None:
    if kind == "module":
        return "module"
    if kind == "class":
        return "class"
    if kind == "property":
        return "property"
    if kind in {"method", "function"}:
        return "method" if is_member else "function"
    if kind == "constant":
        return "data"
    if kind in {"attribute", "enum-member"}:
        return "attribute"
    return None


def compact_error(error: BaseException) -> str:
    text = " ".join(str(error).split())
    return f"{type(error).__name__}: {text}"[:320]


def resolve_qualified_name(name: str) -> tuple[Any, str | None]:
    parts = name.split(".")
    last_error: BaseException | None = None

    for cut in range(len(parts), 0, -1):
        module_name = ".".join(parts[:cut])
        if module_name not in module_cache:
            try:
                module_cache[module_name] = importlib.import_module(module_name)
            except Exception as error:
                module_cache[module_name] = None
                last_error = error

        module = module_cache[module_name]
        if module is None:
            continue

        try:
            return resolve_from_value(module, ".".join(parts[cut:])), None
        except Exception as error:
            last_error = error

    return None, compact_error(last_error or LookupError(f"Could not resolve {name}"))


def parser_order(library_id: str) -> tuple[Parser, ...]:
    if library_id in {"numpy", "pandas", "matplotlib", "librosa", "sklearn", "scipy"}:
        return (Parser.numpy, Parser.google, Parser.sphinx)
    if library_id in {"torch", "transformers", "gdown"}:
        return (Parser.google, Parser.numpy, Parser.sphinx)
    return (Parser.sphinx, Parser.google, Parser.numpy)


def annotation_text(value: Any) -> str:
    if value is None:
        return ""
    return str(value)


def serialize_doc_item(item: Any) -> dict[str, str]:
    name = str(getattr(item, "name", "") or "")
    annotation = annotation_text(getattr(item, "annotation", None))
    description = str(getattr(item, "description", "") or "").strip()
    if name.rstrip().endswith("(") and not annotation:
        embedded_annotation = re.match(
            r"(?::?[a-zA-Z_][\w-]*:)`~?([^`]+)`\):\s*(.*)",
            description,
            flags=re.DOTALL,
        )
        if embedded_annotation:
            name = name.rstrip()[:-1].rstrip()
            annotation = embedded_annotation.group(1)
            description = embedded_annotation.group(2).strip()

    return {
        "name": name,
        "annotation": annotation,
        "default": str(getattr(item, "value", "") or ""),
        "description": description,
    }


def section_body(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, tuple):
        if len(value) > 1 and isinstance(value[1], str):
            return value[1].strip()
        return " ".join(section_body(item) for item in value).strip()
    if isinstance(value, list):
        return "\n\n".join(filter(None, (section_body(item) for item in value))).strip()
    description = getattr(value, "description", None)
    if description:
        return str(description).strip()
    return str(value).strip()


def parse_docstring(docstring: str, library_id: str) -> tuple[str, str, list[dict[str, Any]]]:
    if not docstring:
        return "", "", []

    best_sections: list[Any] = []
    best_score = -1
    for parser in parser_order(library_id):
        try:
            parsed = Docstring(docstring, parser=parser).parse()
        except Exception:
            continue
        score = sum(1 for section in parsed if str(section.kind.value) != "text")
        if score > best_score:
            best_sections = parsed
            best_score = score

    if not best_sections:
        summary = first_paragraph(docstring)
        return summary, docstring.strip(), []

    description_parts: list[str] = []
    structured: list[dict[str, Any]] = []
    for section in best_sections:
        kind = str(section.kind.value)
        title = getattr(section, "title", None)
        value = section.value
        if kind == "text":
            body = section_body(value)
            if body:
                description_parts.append(body)
            continue

        if isinstance(value, list) and value and not isinstance(value[0], tuple):
            items = [serialize_doc_item(item) for item in value]
            body = ""
        else:
            items = []
            body = section_body(value)

        if body or items:
            structured.append(
                {
                    "kind": kind,
                    "title": str(title or humanize_section(kind)),
                    "body": body,
                    "items": items,
                }
            )

    description = "\n\n".join(description_parts).strip()
    summary = first_paragraph(description or docstring)
    return summary, description, structured


def humanize_section(kind: str) -> str:
    return kind.replace("_", " ").strip().title()


def first_paragraph(value: str) -> str:
    clean = re.sub(r"\s+", " ", value.strip())
    if not clean:
        return ""
    paragraph = re.split(r"\n\s*\n", value.strip(), maxsplit=1)[0]
    return re.sub(r"\s+", " ", paragraph).strip()[:420]


def signatures_for(value: Any, display_name: str) -> tuple[list[str], list[str]]:
    if value is None or not callable(value):
        return [], []

    targets: list[Any] = []
    try:
        targets.extend(typing.get_overloads(value))
    except Exception:
        pass
    if inspect.isclass(value):
        for constructor in (getattr(value, "__new__", None), getattr(value, "__init__", None)):
            if constructor is None:
                continue
            try:
                targets.extend(typing.get_overloads(constructor))
            except Exception:
                pass
    if not targets:
        targets = [value]

    signatures: list[str] = []
    parameter_names: list[str] = []
    terminal = display_name.rsplit(".", 1)[-1]
    for target in targets:
        try:
            signature = inspect.signature(target, follow_wrapped=True)
        except Exception:
            text_signature = getattr(target, "__text_signature__", None)
            if text_signature:
                candidate = f"{terminal}{text_signature}"
                if candidate not in signatures:
                    signatures.append(candidate)
            continue
        candidate = f"{terminal}{signature}"
        if candidate not in signatures:
            signatures.append(candidate)
        for name in signature.parameters:
            if name not in {"self", "cls"} and name not in parameter_names:
                parameter_names.append(name)

    return signatures, parameter_names


def stable_identity(value: Any, kind: str) -> str | None:
    if value is None or kind not in {"function", "class", "module"}:
        return None
    module = getattr(value, "__module__", None)
    qualname = getattr(value, "__qualname__", None) or getattr(value, "__name__", None)
    if inspect.ismodule(value):
        module = getattr(value, "__name__", None)
        qualname = ""
    if not module:
        return None
    return f"{kind}:{module}:{qualname or ''}"


def deprecated_from(docstring: str) -> bool:
    opening = docstring[:1600].casefold()
    return "deprecated" in opening or ".. deprecated::" in opening


def enrich(candidate: Candidate) -> EnrichedObject:
    value = candidate.runtime_object
    resolution_error = candidate.resolution_error
    if value is None and resolution_error is None:
        value, resolution_error = resolve_qualified_name(candidate.qualified_name)

    kind = classify_runtime(value, candidate.role)
    signatures, parameter_names = signatures_for(value, candidate.qualified_name)
    docstring = ""
    if value is not None:
        try:
            docstring = inspect.getdoc(value) or ""
        except Exception as error:
            resolution_error = resolution_error or compact_error(error)

    summary, description, sections = parse_docstring(docstring, candidate.library.id)
    unavailable: list[str] = []
    if resolution_error:
        unavailable.append(f"Runtime object unavailable: {resolution_error}")
    if kind in CALLABLE_KINDS and not signatures:
        unavailable.append("No inspectable signature was provided upstream.")
    if not docstring:
        unavailable.append("No runtime documentation was provided upstream.")
    if not summary:
        summary = f"Public {kind} in {candidate.library.name}."

    return EnrichedObject(
        candidate=candidate,
        kind=kind,
        runtime_object=value,
        signatures=signatures,
        parameter_names=parameter_names,
        summary=summary,
        description=description,
        sections=sections,
        deprecated=deprecated_from(docstring),
        unavailable=unavailable,
        identity=stable_identity(value, kind),
    )


def canonicalize_aliases(items: list[EnrichedObject]) -> list[EnrichedObject]:
    grouped: dict[tuple[str, str], list[EnrichedObject]] = {}
    passthrough: list[EnrichedObject] = []
    for item in items:
        if item.identity is None:
            passthrough.append(item)
            continue
        grouped.setdefault((item.candidate.library.id, item.identity), []).append(item)

    canonical: list[EnrichedObject] = passthrough
    for group in grouped.values():
        winner = min(
            group,
            key=lambda item: (
                item.candidate.qualified_name.count("."),
                len(item.candidate.qualified_name),
                item.candidate.qualified_name.casefold(),
            ),
        )
        winner.aliases = sorted(
            {
                item.candidate.qualified_name
                for item in group
                if item.candidate.qualified_name != winner.candidate.qualified_name
            },
            key=str.casefold,
        )
        canonical.append(winner)

    return sorted(
        canonical,
        key=lambda item: (
            item.candidate.library.id,
            item.candidate.qualified_name.casefold(),
            item.kind,
        ),
    )


def stable_id(library_id: str, qualified_name: str, kind: str) -> str:
    source = f"{library_id}\0{qualified_name}\0{kind}".encode()
    return hashlib.sha256(source).hexdigest()[:20]


def library_metadata(library: LibraryConfig, symbol_count: int) -> dict[str, Any]:
    package_name = {
        "huggingface_hub": "huggingface-hub",
        "sklearn": "scikit-learn",
        "ipython": "ipython",
        "torch": "torch",
    }.get(library.id, library.id)
    license_name = "Python Software Foundation License" if library.id == "python" else "Unknown"
    homepage = library.docs_base_url
    if library.id != "python":
        try:
            metadata = importlib.metadata.metadata(package_name)
            license_name = (
                metadata.get("License-Expression")
                or metadata.get("License")
                or "See package metadata"
            )
            for project_url in metadata.get_all("Project-URL") or []:
                label, _, url = project_url.partition(",")
                if label.strip().casefold() in {"homepage", "documentation"} and url.strip():
                    homepage = url.strip()
                    break
        except importlib.metadata.PackageNotFoundError:
            pass
    return {
        "id": library.id,
        "name": library.name,
        "version": library.version,
        "symbolCount": symbol_count,
        "docsUrl": library.docs_base_url,
        "homepage": homepage,
        "license": " ".join(license_name.split())[:240],
    }


def build_payload(raw_config: dict[str, Any], libraries: list[LibraryConfig]) -> dict[str, Any]:
    actual_python = ".".join(map(str, sys.version_info[:3]))
    if actual_python != raw_config["python_version"]:
        raise RuntimeError(
            f"Python version mismatch: expected {raw_config['python_version']}, got {actual_python}"
        )

    all_items: list[EnrichedObject] = []
    coverage: dict[str, Any] = {}
    for library in libraries:
        if library.id != "python":
            package_name = {
                "huggingface_hub": "huggingface-hub",
                "sklearn": "scikit-learn",
            }.get(library.id, library.id)
            installed = importlib.metadata.version(package_name)
            if installed != library.version:
                raise RuntimeError(
                    f"{library.id} version mismatch: expected {library.version}, got {installed}"
                )

        candidates = (
            inventory_candidates(library)
            if library.source == "inventory"
            else runtime_candidates(library)
        )
        enriched: list[EnrichedObject] = []
        for index, candidate in enumerate(candidates, start=1):
            enriched.append(enrich(candidate))
            if index % 1000 == 0:
                print(f"  enriched {index:,}/{len(candidates):,}", flush=True)
        canonical = canonicalize_aliases(enriched)
        all_items.extend(canonical)
        counts = Counter(item.kind for item in canonical)
        coverage[library.id] = {
            "discovered": len(candidates),
            "canonical": len(canonical),
            "aliases": sum(len(item.aliases) for item in canonical),
            "unresolved": sum(bool(item.unavailable) for item in canonical),
            "kinds": dict(sorted(counts.items())),
        }
        print(f"  retained {len(canonical):,} canonical objects", flush=True)

    seen_ids: set[str] = set()
    search_records: list[dict[str, Any]] = []
    details: list[dict[str, Any]] = []
    name_to_id: dict[tuple[str, str], str] = {}
    for item in all_items:
        candidate = item.candidate
        object_id = stable_id(candidate.library.id, candidate.qualified_name, item.kind)
        if object_id in seen_ids:
            raise RuntimeError(f"Duplicate stable ID for {candidate.qualified_name}")
        seen_ids.add(object_id)
        name_to_id[(candidate.library.id, candidate.qualified_name)] = object_id
        terminal_name = candidate.qualified_name.rsplit(".", 1)[-1]
        record = {
            "id": object_id,
            "name": terminal_name,
            "qualifiedName": candidate.qualified_name,
            "aliases": item.aliases,
            "library": candidate.library.id,
            "libraryName": candidate.library.name,
            "version": candidate.library.version,
            "kind": item.kind,
            "summary": item.summary,
            "parameterNames": item.parameter_names,
            "deprecated": item.deprecated,
            "detailShard": int(object_id[:2], 16) % int(raw_config["detail_shards"]),
        }
        search_records.append(record)
        details.append(
            {
                **record,
                "signatures": item.signatures,
                "description": item.description,
                "sections": item.sections,
                "docsUrl": candidate.docs_url or candidate.library.docs_base_url,
                "parentId": None,
                "unavailable": item.unavailable,
            }
        )

    for detail in details:
        parent_name = detail["qualifiedName"].rsplit(".", 1)[0] if "." in detail["qualifiedName"] else ""
        detail["parentId"] = name_to_id.get((detail["library"], parent_name))

    library_counts = Counter(record["library"] for record in search_records)
    library_records = [
        library_metadata(library, library_counts[library.id]) for library in libraries
    ]
    return {
        "schemaVersion": int(raw_config["schema_version"]),
        "pythonVersion": raw_config["python_version"],
        "detailShardCount": int(raw_config["detail_shards"]),
        "libraries": library_records,
        "records": search_records,
        "details": details,
        "coverage": coverage,
    }


def main() -> int:
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    os.environ.setdefault("MPLBACKEND", "Agg")
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    raw_config, libraries = load_config()
    requested = {
        item.strip() for item in os.environ.get("CATALOG_LIBRARIES", "").split(",") if item.strip()
    }
    if requested:
        libraries = [library for library in libraries if library.id in requested]
        missing = requested - {library.id for library in libraries}
        if missing:
            raise SystemExit(f"Unknown CATALOG_LIBRARIES values: {', '.join(sorted(missing))}")
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    try:
        payload = build_payload(raw_config, libraries)
    except Exception:
        traceback.print_exc()
        return 1

    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    OUTPUT_PATH.write_text(serialized + "\n", encoding="utf-8")
    print(
        f"Wrote {len(payload['records']):,} objects to {OUTPUT_PATH.relative_to(ROOT)} "
        f"({len(serialized) / 1024 / 1024:.1f} MiB)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
