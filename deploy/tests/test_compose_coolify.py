"""The test instance Compose file must stay in step with docker-compose.yml (stdlib only)."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "docker-compose.yml"
TEST = ROOT / "docker-compose.coolify-test.yml"


def block(path, *keys):
    """Lines below a nested key of a two-space indented YAML file; empty if the key is absent."""
    lines = [line.rstrip() for line in path.read_text().splitlines()
             if line.strip() and not line.lstrip().startswith("#")]
    for depth, key in enumerate(keys):
        indent = 2 * depth
        header = " " * indent + key + ":"
        if header not in lines:
            return []
        start = end = lines.index(header) + 1
        while end < len(lines) and len(lines[end]) - len(lines[end].lstrip()) > indent:
            end += 1
        lines = lines[start:end]
    return lines


def names(lines, indent):
    return [line.strip() for line in lines if len(line) - len(line.lstrip()) == indent]


class ComposeTest(unittest.TestCase):
    def test_same_services_volumes_and_networks(self):
        self.assertEqual(names(block(BASE, "services"), 2), names(block(TEST, "services"), 2))
        for key in ("volumes", "networks"):
            self.assertTrue(block(BASE, key))
            self.assertEqual(block(BASE, key), block(TEST, key))

    def test_same_service_settings(self):
        for service in ("postgres", "controla"):
            self.assertTrue(block(BASE, "services", service, "environment"))
            for key in ("environment", "volumes", "networks", "ports", "depends_on", "healthcheck"):
                with self.subTest(service=service, key=key):
                    self.assertEqual(block(BASE, "services", service, key),
                                     block(TEST, "services", service, key))

    def test_uses_published_image_without_build(self):
        self.assertNotIn("build:", [line.strip() for line in TEST.read_text().splitlines()])
        app = block(TEST, "services", "controla")
        self.assertIn("    image: ghcr.io/munichdeveloper/controla:${CONTROLA_IMAGE_TAG:-main}", app)
        self.assertIn("    pull_policy: always", app)
        self.assertIn("    pull_policy: missing", block(TEST, "services", "postgres"))


if __name__ == "__main__":
    unittest.main()
