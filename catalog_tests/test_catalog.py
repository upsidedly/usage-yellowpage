from __future__ import annotations

import gzip
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"


class CatalogAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads((PUBLIC / "catalog" / "manifest.json").read_text())
        cls.search_path = PUBLIC / cls.manifest["searchUrl"].removeprefix("/")
        cls.extended_search_path = (
            PUBLIC / cls.manifest["extendedSearchUrl"].removeprefix("/")
        )
        cls.search = json.loads(cls.search_path.read_text())
        cls.extended_search = json.loads(cls.extended_search_path.read_text())
        cls.task_path = PUBLIC / cls.manifest["taskUrl"].removeprefix("/")
        cls.changes_path = PUBLIC / cls.manifest["changesUrl"].removeprefix("/")
        cls.task_asset = json.loads(cls.task_path.read_text())
        cls.changes = json.loads(cls.changes_path.read_text())
        shards = [
            json.loads((PUBLIC / url.removeprefix("/")).read_text())
            for url in cls.manifest["detailShards"]
        ]
        cls.details = [detail for shard in shards for detail in shard.values()]
        cls.by_name = {item["qualifiedName"]: item for item in cls.details}
        cls.by_alias = {
            alias: item for item in cls.details for alias in item.get("aliases", [])
        }

    def test_manifest_and_direct_versions(self) -> None:
        self.assertEqual(self.manifest["schemaVersion"], 1)
        self.assertEqual(self.manifest["pythonVersion"], "3.12.11")
        self.assertGreater(self.manifest["symbolCount"], 61_718)
        self.assertEqual(self.manifest["primarySymbolCount"], 43_147)
        self.assertEqual(len(self.manifest["detailShards"]), 64)
        self.assertEqual(self.manifest["snapshotDate"], "2026-07-15")
        self.assertEqual(self.manifest["canonicalityVersion"], 1)
        self.assertEqual(self.manifest["taskCount"], len(self.task_asset["tasks"]))
        self.assertEqual(
            {item["id"]: item["version"] for item in self.manifest["libraries"]},
            {
                "gdown": "6.1.0",
                "librosa": "0.11.0",
                "matplotlib": "3.11.0",
                "numpy": "2.4.6",
                "pandas": "3.0.3",
                "torch": "2.13.0",
                "ipython": "9.15.0",
                "sklearn": "1.9.0",
                "transformers": "5.13.1",
                "huggingface_hub": "1.23.0",
                "tokenizers": "0.22.2",
                "safetensors": "0.8.0",
                "scipy": "1.18.0",
                "pillow": "12.3.0",
                "requests": "2.34.2",
                "tqdm": "4.68.4",
                "python": "3.12.11",
            },
        )

    def test_core_ai_data_and_utility_fixtures_are_searchable(self) -> None:
        expected = {
            "gdown.download",
            "librosa.load",
            "matplotlib.pyplot.subplots",
            "numpy.concatenate",
            "pandas.DataFrame.head",
            "torch.utils.data.DataLoader",
            "IPython.display.Audio",
            "sklearn.manifold.TSNE",
            "transformers.ASTFeatureExtractor",
            "json.loads",
            "pathlib.Path",
            "huggingface_hub.hf_hub_download",
            "tokenizers.Tokenizer",
            "safetensors.safe_open",
            "safetensors.torch.save_file",
            "scipy.optimize.minimize",
            "PIL.Image.open",
            "requests.get",
            "tqdm.tqdm",
            "asyncio.run",
            "dataclasses.dataclass",
            "functools.lru_cache",
        }
        missing = expected - self.by_name.keys() - self.by_alias.keys()
        self.assertEqual(missing, set())
        self.assertEqual(self.by_alias["numpy.concatenate"]["qualifiedName"], "numpy.concat")

    def test_pandas_head_has_real_upstream_detail(self) -> None:
        item = self.by_name["pandas.DataFrame.head"]
        self.assertEqual(item["kind"], "method")
        self.assertTrue(any("head(" in signature for signature in item["signatures"]))
        self.assertIn("Return the first", item["description"])
        section_kinds = {section["kind"] for section in item["sections"]}
        self.assertTrue({"parameters", "returns", "examples"}.issubset(section_kinds))
        self.assertEqual(item["unavailable"], [])

    def test_embedded_sphinx_parameter_annotation_is_recovered(self) -> None:
        item = self.by_name["tokenizers.Tokenizer"]
        parameters = next(section for section in item["sections"] if section["kind"] == "parameters")
        model = next(parameter for parameter in parameters["items"] if parameter["name"] == "model")
        self.assertEqual(model["annotation"], "tokenizers.models.Model")
        self.assertTrue(model["description"].startswith("The core algorithm"))

    def test_ids_are_unique_and_records_are_not_silently_omitted(self) -> None:
        core_record_ids = [item[0] for item in self.search["records"]]
        record_ids = [item[0] for item in self.extended_search["records"]]
        detail_ids = [item["id"] for item in self.details]
        self.assertEqual(len(record_ids), len(set(record_ids)))
        self.assertEqual(set(record_ids), set(detail_ids))
        self.assertEqual(len(record_ids), self.manifest["symbolCount"])
        self.assertEqual(len(core_record_ids), self.manifest["primarySymbolCount"])
        self.assertEqual(
            set(core_record_ids),
            {
                item["id"]
                for item in self.details
                if item["kind"] in {"function", "class", "method", "property"}
            },
        )

    def test_canonicality_is_packed_and_applied_to_details(self) -> None:
        records = {item[2]: item for item in self.extended_search["records"]}
        self.assertEqual(records["pandas.DataFrame.head"][7], 1_000)
        self.assertEqual(records["torch.load"][7], 1_000)
        self.assertTrue(
            all(
                len(item) == 8
                and isinstance(item[7], int)
                and 0 <= item[7] <= 1_000
                for item in self.extended_search["records"]
            )
        )
        self.assertEqual(self.by_name["pandas.DataFrame.head"]["canonicality"], 1_000)

    def test_task_and_change_assets_are_public_and_sanitized(self) -> None:
        task_ids = [task["id"] for task in self.task_asset["tasks"]]
        self.assertGreaterEqual(len(task_ids), 50)
        self.assertEqual(len(task_ids), len(set(task_ids)))
        self.assertTrue(
            all(
                set(task["verification"])
                == {"mode", "level", "assertion", "verifiedAt", "packageVersions"}
                and "checks" not in task["verification"]
                and "fixtureIds" not in task["verification"]
                for task in self.task_asset["tasks"]
            )
        )
        self.assertEqual(self.changes["status"], "baseline")
        self.assertEqual(self.changes["currentSnapshot"], self.manifest["contentHash"])
        self.assertIsNone(self.changes["previousSnapshot"])
        self.assertEqual(
            {key: self.changes[key] for key in ("added", "removed", "changed")},
            {"added": 0, "removed": 0, "changed": 0},
        )

    def test_assets_meet_compressed_size_budgets(self) -> None:
        search_bytes = self.search_path.read_bytes()
        extended_search_bytes = self.extended_search_path.read_bytes()
        self.assertLessEqual(len(gzip.compress(search_bytes, mtime=0)), 3 * 1024 * 1024)
        self.assertLessEqual(
            len(gzip.compress(extended_search_bytes, mtime=0)), 4 * 1024 * 1024
        )
        self.assertLessEqual(
            len(gzip.compress(self.task_path.read_bytes(), mtime=0)), 1024 * 1024
        )
        for url in self.manifest["detailShards"]:
            shard_bytes = (PUBLIC / url.removeprefix("/")).read_bytes()
            self.assertLessEqual(len(gzip.compress(shard_bytes, mtime=0)), 512 * 1024)

    def test_content_hash_names_every_generated_asset(self) -> None:
        content_hash = self.manifest["contentHash"]
        self.assertIn(content_hash, self.manifest["searchUrl"])
        self.assertIn(content_hash, self.manifest["extendedSearchUrl"])
        self.assertIn(content_hash, self.manifest["taskUrl"])
        self.assertIn(content_hash, self.manifest["changesUrl"])
        self.assertTrue(
            all(content_hash in url for url in self.manifest["detailShards"])
        )

    def test_navigation_cache_does_not_replace_the_search_shell(self) -> None:
        service_worker = (PUBLIC / "sw.js").read_text()
        for release_asset in (
            "/manifest.webmanifest",
            "/opensearch.xml",
            "/icon-192.png",
            "/icon-512.png",
        ):
            self.assertIn(f'scoped("{release_asset}")', service_worker)
        navigation_handler = service_worker.split(
            'if (request.mode === "navigate")', maxsplit=1
        )[1]
        self.assertIn("cache.put(request, response.clone())", navigation_handler)
        self.assertNotIn('cache.put(scoped("/"), response.clone())', navigation_handler)
        self.assertIn("caches.match(request)", navigation_handler)

    def test_search_benchmark_is_current_and_passes(self) -> None:
        benchmark = json.loads((PUBLIC / "catalog" / "benchmark.json").read_text())
        self.assertEqual(benchmark["catalogHash"], self.manifest["contentHash"])
        self.assertEqual(benchmark["summary"]["caseCount"], 50)
        self.assertEqual(
            benchmark["summary"]["passedCases"], benchmark["summary"]["caseCount"]
        )
        self.assertGreaterEqual(benchmark["summary"]["hitAt3"], 0.85)
        self.assertLessEqual(benchmark["summary"]["p95SearchMs"], 50)

    def test_task_benchmark_is_current_and_real_user_store_is_explicit(self) -> None:
        benchmark = json.loads(
            (PUBLIC / "catalog" / "task-benchmark.json").read_text()
        )
        self.assertEqual(benchmark["catalogHash"], self.manifest["contentHash"])
        self.assertEqual(benchmark["summary"]["caseCount"], self.manifest["taskCount"])
        self.assertEqual(
            benchmark["summary"]["passedCases"], benchmark["summary"]["caseCount"]
        )
        self.assertGreaterEqual(benchmark["summary"]["hitAt3"], 0.95)
        self.assertLessEqual(benchmark["summary"]["p95SearchMs"], 50)

        user_evaluation = json.loads(
            (ROOT / "catalog" / "user-evaluation.json").read_text()
        )
        self.assertEqual(user_evaluation["status"], "not-run")
        self.assertEqual(user_evaluation["sessions"], [])


if __name__ == "__main__":
    unittest.main()
