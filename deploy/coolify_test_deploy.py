#!/usr/bin/env python3
"""Deploy the CE test instance through Coolify and record it as a GitHub deployment.

Without arguments: trigger the deploy, wait for it and retry on failure.
With `finalize`: mark a deployment this run left open as failed (cancelled job).

Never print URLs, tokens, response bodies or exception messages: they can contain secrets.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ENVIRONMENT = "controla:main-dj8r8uho4zxptmbtcwgfkxtz"
RETRY_DELAYS = "120,300,600"
ATTEMPT_TIMEOUT = 600
POLL_INTERVAL = 10
GITHUB_PAUSE = 5
FINAL_STATES = ("success", "failure")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect must not carry the bearer token to another address."""

    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


class PermanentError(Exception):
    """Coolify rejected the request; another attempt cannot succeed."""


def request(method, url, token, body=None, timeout=30):
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json",
               "User-Agent": "coolify-test-deploy"}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    elif method == "POST":
        data = b""
    message = urllib.request.Request(url, data=data, headers=headers, method=method)
    with OPENER.open(message, timeout=timeout) as response:
        return json.load(response)


def describe(error):
    if isinstance(error, urllib.error.HTTPError):
        return f"HTTP {error.code}"
    return type(error).__name__


def coolify(method, url, token):
    try:
        return request(method, url, token)
    except urllib.error.HTTPError as error:
        if error.code in (401, 403, 404):
            raise PermanentError(describe(error)) from None
        raise


def attempt_deploy(webhook, token):
    """Run one Coolify deployment. Return True only if it finished successfully."""
    deadline = time.monotonic() + float(os.environ.get("COOLIFY_ATTEMPT_TIMEOUT", ATTEMPT_TIMEOUT))
    interval = float(os.environ.get("COOLIFY_POLL_INTERVAL", POLL_INTERVAL))
    try:
        uuid = coolify("POST", webhook, token)["deployments"][0]["deployment_uuid"]
        parts = urllib.parse.urlsplit(webhook)
        status_url = (f"{parts.scheme}://{parts.netloc}/api/v1/deployments/"
                      f"{urllib.parse.quote(uuid, safe='')}")
    except PermanentError:
        raise
    except Exception as error:
        print(f"Triggering the deploy failed: {describe(error)}", flush=True)
        return False
    print("Deploy triggered, waiting for Coolify", flush=True)
    while time.monotonic() < deadline:
        try:
            status = coolify("GET", status_url, token)["status"]
        except PermanentError:
            raise
        except Exception as error:
            # Keep polling: the deployment is still running and must not be started twice.
            print(f"Reading the status failed: {describe(error)}", flush=True)
        else:
            if status == "finished":
                return True
            if status in ("failed", "cancelled-by-user"):
                print(f"Coolify reports: {status}", flush=True)
                return False
        time.sleep(interval)
    print("Timed out waiting for Coolify", flush=True)
    return False


def deploy_with_retries(webhook, token):
    delays = [float(value) for value in os.environ.get("COOLIFY_RETRY_DELAYS", RETRY_DELAYS).split(",")]
    for number in range(1, len(delays) + 2):
        print(f"Attempt {number} of {len(delays) + 1}", flush=True)
        try:
            if attempt_deploy(webhook, token):
                return True
        except PermanentError as error:
            print(f"::error::Coolify rejected the request ({error}); not retrying", flush=True)
            return False
        if number <= len(delays):
            print(f"Retrying in {delays[number - 1]:g} seconds", flush=True)
            time.sleep(delays[number - 1])
    return False


def github(method, path, body=None):
    base = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    url = f"{base}/repos/{os.environ['GITHUB_REPOSITORY']}{path}"
    return request(method, url, os.environ["GITHUB_TOKEN"], body)


def run_marker():
    return f"{os.environ['GITHUB_RUN_ID']}-{os.environ.get('GITHUB_RUN_ATTEMPT', '1')}"


def set_status(deployment_id, state):
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    github("POST", f"/deployments/{deployment_id}/statuses", {
        "state": state,
        "log_url": f"{server}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}",
    })


def finish(deployment_id, state):
    """Set the final state unless the deployment already has one."""
    for number in range(1, 4):
        try:
            statuses = github("GET", f"/deployments/{deployment_id}/statuses?per_page=100")
            if not any(status["state"] in FINAL_STATES for status in statuses):
                set_status(deployment_id, state)
                print(f"GitHub deployment marked as {state}", flush=True)
            return
        except Exception as error:
            print(f"Updating the GitHub deployment failed: {describe(error)}", flush=True)
            if number == 3:
                raise
            time.sleep(GITHUB_PAUSE)


def deploy():
    webhook = os.environ.get("COOLIFY_TEST_DEPLOY_WEBHOOK", "").strip()
    token = os.environ.get("COOLIFY_TOKEN", "").strip()
    if not webhook or not token:
        print("::notice::Test deploy skipped: set the secrets COOLIFY_TEST_DEPLOY_WEBHOOK and COOLIFY_TOKEN")
        return 0
    deployment_id = github("POST", "/deployments", {
        "ref": os.environ["GITHUB_SHA"],
        "environment": ENVIRONMENT,
        "auto_merge": False,
        "required_contexts": [],
        "payload": {"run": run_marker()},
        "description": "CE test instance",
    })["id"]
    succeeded = False
    try:
        set_status(deployment_id, "in_progress")
        succeeded = deploy_with_retries(webhook, token)
    finally:
        finish(deployment_id, "success" if succeeded else "failure")
    return 0 if succeeded else 1


def finalize():
    query = urllib.parse.urlencode({"sha": os.environ["GITHUB_SHA"], "environment": ENVIRONMENT,
                                    "per_page": 100})
    for deployment in github("GET", f"/deployments?{query}"):
        payload = deployment.get("payload")
        if isinstance(payload, dict) and payload.get("run") == run_marker():
            finish(deployment["id"], "failure")
    return 0


def main(arguments):
    try:
        return finalize() if arguments == ["finalize"] else deploy()
    except Exception as error:
        print(f"::error::Test deploy failed: {describe(error)}")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
