"""Run the deploy script against a local server that plays both Coolify and GitHub."""
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SCRIPT = Path(__file__).resolve().parents[1] / "coolify_test_deploy.py"
TOKEN = "test-token"
WEBHOOK_PATH = "/api/v1/deploy?uuid=test-webhook"


class FakeServer(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(("127.0.0.1", 0), Handler)
        self.results = ["finished"]  # Final Coolify status per attempt; the last one repeats.
        self.trigger_code = 200
        self.poll_code = 200
        self.triggers = 0
        self.requests = []
        self.deployments = []
        self.states = {}
        self.url = f"http://127.0.0.1:{self.server_port}"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, code=200):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        server = self.server
        server.requests.append(("GET", self.path))
        if self.path.startswith("/api/v1/deployments/"):
            number = int(self.path.rsplit("-", 1)[1])
            status = server.results[min(number, len(server.results)) - 1]
            self.reply({"status": status}, server.poll_code)
        elif self.path.endswith("/statuses?per_page=100"):
            deployment_id = int(self.path.split("/")[-2])
            self.reply([{"state": state} for state in server.states[deployment_id]])
        else:
            self.reply(server.deployments)

    def do_POST(self):
        server = self.server
        server.requests.append(("POST", self.path))
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length) or b"null")
        if self.path == WEBHOOK_PATH:
            if self.headers["Authorization"] != f"Bearer {TOKEN}":
                return self.reply({}, 401)
            server.triggers += 1
            self.reply({"deployments": [{"deployment_uuid": f"uuid-{server.triggers}"}]},
                       server.trigger_code)
        elif self.path.endswith("/statuses"):
            server.states[int(self.path.split("/")[-2])].append(body["state"])
            self.reply({}, 201)
        else:
            deployment = {**body, "id": len(server.deployments) + 1}
            server.deployments.append(deployment)
            server.states[deployment["id"]] = []
            self.reply(deployment, 201)


class DeployTest(unittest.TestCase):
    def setUp(self):
        self.server = FakeServer()
        threading.Thread(target=self.server.serve_forever, args=(0.05,), daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def run_script(self, *arguments, **overrides):
        env = {
            "PATH": os.environ.get("PATH", ""),
            "GITHUB_API_URL": self.server.url,
            "GITHUB_REPOSITORY": "example/repository",
            "GITHUB_SHA": "test-sha",
            "GITHUB_RUN_ID": "7",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_TOKEN": "test-github-token",
            "COOLIFY_TEST_DEPLOY_WEBHOOK": self.server.url + WEBHOOK_PATH,
            "COOLIFY_TOKEN": TOKEN,
            "COOLIFY_RETRY_DELAYS": "0,0,0",
            "COOLIFY_POLL_INTERVAL": "0.01",
            **overrides,
        }
        result = subprocess.run([sys.executable, str(SCRIPT), *arguments], env=env,
                                capture_output=True, text=True, timeout=60)
        output = result.stdout + result.stderr
        for secret in (env["COOLIFY_TOKEN"], env["COOLIFY_TEST_DEPLOY_WEBHOOK"], "test-webhook"):
            if secret:
                self.assertNotIn(secret, output)
        return result.returncode

    def assert_deployment(self, final_state):
        self.assertEqual(1, len(self.server.deployments))
        self.assertEqual(["in_progress", final_state], self.server.states[1])

    def test_success_on_first_attempt(self):
        self.assertEqual(0, self.run_script())
        self.assertEqual(1, self.server.triggers)
        self.assert_deployment("success")
        deployment = self.server.deployments[0]
        self.assertEqual("test-sha", deployment["ref"])
        self.assertEqual("controla:main-dj8r8uho4zxptmbtcwgfkxtz", deployment["environment"])
        self.assertIs(False, deployment["auto_merge"])
        self.assertEqual([], deployment["required_contexts"])

    def test_failure_then_success(self):
        self.server.results = ["failed", "finished"]
        self.assertEqual(0, self.run_script())
        self.assertEqual(2, self.server.triggers)
        self.assert_deployment("success")

    def test_four_failures(self):
        self.server.results = ["failed"]
        self.assertEqual(1, self.run_script())
        self.assertEqual(4, self.server.triggers)
        self.assert_deployment("failure")

    def test_timeout_is_retried(self):
        self.server.results = ["in_progress"]
        self.assertEqual(1, self.run_script(COOLIFY_ATTEMPT_TIMEOUT="0.2"))
        self.assertEqual(4, self.server.triggers)
        self.assert_deployment("failure")

    def test_server_error_on_trigger_is_retried(self):
        self.server.trigger_code = 502
        self.assertEqual(1, self.run_script())
        self.assertEqual(4, self.server.triggers)
        self.assert_deployment("failure")

    def test_401_is_not_retried(self):
        self.assertEqual(1, self.run_script(COOLIFY_TOKEN="wrong-test-token"))
        self.assertEqual(1, self.server.requests.count(("POST", WEBHOOK_PATH)))
        self.assert_deployment("failure")

    def test_403_on_status_is_not_retried(self):
        self.server.poll_code = 403
        self.assertEqual(1, self.run_script())
        self.assertEqual(1, self.server.triggers)
        self.assert_deployment("failure")

    def test_missing_secrets_create_no_deployment(self):
        for name in ("COOLIFY_TEST_DEPLOY_WEBHOOK", "COOLIFY_TOKEN"):
            with self.subTest(name):
                self.assertEqual(0, self.run_script(**{name: ""}))
                self.assertEqual([], self.server.requests)

    def test_finalize_closes_only_open_deployment_of_this_run(self):
        self.server.deployments = [{"id": 1, "payload": {"run": "7-1"}},
                                   {"id": 2, "payload": {"run": "6-1"}}]
        self.server.states = {1: ["in_progress"], 2: ["in_progress"]}
        self.assertEqual(0, self.run_script("finalize"))
        self.assertEqual(0, self.run_script("finalize"))
        self.assertEqual({1: ["in_progress", "failure"], 2: ["in_progress"]}, self.server.states)


if __name__ == "__main__":
    unittest.main()
