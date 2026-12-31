"""Quick start: the .env script, its Compose file and the README links (stdlib only)."""
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "quickstart-env.sh"
COMPOSE = ROOT / "docker-compose.quickstart.yml"


def run(target, script=SCRIPT, cwd=None):
    return subprocess.run(["sh", str(script), str(target)], cwd=cwd or target,
                          capture_output=True, text=True, timeout=60)


def settings(path):
    return dict(line.split("=", 1) for line in path.read_text().splitlines()
                if "=" in line and not line.startswith("#"))


class QuickstartEnvTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.env = self.folder / ".env"

    def test_creates_private_env_with_distinct_secrets(self):
        result = run(self.folder)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual([".env"], [p.name for p in self.folder.iterdir()])
        self.assertEqual(0o600, stat.S_IMODE(self.env.stat().st_mode))
        values = settings(self.env)
        for key in ("CONTROLA_SECURITY_MASTER_KEY", "JWT_SECRET"):
            self.assertRegex(values[key], r"\A[0-9a-f]{64}\Z")
        for key in ("CONTROLA_ADMIN_PASSWORD", "POSTGRES_PASSWORD"):
            self.assertRegex(values[key], r"\A[A-Za-z0-9]{20,}\Z")
        self.assertEqual(values["POSTGRES_PASSWORD"], values["SPRING_DATASOURCE_PASSWORD"])
        secrets = [values[key] for key in ("CONTROLA_SECURITY_MASTER_KEY", "JWT_SECRET",
                                           "CONTROLA_ADMIN_PASSWORD", "POSTGRES_PASSWORD")]
        self.assertEqual(len(secrets), len(set(secrets)))
        self.assertEqual(set(settings(ROOT / ".env.example")), set(values))
        for expected in ("http://localhost:3000", "admin", values["CONTROLA_ADMIN_PASSWORD"]):
            self.assertIn(expected, result.stdout)

    def test_never_changes_an_existing_env(self):
        self.env.write_text("KEEP=me\n")
        self.env.chmod(0o644)
        result = run(self.folder)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("already exists", result.stderr)
        self.assertEqual("KEEP=me\n", self.env.read_text())
        self.assertEqual(0o644, stat.S_IMODE(self.env.stat().st_mode))
        self.assertEqual([".env"], [p.name for p in self.folder.iterdir()])

    def test_failure_leaves_no_partial_env(self):
        copy = self.folder / "repo"
        (copy / "scripts").mkdir(parents=True)
        shutil.copy(SCRIPT, copy / "scripts")
        (copy / ".env.example").write_text("JWT_SECRET=\n")  # other settings missing
        result = run(copy, script=copy / "scripts" / SCRIPT.name)
        self.assertNotEqual(0, result.returncode)
        self.assertEqual({"scripts", ".env.example"}, {p.name for p in copy.iterdir()})

    def test_default_target_is_the_repository_root_from_any_directory(self):
        copy = self.folder / "repo"
        (copy / "scripts").mkdir(parents=True)
        shutil.copy(SCRIPT, copy / "scripts")
        shutil.copy(ROOT / ".env.example", copy)
        result = subprocess.run(["sh", str(copy / "scripts" / SCRIPT.name)], cwd=self.folder,
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertTrue((copy / ".env").is_file())
        self.assertFalse(self.env.exists())


class QuickstartComposeTest(unittest.TestCase):
    def setUp(self):
        self.lines = [line.strip() for line in COMPOSE.read_text().splitlines()
                      if not line.lstrip().startswith("#")]

    def test_uses_pinned_published_image_without_build(self):
        self.assertNotIn("build:", self.lines)
        images = [line for line in self.lines if "CONTROLA_IMAGE" in line]
        self.assertEqual(1, len(images))
        self.assertRegex(images[0], r"\Aimage: \$\{CONTROLA_IMAGE:-ghcr\.io/munichdeveloper/"
                                    r"controla:\d+\.\d+\.\d+\}\Z")
        self.assertIn("platform: linux/amd64", self.lines)

    def test_publishes_only_port_3000_on_loopback(self):
        self.assertEqual(1, self.lines.count("ports:"))
        start = self.lines.index("ports:") + 1
        self.assertEqual('- "127.0.0.1:3000:3000"', self.lines[start])
        self.assertFalse(self.lines[start + 1].startswith("-"))
        self.assertNotIn("network_mode: host", self.lines)


class ReadmeTest(unittest.TestCase):
    def test_relative_links_exist_and_no_registration(self):
        readme = (ROOT / "README.md").read_text()
        self.assertNotRegex(readme, r"(?i)\bregist(er|ration)\b")
        for link in re.findall(r"\]\(([^)#\s]+)", readme):
            if "://" not in link:
                self.assertTrue((ROOT / link).exists(), link)


if __name__ == "__main__":
    unittest.main()
